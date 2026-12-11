/* Sites: whom the worker trusts, what runs on which site, and the end of a
   tab's lyric job once the tab leaves the enabled sites.

   A sender is our own extension page, or a content script on a site
   InoriSites knows and settings.sites has on. The manifest carries the
   content scripts of YouTube and YouTube Music; every other site gets its
   scripts registered here while its switch is on, so a site
   that is switched off loads nothing at all:
     '<site>-main'  page-media.js in the page world at document_start
     '<site>'       the manifest's isolated list at document_idle
   The registrations are brought in line at every start of the worker, on
   install and update, and whenever settings.sites changes. Tabs already
   open on a site that was just switched on get the scripts when reloaded. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const PAGE_BRIDGE = 'page-media.js';

  const ownPage = value => {
    try { const url = new URL(value); return url.protocol === 'chrome-extension:' && url.hostname === chrome.runtime.id; }
    catch { return false; }
  };
  // The InoriSites entry for an address on an enabled site, else null.
  function enabledSite(url) {
    const site = InoriSites.siteForUrl(url);
    return site && InoriSites.isEnabled(W.settings.current(), site.id) ? site : null;
  }

  // 'page', 'content' or null for a runtime message sender. An
  // extension page opened in a tab is still a page.
  function senderKind(sender) {
    if (sender?.id !== chrome.runtime.id) return null;
    if (ownPage(sender.url)) return 'page';
    if (Number.isInteger(sender.tab?.id) && enabledSite(sender.url)) return 'content';
    return null;
  }

  chrome.tabs.onUpdated.addListener((tabId, change) => {
    // YouTube rewrites the address of a page that keeps playing (playlist,
    // time and tracking parameters). Only leaving the enabled sites ends the
    // job here; a real track change is cancelled by the page itself.
    if (change.url && !enabledSite(change.url)) W.jobs.cancel(tabId);
  });

  // The isolated list of the manifest's YouTube entry, and the sites whose
  // pages no manifest entry covers.
  function fromManifest() {
    const entries = chrome.runtime.getManifest().content_scripts || [];
    const covered = new Set(entries.flatMap(entry => entry.matches || []));
    const youtube = InoriSites.matchesFor(['youtube'])[0];
    const isolated = entries.find(entry => entry.world !== 'MAIN' && entry.matches?.includes(youtube))?.js || [];
    const sites = InoriSites.SITES.filter(site => !site.matches.some(pattern => covered.has(pattern)));
    return { isolated, sites };
  }

  // The scripts that should be registered for these settings.
  function wanted(settings) {
    const { isolated, sites } = fromManifest();
    return sites.filter(site => InoriSites.isEnabled(settings, site.id)).flatMap(site => [
      { id: `${site.id}-main`, matches: [...site.matches], js: [PAGE_BRIDGE], runAt: 'document_start', world: 'MAIN' },
      { id: site.id, matches: [...site.matches], js: [...isolated], runAt: 'document_idle', world: 'ISOLATED' },
    ]);
  }

  const sameList = (a = [], b = []) => a.length === b.length && a.every((value, index) => value === b[index]);
  const sameScript = (registered, script) => sameList(registered.matches, script.matches) && sameList(registered.js, script.js)
    && registered.runAt === script.runAt && (registered.world || 'ISOLATED') === script.world;

  // Registers what is missing or changed and unregisters what is no longer
  // wanted. Only the ids of our sites are touched.
  async function apply() {
    await W.ready;
    const scripts = new Map(wanted(W.settings.current()).map(script => [script.id, script]));
    const ours = new Set(fromManifest().sites.flatMap(site => [site.id, `${site.id}-main`]));
    const registered = (await chrome.scripting.getRegisteredContentScripts()).filter(script => ours.has(script.id));
    const stale = registered.filter(script => !scripts.has(script.id) || !sameScript(script, scripts.get(script.id)));
    if (stale.length) await chrome.scripting.unregisterContentScripts({ ids: stale.map(script => script.id) });
    const kept = new Set(registered.filter(script => !stale.includes(script)).map(script => script.id));
    const missing = [...scripts.values()].filter(script => !kept.has(script.id));
    if (missing.length) await chrome.scripting.registerContentScripts(missing);
  }

  // One update at a time; the promise settles once the registrations match
  // the settings of the latest call.
  let queue = Promise.resolve();
  function sync() {
    queue = queue.then(apply).catch(error => console.warn('Inori Lyrics: the site scripts could not be registered', error));
    return queue;
  }

  W.on('installed', sync);
  W.on('settings-changed', ({ previous, settings }) => {
    if (InoriSites.SITES.some(site => InoriSites.isEnabled(previous, site.id) !== InoriSites.isEnabled(settings, site.id))) sync();
  });
  W.ready.then(sync, () => {});

  W.sites = { senderKind, enabledSite, sync };
})();
