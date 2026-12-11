/* The song library in the worker: InoriLibrary opened,
   filled once from the 0.6.3 chrome.storage caches, and served to the cache
   facade (cache.js) as its backend. Also the library's messages for the
   settings page, and the merge of a shared copy's songs.

   Migration. While 'inori:library:migrated:v1' is absent, the whole of
   chrome.storage.local is read and InoriLibrary.migrateLegacy turns it into
   library records, which merge() writes in batches. A merge only fills what
   the library lacks, so a run cut short simply runs again. The marker
   { at, counts, from } is written last; `from` is the version that moved the
   data. The legacy keys are only read, so an older version still finds the
   songs and offsets as they were. A run that saved to those keys because
   the library would not open (KEYS.libraryDegraded) is merged the same way
   at the next open: songs, lyrics and voices it added come in, while songs
   the library already holds keep the library's values.

   What is kept for good: songs (offset without a cap, pick, the lyrics last
   shown, names, length, site, identity, play time), the lyrics shown, word
   timing, readings and translations. Searches and Genius are caches, pruned
   to their newest 500 and 200. The LRCLIB records a search returns stay in
   memory (`seen`) until a song shows one of them; only that one is kept. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const { DAY, boundedString, safeRecord, geniusChoices } = W.util;
  const { LibraryError } = InoriLibrary;
  const MIGRATED = 'inori:library:migrated:v1';
  // Library meta: the id of the last shared-data.json merged.
  const SHARED_IMPORT = 'shared-import';
  const CAPS = Object.freeze({ searches: 500, genius: 200 });
  const OPEN_TIMEOUT = 10000;
  const SEEN_MAX = 300;
  // Lyrics a lookup can load again by their ref.
  const LOADABLE = /^(?:lrclib:\d{1,12}|apple:\d{1,15}|unison:\d{1,15})$/;
  const PICK_SOURCES = ['user', 'shared', 'carried'];

  InoriI18n.define('worker', {
    id: { library: {
      unavailable: 'Pustaka lagu tidak bisa dibuka di browser ini.',
      version: 'Pustaka lagu dibuat oleh versi Inori Lyrics yang lebih baru.',
    } },
    en: { library: {
      unavailable: 'The song library cannot be opened in this browser.',
      version: 'The song library was made by a newer version of Inori Lyrics.',
    } },
  });

  let library = null;
  const seen = new Map();   // 'lrclib:<id>' → LRCLIB record from a search
  const pruning = new Map();

  const ok = () => ({ ok: true });
  const invalid = () => W.util.failure('invalid', InoriI18n.t('worker.invalid'));

  // A library failure in the words the panel and the settings page show.
  function describe(error, { saving = false } = {}) {
    const { code } = LibraryError.from(error);
    const key = { quota: 'common.saveError.quota', blocked: 'common.saveError.blocked', version: 'worker.library.version',
      invalid: 'worker.invalid' }[code] || (saving ? 'common.saveError.unknown' : 'worker.library.unavailable');
    return { code, message: InoriI18n.t(key) };
  }
  async function write(action) {
    try {
      await action();
      return ok();
    } catch (error) {
      const failure = describe(error, { saving: true });
      console.error(`Inori Lyrics: saving to the song library failed (${failure.code})`, error);
      return { ok: false, error: failure };
    }
  }
  // A read that fails answers `fallback`: the lookup then asks the sources.
  async function read(action, fallback = null) {
    try { return await action(); } catch (error) {
      console.warn('Inori Lyrics: reading the song library failed', error);
      return fallback;
    }
  }
  function prune(store) {
    if (pruning.has(store)) return;
    pruning.set(store, setTimeout(() => {
      pruning.delete(store);
      library?.prune(store, CAPS[store]).catch(error => console.warn('Inori Lyrics: trimming the ' + store + ' cache failed', error));
    }, 2000));
  }

  /* ---------------------------------------------------------------- songs */

  const getSong = key => Core.isSongKey(key) ? read(() => library.getSong(key)) : Promise.resolve(null);

  // Picks, extracts and Genius picks carry the time they were made. A ref
  // seen in a search becomes library lyrics once a song shows it.
  async function patchSong(key, patch) {
    if (!Core.isSongKey(key) || !patch || typeof patch !== 'object') return invalid();
    const next = { ...patch };
    for (const name of ['pick', 'extract', 'geniusPick']) {
      if (next[name] && typeof next[name] === 'object') next[name] = { at: Date.now(), ...next[name] };
    }
    if (seen.has(next.ref)) {
      const kept = await putRecord(next.ref, seen.get(next.ref));
      if (!kept.ok) return kept;
    }
    return write(() => library.patchSong(key, next));
  }

  async function getPick(key) {
    return (await getSong(key))?.pick ?? null;
  }
  async function setPick(key, pick) {
    if (pick === null) return patchSong(key, { pick: null });
    if (!LOADABLE.test(pick?.ref ?? '')) return invalid();
    return patchSong(key, { pick: { ref: pick.ref, source: PICK_SOURCES.includes(pick.source) ? pick.source : 'user' } });
  }

  // A song never corrected here takes the offset this build ships with.
  async function getOffset(key) {
    const offset = (await getSong(key))?.offset;
    return offset ?? (Object.hasOwn(Core.SHARED_OFFSETS, key) ? Core.SHARED_OFFSETS[key] : 0);
  }
  async function setOffset(key, seconds) {
    if (!(Number.isFinite(seconds) || seconds === null)) return invalid();
    return patchSong(key, { offset: seconds });
  }

  async function getExtract(key) {
    const extract = (await getSong(key))?.extract;
    return extract ? { ...extract } : null;
  }
  async function putExtract(key, value) {
    if (value === null) return patchSong(key, { extract: null });
    if (!boundedString(value?.title, 300) || !boundedString(value.artist, 200) || !boundedString(value.source, 1200)) return invalid();
    return patchSong(key, { extract: { title: value.title, artist: value.artist, source: value.source } });
  }

  const findByIdentity = identity => read(() => library.findByIdentity(identity), []);

  /* --------------------------------------------------------------- lyrics */

  // An LRCLIB record in LRCLIB's shape, or another provider's lyrics as the
  // panel shows them.
  async function getRecord(ref) {
    if (!LOADABLE.test(ref ?? '')) return null;
    const stored = await read(() => library.getLyrics(ref));
    if (!stored) return seen.get(ref) ?? null;
    if (ref.startsWith('lrclib:')) {
      return safeRecord({ id: Number(ref.slice(7)), trackName: stored.title, artistName: stored.artist, duration: stored.duration,
        instrumental: stored.instrumental, syncedLyrics: stored.syncedLyrics, plainLyrics: stored.plainLyrics });
    }
    const lines = stored.lines || [];
    // A provider that had no lyrics for the song is asked again after a day.
    if (!lines.length && Date.now() - stored.fetchedAt > DAY) return null;
    return { key: ref, provider: stored.provider, title: stored.title, artist: stored.artist, duration: stored.duration,
      lines, words: lines.some(line => line.words) };
  }
  async function putRecord(ref, value) {
    if (!LOADABLE.test(ref ?? '')) return invalid();
    if (ref.startsWith('lrclib:')) {
      const record = safeRecord(value);
      if (!record || 'lrclib:' + record.id !== ref) return invalid();
      seen.delete(ref);
      return write(() => library.putLyrics({ ref, provider: 'LRCLIB', title: record.trackName, artist: record.artistName,
        duration: record.duration, instrumental: record.instrumental, syncedLyrics: record.syncedLyrics, plainLyrics: record.plainLyrics }));
    }
    const lines = Array.isArray(value?.lines) && value.lines.length ? value.lines : null;
    return write(() => library.putLyrics({ ref, provider: value?.provider, title: value?.title, artist: value?.artist,
      duration: value?.duration, lines }));
  }

  // A search is kept as the ids it found, for a day.
  async function getSearch(query) {
    const entry = await read(() => library.getSearch(query));
    if (!entry || !(Date.now() - entry.at < DAY) || !Array.isArray(entry.results)) return null;
    const results = await Promise.all(entry.results.map(id => getRecord('lrclib:' + id)));
    return results.every(Boolean) ? { at: entry.at, results } : null;
  }
  async function putSearch(query, found) {
    const list = Array.isArray(found) ? found.slice(0, 80).map(safeRecord) : null;
    if (!boundedString(query, 1000) || !list || !list.every(Boolean)) return invalid();
    for (const record of list) {
      const ref = 'lrclib:' + record.id;
      seen.delete(ref);
      seen.set(ref, record);
    }
    while (seen.size > SEEN_MAX) seen.delete(seen.keys().next().value);
    const result = await write(() => library.putSearch({ q: query, results: list.map(record => record.id) }));
    if (result.ok) prune('searches');
    return result;
  }

  // { at, ttl, lines, source } as it was stored; the caller judges its age.
  const getTiming = ref => read(() => library.getTiming(ref));
  async function putTiming(ref, value) {
    if (!value || !Number.isFinite(value.ttl)) return invalid();
    const lines = value.lines ?? null;
    return write(() => library.putTiming({ key: ref, lines, source: lines ? value.source : '',
      at: Number.isFinite(value.at) ? value.at : Date.now(), ttl: value.ttl }));
  }

  /* --------------------------------------------------------------- voices */

  const getVoice = voice => read(() => library.getVoice(voice));
  function putVoice({ kind, lang, scope = '', text, value, provider, model } = {}) {
    return write(() => library.putVoice({ kind, lang, scope, text, value, provider, model }));
  }

  /* --------------------------------------------------------------- genius */

  // 'song:<id>' → { data, translated }, 'match:<JSON [title, artist]>' →
  // { songId, candidates? }; both answered as { at, value }.
  async function getGenius(key) {
    const entry = await read(() => library.getGenius(key));
    return entry ? { at: entry.at, value: entry.value } : null;
  }
  async function putGenius(key, value) {
    let record;
    if (/^song:\d{1,15}$/.test(key) && value?.data && typeof value.data === 'object') {
      record = { key, at: Date.now(), value: { data: value.data, translated: value.translated || null } };
      // A translation added to a page already kept leaves its age, so the
      // page is still read again on time.
      const previous = value.translated ? await read(() => library.getGenius(key)) : null;
      if (previous && !previous.value?.translated) record.at = previous.at;
    } else if (typeof key === 'string' && key.startsWith('match:') && boundedString(key, 706)
      && Number.isSafeInteger(value?.songId) && value.songId >= 0) {
      record = { key, at: Date.now(), value: value.songId ? { songId: value.songId } : { songId: 0, candidates: geniusChoices(value.candidates) } };
    } else return invalid();
    const result = await write(() => library.putGenius(record));
    if (result.ok) prune('genius');
    return result;
  }

  /* ---------------------------------------------------------- maintenance */

  async function forget({ refs = [], texts = [] } = {}) {
    for (const ref of refs) seen.delete(ref);
    return write(() => library.forget({ refs, texts }));
  }

  // The LRCLIB lyrics of the songs played here: shown, picked, or checked
  // for word timing.
  async function playedRefs() {
    const [songs, timed] = await Promise.all([read(() => library.listSongs(), []), read(() => library.listKeys('timing'), [])]);
    const refs = new Set(timed);
    for (const song of songs) {
      if (song.ref) refs.add(song.ref);
      if (song.pick) refs.add(song.pick.ref);
    }
    return [...refs].filter(ref => /^lrclib:\d{1,12}$/.test(ref));
  }

  const counts = () => read(() => library.counts());

  const backend = Object.freeze({
    getSong, patchSong, findByIdentity, getPick, setPick, getOffset, setOffset,
    getRecord, putRecord, getTiming, putTiming, getVoice, putVoice,
    getGenius, putGenius, getSearch, putSearch, getExtract, putExtract,
    forget, playedRefs, counts,
  });

  /* ------------------------------------------------------- open, migrate */

  async function migrate() {
    const degraded = W.store.peek(W.KEYS.libraryDegraded);
    const behind = !!degraded && !degraded.merged;
    if (W.store.peek(MIGRATED) && !behind) return;
    const dump = await chrome.storage.local.get(null);
    const set = InoriLibrary.migrateLegacy(dump, Core.SHARED_OFFSETS, { identity: InoriSites.identity });
    await library.merge(set);
    if (behind) await W.store.save({ [W.KEYS.libraryDegraded]: { ...degraded, merged: Date.now() } });
    if (W.store.peek(MIGRATED)) return;
    const counts = Object.fromEntries(Object.entries(set).map(([store, list]) => [store, list.length]));
    // Without the marker the next start merges again, which adds nothing.
    await W.store.save({ [MIGRATED]: { at: Date.now(), counts, from: chrome.runtime.getManifest().version } });
  }

  // Resolves the backend once the library is open and migrated; rejects
  // with a LibraryError when it cannot be used.
  async function open() {
    let timer;
    const late = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new LibraryError('unavailable', 'The library did not open within ' + OPEN_TIMEOUT / 1000 + ' s')), OPEN_TIMEOUT);
    });
    try {
      library = await Promise.race([InoriLibrary.open(), late]);
      await migrate();
    } finally { clearTimeout(timer); }
    return backend;
  }

  // Merges a shared copy's shared-data.json (shared-import.js): version 2
  // holds a library export of kind 'share', version 1 the sender's 0.6
  // caches. Resolves the counts written; the id is kept to merge it once.
  async function importShared(shared) {
    const written = await library.importData(shared.version === 2 ? shared.data : shared, { identity: InoriSites.identity });
    await library.set(SHARED_IMPORT, shared.id);
    return written;
  }

  /* ------------------------------------------------------------- messages */

  // The settings page changed the library itself (an import, a clear).
  W.router.on('INORI_LIBRARY_CHANGED', () => {
    seen.clear();
    return ok();
  }, { from: 'page' });
  W.router.on('INORI_LIBRARY_HEALTH', async () => ({ ok: true, ...(await W.cache.open()) }), { from: 'page' });

  W.library = { open, describe, importShared, sharedImport: () => library.get(SHARED_IMPORT),
    migrated: () => !!W.store.peek(MIGRATED) };
})();
