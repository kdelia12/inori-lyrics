/* InoriAI: the AI providers Inori Lyrics can talk to, the translation
   languages, and the two request dialects: OpenAI-compatible chat
   completions and Anthropic's Messages API. Pure: it builds requests and
   reads answers, and worker/ai.js sends them. A key travels only inside the
   config given to buildChat and modelsRequest; nothing here keeps it. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriAI = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const ANTHROPIC_VERSION = '2026-10-21';
  const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
  const CLAUDE_MAX_TOKENS = 16000;
  // Claude models that accept fallbacks: "default", which re-runs a declined
  // request on the model Anthropic recommends instead of returning a refusal.
  const FALLBACK_MODELS = /^claude-(?:opus-5-5|sonnet-5-5|opus-5|fable-5(?:-\d)?)(?:-\d{8})?$/;
  const PURPOSES = Object.freeze(['extract', 'romanize', 'translate']);

  const preset = (id, name, kind, baseUrl, { model = '', key = true } = {}) =>
    Object.freeze({ id, name, kind, baseUrl, model, key });
  // `key: false` marks a server on this computer that needs none; a custom
  // address needs one unless it is on this computer too.
  const PRESETS = Object.freeze([
    preset('openai', 'OpenAI', 'openai', 'https://api.openai.com/v1'),
    preset('deepseek', 'DeepSeek', 'openai', 'https://api.deepseek.com', { model: 'deepseek-flash' }),
    preset('gemini', 'Google Gemini', 'openai', 'https://generativelanguage.googleapis.com/v1beta/openai'),
    preset('openrouter', 'OpenRouter', 'openai', 'https://openrouter.ai/api/v1'),
    preset('groq', 'Groq', 'openai', 'https://api.groq.com/openai/v1'),
    preset('mistral', 'Mistral', 'openai', 'https://api.mistral.ai/v1'),
    preset('xai', 'xAI', 'openai', 'https://api.x.ai/v1'),
    preset('ollama', 'Ollama', 'openai', 'http://localhost:11434/v1', { key: false }),
    preset('lmstudio', 'LM Studio', 'openai', 'http://localhost:1234/v1', { key: false }),
    preset('claude', 'Claude', 'claude', 'https://api.anthropic.com/v1', { model: 'claude-opus-5-5' }),
    preset('custom', '', 'openai', ''),
  ]);
  const presetOf = id => PRESETS.find(item => item.id === id) || null;

  // Translation targets (InoriSettings.TARGET_LANGS): the name a model is
  // given, Google's `tl` and DeepL's `target_lang` (null where this build
  // does not use DeepL for it: Thai is early access on DeepL's API, Malay is
  // not offered).
  const language = (name, google, deepl) => Object.freeze({ name, google, deepl });
  const LANGUAGES = Object.freeze({
    id: language('Indonesian', 'id', 'ID'),
    en: language('English', 'en', 'EN-US'),
    ja: language('Japanese', 'ja', 'JA'),
    ko: language('Korean', 'ko', 'KO'),
    'zh-Hans': language('Simplified Chinese', 'zh-CN', 'ZH'),
    es: language('Spanish', 'es', 'ES'),
    'pt-BR': language('Brazilian Portuguese', 'pt', 'PT-BR'),
    fr: language('French', 'fr', 'FR'),
    de: language('German', 'de', 'DE'),
    th: language('Thai', 'th', null),
    vi: language('Vietnamese', 'vi', 'VI'),
    ms: language('Malay', 'ms', null),
  });

  const text = value => typeof value === 'string' ? value.trim() : '';
  // A model id or label as a provider sends it, or '' when it is not one.
  const modelName = value => {
    const name = text(value);
    return name.length <= 200 && !/[\u0000-\u001F\u007F]/.test(name) ? name : '';
  };

  function hostOf(baseUrl) {
    try { return new URL(baseUrl).host; } catch { return ''; }
  }
  function isLocal(baseUrl) {
    try {
      const { hostname } = new URL(baseUrl);
      return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
    } catch { return false; }
  }

  // The connection a config names, with the preset filling what it leaves
  // out. Only a custom address chooses its dialect.
  function connection(config) {
    const chosen = presetOf(config?.preset) || presetOf('deepseek');
    const kind = chosen.id === 'custom' ? (config?.kind === 'claude' ? 'claude' : 'openai') : chosen.kind;
    return {
      preset: chosen.id,
      kind,
      baseUrl: text(config?.baseUrl).replace(/\/+$/, '') || chosen.baseUrl,
      model: modelName(config?.model) || chosen.model,
      key: text(config?.key),
    };
  }

  function needsKey(config) {
    const { preset: id, baseUrl } = connection(config);
    if (id === 'custom') return !isLocal(baseUrl);
    return presetOf(id).key;
  }

  // The provider's name for messages: the preset's, or a custom address's host.
  const displayName = config => {
    const { preset: id, baseUrl } = connection(config);
    return presetOf(id).name || hostOf(baseUrl) || 'AI';
  };

  // The host permission pattern for a base URL. Match patterns carry no
  // port, so 'http://localhost/*' covers every local server.
  function originPattern(baseUrl) {
    try {
      const url = new URL(baseUrl);
      return url.protocol === 'https:' || url.protocol === 'http:' ? `${url.protocol}//${url.hostname}/*` : '';
    } catch { return ''; }
  }

  /* ------------------------------------------------------------- requests */

  function claudeHeaders(c, json) {
    return {
      ...(json ? { 'content-type': 'application/json' } : {}),
      ...(c.key ? { 'x-api-key': c.key } : {}),
      'anthropic-version': ANTHROPIC_VERSION,
      // Anthropic answers a request from a browser extension only with this.
      'anthropic-dangerous-direct-browser-access': 'true',
    };
  }
  const openaiHeaders = (c, json) => ({
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(c.key ? { Authorization: 'Bearer ' + c.key } : {}),
  });

  /* A chat request. `json` is true for a JSON reply, or a JSON schema that
     Claude enforces through output_config.format (OpenAI-compatible servers
     get JSON mode either way). `quirks` names the optional parameters this
     server and model rejected before; they are left out. `params` lists the
     optional parameters the request carries, for retryWithout(). */
  function buildChat(config, { system = '', user = '', json = false, purpose } = {}, quirks = []) {
    if (!PURPOSES.includes(purpose)) throw new TypeError('buildChat: unknown purpose ' + purpose);
    const c = connection(config);
    const skipped = new Set(Array.isArray(quirks) ? quirks : []);
    const params = [];
    const use = name => {
      if (skipped.has(name)) return false;
      params.push(name);
      return true;
    };
    if (c.kind === 'claude') {
      // Thinking is always on for these models; temperature, top_p and
      // top_k are refused by this API version, so none is sent.
      const fallbacks = FALLBACK_MODELS.test(c.model) && use('fallbacks');
      const output = {};
      if (use('effort')) output.effort = purpose === 'translate' ? 'medium' : 'low';
      if (json && typeof json === 'object' && use('format')) output.format = { type: 'json_schema', schema: json };
      const body = {
        model: c.model, max_tokens: CLAUDE_MAX_TOKENS, stream: true,
        ...(system ? { system } : {}),
        messages: [{ role: 'user', content: user }],
        ...(Object.keys(output).length ? { output_config: output } : {}),
        ...(fallbacks ? { fallbacks: 'default' } : {}),
      };
      const headers = { ...claudeHeaders(c, true), ...(fallbacks ? { 'anthropic-beta': FALLBACK_BETA } : {}) };
      return { url: c.baseUrl + '/messages', init: { method: 'POST', headers, body: JSON.stringify(body) }, params };
    }
    const body = { model: c.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], stream: false };
    if (use('temperature')) body.temperature = 0;
    if (json && use('response_format')) body.response_format = { type: 'json_object' };
    return { url: c.baseUrl + '/chat/completions', init: { method: 'POST', headers: openaiHeaders(c, true), body: JSON.stringify(body) }, params };
  }

  // One page of the model list; `after` is the `next` of the page before
  // (Claude pages with after_id, OpenAI-compatible servers answer at once).
  function modelsRequest(config, after = '') {
    const c = connection(config);
    if (c.kind === 'claude') {
      const query = new URLSearchParams({ limit: '1000', ...(after ? { after_id: after } : {}) });
      return { url: `${c.baseUrl}/models?${query}`, init: { method: 'GET', headers: claudeHeaders(c, false) } };
    }
    return { url: c.baseUrl + '/models', init: { method: 'GET', headers: openaiHeaders(c, false) } };
  }

  /* -------------------------------------------------------------- answers */

  // { models: [{ id, name }], next }: next is the id to page after, or ''.
  function parseModels(config, data) {
    const c = connection(config);
    const models = [];
    for (const item of Array.isArray(data?.data) ? data.data : []) {
      const id = modelName(item?.id);
      if (!id) continue;
      const label = modelName(c.kind === 'claude' ? item.display_name : item.name);
      models.push({ id, name: label || id });
    }
    const next = c.kind === 'claude' && data?.has_more === true ? modelName(data.last_id) : '';
    return { models, next };
  }

  const STREAM_ERRORS = Object.freeze({
    overloaded_error: 'server', api_error: 'server', timeout_error: 'timeout', rate_limit_error: 'rate',
    invalid_request_error: 'param', request_too_large: 'param', authentication_error: 'bad-key',
    permission_error: 'permission', not_found_error: 'model', billing_error: 'quota',
  });

  // An answer's outcome: { ok: true, text, model } or { ok: false, code }.
  function outcome({ text: reply, model, stopReason, error }) {
    if (error) return { ok: false, code: error };
    if (stopReason === 'refusal') return { ok: false, code: 'refusal' };
    if (!reply.trim()) return { ok: false, code: 'format' };
    return { ok: true, text: reply, model };
  }

  /* A Claude event stream, read as it arrives: push() each decoded chunk,
     then end(). Text deltas are joined; thinking deltas are skipped. The
     model is the one message_start names, or the one a fallback block hands
     over to; after a mid-stream fallback the text so far is kept and the
     fallback model continues it. */
  function claudeStream(model = '') {
    const state = { text: '', model, stopReason: null, error: null };
    let buffer = '';
    function handle(block) {
      const data = [];
      for (const line of block.split(/\r?\n/)) if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      if (!data.length) return;
      let event;
      try { event = JSON.parse(data.join('\n')); } catch { state.error ??= 'format'; return; }
      if (event?.type === 'message_start') state.model = modelName(event.message?.model) || state.model;
      else if (event?.type === 'content_block_start' && event.content_block?.type === 'fallback') {
        state.model = modelName(event.content_block.to?.model) || state.model;
      } else if (event?.type === 'content_block_delta' && event.delta?.type === 'text_delta' && typeof event.delta.text === 'string') {
        state.text += event.delta.text;
      } else if (event?.type === 'message_delta' && typeof event.delta?.stop_reason === 'string') {
        state.stopReason = event.delta.stop_reason;
      } else if (event?.type === 'error') state.error = STREAM_ERRORS[event.error?.type] || 'server';
    }
    return {
      push(chunk) {
        buffer += chunk;
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop();
        blocks.forEach(handle);
      },
      get size() { return state.text.length; },
      end() {
        if (buffer.trim()) handle(buffer);
        buffer = '';
        return outcome(state);
      },
    };
  }

  // A whole answer: a parsed OpenAI-compatible completion, or for Claude the
  // event stream text or a message object (a server that ignored `stream`).
  function parseChat(config, data) {
    const c = connection(config);
    if (c.kind === 'claude') {
      if (typeof data === 'string') {
        const stream = claudeStream(c.model);
        stream.push(data);
        return stream.end();
      }
      const blocks = Array.isArray(data?.content) ? data.content : [];
      return outcome({ text: blocks.filter(block => block?.type === 'text' && typeof block.text === 'string').map(block => block.text).join(''),
        model: modelName(data?.model) || c.model, stopReason: data?.stop_reason ?? null });
    }
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    const reply = typeof content === 'string' ? content
      : Array.isArray(content) ? content.map(part => typeof part?.text === 'string' ? part.text : '').join('') : '';
    if (choice?.finish_reason === 'content_filter' || text(choice?.message?.refusal)) return { ok: false, code: 'refusal' };
    return outcome({ text: reply, model: modelName(data?.model) || c.model });
  }

  // A JSON object reply without a code fence or a sentence around it; text
  // that holds no JSON object comes back unchanged.
  function jsonText(reply) {
    const value = String(reply ?? '');
    const bare = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    const parses = candidate => { try { JSON.parse(candidate); return true; } catch { return false; } };
    if (parses(bare)) return bare;
    const start = bare.indexOf('{');
    const end = bare.lastIndexOf('}');
    return start >= 0 && end > start && parses(bare.slice(start, end + 1)) ? bare.slice(start, end + 1) : value;
  }

  /* --------------------------------------------------------------- errors */

  // The error object of a body: OpenAI's { error }, Gemini's [{ error }],
  // Anthropic's { type: 'error', error }, or plain text.
  function errorOf(body) {
    let value = body;
    if (typeof value === 'string') {
      try { value = JSON.parse(value); } catch { return { type: '', code: '', param: '', message: value.slice(0, 1000), details: [], detail: '' }; }
    }
    if (Array.isArray(value)) value = value[0];
    const error = value?.error && typeof value.error === 'object' ? value.error
      : { message: typeof value?.error === 'string' ? value.error : value?.message };
    const field = name => typeof error?.[name] === 'string' || typeof error?.[name] === 'number' ? String(error[name]) : '';
    return {
      type: field('type'), code: field('code') || field('status'), param: field('param'),
      message: field('message').slice(0, 1000),
      details: Array.isArray(error?.details) ? error.details : [],
      // Anthropic: error.details.error_code, such as enforced_spend_limit_reached.
      detail: typeof error?.details?.error_code === 'string' ? error.details.error_code : '',
    };
  }

  // The optional parameters a server may refuse, and how its message names them.
  const PARAMS = Object.freeze([
    ['response_format', /response_format|json_object|json mode|response format/i],
    ['temperature', /temperature/i],
    ['effort', /output_config\.effort|\beffort\b/i],
    ['format', /output_config\.format|json_schema|structured output|\bformat\b/i],
    ['fallbacks', /fallbacks?\b|anthropic-beta|server-side-fallback/i],
  ]);
  const PARAM_NAMES = Object.freeze(PARAMS.map(([name]) => name));

  // The optional parameter, among `candidates`, that an error body blames;
  // '' when it blames none of them.
  function paramRejected(body, candidates = PARAM_NAMES) {
    const error = errorOf(body);
    if (candidates.includes(error.param)) return error.param;
    for (const [name, pattern] of PARAMS) if (candidates.includes(name) && pattern.test(error.message)) return name;
    return '';
  }

  // The parameter to drop before retrying a refused request: only for a
  // 400 or 422 that blames a parameter this request sent.
  const retryWithout = (status, body, params) => status === 400 || status === 422 ? paramRejected(body, params) : '';

  // '1m30s', '7.5s', '120ms' in seconds, rounded up.
  function durationSeconds(value) {
    let total = 0;
    for (const [, amount, unit] of String(value).matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)) {
      total += Number(amount) * { ms: 0.001, s: 1, m: 60, h: 3600 }[unit];
    }
    return total > 0 ? Math.ceil(total) : 0;
  }
  function retryAfterOf(header, error) {
    const seconds = Number(header);
    if (header !== null && header !== undefined && header !== '' && Number.isFinite(seconds) && seconds > 0) return Math.ceil(seconds);
    const date = typeof header === 'string' ? Date.parse(header) : NaN;
    if (date > Date.now()) return Math.ceil((date - Date.now()) / 1000);
    // Gemini puts it in the body; OpenAI-style servers in the message.
    const delay = error.details.find(item => typeof item?.retryDelay === 'string')?.retryDelay
      || /try again in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i.exec(error.message)?.[1];
    return delay ? durationSeconds(delay) : 0;
  }

  const BAD_KEY = /api[ _-]?key (?:is )?(?:not valid|invalid|expired)|invalid (?:api[ _-]?key|x-api-key|authentication|bearer)|incorrect api key|authentication_error/i;
  const QUOTA = /insufficient[ _](?:quota|balance|credits?|funds)|credit balance|billing|spend(?:ing)? limit|payment required|out of credits/i;
  const QUOTA_CODES = ['insufficient_quota', 'billing_error', 'enforced_spend_limit_reached'];
  const MODEL = /model_not_found|not_found_error|unknown model|no such model|invalid model|(?:model|deployment)\b[^.]{0,80}?\b(?:not found|does not exist|not exist|unknown)/i;

  /* An HTTP failure as one of the error codes: { code, status,
     retryAfter? } (seconds). Status 0 is a request that got no answer. */
  function classifyError(status, body, retryAfterHeader) {
    const error = errorOf(body);
    const said = [error.type, error.code, error.detail, error.message].join(' ');
    const retryAfter = retryAfterOf(retryAfterHeader, error);
    let code;
    if (!status) code = 'network';
    else if (status === 401) code = 'bad-key';
    else if (status === 402) code = 'quota';
    else if (status === 403) code = 'permission';
    else if (status === 404) code = 'model';
    else if (status === 408 || status === 504) code = 'timeout';
    else if (status === 429) {
      code = QUOTA_CODES.includes(error.code) || QUOTA_CODES.includes(error.type) || QUOTA_CODES.includes(error.detail) ? 'quota'
        : retryAfter ? 'rate' : QUOTA.test(said) ? 'quota' : 'rate';
    } else if (status >= 500) code = 'server';
    else if (BAD_KEY.test(said)) code = 'bad-key';
    else if (QUOTA.test(said)) code = 'quota';
    else if (!paramRejected(body) && MODEL.test(said)) code = 'model';
    else code = 'param';
    return { code, status, ...(code === 'rate' && retryAfter ? { retryAfter } : {}) };
  }

  return Object.freeze({
    PRESETS, LANGUAGES, PURPOSES, ANTHROPIC_VERSION, FALLBACK_BETA,
    presetOf, connection, needsKey, isLocal, hostOf, displayName, originPattern,
    buildChat, modelsRequest, parseModels, parseChat, claudeStream, jsonText,
    errorOf, paramRejected, retryWithout, classifyError,
  });
});
