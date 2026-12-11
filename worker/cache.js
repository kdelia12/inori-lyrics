/* The cache facade: every piece of song data the worker keeps
   passes through here. It lives in the song library (worker/library.js),
   which opens at the first use of song data in each run of the worker. When
   the library cannot open, song data stays where 0.6.3 kept it, in the
   chrome.storage caches with their sizes and lifetimes (below), for the rest
   of the run, and lyrics keep working.

   Refs name lyrics: 'lrclib:<id>', 'apple:<id>' or 'unison:<id>'. Song keys
   are Core.isSongKey keys. Every function is async; a write resolves
   { ok: true } or { ok: false, error: { code, message } }. Searches are
   stored as the LRCLIB records they returned; getSearch answers only while
   every record is still known, and for a day.

   health() describes the backend chosen in this run; until song data is
   first used (or open() is called) nothing is chosen, and it reports the
   0.6.3 caches without an error. Its error is the open failure or the last
   failed save.

   What the 0.6.3 caches can hold:
   - voices: a reading without scope is DeepSeek's; an Indonesian
     translation without scope is Google's, one scoped to a ref DeepSeek's;
   - timing and lyrics records only for LRCLIB refs; another provider's
     lyrics stay in memory for a day;
   - a song's pick, offset, AI title reading and Genius pick, nothing else;
     offsets only for YouTube video ids, in the settings. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const { DAY, fresh, boundedString, safeRecord, hasWords } = W.util;
  const K = W.KEYS;
  const YEAR = 365 * DAY;
  const ROMANIZATION = InoriLibrary.ROMANIZATION_LANG;
  const MODEL = 'deepseek-flash';

  const records = new Map();       // LRCLIB id → { at, record }
  const searches = new Map();      // LRCLIB search parameters → { at, ids }
  const elsewhere = new Map();     // 'apple:1' | 'unison:1' → { at, entry }
  const timing = new Map();        // LRCLIB id → { at, ttl, lines, source }
  const picks = new Map();         // song key → { id, source?, at }
  const deepseek = new Map();      // JSON [operation, text] → { at, value }
  const google = new Map();        // JSON ['ID', text] → { at, value }
  const extracts = new Map();      // song key → { at, title, artist, source }
  const geniusSongs = new Map();   // Genius song id → { at, data, id? } (id: the translation)
  const geniusMatches = new Map(); // JSON [title, artist] → { at, songId, candidates? }
  const geniusPicks = new Map();   // song key → { at, songId }

  const ok = () => ({ ok: true });
  const invalid = () => W.util.failure('invalid', InoriI18n.t('worker.invalid'));
  const oldest = map => map.keys().next().value;
  const trim = (map, size) => { while (map.size > size) map.delete(oldest(map)); };
  const firstFailure = results => results.find(result => !result.ok) || ok();

  function parseRef(ref) {
    const match = /^(lrclib|apple|unison):(\d{1,15})$/.exec(typeof ref === 'string' ? ref : '');
    if (!match) return null;
    const id = Number(match[2]);
    if (match[1] === 'lrclib') return id > 0 && id <= 1e12 ? { provider: 'lrclib', id } : null;
    return { provider: match[1], id };
  }
  const lrclibId = ref => { const parsed = parseRef(ref); return parsed?.provider === 'lrclib' ? parsed.id : 0; };

  // The newest entries of a map that pass `keep` and fit `bytes` (two bytes
  // per character) and `count`, oldest first.
  function newest(map, keep, bytes, count = Infinity) {
    const kept = [];
    let used = 0;
    for (const entry of Array.from(map).reverse()) {
      if (!keep(entry[1])) continue;
      const cost = JSON.stringify(entry).length * 2;
      if (used + cost > bytes) continue;
      kept.push(entry);
      used += cost;
      if (kept.length >= count) break;
    }
    return kept.reverse();
  }

  // Records and searches are written together once the current task has
  // added all of its own.
  const lookupSaver = W.store.saver(() => ({ [K.lookup]: { version: 1,
    records: newest(records, entry => fresh(entry, 14 * DAY), 3 * 1024 * 1024),
    queries: Array.from(searches).filter(([, entry]) => fresh(entry, DAY)).slice(-100) } }), 0);
  const deepseekSaver = W.store.saver(() => ({ [K.deepseekCache]: { version: 1,
    entries: newest(deepseek, entry => fresh(entry, YEAR), 512 * 1024, 500) } }), 400);
  const googleSaver = W.store.saver(() => ({ [K.googleCache]: { version: 1,
    entries: newest(google, entry => fresh(entry, YEAR), 512 * 1024, 500) } }), 400);
  const geniusSaver = W.store.saver(() => {
    const kept = map => Array.from(map).filter(([, entry]) => fresh(entry, YEAR)).slice(-200);
    return { [K.genius]: { version: 1, songs: newest(geniusSongs, entry => fresh(entry, 14 * DAY), 2 * 1024 * 1024, 40),
      matches: kept(geniusMatches), picks: kept(geniusPicks) } };
  }, 300);
  // Answers that only say a source was down are not kept on disk.
  const saveTiming = () => W.store.save({ [K.words]: { version: 1,
    entries: newest(timing, entry => fresh(entry, entry.ttl) && entry.ttl >= DAY, 3 * 1024 * 1024) } });
  const savePicks = () => W.store.save({ [K.selections]: { version: 1, entries: Array.from(picks) } });
  const saveExtracts = () => W.store.save({ [K.extracts]: { version: 1, entries: Array.from(extracts).slice(-50)
    .map(([key, entry]) => ({ videoId: key, at: entry.at, title: entry.title || '', artist: entry.artist || '', source: entry.source || '' })) } });

  function validTimingLines(value) {
    if (value === null) return true;
    return Array.isArray(value) && value.length > 0 && value.length <= Core.MAX_LINES && value.every(line =>
      line && Number.isFinite(line.time) && line.time >= 0 && boundedString(line.text, Core.MAX_TEXT)
      && (line.words === undefined || !!Core.safeWords(line.words)));
  }
  const { geniusChoices } = W.util;

  // Everything is read once, with the checks 0.6.3 made on its own data. It
  // runs when the caches are first used, after a shared copy's data has
  // been merged into them.
  function loadLegacy() {
    const saved = key => W.store.peek(key);
    const pairs = (value, field = 'entries') => value?.version === 1 && Array.isArray(value[field]) ? value[field].filter(Array.isArray) : [];
    for (const [key, entry] of pairs(saved(K.selections)).slice(-100)) {
      if (Core.isSongKey(key) && fresh(entry, YEAR)
        && Number.isSafeInteger(entry.id) && entry.id > 0 && entry.id <= 1e15
        && (entry.source === undefined || ['unison', 'apple'].includes(entry.source))
        && (entry.source !== undefined || entry.id <= 1e12)) picks.set(key, entry);
    }
    for (const [key, entry] of pairs(saved(K.deepseekCache)).slice(-500)) {
      let parts;
      try { parts = JSON.parse(key); } catch { continue; }
      if (Array.isArray(parts) && parts.length === 2 && boundedString(parts[0], 24)
        && boundedString(parts[1], Core.MAX_TEXT) && fresh(entry, YEAR)
        && boundedString(entry.value, 2000)) deepseek.set(key, entry);
    }
    const savedExtracts = saved(K.extracts);
    for (const entry of savedExtracts?.version === 1 && Array.isArray(savedExtracts.entries) ? savedExtracts.entries.slice(-50) : []) {
      // Entries without a source title (older builds) or without an answer
      // are dropped; they are cheap to ask again and may be stale.
      if (entry && Core.isSongKey(entry.videoId) && Number.isFinite(entry.at)
        && boundedString(entry.title, 300) && entry.title && boundedString(entry.artist, 200)
        && boundedString(entry.source, 1200) && entry.source) {
        extracts.set(entry.videoId, { at: entry.at, title: entry.title, artist: entry.artist, source: entry.source });
      }
    }
    for (const [id, entry] of pairs(saved(K.words)).slice(-60)) {
      if (!Number.isSafeInteger(id) || id <= 0 || id > 1e12 || !entry || !Number.isFinite(entry.ttl)) continue;
      if (!fresh(entry, entry.ttl) || !validTimingLines(entry.lines) || !boundedString(entry.source, 40)) continue;
      timing.set(id, { at: entry.at, ttl: entry.ttl, lines: entry.lines, source: entry.source });
    }
    const lookups = saved(K.lookup);
    for (const [id, entry] of pairs(lookups, 'records').slice(-100)) {
      const record = safeRecord(entry?.record);
      if (record && record.id === Number(id) && fresh(entry, 14 * DAY)) records.set(record.id, { at: entry.at, record });
    }
    for (const [key, entry] of pairs(lookups, 'queries').slice(-100)) {
      if (boundedString(key, 1000) && fresh(entry, DAY) && Array.isArray(entry.ids)
        && entry.ids.every(id => Number.isSafeInteger(id) && id > 0)) searches.set(key, { at: entry.at, ids: entry.ids.slice(0, 80) });
    }
    for (const [key, entry] of pairs(saved(K.googleCache)).slice(-500)) {
      let parts;
      try { parts = JSON.parse(key); } catch { continue; }
      if (Array.isArray(parts) && parts.length === 2 && parts[0] === 'ID'
        && boundedString(parts[1], Core.MAX_TEXT) && fresh(entry, YEAR)
        && boundedString(entry.value, Core.MAX_TEXT * 4) && entry.value.trim() && !/[\r\n]/.test(entry.value)) google.set(key, entry);
    }
    const genius = saved(K.genius);
    if (genius?.version === 1) {
      for (const [id, entry] of pairs(genius, 'songs').slice(-40)) {
        if (Number.isSafeInteger(id) && id > 0 && fresh(entry, 14 * DAY) && entry.data?.id === id
          && Array.isArray(entry.data.referents)) geniusSongs.set(id, entry);
      }
      for (const [key, entry] of pairs(genius, 'matches').slice(-200)) {
        if (!boundedString(key, 700) || !fresh(entry, YEAR) || !Number.isSafeInteger(entry.songId) || entry.songId < 0) continue;
        geniusMatches.set(key, entry.songId ? { at: entry.at, songId: entry.songId }
          : { at: entry.at, songId: 0, candidates: geniusChoices(entry.candidates) });
      }
      for (const [key, entry] of pairs(genius, 'picks').slice(-200)) {
        if (Core.isSongKey(key) && fresh(entry, YEAR) && Number.isSafeInteger(entry.songId) && entry.songId > 0) geniusPicks.set(key, entry);
      }
    }
  }

  /* ---------------------------------------------------------- legacy songs */

  async function getPick(key) {
    const entry = picks.get(key);
    if (!fresh(entry, YEAR)) return null;
    return { ref: (entry.source || 'lrclib') + ':' + entry.id, source: 'user', at: entry.at };
  }
  async function setPick(key, pick) {
    if (!Core.isSongKey(key)) return invalid();
    if (pick === null) return picks.delete(key) ? savePicks() : ok();
    const ref = parseRef(pick?.ref);
    if (!ref) return invalid();
    picks.delete(key);
    picks.set(key, { id: ref.id, ...(ref.provider === 'lrclib' ? {} : { source: ref.provider }), at: Date.now() });
    trim(picks, 100);
    return savePicks();
  }

  async function getOffset(key) {
    const own = table => table && Object.hasOwn(table, key) ? table[key] : undefined;
    return own(W.settings.current().offsets) ?? own(Core.SHARED_OFFSETS) ?? 0;
  }
  // Offsets live in the settings, which hold YouTube video ids only.
  async function setOffset(key, seconds) {
    if (!Core.VIDEO_ID.test(key || '') || !(Number.isFinite(seconds) || seconds === null)) return invalid();
    const result = await W.settings.update({ offsets: { [key]: seconds } }, { broadcast: false });
    return result.ok ? ok() : result;
  }

  async function getExtract(key) {
    const entry = extracts.get(key);
    return entry ? { ...entry } : null;
  }
  async function putExtract(key, value) {
    if (!Core.isSongKey(key)) return invalid();
    if (value === null) return extracts.delete(key) ? saveExtracts() : ok();
    if (!boundedString(value?.title, 300) || !boundedString(value.artist, 200) || !boundedString(value.source, 1200)) return invalid();
    extracts.delete(key);
    extracts.set(key, { at: Date.now(), title: value.title, artist: value.artist, source: value.source });
    trim(extracts, 50);
    return saveExtracts();
  }

  async function setGeniusPick(key, pick) {
    geniusPicks.delete(key);
    if (pick !== null) {
      if (!Number.isSafeInteger(pick?.songId) || pick.songId <= 0) return invalid();
      geniusPicks.set(key, { at: Date.now(), songId: pick.songId });
    }
    return geniusSaver.now();
  }

  async function getSong(key) {
    if (!Core.isSongKey(key)) return null;
    const [pick, extract] = await Promise.all([getPick(key), getExtract(key)]);
    const offset = W.settings.current().offsets?.[key] ?? null;
    const geniusPick = geniusPicks.get(key);
    if (!pick && !extract && offset === null && !geniusPick) return null;
    return { key, pick, offset, extract, geniusPick: geniusPick ? { songId: geniusPick.songId, at: geniusPick.at } : null };
  }
  // The caches keep a song's pick, offset, extract and Genius pick; the rest
  // of a patch (names, length, the lyrics shown) has no place in them.
  async function patchSong(key, patch) {
    if (!Core.isSongKey(key) || !patch || typeof patch !== 'object') return invalid();
    const results = [];
    if ('pick' in patch) results.push(await setPick(key, patch.pick));
    if ('offset' in patch) results.push(await setOffset(key, patch.offset));
    if ('extract' in patch) results.push(await putExtract(key, patch.extract));
    if ('geniusPick' in patch) results.push(await setGeniusPick(key, patch.geniusPick));
    return firstFailure(results);
  }
  // The 0.6.3 caches know songs by key only.
  async function findByIdentity() { return []; }

  /* --------------------------------------------------------- legacy lyrics */

  async function getRecord(ref) {
    const parsed = parseRef(ref);
    if (!parsed) return null;
    if (parsed.provider !== 'lrclib') {
      const entry = elsewhere.get(ref);
      return fresh(entry, DAY) ? entry.entry : null;
    }
    const entry = records.get(parsed.id);
    if (!fresh(entry, 14 * DAY)) { records.delete(parsed.id); return null; }
    return entry.record;
  }
  function keepRecord(record) {
    records.delete(record.id);
    records.set(record.id, { at: Date.now(), record });
    trim(records, 100);
  }
  // An LRCLIB record in LRCLIB's shape, or another provider's lyrics as the
  // panel shows them.
  async function putRecord(ref, value) {
    const parsed = parseRef(ref);
    if (!parsed) return invalid();
    if (parsed.provider !== 'lrclib') {
      elsewhere.delete(ref);
      elsewhere.set(ref, { at: Date.now(), entry: value });
      trim(elsewhere, 30);
      return ok();
    }
    const record = safeRecord(value);
    if (!record || record.id !== parsed.id) return invalid();
    keepRecord(record);
    return lookupSaver.later();
  }

  async function getSearch(query) {
    const entry = searches.get(query);
    if (!fresh(entry, DAY)) return null;
    const results = await Promise.all(entry.ids.map(id => getRecord('lrclib:' + id)));
    return results.every(Boolean) ? { at: entry.at, results } : null;
  }
  async function putSearch(query, found) {
    const list = Array.isArray(found) ? found.slice(0, 80).map(safeRecord) : null;
    if (!boundedString(query, 1000) || !list || !list.every(Boolean)) return invalid();
    for (const record of list) keepRecord(record);
    searches.set(query, { at: Date.now(), ids: list.map(record => record.id) });
    return lookupSaver.later();
  }

  // { at, ttl, lines, source } as it was stored; the caller judges its age.
  async function getTiming(ref) {
    return timing.get(lrclibId(ref)) || null;
  }
  async function putTiming(ref, value) {
    const id = lrclibId(ref);
    if (!id || !value || !Number.isFinite(value.ttl) || !validTimingLines(value.lines ?? null)) return invalid();
    timing.delete(id);
    timing.set(id, { at: Number.isFinite(value.at) ? value.at : Date.now(), ttl: value.ttl,
      lines: value.lines ?? null, source: typeof value.source === 'string' ? value.source.slice(0, 40) : '' });
    // Over the limit, the oldest answer without word timing goes first: it
    // is cheap to ask again, a word-timed one is not.
    while (timing.size > 60) {
      let victim = oldest(timing);
      for (const [key, entry] of timing) if (!hasWords(entry)) { victim = key; break; }
      timing.delete(victim);
    }
    return value.ttl >= DAY ? saveTiming() : ok();
  }

  /* --------------------------------------------------------- legacy voices */

  function voiceSlot({ kind, lang, scope = '', text } = {}) {
    if (!boundedString(text, Core.MAX_TEXT)) return null;
    if (kind === 'romanization' && lang === ROMANIZATION && scope === '') {
      return { map: deepseek, key: JSON.stringify(['romaji', text]), provider: 'deepseek', size: 1000, saver: deepseekSaver };
    }
    if (kind !== 'translation' || lang !== 'id') return null;
    if (scope === '') return { map: google, key: JSON.stringify(['ID', text]), provider: 'google', size: 500, saver: googleSaver };
    const ref = parseRef(scope);
    if (!ref) return null;
    return { map: deepseek, key: JSON.stringify(['idc:' + (ref.provider === 'lrclib' ? ref.id : scope), text]),
      provider: 'deepseek', size: 1000, saver: deepseekSaver };
  }
  async function getVoice(voice) {
    const slot = voiceSlot(voice);
    const entry = slot?.map.get(slot.key);
    if (!fresh(entry, YEAR)) return null;
    return { value: entry.value, provider: slot.provider, model: slot.provider === 'deepseek' ? MODEL : '', at: entry.at };
  }
  async function putVoice(voice) {
    const slot = voiceSlot(voice);
    if (!slot || typeof voice.value !== 'string') return invalid();
    slot.map.delete(slot.key);
    slot.map.set(slot.key, { at: Date.now(), value: voice.value });
    trim(slot.map, slot.size);
    return slot.saver.later();
  }

  /* --------------------------------------------------------- legacy genius */

  // 'song:<id>' → { data, translated }, 'match:<JSON [title, artist]>' →
  // { songId, candidates? }; both answered as { at, value }.
  async function getGenius(key) {
    const song = /^song:(\d{1,15})$/.exec(key);
    if (song) {
      const entry = geniusSongs.get(Number(song[1]));
      return entry ? { at: entry.at, value: { data: entry.data, translated: entry.id || null } } : null;
    }
    const entry = typeof key === 'string' && key.startsWith('match:') ? geniusMatches.get(key.slice(6)) : null;
    if (!entry) return null;
    return { at: entry.at, value: entry.songId ? { songId: entry.songId } : { songId: 0, candidates: entry.candidates || [] } };
  }
  async function putGenius(key, value) {
    const song = /^song:(\d{1,15})$/.exec(key);
    if (song && value?.data && typeof value.data === 'object') {
      const id = Number(song[1]);
      const previous = geniusSongs.get(id);
      // A translation added to a page already kept leaves its age and place.
      if (previous && previous.data === value.data) {
        if (value.translated) previous.id = value.translated;
        else delete previous.id;
      } else {
        geniusSongs.delete(id);
        geniusSongs.set(id, { at: Date.now(), data: value.data, ...(value.translated ? { id: value.translated } : {}) });
        trim(geniusSongs, 40);
      }
      return geniusSaver.later();
    }
    const match = typeof key === 'string' && key.startsWith('match:') ? key.slice(6) : '';
    if (!boundedString(match, 700) || !match || !Number.isSafeInteger(value?.songId) || value.songId < 0) return invalid();
    geniusMatches.delete(match);
    geniusMatches.set(match, value.songId ? { at: Date.now(), songId: value.songId }
      : { at: Date.now(), songId: 0, candidates: geniusChoices(value.candidates) });
    return geniusSaver.later();
  }

  /* ---------------------------------------------------- legacy maintenance */

  // Everything kept for the given lyrics and line texts, and every search:
  // the reset of one song. Searches are cheap to repeat and may have been
  // answered wrongly.
  async function forget({ refs = [], texts = [] } = {}) {
    const parsed = refs.map(parseRef).filter(Boolean);
    const operations = ['romaji', 'id', ...parsed.map(ref => 'idc:' + (ref.provider === 'lrclib' ? ref.id : ref.provider + ':' + ref.id))];
    let dropped = false;
    for (const text of texts) {
      for (const operation of operations) dropped = deepseek.delete(JSON.stringify([operation, text])) || dropped;
      dropped = google.delete(JSON.stringify(['ID', text])) || dropped;
    }
    const saves = dropped ? [deepseekSaver.now(), googleSaver.now()] : [];
    for (const ref of parsed) {
      if (ref.provider !== 'lrclib') { elsewhere.delete(ref.provider + ':' + ref.id); continue; }
      if (timing.delete(ref.id)) saves.push(saveTiming());
      records.delete(ref.id);
    }
    searches.clear();
    saves.push(lookupSaver.now());
    return firstFailure(await Promise.all(saves));
  }

  // The LRCLIB lyrics of songs played in this browser, as far as the caches
  // tell: translated, picked by hand, or checked for word timing.
  async function playedRefs() {
    const ids = new Set();
    for (const key of deepseek.keys()) {
      try { const match = /^idc:(\d{1,12})$/.exec(JSON.parse(key)[0]); if (match) ids.add(Number(match[1])); } catch { /* not a translation */ }
    }
    for (const entry of picks.values()) if (!entry.source) ids.add(entry.id);
    for (const id of timing.keys()) ids.add(id);
    return [...ids].map(id => 'lrclib:' + id);
  }

  async function counts() {
    let romanizations = 0;
    for (const key of deepseek.keys()) if (key.startsWith('["romaji",')) romanizations++;
    return {
      songs: new Set([...picks.keys(), ...extracts.keys(), ...geniusPicks.keys()]).size,
      lyrics: records.size + elsewhere.size,
      timing: Array.from(timing.values()).filter(entry => entry.lines).length,
      voices: deepseek.size + google.size,
      romanizations,
      translations: deepseek.size - romanizations + google.size,
      searches: searches.size,
      genius: geniusSongs.size + geniusMatches.size,
      fonts: 0,
    };
  }

  const legacy = {
    getSong, patchSong, findByIdentity, getPick, setPick, getOffset, setOffset,
    getRecord, putRecord, getTiming, putTiming, getVoice, putVoice,
    getGenius, putGenius, getSearch, putSearch, getExtract, putExtract,
    forget, playedRefs, counts,
  };

  /* --------------------------------------------------------------- facade */

  let chosen = null;      // the backend in use, once known
  let choosing = null;
  let lastError = null;   // { code, message, at }
  let legacyLoaded = false;

  function choose() {
    choosing ??= W.library.open().then(backend => { chosen = backend; }, error => {
      lastError = { ...W.library.describe(error), at: Date.now() };
      console.warn('Inori Lyrics: the song library did not open; song data stays in chrome.storage for now', error);
      chosen = legacy;
    });
    return choosing;
  }
  async function use() {
    await choose();
    if (chosen === legacy && !legacyLoaded) {
      legacyLoaded = true;
      loadLegacy();
    }
    return chosen;
  }

  const read = name => async (...args) => (await use())[name](...args);
  // A failed save is remembered for health(); a request that was not valid
  // is the caller's mistake, not the storage's. What a run without the
  // library saves is marked, so the library takes it in when it opens again.
  let marked = false;
  const write = name => async (...args) => {
    const backend = await use();
    const result = await backend[name](...args);
    if (result?.ok === false && result.error?.code !== 'invalid') lastError = { ...result.error, at: Date.now() };
    if (result?.ok && backend === legacy && !marked) {
      marked = true;
      await W.store.save({ [K.libraryDegraded]: { at: Date.now() } });
    }
    return result;
  };

  async function health() {
    return { backend: chosen && chosen !== legacy ? 'library' : 'legacy', error: lastError, migrated: W.library.migrated() };
  }
  // Chooses the backend now and answers health().
  async function open() {
    await choose();
    return health();
  }

  W.cache = {
    getSong: read('getSong'), patchSong: write('patchSong'), findByIdentity: read('findByIdentity'),
    getPick: read('getPick'), setPick: write('setPick'), getOffset: read('getOffset'), setOffset: write('setOffset'),
    getRecord: read('getRecord'), putRecord: write('putRecord'), getTiming: read('getTiming'), putTiming: write('putTiming'),
    getVoice: read('getVoice'), putVoice: write('putVoice'), getGenius: read('getGenius'), putGenius: write('putGenius'),
    getSearch: read('getSearch'), putSearch: write('putSearch'), getExtract: read('getExtract'), putExtract: write('putExtract'),
    forget: write('forget'), playedRefs: read('playedRefs'), counts: read('counts'),
    health, open,
  };
})();
