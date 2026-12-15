/* The router: every runtime message is checked against its sender and handed to the handler a module registered with router.on. Also
   the built-in messages, the browser's listeners (shortcuts, the toolbar
   button, closed tabs, install and update) and the start of the worker.
   Loaded last, once every module has registered itself. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const BUILD = '0.7.4';
  const SESSION_KEY = /^glass:[A-Za-z0-9:._-]{1,100}$/;
  const OPTIONS_HASH = /^#[a-z-]{1,32}$/;
  const COMMANDS = ['toggle-lyrics', 'lyrics-later', 'lyrics-sooner', 'toggle-research'];
  const invalid = () => W.util.failure('invalid', InoriI18n.t('worker.invalid'));
  const denied = () => ({ ok: false, error: InoriI18n.t('worker.denied') });

  // The sender is judged after start-up, since the sites a content script
  // may run on are in the settings.
  async function dispatch(message, sender) {
    await W.ready;
    const kind = W.sites.senderKind(sender);
    const route = W.router.route(message.type);
    if (!kind || (route && route.from !== 'any' && route.from !== kind)) return { response: denied(), later: [] };
    if (!route) return { response: { ok: false, error: InoriI18n.t('worker.unknown') }, later: [] };
    const later = [];
    const response = await route.handler(message, sender, { kind, after: task => later.push(task) });
    return { response, later };
  }

  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (!message || typeof message !== 'object' || typeof message.type !== 'string') {
      respond(denied()); return false;
    }
    dispatch(message, sender).then(({ response, later }) => {
      respond(response);
      // Work a handler deferred runs once its reply is on its way.
      for (const task of later) setTimeout(task, 0);
    }).catch(error => respond({ ok: false, requestId: message.requestId,
      error: W.util.statusFor(error, 'lookup'), retry: Core.transientFailure(error) }));
    return true;
  });

  W.router.on('INORI_PING', () => ({ ok: true, version: chrome.runtime.getManifest().version, build: BUILD }), { from: 'any' });

  // Small state that lives as long as the browser session ('glass:' keys).
  W.router.on('INORI_SESSION_GET', async message => {
    if (!SESSION_KEY.test(message.key || '')) return invalid();
    const stored = await chrome.storage.session.get(message.key);
    return { ok: true, value: stored[message.key] ?? null };
  }, { from: 'any' });
  W.router.on('INORI_SESSION_SET', async message => {
    if (!SESSION_KEY.test(message.key || '')) return invalid();
    if (message.value === null || message.value === undefined) {
      await chrome.storage.session.remove(message.key);
      return { ok: true };
    }
    let size;
    try { size = JSON.stringify(message.value).length; } catch { return invalid(); }
    if (size > 8192) return invalid();
    await chrome.storage.session.set({ [message.key]: message.value });
    return { ok: true };
  }, { from: 'any' });

  // A hash opens one section of the settings page, for example #tampilan.
  W.router.on('INORI_OPEN_OPTIONS', async message => {
    if (OPTIONS_HASH.test(message.hash || '')) await chrome.tabs.create({ url: chrome.runtime.getURL('options.html' + message.hash) });
    else await chrome.runtime.openOptionsPage();
    return { ok: true };
  }, { from: 'any' });

  // Keyboard shortcuts (Alt+L, Alt+comma, Alt+period, Alt+R by default; the
  // viewer can change them at edge://extensions/shortcuts) go to the active tab.
  chrome.commands?.onCommand?.addListener((command, tab) => {
    if (!Number.isInteger(tab?.id) || !COMMANDS.includes(command)) return;
    void chrome.tabs.sendMessage(tab.id, { type: 'INORI_COMMAND', command }, { frameId: 0 }).catch(() => {});
  });
  chrome.action.onClicked.addListener(tab => {
    if (!Number.isInteger(tab?.id)) return;
    // Sending the fixed event needs no broad tabs permission; only our own
    // content scripts can receive it.
    void chrome.tabs.sendMessage(tab.id, { type: 'INORI_TOGGLE' }, { frameId: 0 }).catch(() => {});
  });
  chrome.tabs.onRemoved.addListener(tabId => W.emit('tab-removed', tabId));

  const parts = version => String(version || '0').split('.').map(part => parseInt(part, 10) || 0);
  function below(version, than) {
    const a = parts(version);
    const b = parts(than);
    for (let index = 0; index < Math.max(a.length, b.length); index++) {
      if ((a[index] || 0) !== (b[index] || 0)) return (a[index] || 0) < (b[index] || 0);
    }
    return false;
  }
  // A new install meets the welcome page; an update from before 0.7.0 meets
  // what is new, once.
  async function welcome(details) {
    if (details?.reason === 'install') {
      await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') });
      return;
    }
    const version = chrome.runtime.getManifest().version;
    if (details?.reason !== 'update' || !below(details.previousVersion, '0.7.0') || below(version, '0.7.0')) return;
    await W.ready;
    if (W.store.peek(W.KEYS.welcome)) return;
    await W.store.save({ [W.KEYS.welcome]: { at: Date.now(), version } });
    await chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html#baru') });
  }
  // A new install or a new version of the extension, not a browser update.
  chrome.runtime.onInstalled?.addListener?.(details => {
    void welcome(details).catch(error => console.warn('Inori Lyrics: the welcome page did not open', error));
    W.emit('installed', details);
  });

  W.start();
  W.ready.catch(error => console.error('Inori Lyrics: the worker did not start', error));
})();
