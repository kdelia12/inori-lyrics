/* Romanization and translation of the lyrics a lookup found, streamed to
   the tab line by line as they arrive, in the language the viewer chose
   (settings.targetLang). Readings come from the AI, or from Google's Latin
   transliteration when the AI is off or fails. Translations come from the
   provider the viewer chose and never silently from another one: a
   language DeepL does not offer goes to the AI (or to Google when no AI is
   set up), and the status says so. Every voice is cached per language with
   the provider and model that made it, and each update names them per line
   in `voices`. The DeepL bridge token stays in this worker. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const AI = self.InoriAI;
  const { cloneLines, boundedString } = W.util;
  const { t } = InoriI18n;
  const GOOGLE = 'https://translate.googleapis.com/translate_a/single';
  const BRIDGE = 'http://127.0.0.1:38471';
  const SYSTEM_ROMANIZE = 'You romanize song lyric lines into Latin script: Japanese → romaji (Hepburn), Chinese → pinyin, Korean → revised romanization, Cyrillic → Latin transliteration. Lines already in Latin script stay exactly as they are. Keep numbers, punctuation and line-internal capitalization. Reply with ONLY a JSON object: {"lines": [string, ...]} containing exactly one entry per input line, in the same order. No commentary.';
  // The reply both prompts ask for; Claude enforces it as a JSON schema.
  const LINES_SCHEMA = Object.freeze({ type: 'object', properties: { lines: { type: 'array', items: { type: 'string' } } },
    required: ['lines'], additionalProperties: false });
  // Each window carries this much of the song as context.
  const TRANSLATE_CONTEXT_CHARS = 6000;
  // These AI failures hold for the rest of the song, so its other windows are not sent.
  const LASTING = ['no-key', 'bad-key', 'quota', 'rate', 'model', 'param', 'permission'];
  const READING = { kind: 'romanization', lang: InoriLibrary.ROMANIZATION_LANG, scope: '' };
  let bridgeToken = '';
  let latin;
  let deepl;
  let googleActive = 0;
  const googleQueue = [];

  InoriI18n.define('worker.enrich', {
    id: {
      preparing: 'Menyiapkan cara baca dan terjemahan…',
      unsynced: 'Lirik ini tidak punya waktu sinkron.',
      romanization: 'Sebagian cara baca belum bisa dimuat.',
      translation: 'Terjemahan belum bisa dimuat. {reason}',
      google: 'Google Translate tidak menjawab untuk sebagian baris. Coba lagi nanti, atau pilih layanan lain di Pengaturan.',
      googleName: 'Google Translate',
      deeplUnsupported: 'DeepL belum mendukung bahasa {language}, jadi terjemahan memakai {provider}.',
      deepl: {
        unpaired: 'DeepL belum dipasangkan. Pilih Google Translate di pengaturan, atau jalankan penyiapan lokal.',
        offline: 'Layanan DeepL Inori di komputer ini tidak merespons. Jalankan penyiapan lokal, lalu coba lagi.',
        auth: 'DeepL menolak akses. Periksa penyiapan lokal.',
        quota: 'Kuota DeepL habis. Pilih Google Translate atau AI di Pengaturan sampai kuotanya pulih.',
        rate: 'DeepL sedang membatasi permintaan. Coba lagi nanti.',
        failed: 'DeepL tidak bisa menyelesaikan permintaan ini. Coba lagi nanti, atau pilih layanan lain di Pengaturan.',
      },
    },
    en: {
      preparing: 'Getting the reading and translation ready…',
      unsynced: 'These lyrics have no timing.',
      romanization: 'Some readings couldn’t be loaded.',
      translation: 'The translation couldn’t be loaded. {reason}',
      google: 'Google Translate didn’t answer for some lines. Try again later, or choose another service in Settings.',
      googleName: 'Google Translate',
      deeplUnsupported: 'DeepL doesn’t support {language} yet, so translations come from {provider}.',
      deepl: {
        unpaired: 'DeepL isn’t paired. Choose Google Translate in Settings, or run the local setup.',
        offline: 'The Inori DeepL service on this computer isn’t responding. Run the local setup, then try again.',
        auth: 'DeepL refused access. Check the local setup.',
        quota: 'The DeepL quota is used up. Choose Google Translate or AI in Settings until it renews.',
        rate: 'DeepL is limiting requests. Try again later.',
        failed: 'DeepL could not finish this request. Try again later, or choose another service in Settings.',
      },
    },
  });

  W.net.source('google', { hosts: ['translate.googleapis.com'] });
  W.net.source('deepl', { hosts: [new URL(BRIDGE).host] });

  // The vendor providers keep their own caches as JSON text.
  const providerStorage = {
    getItem(key) { const value = W.store.peek(key); return typeof value === 'string' ? value : null; },
    setItem(key, value) {
      if (![W.KEYS.latinCache, W.KEYS.deeplCache].includes(key) || !boundedString(value, 1024 * 1024)) return;
      void W.store.save({ [key]: value });
    },
  };

  W.onStart('load', async () => {
    try {
      const pairing = await W.net.fetchJson(chrome.runtime.getURL('private-bridge.json'), {}, 2500, 4096);
      if (pairing?.extensionId === chrome.runtime.id && boundedString(pairing.token, 512)
        && pairing.token.length >= 40 && !/[\r\n]/.test(pairing.token)) bridgeToken = pairing.token;
    } catch { /* An unpaired copy still supports original lyrics and Google. */ }
    latin = self.InoriGoogleLatin.createProvider({ fetch: W.net.trackedFetch('google'), storage: providerStorage });
    deepl = self.InoriDeepL.createProvider({ fetch: W.net.trackedFetch('deepl'), storage: providerStorage,
      getManager: () => ({ getAddonSetting: (id, key) => id === 'inori-deepl' && key === 'bridge-token' ? bridgeToken : '' }) });
  });

  /* --------------------------------------------------------------- wording */

  function languageName(code) {
    try { return new Intl.DisplayNames([InoriI18n.lang()], { type: 'language' }).of(code) || AI.LANGUAGES[code].name; }
    catch { return AI.LANGUAGES[code].name; }
  }
  const providerName = provider => provider === 'ai' ? AI.displayName(W.settings.current().ai) : t('worker.enrich.googleName');
  const translationFailure = reason => t('worker.enrich.translation', { reason });

  function deeplReason(error) {
    const code = String(error?.code || '');
    const name = code === 'BRIDGE_NOT_CONFIGURED' ? 'unpaired' : code === 'BRIDGE_NETWORK' || code === 'BRIDGE_TIMEOUT' ? 'offline'
      : /AUTH/.test(code) ? 'auth' : code === 'DEEPL_QUOTA' ? 'quota' : code === 'DEEPL_RATE_LIMIT' ? 'rate' : 'failed';
    return t('worker.enrich.deepl.' + name);
  }

  // The model sees the whole song, not only the lines it translates: who
  // sings to whom, the story and the recurring images decide what a line
  // means. Context goes in the user message; these are the standing rules.
  function translateSystem(target) {
    const { name } = AI.LANGUAGES[target];
    return [
      `You translate song lyrics into natural ${name} for a listener reading along while the song plays.`,
      'The user message is a JSON object with "title", "artist", "lyrics" (the whole song, for context) and "translate" (the lines you must translate).',
      'Read the whole song first. Translate every line in "translate" by its meaning in this song: keep the story, the speaker and the person addressed consistent across lines, keep recurring images and the chorus translated the same way each time, and render idioms, slang and wordplay by what they mean rather than word for word.',
      target === 'id'
        ? 'Use everyday Indonesian that fits the mood of the song. Address the listener with "aku" and "kamu" unless the song clearly calls for another register; keep the same choice throughout.'
        : `Use everyday ${name} that fits the mood of the song, and address the listener the same way throughout.`,
      'Keep each translation about as short as its line, so it can be read while the line is sung. Do not merge, split, add or drop lines, and do not explain.',
      `Keep names, places and brand names as they are. A line that is already ${name} stays unchanged. A line made only of sounds or vocables (la la, oh, yeah, na na) stays as it is.`,
      'Reply with ONLY a JSON object {"lines": [string, ...]} containing exactly one translation for each entry of "translate", in the same order.',
    ].join(' ');
  }

  /* -------------------------------------------------------------- the model */

  // Romanization and translation per line, deduplicated across replays so a
  // repeated song does not re-bill the API. Uncached lines go in one batch;
  // blank gaps and bare section tags are never sent, and a chorus repeated
  // inside the batch is sent once. Each entry is { value, provider, model },
  // or null for a line with nothing to convert. `force` asks again.
  async function modelLines(purpose, voice, system, window, context, force) {
    const entries = await Promise.all(window.map(async line => {
      if (!Core.translatable(line.text)) return null;
      return (force ? null : await W.cache.getVoice({ ...voice, text: line.text })) ?? undefined;
    }));
    const missing = [...new Set(window.filter((line, index) => entries[index] === undefined).map(line => line.text))];
    if (missing.length) {
      const reply = await W.ai.chat({ purpose, system, json: LINES_SCHEMA,
        user: JSON.stringify(context ? { ...context, translate: missing } : { lines: missing }) });
      // A reply with a different number of lines would shift every later
      // line, so it is rejected whole instead of being trimmed to fit.
      const parsed = Core.parseModelLines(reply.text, missing.length);
      if (!parsed) throw W.ai.failure('format');
      missing.forEach((text, position) => {
        void W.cache.putVoice({ ...voice, text, value: parsed[position], provider: reply.provider, model: reply.model });
      });
      window.forEach((line, index) => {
        if (entries[index] === undefined) entries[index] = { value: parsed[missing.indexOf(line.text)], provider: reply.provider, model: reply.model };
      });
    }
    return entries;
  }

  /* ----------------------------------------------------------------- Google */

  function googleLimited(operation) {
    return new Promise((resolve, reject) => {
      googleQueue.push({ operation, resolve, reject });
      pumpGoogle();
    });
  }
  function pumpGoogle() {
    while (googleActive < 2 && googleQueue.length) {
      const job = googleQueue.shift(); googleActive++;
      Promise.resolve().then(job.operation).then(job.resolve, job.reject).finally(() => { googleActive--; pumpGoogle(); });
    }
  }

  async function googleTranslate(text, target, force) {
    if (!Core.translatable(text)) return text;
    const voice = { kind: 'translation', lang: target, scope: '', text };
    return W.inFlight(`google:${target}:${force ? 'again:' : ''}${text}`, async () => {
      // Google and DeepL share the slot of a text; only Google's own is reused.
      const cached = force ? null : await W.cache.getVoice(voice);
      if (cached?.provider === 'google') return cached.value;
      return googleLimited(async () => {
        const body = new URLSearchParams({ client: 'gtx', sl: 'auto', tl: AI.LANGUAGES[target].google, dt: 't', q: text });
        const payload = await W.net.fetchJson(GOOGLE, { method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' }, body: body.toString() }, 12000, 128 * 1024);
        const translated = Array.isArray(payload?.[0])
          ? payload[0].map(segment => typeof segment?.[0] === 'string' ? segment[0] : '').join('').trim() : '';
        if (!translated || translated.length > Core.MAX_TEXT * 4 || /[\r\n]/.test(translated)) throw new Error('INVALID_TRANSLATION');
        void W.cache.putVoice({ ...voice, value: translated, provider: 'google', model: '' });
        return translated;
      });
    });
  }

  /* ------------------------------------------------------------------ DeepL */

  const deeplFailure = code => Object.assign(new Error(code), { code });

  // DeepL through the local bridge for a language other than Indonesian,
  // which the vendor provider serves with its own cache.
  async function bridgeTranslate(texts, targetLang) {
    if (!bridgeToken) throw deeplFailure('BRIDGE_NOT_CONFIGURED');
    let payload;
    try {
      payload = await W.net.fetchJson(BRIDGE + '/v2/translate', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Inori-Token': bridgeToken },
        body: JSON.stringify({ text: texts, target_lang: targetLang, split_sentences: '0', preserve_formatting: true }) }, 20000, 1024 * 1024);
    } catch (error) {
      throw deeplFailure(error?.name === 'AbortError' ? 'BRIDGE_TIMEOUT'
        : { 401: 'BRIDGE_AUTH', 403: 'DEEPL_AUTH', 429: 'DEEPL_RATE_LIMIT', 456: 'DEEPL_QUOTA' }[error?.status]
          || (error?.status ? 'BRIDGE_HTTP' : error?.name === 'SyntaxError' || error?.message === 'RESPONSE_TOO_LARGE' ? 'BRIDGE_RESPONSE' : 'BRIDGE_NETWORK'));
    }
    const list = payload?.translations;
    if (!Array.isArray(list) || list.length !== texts.length
      || !list.every(item => typeof item?.text === 'string' && item.text.trim() && !/[\r\n]/.test(item.text))) throw deeplFailure('INVALID_TRANSLATION');
    return list.map(item => item.text.trim());
  }

  // One window of line parts in `target`: cached parts from the library,
  // the rest in one bridge request.
  async function deeplParts(window, target, force) {
    const voice = text => ({ kind: 'translation', lang: target, scope: '', text });
    const values = await Promise.all(window.map(async part => {
      if (!Core.translatable(part.text)) return part.text;
      const cached = force ? null : await W.cache.getVoice(voice(part.text));
      return cached?.provider === 'deepl' ? cached.value : null;
    }));
    const missing = [...new Set(window.filter((part, index) => values[index] === null).map(part => part.text))];
    if (missing.length) {
      const translated = await bridgeTranslate(missing, AI.LANGUAGES[target].deepl);
      missing.forEach((text, position) => { void W.cache.putVoice({ ...voice(text), value: translated[position], provider: 'deepl', model: '' }); });
      window.forEach((part, index) => { if (values[index] === null) values[index] = translated[missing.indexOf(part.text)]; });
    }
    return values;
  }

  // A line may contain parallel vocals. Windows bound the actual text parts
  // and UTF-8 bytes, so one window cannot spawn more DeepL requests after a
  // video is cancelled.
  function deeplWindows(lines, targetLang) {
    const work = lines.flatMap((line, rowIndex) => line.text.split(' / ').map((text, partIndex) => ({ rowIndex, partIndex, text })));
    const bytes = values => new TextEncoder().encode(JSON.stringify({ text: values.map(item => item.text),
      target_lang: targetLang, split_sentences: '0', preserve_formatting: true })).length;
    const windows = [];
    let window = [];
    for (const part of work) {
      if (window.length && (window.length === 50 || bytes([...window, part]) > 60 * 1024)) {
        windows.push(window); window = [];
      }
      window.push(part);
    }
    if (window.length) windows.push(window);
    return windows;
  }

  /* -------------------------------------------------------------------- run */

  function stream(job, lines, voices, status, translationProvider, done = false) {
    if (!W.jobs.isCurrent(job)) return Promise.resolve();
    return chrome.tabs.sendMessage(job.tabId, { type: 'INORI_UPDATE', requestId: job.requestId,
      videoId: job.videoId, lines: cloneLines(lines), voices: voices.map(entry => entry && { ...entry }),
      status, translationProvider, done }, { frameId: 0 }).catch(() => {});
  }

  // Resolves with { lines, voices, status }, or null when the job was
  // superseded. `voices` names, per line, the { provider, model } of its
  // romanization and translation. The page keeps an INORI_ENRICH request
  // open for the whole run, which keeps this worker alive and tells the
  // page when a run was lost.
  async function run(job, original, preference, force = false) {
    if (!W.jobs.isCurrent(job) || !original.length) return null;
    const current = () => W.jobs.isCurrent(job);
    const lines = cloneLines(original);
    const voices = lines.map(() => null);
    const tag = (row, kind, provider, model) => { voices[row] = { ...voices[row], [kind]: { provider, model: model || '' } }; };
    const failures = [];
    const notes = [];
    const target = Object.hasOwn(AI.LANGUAGES, preference.targetLang) ? preference.targetLang : 'id';
    let translationProvider = preference.translation ? preference.provider : 'off';
    if (translationProvider === 'deepl' && !AI.LANGUAGES[target].deepl) {
      translationProvider = W.ai.status().configured ? 'ai' : 'google';
      notes.push(t('worker.enrich.deeplUnsupported', { language: languageName(target), provider: providerName(translationProvider) }));
    }
    let status = t('worker.enrich.preparing');
    let streamTimer;
    const notify = () => {
      if (!current() || streamTimer) return;
      streamTimer = setTimeout(() => { streamTimer = null; void stream(job, lines, voices, status, translationProvider); }, 80);
    };
    const tasks = [];
    const runWindows = async (size, operation) => {
      for (let start = 0; start < lines.length; start += size) {
        if (!current()) return;
        await operation(lines.slice(start, start + size), start);
      }
    };
    if (preference.romanization) {
      tasks.push((async () => {
        let failed = false;
        const sourceLang = Core.languageHint(lines);
        // Only lines with non-Latin script need the model; Latin lyrics would
        // spend quota to get the same text back.
        const targets = lines.map((line, index) => ({ line, index }))
          .filter(item => /[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(item.line.text));
        let useLatin = !W.ai.enabled(preference) || !targets.length;
        for (let start = 0; start < targets.length && !useLatin; start += 12) {
          if (!current()) return;
          const batch = targets.slice(start, start + 12);
          try {
            const entries = await modelLines('romanize', READING, SYSTEM_ROMANIZE, batch.map(item => item.line), null, force);
            batch.forEach((item, position) => {
              const entry = entries[position];
              if (!current() || !entry?.value || entry.value === item.line.text) return;
              lines[item.index].romanization = entry.value;
              tag(item.index, 'romanization', entry.provider, entry.model);
              notify();
            });
          } catch { useLatin = true; }
        }
        if (useLatin) await runWindows(4, async (window, start) => {
          try {
            await latin.translateLyrics({ text: window.map(line => line.text).join('\n'), sourceLang, lang: 'id',
              wantSmartPhonetic: true, pronunciationNotation: 'latin', onLine(index, value) {
                const row = start + index;
                if (!current() || !lines[row] || value === lines[row].text) return;
                lines[row].romanization = value;
                tag(row, 'romanization', 'google', '');
                notify();
              } });
          } catch { failed = true; }
        });
        // Unsupported pronunciation in an early window must not hide valid
        // later lines. Cancellation still stops before the next window starts.
        if (failed) failures.push(t('worker.enrich.romanization'));
      })());
    }
    if (translationProvider === 'deepl') {
      tasks.push((async () => {
        const translated = lines.map(line => line.text.split(' / ').map(() => null));
        const place = (part, value) => {
          if (!current() || !part) return;
          translated[part.rowIndex][part.partIndex] = value;
          if (translated[part.rowIndex].every(item => typeof item === 'string')) {
            lines[part.rowIndex].translation = translated[part.rowIndex].join(' / ');
            tag(part.rowIndex, 'translation', 'deepl', '');
            notify();
          }
        };
        const targetLang = AI.LANGUAGES[target].deepl;
        // The vendor provider keeps Indonesian in its own cache; with the
        // song library open, its answers are kept there too.
        const keep = target === 'id' && (await W.cache.health()).backend === 'library';
        for (const window of deeplWindows(lines, targetLang)) {
          if (!current()) return;
          if (target !== 'id') {
            const values = await deeplParts(window, target, force);
            window.forEach((part, index) => place(part, values[index]));
            continue;
          }
          await deepl.translateLyrics({ text: window.map(part => part.text).join('\n'), lang: 'id', wantSmartPhonetic: false,
            onLine(index, value) {
              const part = window[index];
              if (keep && part && Core.translatable(part.text) && value !== part.text) {
                void W.cache.putVoice({ kind: 'translation', lang: 'id', scope: '', text: part.text, value, provider: 'deepl', model: '' });
              }
              place(part, value);
            } });
        }
      })().catch(error => { failures.push(translationFailure(deeplReason(error))); }));
    } else if (translationProvider === 'ai') {
      tasks.push((async () => {
        const blocked = W.ai.blocker();
        if (blocked) { failures.push(translationFailure(blocked.message)); return; }
        let streak = 0;
        let stopped = false;
        let lastError = null;
        // Translations depend on the song they belong to, so they are kept
        // per recording: the same line in another song is asked again.
        const voice = { kind: 'translation', lang: target, scope: job.track.ref };
        const system = translateSystem(target);
        const context = {
          title: Core.cleanText(job.track?.title, 300),
          artist: Core.cleanText(job.track?.artist, 200),
          lyrics: lines.map(line => line.text).filter(Boolean).join('\n').slice(0, TRANSLATE_CONTEXT_CHARS),
        };
        await runWindows(24, async (window, start) => {
          // One bad reply must not cost the rest of the song; two in a row,
          // or a failure that will not pass by itself, skip the remaining windows.
          if (stopped) return;
          try {
            const entries = await modelLines('translate', voice, system, window, context, force);
            streak = 0;
            window.forEach((line, index) => {
              const entry = entries[index];
              if (!current() || !entry?.value || entry.value === line.text) return;
              lines[start + index].translation = entry.value;
              tag(start + index, 'translation', entry.provider, entry.model);
              notify();
            });
          } catch (error) {
            lastError = error;
            streak++;
            stopped = streak >= 2 || LASTING.includes(error?.code);
          }
        });
        if (lastError) failures.push(translationFailure(W.ai.describe(lastError).message));
      })());
    } else if (translationProvider === 'google') {
      tasks.push((async () => {
        let failed = false;
        await runWindows(2, async (window, start) => {
          const results = await Promise.allSettled(window.map(async (line, index) => {
            const value = await googleTranslate(line.text, target, force);
            if (!current()) return;
            lines[start + index].translation = value;
            if (Core.translatable(line.text)) tag(start + index, 'translation', 'google', '');
            notify();
          }));
          if (results.some(result => result.status === 'rejected')) failed = true;
        });
        if (failed) failures.push(translationFailure(t('worker.enrich.google')));
      })());
    }
    await Promise.allSettled(tasks);
    clearTimeout(streamTimer);
    // The lookup's own status (for example lyrics served from the library
    // while the sources are down) stays in front of what this run adds.
    status = [job.status, ...notes, ...failures].filter(Boolean).join(' ')
      || (lines.some(line => line.time === null) ? t('worker.enrich.unsynced') : '');
    if (!current()) return null;
    await stream(job, lines, voices, status, translationProvider, true);
    return { lines: cloneLines(lines), voices: voices.map(entry => entry && { ...entry }), status };
  }

  // Starts the run of a job once; a job remembers it, so a repeated
  // INORI_ENRICH joins the run in progress. `force` runs it again after the
  // current one, with the settings of now and without the cached voices.
  function start(job, { force = false } = {}) {
    if (force && !job.forcing) {
      job.forcing = true;
      const before = job.enrichment || Promise.resolve();
      job.enrichment = before.then(() => run(job, job.lines, { ...W.settings.current() }, true))
        .catch(() => null).finally(() => { job.forcing = false; });
    } else if (!job.enrichment) job.enrichment = run(job, job.lines, job.preference).catch(() => null);
    return job.enrichment;
  }

  W.router.on('INORI_ENRICH', async (message, sender) => {
    const job = W.jobs.current(sender.tab?.id);
    // A restarted worker has no memory of the request: the page repeats
    // the lookup, which is served from cache.
    if (!job || job.requestId !== message.requestId || !Array.isArray(job.lines)) {
      return { ok: false, retry: true, requestId: message.requestId };
    }
    const result = await start(job, { force: message.force === true });
    if (!result || !W.jobs.isCurrent(job)) return { ok: false, stale: true, requestId: job.requestId };
    return { ok: true, requestId: job.requestId, lines: result.lines, voices: result.voices, status: result.status };
  }, { from: 'content' });

  W.router.on('INORI_GET_STATUS', async () => {
    let ready = false;
    if (bridgeToken) {
      try { ready = (await W.net.fetchJson(BRIDGE + '/health', { headers: { 'X-Inori-Token': bridgeToken } }, 1500, 4096))?.ready === true; }
      catch { /* Health reports only a boolean, never headers or credentials. */ }
    }
    return { ok: true, configured: !!bridgeToken, ready };
  }, { from: 'any' });

  W.enrich = { start };
})();
