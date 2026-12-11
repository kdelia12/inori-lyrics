/* Inori Google Latin: local ivLyrics pronunciation provider. */
(function (root) {
  'use strict';

  const ENDPOINT = 'https://translate.googleapis.com/translate_a/single';
  const ID = 'google-latin';
  const VERSION = '1.1.0';
  const CACHE_STORAGE_KEY = 'inori:google-latin:cache:v1';
  const CACHE_SCHEMA_VERSION = 1;
  class RomanizationResultError extends Error {}
  const hasNonLatinLetters = (text) => Array.from(text).some(
    (character) => /\p{Letter}/u.test(character) && !/\p{Script=Latin}/u.test(character)
  );
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  function localCacheStorage(host = root) {
    try { return host.localStorage || null; } catch { return null; }
  }
  function googleLanguage(value, fallback) {
    const language = String(value || fallback).trim().replace(/_/g, '-').toLowerCase();
    if (/^zh-(hant|tw|hk|mo)(-|$)/.test(language)) return 'zh-TW';
    if (language === 'zh' || /^zh-(hans|cn|sg|my)(-|$)/.test(language)) return 'zh-CN';
    return language.split('-')[0] || fallback;
  }

  function createProvider({
    fetch: fetchImpl = root.fetch.bind(root),
    getManager = () => root.AIAddonManager,
    requestTimeoutMs = 12000,
    retryDelayMs = 500,
    cacheLimit = 500,
    storage = localCacheStorage(),
    cacheMaxBytes = 256 * 1024,
    cacheTtlMs = 30 * 24 * 60 * 60 * 1000,
    now = Date.now
  } = {}) {
    const cache = new Map();
    const inFlight = new Map();
    const queue = [];
    let active = 0;
    let persistTimer = null;
    let cacheDirty = false;
    let writeBlocked = false;

    const isFresh = (entry) => entry && Number.isFinite(entry.storedAt)
      && entry.storedAt <= now() && now() - entry.storedAt < cacheTtlMs;

    // Store only local lyric snippets, their language codes and romanization.
    // Validate disk data as carefully as API results; corrupt data is a miss.
    try {
      const serialized = storage?.getItem?.(CACHE_STORAGE_KEY);
      if (typeof serialized === 'string' && serialized.length * 2 <= cacheMaxBytes) {
        const saved = JSON.parse(serialized);
        if (saved?.version === CACHE_SCHEMA_VERSION && Array.isArray(saved.entries)) {
          for (const row of saved.entries.slice(-Math.max(1, cacheLimit))) {
            if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string') continue;
            const [key, entry] = row;
            let parts;
            try { parts = JSON.parse(key); } catch { continue; }
            if (!Array.isArray(parts) || parts.length !== 3 || !parts.every((part) => typeof part === 'string')) continue;
            if (!isFresh(entry) || typeof entry.value !== 'string' || !entry.value.trim()) continue;
            if (hasNonLatinLetters(entry.value) || !/\p{Script=Latin}/u.test(entry.value) || /[\r\n]/.test(entry.value)) continue;
            cache.set(key, { value: entry.value, storedAt: entry.storedAt });
          }
        }
      }
    } catch { /* Storage can be disabled, full, or contain old/corrupt data. */ }

    function persistCache() {
      if (persistTimer !== null) {
        clearTimeout(persistTimer);
        persistTimer = null;
      }
      if (!cacheDirty || writeBlocked || typeof storage?.setItem !== 'function') return;
      cacheDirty = false;
      try {
        const prefix = `{"version":${CACHE_SCHEMA_VERSION},"entries":[`;
        const suffix = ']}';
        let bytes = (prefix.length + suffix.length) * 2;
        const rows = [];
        // Build within the byte budget once, favoring recent usable entries.
        for (const row of Array.from(cache).reverse()) {
          if (!isFresh(row[1])) continue;
          const encoded = JSON.stringify(row);
          const addedBytes = encoded.length * 2 + (rows.length ? 2 : 0);
          if (bytes + addedBytes > cacheMaxBytes) continue;
          rows.push(encoded);
          bytes += addedBytes;
          if (rows.length >= Math.max(1, cacheLimit)) break;
        }
        if (bytes <= cacheMaxBytes) storage.setItem(CACHE_STORAGE_KEY, prefix + rows.reverse().join(',') + suffix);
      } catch {
        // Never turn a successful API response into an error due to quota.
        writeBlocked = true;
      }
    }

    function schedulePersistence() {
      cacheDirty = true;
      if (!writeBlocked && typeof storage?.setItem === 'function' && persistTimer === null) {
        persistTimer = setTimeout(persistCache, 250);
      }
    }

    function pump() {
      while (active < 2 && queue.length) {
        const job = queue.shift();
        active++;
        Promise.resolve().then(job.operation).then(job.resolve, job.reject).finally(() => {
          active--;
          pump();
        });
      }
    }

    function limited(operation) {
      return new Promise((resolve, reject) => {
        queue.push({ operation, resolve, reject });
        pump();
      });
    }

    async function requestRomanization(text, sourceLang, lang) {
      const body = new URLSearchParams({ client: 'gtx', sl: sourceLang, tl: lang, dt: 'rm', q: text });
      let payload;
      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), requestTimeoutMs);
        try {
          const response = await fetchImpl(ENDPOINT, {
            method: 'POST',
            credentials: 'omit',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
            body: body.toString(),
            signal: controller.signal
          });
          if (!response.ok) {
            const error = new Error(`[Inori] Google romanization failed (${response.status})`);
            error.retryable = [408, 429, 500, 502, 503, 504].includes(response.status);
            throw error;
          }
          payload = await response.json();
          break;
        } catch (error) {
          const timedOut = controller.signal.aborted || error?.name === 'AbortError';
          const retryable = timedOut || error?.retryable === true || error?.name === 'TypeError';
          if (!retryable || attempt === 1) {
            if (timedOut) throw new Error('[Inori] Google romanization request timed out');
            throw error;
          }
          await delay(retryDelayMs);
        } finally {
          clearTimeout(timer);
        }
      }
      const result = Array.isArray(payload?.[0])
        ? payload[0].map((segment) => typeof segment?.[3] === 'string' ? segment[3] : '').join('').trim()
        : '';
      if (!result) throw new RomanizationResultError('[Inori] Romanization unavailable for this lyric line');
      if (hasNonLatinLetters(result)) throw new RomanizationResultError('[Inori] Google returned non-Latin pronunciation');
      if (!/\p{Script=Latin}/u.test(result) || /[\r\n]/.test(result)) {
        throw new RomanizationResultError('[Inori] Invalid romanization returned for this lyric line');
      }
      return result;
    }

    async function romanizePart(text, sourceLang, lang) {
      if (!hasNonLatinLetters(text)) return text;
      const key = JSON.stringify([sourceLang, lang, text]);
      if (cache.has(key)) {
        const entry = cache.get(key);
        cache.delete(key);
        if (isFresh(entry)) {
          cache.set(key, entry);
          return entry.value;
        }
      }
      if (inFlight.has(key)) return inFlight.get(key);
      const operation = limited(async () => {
        try {
          // Keep the song's language hint first, especially for ambiguous Han
          // characters. A mixed-language line can still need its own detection.
          return await requestRomanization(text, sourceLang, lang);
        } catch (error) {
          if (sourceLang === 'auto' || !(error instanceof RomanizationResultError)) throw error;
          return requestRomanization(text, 'auto', lang);
        }
      })
        .then((result) => {
          cache.set(key, { value: result, storedAt: now() });
          while (cache.size > Math.max(1, cacheLimit)) cache.delete(cache.keys().next().value);
          schedulePersistence();
          return result;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, operation);
      return operation;
    }

    return {
      id: ID,
      name: 'Inori · Google Latin',
      author: 'Local Inori customization',
      description: 'Romanisasi banyak bahasa melalui Google tanpa kunci API; terjemahan mengikuti Google Translate ivLyrics.',
      version: VERSION,
      supports: {
        translate: true, pronunciation: true, metadata: false, tmi: false,
        lyricsStudy: false, characterPronunciation: false, culturalAnnotations: false
      },
      getSettingsUI() { return null; },
      async translateLyrics(params) {
        const { text, sourceLang, lang, wantSmartPhonetic, pronunciationNotation, onLine } = params;
        if (!wantSmartPhonetic) {
          const google = getManager()?.getAddon?.('google-translate');
          if (typeof google?.translateLyrics !== 'function') {
            throw new Error('[Inori] Enable the bundled ivLyrics Google Translate addon for translation');
          }
          return google.translateLyrics(params);
        }
        if (pronunciationNotation === 'ipa') {
          throw new Error('[Inori] Google Latin provides romanization, not IPA; choose Latin notation');
        }
        const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
        const source = googleLanguage(sourceLang, 'auto');
        const target = googleLanguage(lang, 'id');
        try {
          const phonetic = await Promise.all(lines.map(async (line, index) => {
            const parts = await Promise.all(line.split(' / ').map((part) => romanizePart(part, source, target)));
            const value = parts.join(' / ');
            if (typeof onLine === 'function') onLine(index, value, { provider: ID, final: true });
            return value;
          }));
          return { phonetic };
        } finally {
          // Flush completed partial work on failure as well as full success.
          persistCache();
        }
      }
    };
  }

  // Register separately from enabling/configuring: loading this extension never
  // changes the user's provider order, language or lyrics display preferences.
  function install(host = root) {
    const manager = host.AIAddonManager;
    if (!manager?.register || typeof host.fetch !== 'function') return null;
    const existing = manager.getAddon?.(ID);
    if (existing) return existing;
    const addon = createProvider({ fetch: host.fetch.bind(host), getManager: () => host.AIAddonManager, storage: localCacheStorage(host) });
    return manager.register(addon) === false ? null : addon;
  }

  const api = { createProvider, install, version: VERSION };
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (typeof window === 'object') {
    root.InoriGoogleLatin = api;
    let attempts = 0;
    (function registerWhenReady() {
      if (install(root)) return;
      if (++attempts < 120) setTimeout(registerWhenReady, 250);
      else root.console?.warn?.('[Inori] ivLyrics was not ready. Call InoriGoogleLatin.install() after it loads.');
    })();
  }
})(typeof window === 'object' ? window : globalThis);
