/* Inori Lyrics worker: the shared namespace self.InoriWorker. It holds the
   start-up sequence, the message table (router.on), a small event hub, the
   lyric jobs of every tab, the chrome.storage key names and the helpers more
   than one module uses. Modules load in the order background.js lists them
   and register themselves here; router.js, loaded last, starts the worker. */
(() => {
  'use strict';
  const Core = self.InoriYouTubeCore;
  const DAY = 86400000;

  // Start-up runs in phases: 'open' reads storage, 'import' merges a shared
  // copy's data into it, 'load' lets every module read its state. The steps
  // of a phase run one after another, in load order.
  const PHASES = ['open', 'import', 'load'];
  const steps = Object.fromEntries(PHASES.map(phase => [phase, []]));
  let begin;
  const ready = new Promise(resolve => { begin = resolve; }).then(async () => {
    for (const phase of PHASES) for (const step of steps[phase]) await step();
  });
  function onStart(phase, step) {
    if (!steps[phase] || typeof step !== 'function') throw new TypeError('onStart(phase, step): unknown phase ' + phase);
    steps[phase].push(step);
  }

  // Messages and who may send them: 'page' is an extension page,
  // 'content' a content script on an enabled site, 'any' either of them.
  const TRUST = ['page', 'content', 'any'];
  const routes = new Map();
  const router = {
    on(type, handler, { from } = {}) {
      if (typeof type !== 'string' || typeof handler !== 'function' || !TRUST.includes(from)) {
        throw new TypeError(`router.on(${type}): a handler and from: 'page' | 'content' | 'any' are required`);
      }
      if (routes.has(type)) throw new Error('A handler for ' + type + ' is registered already');
      routes.set(type, { handler, from });
    },
    route: type => routes.get(type) || null,
  };

  // Events between modules: 'installed' (details), 'tab-removed' (tabId) and
  // 'settings-changed' ({ previous, settings, patch }). A failing listener is
  // logged and does not stop the others.
  const listeners = new Map();
  function on(event, listener) {
    if (!listeners.has(event)) listeners.set(event, []);
    listeners.get(event).push(listener);
  }
  function emit(event, ...args) {
    const report = error => console.warn('Inori Lyrics: a listener of ' + event + ' failed', error);
    for (const listener of listeners.get(event) || []) {
      try { Promise.resolve(listener(...args)).catch(report); } catch (error) { report(error); }
    }
  }

  // One request per key at a time: callers asking for the same thing while
  // it is on its way share the answer.
  const flights = new Map();
  function inFlight(key, factory) {
    if (flights.has(key)) return flights.get(key);
    const promise = Promise.resolve().then(factory).finally(() => {
      if (flights.get(key) === promise) flights.delete(key);
    });
    flights.set(key, promise);
    return promise;
  }

  const boundedString = (value, max) => typeof value === 'string' && value.length <= max;

  InoriI18n.define('worker', {
    id: {
      invalid: 'Permintaan tidak valid.',
      denied: 'Permintaan tidak diizinkan.',
      unknown: 'Permintaan tidak dikenali.',
      status: {
        deeplQuota: 'Kuota DeepL habis. Lirik asli tetap tampil.',
        deeplRate: 'DeepL sedang membatasi permintaan. Coba lagi nanti.',
        deeplUnpaired: 'DeepL belum dipasangkan. Pilih Google Translate di pengaturan, atau jalankan penyiapan lokal.',
        deeplAuth: 'DeepL menolak akses. Periksa penyiapan lokal.',
        translation: 'Terjemahan belum bisa dimuat. Lirik asli tetap tampil.',
        romanization: 'Sebagian cara baca belum bisa dimuat.',
        rate: 'Sumber lirik sedang membatasi permintaan. Coba lagi nanti.',
        lookup: 'Lirik belum bisa dimuat. Coba cari judul dan artis.',
      },
    },
    en: {
      invalid: 'The request is not valid.',
      denied: 'This request is not allowed.',
      unknown: 'This request is not recognised.',
      status: {
        deeplQuota: 'The DeepL quota is used up. The original lyrics still show.',
        deeplRate: 'DeepL is limiting requests. Try again later.',
        deeplUnpaired: 'DeepL isn’t paired. Choose Google Translate in Settings, or run the local setup.',
        deeplAuth: 'DeepL refused access. Check the local setup.',
        translation: 'The translation couldn’t be loaded. The original lyrics still show.',
        romanization: 'Some readings couldn’t be loaded.',
        rate: 'The lyric sources are limiting requests. Try again later.',
        lookup: 'Couldn’t load the lyrics. Try searching for the title and artist.',
      },
    },
  });

  // Genius text as plain text: no control characters, at most one blank
  // line in a row, and none of Genius' '?' placeholders.
  const geniusText = (value, limit) => {
    const text = typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\n{3,}/g, '\n\n').trim() : '';
    return text === '?' ? '' : text.slice(0, limit);
  };
  // The Genius pages the panel offers when the song was not found.
  const geniusChoices = list => (Array.isArray(list) ? list : []).slice(0, 6).map(item => {
    const id = Number(item?.id);
    const title = geniusText(item?.title, 300);
    return Number.isSafeInteger(id) && id > 0 && title ? { id, title, artist: geniusText(item.artist, 200),
      notes: Number.isSafeInteger(item.notes) && item.notes > 0 ? item.notes : 0 } : null;
  }).filter(Boolean);

  // The panel's wording for a failed request; provider details stay private.
  function statusFor(error, kind) {
    const code = error?.code || '';
    const say = key => InoriI18n.t('worker.status.' + key);
    if (code === 'DEEPL_QUOTA') return say('deeplQuota');
    if (code === 'DEEPL_RATE_LIMIT') return say('deeplRate');
    if (code === 'BRIDGE_NOT_CONFIGURED') return say('deeplUnpaired');
    if (/AUTH/.test(code)) return say('deeplAuth');
    if (kind === 'translation') return say('translation');
    if (kind === 'romanization') return say('romanization');
    if (error?.status === 429) return say('rate');
    return say('lookup');
  }

  const util = {
    DAY,
    boundedString,
    fresh: (entry, ttl) => !!entry && Number.isFinite(entry.at) && entry.at <= Date.now() && Date.now() - entry.at < ttl,
    cloneLines: lines => lines.map(line => ({ ...line })),
    hasWords: entry => !!entry?.lines?.some(line => line.words),
    failure: (code, message) => ({ ok: false, error: { code, message } }),
    statusFor,
    geniusText,
    geniusChoices,
    // An LRCLIB record cut down to the fields the worker keeps, under LRCLIB's names.
    safeRecord(input) {
      const meta = Core.candidate(input);
      if (!meta) return null;
      return { id: meta.id, trackName: meta.title, artistName: meta.artist, duration: meta.duration,
        instrumental: meta.instrumental,
        syncedLyrics: boundedString(input.syncedLyrics, 256 * 1024) ? input.syncedLyrics : null,
        plainLyrics: boundedString(input.plainLyrics, 256 * 1024) ? input.plainLyrics : null };
    },
    // A model's JSON object reply, with or without a code fence; null otherwise.
    parseJsonObject(content) {
      const text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      try {
        const parsed = JSON.parse(text);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
      } catch { return null; }
    },
  };

  // chrome.storage.local keys. They are never renamed or deleted.
  const KEYS = Object.freeze({
    settings: 'inori:youtube:settings:v1',
    lookup: 'inori:youtube:lookup:v1',
    words: 'inori:youtube:word-timing:v2',
    selections: 'inori:youtube:selections:v1',
    deepseekKey: 'inori:youtube:deepseek-key:v1',
    deepseekCache: 'inori:youtube:deepseek-cache:v1',
    googleCache: 'inori:youtube:google-translation:v1',
    extracts: 'inori:youtube:llm-extract:v1',
    tabSongs: 'inori:youtube:tab-songs:v1',
    recheck: 'inori:youtube:recheck:v1',
    genius: 'inori:youtube:genius:v1',
    sharedImport: 'inori:youtube:shared-import:v1',
    latinCache: 'inori:google-latin:cache:v1',
    deeplCache: 'inori:deepl:cache:v1',
    welcome: 'inori:welcome:shown:v1',
    // { at, merged? }: song data was saved to the 0.6.3 caches while the
    // library could not open (cache.js); merged once the library is back.
    libraryDegraded: 'inori:library:degraded:v1',
  });

  self.InoriWorker = {
    KEYS,
    util,
    router,
    on,
    emit,
    inFlight,
    onStart,
    // Resolves once every start-up step has run; rejects if one failed.
    ready,
    start: () => begin(),
    // The running lyric job of each tab: a newer request or a closed tab ends the older one.
    jobs: Core.createJobRegistry(),
  };
})();
