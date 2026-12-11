/* Network: bounded requests with a timeout, and the health of every outside
   source the worker talks to. A request counts for the source that owns its
   host, or for the one named with `source` in its options. A 404 is an answer
   (the source is up and lacks the song); any other failure counts against it. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const SOURCE_IDS = ['lrclib', 'unison', 'apple', 'paxsenix', 'lyricsplus', 'genius', 'google', 'deepl', 'ai'];
  const sources = new Map(SOURCE_IDS.map(id => [id, { hosts: [], check: null,
    health: { ok: null, lastOk: 0, lastError: null, failures: 0 } }]));

  // The module that talks to a source names its hosts and, for lyric
  // sources, one cheap request that INORI_CHECK_SOURCES makes.
  function source(id, { hosts = [], check = null } = {}) {
    const entry = sources.get(id);
    if (!entry) throw new Error('Unknown source ' + id);
    entry.hosts.push(...hosts);
    if (check) entry.check = check;
  }

  function sourceOf(url) {
    let host;
    try { host = new URL(url).host; } catch { return null; }
    for (const [id, entry] of sources) if (entry.hosts.includes(host)) return id;
    return null;
  }

  const failureCode = error => error?.name === 'AbortError' ? 'timeout'
    : Number.isFinite(error?.status) ? 'http'
    : error?.name === 'SyntaxError' || error?.message === 'RESPONSE_TOO_LARGE' ? 'format' : 'network';

  function record(id, error) {
    const health = sources.get(id)?.health;
    if (!health) return;
    if (!error || error.status === 404) {
      Object.assign(health, { ok: true, lastOk: Date.now(), failures: 0 });
      return;
    }
    health.ok = false;
    health.failures++;
    health.lastError = { at: Date.now(), code: failureCode(error), ...(Number.isFinite(error.status) ? { status: error.status } : {}) };
  }

  async function readText(response, maximum) {
    const declared = Number(response.headers?.get?.('content-length'));
    if (declared > maximum) throw new Error('RESPONSE_TOO_LARGE');
    let text;
    if (response.body?.getReader) {
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > maximum) { await reader.cancel(); throw new Error('RESPONSE_TOO_LARGE'); }
          chunks.push(value);
        }
      } finally { reader.releaseLock(); }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      text = new TextDecoder().decode(bytes);
    } else {
      text = await response.text();
      if (new TextEncoder().encode(text).length > maximum) throw new Error('RESPONSE_TOO_LARGE');
    }
    return text;
  }

  // `signal` cancels early; `source` names the source when its host does not.
  async function request(url, options, timeoutMs, maximum, json) {
    const { source: named, signal, ...init } = options;
    const id = named || sourceOf(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    else signal?.addEventListener?.('abort', abort, { once: true });
    try {
      const response = await fetch(url, { ...init, credentials: 'omit', redirect: 'error',
        referrerPolicy: 'no-referrer', signal: controller.signal });
      if (!response.ok) {
        const error = new Error('HTTP_' + response.status);
        error.status = response.status;
        const retryAfter = Number(response.headers?.get?.('retry-after'));
        if (retryAfter > 0) error.retryAfter = retryAfter;
        throw error;
      }
      const text = await readText(response, maximum);
      const value = json ? JSON.parse(text) : text;
      if (id) record(id, null);
      return value;
    } catch (error) {
      if (id) record(id, error);
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', abort);
    }
  }

  const fetchText = (url, options = {}, timeoutMs = 10000, maximum = 1024 * 1024) =>
    request(url, options, timeoutMs, maximum, false);
  const fetchJson = (url, options = {}, timeoutMs = 10000, maximum = 1024 * 1024) =>
    request(url, options, timeoutMs, maximum, true);

  // A fetch for the vendor providers, which make their own requests.
  const trackedFetch = id => async (url, init) => {
    try {
      const response = await fetch(url, init);
      record(id, response.ok ? null : { status: response.status });
      return response;
    } catch (error) {
      record(id, error);
      throw error;
    }
  };

  const healthOf = () => Object.fromEntries([...sources].map(([id, { health }]) =>
    [id, { ...health, lastError: health.lastError && { ...health.lastError } }]));

  W.router.on('INORI_GET_SOURCES', () => ({ ok: true, sources: healthOf() }), { from: 'any' });
  W.router.on('INORI_CHECK_SOURCES', async () => {
    await W.inFlight('check-sources', () => Promise.allSettled([...sources.values()]
      .filter(entry => entry.check).map(entry => entry.check())));
    return { ok: true, sources: healthOf() };
  }, { from: 'page' });

  W.net = { source, fetchText, fetchJson, trackedFetch };
})();
