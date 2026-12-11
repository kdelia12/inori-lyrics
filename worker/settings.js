/* Settings: the worker's copy of the settings (InoriSettings), changed only
   by patches. A patch is merged, saved with every 0.6.3 key written back
   (legacyView) and confirmed only once the save landed. Tabs on enabled
   sites hear what changed, except keys that belong to one tab (where the
   panel stands, whether it is open). */
(() => {
  'use strict';
  const W = self.InoriWorker;
  let settings = InoriSettings.fresh(navigator.language);

  const useLanguage = () => InoriI18n.setLang(InoriI18n.resolve(settings.uiLang, navigator.language));

  // Migrated settings are not written back here: the stored object keeps
  // its 0.6.3 shape until the first change.
  W.onStart('load', () => {
    settings = InoriSettings.migrate(W.store.peek(W.KEYS.settings), navigator.language).settings;
    useLanguage();
  });

  // A site switched off by the patch still hears it, so its page can put
  // the panel away.
  async function broadcast(previous, next, patch) {
    const sites = InoriSites.SITES.filter(site => InoriSites.isEnabled(previous, site.id) || InoriSites.isEnabled(next, site.id));
    const url = InoriSites.matchesFor(sites.map(site => site.id));
    if (!url.length) return;
    const tabs = await chrome.tabs.query({ url });
    const message = { type: 'INORI_SETTINGS_CHANGED', changed: Object.keys(patch), patch };
    await Promise.allSettled(tabs.filter(tab => Number.isInteger(tab.id)).map(tab =>
      chrome.tabs.sendMessage(tab.id, message, { frameId: 0 })));
  }

  // Resolves { ok: true, settings } once saved, or { ok: false, error }
  // with the settings as they were.
  async function update(patch, { broadcast: announce = true } = {}) {
    const previous = settings;
    const next = InoriSettings.merge(previous, patch);
    const { patch: changes, broadcastPatch } = InoriSettings.diff(previous, next);
    if (!Object.keys(changes).length) return { ok: true, settings: previous };
    // Assigned at once, so a patch sent while this one is saving builds on it.
    settings = next;
    const saved = await W.store.save({ [W.KEYS.settings]: InoriSettings.legacyView(next) });
    if (!saved.ok) {
      if (settings === next) settings = previous;
      return saved;
    }
    useLanguage();
    if (announce && Object.keys(broadcastPatch).length) {
      await broadcast(previous, next, broadcastPatch).catch(error => console.warn('Inori Lyrics: settings broadcast failed', error));
    }
    W.emit('settings-changed', { previous, settings: next, patch: changes });
    return { ok: true, settings: next };
  }

  // What a page on a music site may change: what its panel changes itself.
  // The AI address, the provider and the sites are left to the settings
  // page, so a page cannot send a saved key somewhere else.
  const CONTENT_KEYS = Object.freeze(['primary', 'display', 'dock', 'panelOpen', 'look', 'floatScale', 'research',
    'researchLayout', 'position', 'size', 'subsLift', 'perSite']);
  const contentPatch = patch => patch && typeof patch === 'object' && !Array.isArray(patch)
    ? Object.fromEntries(Object.entries(patch).filter(([key]) => CONTENT_KEYS.includes(key))) : patch;

  W.router.on('INORI_GET_SETTINGS', () => ({ ok: true, settings }), { from: 'any' });
  // 0.6.3 pages send { settings }; merge reads it the same way.
  W.router.on('INORI_SET_SETTINGS', (message, _sender, { kind }) => {
    const patch = message.patch ?? message.settings;
    return update(kind === 'content' ? contentPatch(patch) : patch);
  }, { from: 'any' });

  W.settings = { current: () => settings, update };
})();
