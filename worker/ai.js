/* The AI: any OpenAI-compatible provider or Claude, as the AI
   settings name it (settings.ai; requests and answers come from InoriAI).
   Keys are kept per preset in inori:ai-key:<preset>:v1; the 0.6 DeepSeek key
   counts as the deepseek preset's and is written with it, so an older copy
   still finds it. The key a shared copy carries in embedded-key.json is used
   for DeepSeek's own address only, and only while the viewer saved none.
   Keys leave the worker only in the request to their provider; no reply and
   no log names them. Failures are thrown as { code, status?, retryAfter?,
   reason?, message } with a message that says what to do; test() and
   models() answer them as { ok: false, error }. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const AI = self.InoriAI;
  const { boundedString } = W.util;
  const { t } = InoriI18n;
  const CODES = ['no-key', 'bad-key', 'quota', 'rate', 'model', 'param', 'network', 'permission', 'timeout', 'refusal', 'format', 'server'];
  const QUIRKS = 'inori:ai-quirks:v1';
  const MAX_QUIRKS = 40;
  const keyName = preset => `inori:ai-key:${preset}:v1`;
  const DEEPSEEK_URL = AI.presetOf('deepseek').baseUrl;
  // Claude thinks before it answers, so it gets longer.
  const TIMEOUTS = { openai: 60000, claude: 120000 };
  // The most answer text each purpose may bring; a Claude stream also
  // carries its event framing, bounded separately.
  const MAXIMUM = { extract: 64 * 1024, romanize: 256 * 1024, translate: 512 * 1024 };
  const STREAM_MAXIMUM = 8 * 1024 * 1024;
  const ERROR_MAXIMUM = 64 * 1024;
  const LIST_MAXIMUM = 2 * 1024 * 1024;
  const MAX_MODELS = 500;
  const REQUEST = { credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' };

  InoriI18n.define('worker.ai', {
    id: {
      'no-key': 'Belum ada kunci API untuk {provider}. Simpan kunci di Pengaturan, bagian AI.',
      'bad-key': '{provider} menolak kunci API. Periksa kuncinya, atau simpan kunci baru di Pengaturan, bagian AI.',
      quota: 'Saldo atau kuota {provider} habis. Isi saldo, atau pilih penyedia lain di Pengaturan, bagian AI.',
      rate: '{provider} sedang membatasi permintaan. Coba lagi dalam {seconds} detik.',
      rateLater: '{provider} sedang membatasi permintaan. Tunggu sebentar, lalu coba lagi.',
      model: 'Model "{model}" tidak ada di {provider}. Pilih model dari daftar di Pengaturan, bagian AI.',
      noModel: 'Belum ada model yang dipilih untuk {provider}. Pilih model di Pengaturan, bagian AI.',
      noList: '{provider} tidak memberi daftar model. Ketik nama modelnya sendiri.',
      param: 'Model "{model}" tidak mendukung permintaan ini, jadi {provider} menolaknya. Pilih model lain di Pengaturan, bagian AI.',
      network: 'Tidak bisa terhubung ke {host}. Periksa koneksi internet, lalu coba lagi.',
      local: 'Server di {host} tidak menjawab. Pastikan {provider} sedang berjalan di komputer ini.',
      address: 'Alamat dasar API belum diisi. Isi alamatnya di Pengaturan, bagian AI.',
      permission: '{provider} tidak mengizinkan kunci ini memakai model "{model}". Periksa hak akses kuncinya, atau pilih model lain.',
      host: 'Inori Lyrics belum diizinkan menghubungi {host}. Buka Pengaturan, bagian AI, lalu tekan Simpan untuk memberi izin.',
      timeout: '{provider} tidak menjawab dalam {seconds} detik. Coba lagi, atau pilih model yang lebih cepat.',
      refusal: '{provider} menolak mengerjakan lirik ini. Pilih penyedia lain untuk lagu ini.',
      format: 'Jawaban {provider} tidak bisa dibaca. Coba lagi, atau pilih model lain.',
      server: '{provider} sedang bermasalah. Coba lagi nanti.',
    },
    en: {
      'no-key': 'There is no API key for {provider} yet. Save one in Settings, AI.',
      'bad-key': '{provider} rejected the API key. Check the key, or save a new one in Settings, AI.',
      quota: 'The {provider} balance or quota is used up. Top up your account, or choose another provider in Settings, AI.',
      rate: '{provider} is limiting requests. Try again in {seconds} seconds.',
      rateLater: '{provider} is limiting requests. Wait a moment, then try again.',
      model: '{provider} has no model called "{model}". Choose a model from the list in Settings, AI.',
      noModel: 'No model is chosen for {provider} yet. Choose one in Settings, AI.',
      noList: '{provider} does not offer a model list. Type the model name yourself.',
      param: '{provider} refused this request because "{model}" does not support it. Choose another model in Settings, AI.',
      network: 'Cannot connect to {host}. Check the internet connection, then try again.',
      local: 'The server at {host} does not answer. Make sure {provider} is running on this computer.',
      address: 'The API base address is empty. Fill it in under Settings, AI.',
      permission: '{provider} does not allow this key to use the model "{model}". Check what the key may access, or choose another model.',
      host: 'Inori Lyrics is not allowed to contact {host} yet. Open Settings, AI, and press Save to allow it.',
      timeout: '{provider} did not answer within {seconds} seconds. Try again, or choose a faster model.',
      refusal: '{provider} declined to work on these lyrics. Choose another provider for this song.',
      format: 'The answer from {provider} could not be read. Try again, or choose another model.',
      server: '{provider} is having problems. Try again later.',
    },
  });

  let embeddedKey = '';
  const validKey = value => boundedString(value, 512) && !/[\u0000-\u001F\u007F]/.test(value);

  W.onStart('load', async () => {
    // The share build writes embedded-key.json into each copy; without the
    // file this copy has no embedded key.
    try {
      const embedded = await W.net.fetchJson(chrome.runtime.getURL('embedded-key.json'), {}, 2000, 4096);
      if (validKey(embedded?.deepseek)) embeddedKey = embedded.deepseek.trim();
    } catch { /* no embedded key */ }
  });

  /* ---------------------------------------------------------------- keys */

  function savedKey(preset) {
    // Both DeepSeek keys are written together; an older copy writes only
    // the 0.6 one, so it is read first.
    const names = preset === 'deepseek' ? [W.KEYS.deepseekKey, keyName('deepseek')] : [keyName(preset)];
    for (const name of names) {
      const value = W.store.peek(name);
      if (validKey(value) && value.trim()) return value.trim();
    }
    return '';
  }
  const saveKey = (preset, key) => W.store.save(preset === 'deepseek'
    ? { [keyName('deepseek')]: key, [W.KEYS.deepseekKey]: key } : { [keyName(preset)]: key });

  // The key a connection uses and where it comes from; `tried` is a key the
  // settings page is trying out before saving it.
  function keyOf(c, tried) {
    if (tried !== undefined) return { key: tried, source: tried ? 'own' : 'none' };
    const own = savedKey(c.preset);
    if (own) return { key: own, source: 'own' };
    const embedded = c.preset === 'deepseek' && c.baseUrl === DEEPSEEK_URL ? embeddedKey : '';
    return { key: embedded, source: embedded ? 'embedded' : 'none' };
  }

  /* ---------------------------------------------------------- connections */

  // The connection a config names (the settings' when none is given).
  function connectionOf(config) {
    const source = config && typeof config === 'object' ? config : W.settings.current().ai;
    return AI.connection({ preset: source?.preset, kind: source?.kind, model: source?.model,
      baseUrl: InoriSettings.cleanBaseUrl(source?.baseUrl) });
  }

  // A coded error whose message names the provider and what to do.
  function failure(code, c, { status, retryAfter, reason, seconds, cause } = {}) {
    const name = reason || (code === 'rate' && !retryAfter ? 'rateLater' : code);
    const message = t('worker.ai.' + name, { provider: AI.displayName(c), model: c.model,
      host: AI.hostOf(c.baseUrl) || c.baseUrl, seconds: retryAfter || seconds || 0 });
    return Object.assign(new Error(message), { code, ...(status ? { status } : {}), ...(retryAfter ? { retryAfter } : {}),
      ...(reason ? { reason } : {}), ...(cause ? { cause } : {}) });
  }

  // What stops a connection before any request: null when nothing does.
  function blockerOf(c, key) {
    if (!c.baseUrl) return failure('network', c, { reason: 'address' });
    if (!c.model) return failure('model', c, { reason: 'noModel' });
    if (AI.needsKey(c) && !key) return failure('no-key', c);
    return null;
  }

  // The manifest grants the built-in hosts; any other needs the permission
  // the settings page requests when the provider is saved.
  async function permitted(c) {
    const pattern = AI.originPattern(c.baseUrl);
    if (!pattern) return false;
    if ((chrome.runtime.getManifest().host_permissions || []).includes(pattern)) return true;
    try { return await chrome.permissions.contains({ origins: [pattern] }); } catch { return false; }
  }

  /* ------------------------------------------------------------- quirks */

  // Optional parameters a server refused, per base URL and model, so later
  // requests leave them out from the start.
  const quirkId = c => c.baseUrl + '|' + c.model;
  function quirksOf(c) {
    const saved = W.store.peek(QUIRKS);
    const list = saved && typeof saved === 'object' ? saved[quirkId(c)] : null;
    return Array.isArray(list) ? list.filter(name => typeof name === 'string') : [];
  }
  function remember(c, quirks) {
    const saved = W.store.peek(QUIRKS);
    const next = saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
    delete next[quirkId(c)];
    next[quirkId(c)] = [...new Set(quirks)];
    const ids = Object.keys(next);
    for (const id of ids.slice(0, Math.max(0, ids.length - MAX_QUIRKS))) delete next[id];
    return W.store.save({ [QUIRKS]: next });
  }

  /* ------------------------------------------------------------ transport */

  const aiFetch = W.net.trackedFetch('ai');
  const tooLarge = () => new Error('RESPONSE_TOO_LARGE');

  // A body as text, at most `maximum` bytes. With `onText` each decoded
  // chunk goes there as it arrives instead.
  async function readBody(response, maximum, onText) {
    if (!response.body?.getReader) {
      const value = await response.text();
      if (value.length > maximum) throw tooLarge();
      if (onText) onText(value);
      return onText ? '' : value;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let whole = '';
    const take = chunk => { if (onText) onText(chunk); else whole += chunk; };
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maximum) throw tooLarge();
        take(decoder.decode(value, { stream: true }));
      }
      take(decoder.decode());
    } catch (error) {
      await reader.cancel().catch(() => {});
      throw error;
    } finally { reader.releaseLock(); }
    return whole;
  }

  // Runs `step(signal)` within `timeoutMs`; every failure leaves as a coded error.
  async function guarded(c, timeoutMs, signal, step) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, timeoutMs);
    if (signal?.aborted) abort();
    else signal?.addEventListener?.('abort', abort, { once: true });
    try {
      return await step(controller.signal);
    } catch (error) {
      if (CODES.includes(error?.code)) throw error;
      if (controller.signal.aborted) throw failure('timeout', c, { seconds: Math.round(timeoutMs / 1000), cause: error });
      if (error?.name === 'SyntaxError' || error?.message === 'RESPONSE_TOO_LARGE') throw failure('format', c, { cause: error });
      throw failure('network', c, { reason: AI.isLocal(c.baseUrl) ? 'local' : undefined, cause: error });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', abort);
    }
  }

  // The refusal of a failed response: its body and its code.
  async function rejection(response) {
    const body = await readBody(response, ERROR_MAXIMUM).catch(() => '');
    return { body, ...AI.classifyError(response.status, body, response.headers?.get?.('retry-after')) };
  }

  async function answer(c, response, purpose) {
    const maximum = MAXIMUM[purpose];
    if (c.kind === 'claude' && /event-stream/i.test(response.headers?.get?.('content-type') || '')) {
      const stream = AI.claudeStream(c.model);
      await readBody(response, STREAM_MAXIMUM, chunk => {
        stream.push(chunk);
        if (stream.size > maximum) throw tooLarge();
      });
      return stream.end();
    }
    const body = await readBody(response, maximum);
    return AI.parseChat(c, c.kind === 'claude' && !body.trimStart().startsWith('{') ? body : JSON.parse(body));
  }

  // One chat exchange. A 400 that blames an optional parameter is tried
  // again without it, and the server's refusal is remembered. Each retry
  // sends one optional parameter fewer, so the loop ends.
  async function send(c, key, request, { signal, timeoutMs } = {}) {
    const blocked = blockerOf(c, key) || (!(await permitted(c)) && failure('permission', c, { reason: 'host' }));
    if (blocked) throw blocked;
    return guarded(c, timeoutMs ?? TIMEOUTS[c.kind], signal, async aborted => {
      let quirks = quirksOf(c);
      for (;;) {
        const built = AI.buildChat({ ...c, key }, request, quirks);
        const response = await aiFetch(built.url, { ...built.init, ...REQUEST, signal: aborted });
        if (response.ok) {
          const result = await answer(c, response, request.purpose);
          if (!result.ok) throw failure(result.code, c);
          return { text: request.json ? AI.jsonText(result.text) : result.text, provider: c.preset, model: result.model || c.model };
        }
        const refused = await rejection(response);
        const dropped = AI.retryWithout(response.status, refused.body, built.params);
        if (!dropped) throw failure(refused.code, c, refused);
        quirks = [...quirks, dropped];
        await remember(c, quirks);
      }
    });
  }

  // One GET of JSON, such as a page of the model list.
  const getJson = (c, { url, init }) => guarded(c, 15000, null, async aborted => {
    const response = await aiFetch(url, { ...init, ...REQUEST, signal: aborted });
    if (!response.ok) {
      const refused = await rejection(response);
      throw failure(refused.code, c, refused);
    }
    return JSON.parse(await readBody(response, LIST_MAXIMUM));
  });

  /* -------------------------------------------------------------- the API */

  // `json` is true for a JSON reply, or a JSON schema Claude can enforce.
  async function chat({ purpose, system, user, json = false, signal, timeoutMs } = {}) {
    if (!AI.PURPOSES.includes(purpose)) throw new TypeError('ai.chat: unknown purpose ' + purpose);
    const c = connectionOf();
    return send(c, keyOf(c).key, { purpose, system, user, json }, { signal, timeoutMs });
  }

  function status(config) {
    const c = connectionOf(config);
    const { key, source } = keyOf(c);
    return { configured: !blockerOf(c, key), kind: c.kind, preset: c.preset, model: c.model, keySource: source };
  }
  // Whether lyrics may use the AI: it is set up and the AI switch is on.
  const enabled = (settings = W.settings.current()) => status(settings.ai).configured && settings.llm !== false;
  // Why the AI cannot be asked right now, as a coded error; null when it can.
  function blocker(config) {
    const c = connectionOf(config);
    return blockerOf(c, keyOf(c).key);
  }

  // { code, status?, retryAfter?, reason?, message } for a page or the panel.
  function describe(error) {
    const code = CODES.includes(error?.code) ? error.code : 'network';
    return { code, ...(error?.status ? { status: error.status } : {}), ...(error?.retryAfter ? { retryAfter: error.retryAfter } : {}),
      ...(error?.reason ? { reason: error.reason } : {}), message: String(error?.message || code) };
  }

  // One short reply: whether the key, the address and the model answer.
  async function test(config, tried) {
    const c = connectionOf(config);
    const started = Date.now();
    try {
      const reply = await send(c, keyOf(c, tried).key, { purpose: 'extract', system: 'Reply with the single word OK.', user: 'ping' });
      return { ok: true, model: reply.model, ms: Date.now() - started };
    } catch (error) { return { ok: false, error: describe(error) }; }
  }

  async function models(config, tried) {
    const c = connectionOf(config);
    const { key } = keyOf(c, tried);
    try {
      if (!c.baseUrl) throw failure('network', c, { reason: 'address' });
      if (AI.needsKey(c) && !key) throw failure('no-key', c);
      if (!(await permitted(c))) throw failure('permission', c, { reason: 'host' });
      const found = new Map();
      let after = '';
      // Claude pages; five pages of a thousand is far more than it lists.
      for (let page = 0; page < 5 && found.size < MAX_MODELS; page++) {
        const { models: list, next } = AI.parseModels(c, await getJson(c, AI.modelsRequest({ ...c, key }, after)));
        for (const item of list) if (!found.has(item.id)) found.set(item.id, item);
        if (!next) break;
        after = next;
      }
      return { ok: true, models: [...found.values()].slice(0, MAX_MODELS) };
    } catch (error) {
      // A server without /models answers 404, which for a chat means the model.
      const described = describe(error);
      return { ok: false, error: described.code === 'model' ? { ...described, reason: 'noList', message: failure('model', c, { reason: 'noList' }).message } : described };
    }
  }

  /* ------------------------------------------------------------- messages */

  const pageKey = message => message.key === undefined ? undefined : validKey(message.key) ? message.key.trim() : '';
  const pageConfig = message => message.config && typeof message.config === 'object' ? message.config : undefined;

  function deepseekStatus() {
    const { key, source } = keyOf(AI.connection({ preset: 'deepseek' }));
    return { ok: true, configured: !!key, source: source === 'own' ? 'saved' : source };
  }

  W.router.on('INORI_GET_DEEPSEEK_STATUS', deepseekStatus, { from: 'any' });
  W.router.on('INORI_SET_DEEPSEEK_KEY', async message => {
    const key = typeof message.key === 'string' ? message.key.trim() : '';
    if (!validKey(key)) throw new Error('INVALID_DEEPSEEK_KEY');
    const saved = await saveKey('deepseek', key);
    return saved.ok ? deepseekStatus() : saved;
  }, { from: 'page' });

  W.router.on('INORI_GET_AI_STATUS', message => ({ ok: true, ...status(pageConfig(message)) }), { from: 'page' });
  // { preset, key, config? }: an empty key removes the saved one. The reply
  // is the status of that preset and never holds the key.
  W.router.on('INORI_AI_SET_KEY', async message => {
    const preset = AI.presetOf(message.preset)?.id;
    const key = typeof message.key === 'string' ? message.key.trim() : null;
    if (!preset || key === null || !validKey(key)) return W.util.failure('invalid', t('worker.invalid'));
    const saved = await saveKey(preset, key);
    return saved.ok ? { ok: true, ...status({ ...pageConfig(message), preset }) } : saved;
  }, { from: 'page' });
  W.router.on('INORI_AI_TEST', message => test(pageConfig(message), pageKey(message)), { from: 'page' });
  W.router.on('INORI_AI_MODELS', message => models(pageConfig(message), pageKey(message)), { from: 'page' });

  W.ai = { chat, status, test, models, enabled, blocker, describe,
    // A coded error for the connection in use, such as 'format' for a reply the caller could not use.
    failure: (code, config) => failure(code, connectionOf(config)) };
})();
