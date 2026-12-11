/* A shared copy can carry its sender's saved songs in shared-data.json:
   lyric picks, timing offsets, word timing, translations and romanization.
   Each file is merged once, before anything reads song data. Entries already
   saved in this browser win, and every entry is checked as this browser's
   own are. The file can be megabytes, and the worker starts often: the small
   shared-data-id.json beside it names it, so a file already merged is not
   read again. Copies built before that file existed are read every time.

   Version 2 holds a library export of kind 'share'; version 1 the sender's
   0.6 caches. Both go into the song library (worker/library.js), which
   remembers the id. When the library cannot open, version 1 is merged into
   the 0.6.3 caches as before, and the id is kept in chrome.storage. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const K = W.KEYS;
  const { boundedString } = W.util;

  // Into the 0.6.3 caches.
  async function mergeLegacy(shared) {
    const stored = key => W.store.peek(key);
    const data = shared.data;
    const values = { [K.sharedImport]: shared.id };
    const list = (value, field) => value?.version === 1 && Array.isArray(value[field]) ? value[field] : null;
    const pairKey = item => Array.isArray(item) ? JSON.stringify(item[0]) : '';
    // Shared entries go first: lists are cut from the oldest end, so this
    // browser's own entries are the last to go.
    const merged = (incoming, own, keyOf) => {
      const seen = new Set(own.map(keyOf));
      return [...incoming.filter(item => !seen.has(keyOf(item))), ...own];
    };
    const mergeStored = (key, field = 'entries', keyOf = pairKey) => {
      const incoming = list(data[key], field);
      if (!incoming) return;
      const current = list(stored(key), field) ? stored(key) : { version: 1 };
      values[key] = { ...current, version: 1, [field]: merged(incoming, current[field] || [], keyOf) };
    };
    mergeStored(K.lookup, 'records');
    mergeStored(K.words);
    mergeStored(K.selections);
    mergeStored(K.deepseekCache);
    mergeStored(K.googleCache);
    mergeStored(K.extracts, 'entries', item => item?.videoId || '');
    // The romanization and DeepL caches are kept as JSON text, and their
    // providers drop the whole text when it is over their size limit (two
    // bytes per character). Shared entries are left out, oldest first, until
    // the merged text fits; this browser's own entries always stay.
    const textLimits = { [K.latinCache]: 256 * 1024, [K.deeplCache]: 512 * 1024 };
    for (const [key, limit] of Object.entries(textLimits)) {
      let incoming;
      let own;
      try { incoming = list(JSON.parse(data[key]), 'entries'); } catch { continue; }
      try { own = list(JSON.parse(stored(key)), 'entries'); } catch { own = null; }
      if (!incoming) continue;
      const entries = merged(incoming, own || [], pairKey);
      const sizes = entries.map(entry => JSON.stringify(entry).length + 1);
      let total = JSON.stringify({ version: 1, entries: [] }).length + sizes.reduce((sum, size) => sum + size, 0);
      let first = 0;
      const sharedCount = entries.length - (own || []).length;
      while (first < sharedCount && total * 2 > limit) total -= sizes[first++];
      if (total * 2 <= limit) values[key] = JSON.stringify({ version: 1, entries: entries.slice(first) });
    }
    const offsets = data[K.settings]?.offsets;
    if (offsets && typeof offsets === 'object' && !Array.isArray(offsets)) {
      const current = stored(K.settings) && typeof stored(K.settings) === 'object' ? stored(K.settings) : {};
      values[K.settings] = { ...current, offsets: { ...offsets, ...(current.offsets || {}) } };
    }
    await W.store.save(values);
  }

  const inLibrary = async () => (await W.cache.open()).backend === 'library';
  // Whether the file with this id was merged before, into either place.
  const mergedBefore = async id => W.store.peek(K.sharedImport) === id
    || (await inLibrary() && await W.library.sharedImport() === id);

  async function importSharedData() {
    try {
      const marker = await W.net.fetchJson(chrome.runtime.getURL('shared-data-id.json'), {}, 2000, 1024);
      if (boundedString(marker?.id, 80) && await mergedBefore(marker.id)) return;
    } catch { /* no marker: an older copy */ }
    let shared;
    try { shared = await W.net.fetchJson(chrome.runtime.getURL('shared-data.json'), {}, 5000, 16 * 1024 * 1024); }
    catch { return; }
    if (![1, 2].includes(shared?.version) || !boundedString(shared.id, 80) || !shared.data || typeof shared.data !== 'object') return;
    try {
      if (await mergedBefore(shared.id)) return;
      if (await inLibrary()) {
        console.info('Inori Lyrics: merged the shared songs', await W.library.importShared(shared));
        return;
      }
    } catch (error) {
      console.error('Inori Lyrics: merging the shared songs into the library failed', error);
      return;
    }
    if (shared.version === 1) await mergeLegacy(shared);
  }

  W.onStart('import', importSharedData);
})();
