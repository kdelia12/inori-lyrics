/* Inori DeepL: Indonesian translation through a credential-isolating local bridge. */
(function (root) {
  'use strict';

  const ID = 'inori-deepl';
  const VERSION = '1.0.0';
  const ORIGIN = 'http://127.0.0.1:38471';
  const CACHE_KEY = 'inori:deepl:cache:v1';
  const MAX_REQUEST_BYTES = 64 * 1024;
  const MESSAGES = {
    UNSUPPORTED_PRONUNCIATION: 'DeepL hanya menerjemahkan; pilih Google Latin untuk romanisasi.',
    UNSUPPORTED_TARGET: 'Provider DeepL ini dikonfigurasi untuk bahasa Indonesia.',
    LINE_TOO_LONG: 'Satu bagian lirik melebihi batas permintaan DeepL.',
    BRIDGE_NOT_CONFIGURED: 'Penghubung DeepL lokal belum dikonfigurasi.',
    BRIDGE_AUTH: 'Otorisasi penghubung DeepL lokal tidak cocok.',
    DEEPL_AUTH: 'Otorisasi DeepL atau penghubung lokal perlu diperiksa.',
    DEEPL_RATE_LIMIT: 'DeepL membatasi permintaan. Coba lagi nanti.',
    DEEPL_QUOTA: 'Kuota DeepL telah mencapai batas.',
    BRIDGE_HTTP: 'Penghubung DeepL tidak dapat menyelesaikan permintaan.',
    BRIDGE_NETWORK: 'Penghubung DeepL lokal tidak dapat dijangkau.',
    BRIDGE_TIMEOUT: 'Permintaan DeepL melewati batas waktu; tidak diulang otomatis.',
    BRIDGE_RESPONSE: 'Respons penghubung DeepL tidak valid.',
    INVALID_TRANSLATION: 'DeepL tidak mengembalikan terjemahan dengan urutan baris yang valid.'
  };
  function failure(code) {
    const error = new Error(`[Inori DeepL] ${MESSAGES[code]}`);
    error.code = code;
    error.retryable = false;
    return error;
  }
  function localStorageOf(host = root) {
    try { return host.localStorage || null; } catch { return null; }
  }
  const validTranslation = value => typeof value === 'string' && value.trim().length > 0 && !/[\r\n]/.test(value);
  const preservePart = value => !/\p{Letter}/u.test(value)
    || /^\s*(?:\[[^\]\r\n]+\]|\((?:verse|chorus|bridge|intro|outro|pre-chorus|instrumental|solo|hook|refrain|interlude)(?:\s+\d+)?\))\s*$/iu.test(value);
  const bodyFor = texts => ({ text: texts, target_lang: 'ID', split_sentences: '0', preserve_formatting: true });
  const byteLength = value => new TextEncoder().encode(JSON.stringify(value)).length;

  function createProvider({
    fetch: fetchImpl = root.fetch.bind(root),
    getManager = () => root.AIAddonManager,
    getReact = () => root.Spicetify?.React,
    storage = localStorageOf(),
    requestTimeoutMs = 20000,
    cacheLimit = 500,
    cacheMaxBytes = 512 * 1024,
    cacheTtlMs = 365 * 24 * 60 * 60 * 1000,
    now = Date.now
  } = {}) {
    const cache = new Map();
    const inFlight = new Map();
    let requestTail = Promise.resolve();
    let storageWriteBlocked = false;
    const fresh = entry => entry && Number.isFinite(entry.storedAt)
      && entry.storedAt <= now() && now() - entry.storedAt < cacheTtlMs;

    try {
      const raw = storage?.getItem?.(CACHE_KEY);
      if (typeof raw === 'string' && raw.length * 2 <= cacheMaxBytes) {
        const saved = JSON.parse(raw);
        if (saved?.version === 1 && Array.isArray(saved.entries)) {
          for (const row of saved.entries.slice(-Math.max(1, cacheLimit))) {
            if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string') continue;
            let key;
            try { key = JSON.parse(row[0]); } catch { continue; }
            if (!Array.isArray(key) || key.length !== 2 || key[0] !== 'ID' || typeof key[1] !== 'string' || !key[1].trim()) continue;
            if (fresh(row[1]) && validTranslation(row[1].value)) cache.set(row[0], { value: row[1].value, storedAt: row[1].storedAt });
          }
        }
      }
    } catch { /* A blocked or corrupt local cache is a miss, not a failed translation. */ }

    function persist() {
      if (storageWriteBlocked || typeof storage?.setItem !== 'function') return;
      const prefix = '{"version":1,"entries":[';
      const suffix = ']}';
      const rows = [];
      let size = (prefix.length + suffix.length) * 2;
      for (const entry of Array.from(cache).reverse()) {
        if (!fresh(entry[1])) continue;
        const encoded = JSON.stringify(entry);
        const bytes = encoded.length * 2 + (rows.length ? 2 : 0);
        if (size + bytes > cacheMaxBytes) continue;
        rows.push(encoded);
        size += bytes;
        if (rows.length >= Math.max(1, cacheLimit)) break;
      }
      try {
        if (size <= cacheMaxBytes) storage.setItem(CACHE_KEY, prefix + rows.reverse().join(',') + suffix);
      } catch { storageWriteBlocked = true; }
    }

    function readCache(key) {
      const entry = cache.get(key);
      if (!entry) return null;
      cache.delete(key);
      if (!fresh(entry)) return null;
      cache.set(key, entry);
      return entry.value;
    }

    function enqueue(operation) {
      const pending = requestTail.then(operation);
      requestTail = pending.catch(() => {});
      return pending;
    }

    function bridgeToken() {
      let token;
      try { token = getManager()?.getAddonSetting?.(ID, 'bridge-token', ''); } catch { /* Safe message below. */ }
      if (typeof token !== 'string' || !token.trim() || token.length > 512 || /[\r\n]/.test(token)) throw failure('BRIDGE_NOT_CONFIGURED');
      return token;
    }

    async function request(route, body) {
      const token = bridgeToken();
      const controller = new AbortController();
      let timer;
      const deadline = new Promise((resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(failure('BRIDGE_TIMEOUT'));
        }, requestTimeoutMs);
      });
      const transport = (async () => {
        let response;
        try {
          response = await fetchImpl(ORIGIN + route, {
            method: body ? 'POST' : 'GET',
            credentials: 'omit',
            redirect: 'error',
            referrerPolicy: 'no-referrer',
            headers: { 'Content-Type': 'application/json', 'X-Inori-Token': token },
            ...(body ? { body: JSON.stringify(body) } : {}),
            signal: controller.signal
          });
        } catch {
          throw failure(controller.signal.aborted ? 'BRIDGE_TIMEOUT' : 'BRIDGE_NETWORK');
        }
        if (!response?.ok) {
          const code = { 401: 'BRIDGE_AUTH', 403: 'DEEPL_AUTH', 429: 'DEEPL_RATE_LIMIT', 456: 'DEEPL_QUOTA' }[response?.status];
          throw failure(code || 'BRIDGE_HTTP');
        }
        try { return await response.json(); } catch { throw failure('BRIDGE_RESPONSE'); }
      })();
      try { return await Promise.race([transport, deadline]); }
      finally { clearTimeout(timer); }
    }

    function chunksFor(jobs) {
      const chunks = [];
      let chunk = [];
      for (const job of jobs) {
        if (chunk.length && (chunk.length === 50 || byteLength(bodyFor([...chunk.map(item => item.text), job.text])) > MAX_REQUEST_BYTES)) {
          chunks.push(chunk);
          chunk = [];
        }
        chunk.push(job);
      }
      if (chunk.length) chunks.push(chunk);
      return chunks;
    }

    async function runJobs(jobs) {
      try {
        for (const chunk of chunksFor(jobs)) {
          await enqueue(async () => {
            const payload = await request('/v2/translate', bodyFor(chunk.map(job => job.text)));
            if (!Array.isArray(payload?.translations) || payload.translations.length !== chunk.length
              || !payload.translations.every(item => validTranslation(item?.text))) throw failure('INVALID_TRANSLATION');
            chunk.forEach((job, index) => {
              const value = payload.translations[index].text.trim();
              cache.set(job.key, { value, storedAt: now() });
              while (cache.size > Math.max(1, cacheLimit)) cache.delete(cache.keys().next().value);
              inFlight.delete(job.key);
              job.resolve(value);
            });
            // Save each paid successful chunk, even if a later chunk fails.
            persist();
          });
        }
      } catch (error) {
        for (const job of jobs) {
          if (inFlight.get(job.key) === job.promise) inFlight.delete(job.key);
          job.reject(error);
        }
      }
    }

    const addon = {
      id: ID,
      name: 'Inori · DeepL',
      author: 'Local Inori customization',
      version: VERSION,
      description: 'Terjemahan lirik bahasa Indonesia melalui DeepL resmi; kunci API disimpan oleh penghubung lokal.',
      supports: { translate: true, pronunciation: false, metadata: false, research: false, tmi: false,
        lyricsStudy: false, characterPronunciation: false, culturalAnnotations: false },
      async translateLyrics({ text, lang, wantSmartPhonetic, onLine } = {}) {
        if (wantSmartPhonetic) throw failure('UNSUPPORTED_PRONUNCIATION');
        const target = String(lang || 'id').trim().replace(/_/g, '-').toLowerCase();
        if (target !== 'id' && !target.startsWith('id-')) throw failure('UNSUPPORTED_TARGET');
        const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
        const parts = lines.map(line => line.split(' / ').map(part => {
          if (preservePart(part)) return { original: part };
          const text = part.trim();
          // Validate everything before registering promises or starting any billed work.
          if (byteLength(bodyFor([text])) > MAX_REQUEST_BYTES) throw failure('LINE_TOO_LONG');
          return { text, before: part.match(/^\s*/u)[0], after: part.match(/\s*$/u)[0] };
        }));
        const jobs = [];
        const pendingLines = parts.map((lineParts, index) => Promise.all(lineParts.map(part => {
          if ('original' in part) return part.original;
          const key = JSON.stringify(['ID', part.text]);
          const hit = readCache(key);
          let pending = hit === null ? inFlight.get(key) : Promise.resolve(hit);
          if (!pending) {
            const job = { key, text: part.text };
            job.promise = new Promise((resolve, reject) => { job.resolve = resolve; job.reject = reject; });
            inFlight.set(key, job.promise);
            jobs.push(job);
            pending = job.promise;
          }
          return pending.then(value => part.before + value + part.after);
        })).then(values => {
          const value = values.join(' / ');
          if (typeof onLine === 'function') {
            try { onLine(index, value, { provider: ID, final: true }); } catch { /* A view callback must not discard paid translations. */ }
          }
          return value;
        }));
        if (jobs.length) void runJobs(jobs);
        return { translation: await Promise.all(pendingLines), provider: ID };
      },
      async testConnection() {
        const payload = await enqueue(() => request('/v2/usage'));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)
          || (!Number.isFinite(payload.character_count) && !Array.isArray(payload.products))) throw failure('BRIDGE_RESPONSE');
        return true;
      },
      getSettingsUI() {
        const React = getReact();
        if (!React?.createElement || !React?.useState) return null;
        return function InoriDeepLSettings() {
          const [status, setStatus] = React.useState('');
          const [busy, setBusy] = React.useState(false);
          const test = async () => {
            setBusy(true);
            setStatus('Memeriksa koneksi…');
            try { await addon.testConnection(); setStatus('Terhubung. DeepL siap menerjemahkan ke bahasa Indonesia.'); }
            catch (error) { setStatus(error.message); }
            finally { setBusy(false); }
          };
          return React.createElement('div', { className: 'ai-addon-settings inori-deepl-settings' },
            React.createElement('p', null, 'DeepL menerjemahkan lirik ke bahasa Indonesia. Hasil tersimpan secara lokal agar baris yang sama tidak meminta terjemahan lagi.'),
            React.createElement('p', null, 'Kunci API dikelola penghubung lokal. Tes koneksi hanya memeriksa penggunaan kuota dan tidak menerjemahkan teks.'),
            React.createElement('button', { type: 'button', disabled: busy, onClick: test }, busy ? 'Memeriksa…' : 'Tes koneksi DeepL'),
            React.createElement('p', { role: 'status', 'aria-live': 'polite' }, status)
          );
        };
      }
    };
    return addon;
  }

  function install(host = root) {
    const manager = host.AIAddonManager;
    if (!manager?.register || typeof host.fetch !== 'function') return null;
    const existing = manager.getAddon?.(ID);
    if (existing) return existing;
    const addon = createProvider({ fetch: host.fetch.bind(host), getManager: () => host.AIAddonManager,
      getReact: () => host.Spicetify?.React, storage: localStorageOf(host) });
    return manager.register(addon) === false ? null : addon;
  }

  const api = { createProvider, install, version: VERSION };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window === 'object') {
    root.InoriDeepL = api;
    let attempts = 0;
    (function registerWhenReady() {
      if (install(root)) return;
      if (++attempts < 120) setTimeout(registerWhenReady, 250);
      else root.console?.warn?.('[Inori] ivLyrics belum siap. Jalankan InoriDeepL.install() setelah dimuat.');
    })();
  }
})(typeof window === 'object' ? window : globalThis);
