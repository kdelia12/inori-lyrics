/* Storage: a snapshot of chrome.storage.local, read once at start-up and kept
   current by every save, and one write queue so saves land in order. A save
   resolves { ok: true } or { ok: false, error: { code: 'quota' | 'unknown',
   message } }; a failed write is logged and handed to the caller, never
   dropped. The message is the one the settings page shows. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const state = Object.create(null);
  let tail = Promise.resolve();

  W.onStart('open', async () => {
    // Content scripts are deliberately excluded, even though the bridge token
    // itself lives only in a private bundled file and worker memory.
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    Object.assign(state, await chrome.storage.local.get(null));
  });

  function failed(error) {
    const detail = String(error?.message || error || 'unknown error');
    const code = /quota/i.test(detail) ? 'quota' : 'unknown';
    console.error('Inori Lyrics: saving to chrome.storage failed (' + code + '): ' + detail);
    return { ok: false, error: { code, message: InoriI18n.t('common.saveError.' + code) } };
  }

  function save(values) {
    Object.assign(state, values);
    const write = tail.then(() => chrome.storage.local.set(values)).then(() => ({ ok: true }), failed);
    tail = write;
    return write;
  }

  // A save that waits `delay` ms for more changes before writing; now()
  // writes at once. Both resolve with the result of the write that carried
  // the change.
  function saver(build, delay) {
    let timer = null;
    let waiting = [];
    function now() {
      clearTimeout(timer);
      timer = null;
      const settled = waiting;
      waiting = [];
      const result = save(build());
      for (const resolve of settled) resolve(result);
      return result;
    }
    function later() {
      clearTimeout(timer);
      timer = setTimeout(now, delay);
      return new Promise(resolve => waiting.push(resolve));
    }
    return { now, later };
  }

  W.store = { peek: key => state[key], save, saver };
})();
