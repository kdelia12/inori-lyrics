/* Inori Lyrics: menus. The display-mode menu opens from the
   panel's header and from the entry the site adapter puts in the player's
   own menu (installMenu). It offers what the site can do, then the
   annotations and the settings, which Spotify and SoundCloud have no other
   way to reach. Other short lists, such as the subtitle styles of the
   capsule, use the same glass menu. It has its own host and shadow root,
   styled by the look, so it opens over the page, inside a fullscreen player
   and in the floating window alike. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const I18n = globalThis.InoriI18n;
  const t = key => I18n.t(key);

  I18n.define('menu', {
    id: {
      label: 'Cara menampilkan lirik',
      panel: 'Panel',
      dock: 'Tempel di samping',
      subs: 'Subtitle di video',
      bar: 'Bilah di atas pemutar',
      pip: 'Jendela mengambang',
      research: 'Anotasi Genius',
      settings: 'Pengaturan…',
    },
    en: {
      label: 'Display mode',
      panel: 'Panel',
      dock: 'Dock beside the video',
      subs: 'Subtitles on the video',
      bar: 'Bar above the player',
      pip: 'Floating window',
      research: 'Genius annotations',
      settings: 'Settings…',
    },
  });

  const PRODUCT = 'Inori Lyrics';
  // The lens map's corner radius for menus.
  const RADIUS = 14;
  const GAP = 6;
  const EDGE = 8;

  // The entries of the display-mode menu, from the site's capabilities.
  // state: { mode: 'panel' | 'dock' | 'subs' | 'pip', research, pipAvailable }.
  // A site without video shows its caption as a bar above the player.
  function items(capabilities = {}, state = {}) {
    const modes = ['panel'];
    if (capabilities.dock) modes.push('dock');
    if (capabilities.video) modes.push('subs');
    else if (capabilities.bar) modes.push('bar');
    if (state.pipAvailable) modes.push('pip');
    const current = state.mode === 'subs' && !capabilities.video ? 'bar' : state.mode;
    return [
      ...modes.map(id => ({ id, label: t(`menu.${id}`), role: 'menuitemradio', checked: id === current })),
      { divider: true },
      { id: 'research', label: t('menu.research'), role: 'menuitemcheckbox', checked: state.research === true },
      { id: 'settings', label: t('menu.settings'), role: 'menuitem' },
    ];
  }

  let host = null;
  let styled = false;
  let list = null;
  let scrim = null;
  let open = null;

  function build() {
    const { el } = Inori;
    host = el('div', 'menu-host');
    host.id = 'inori-mode-menu';
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });
    // The size is known only once the stylesheets apply.
    Inori.appearance.style(shadow, 'lyrics').then(() => {
      styled = true;
      if (open) { place(); focusChoice(); }
    });
    list = el('div', 'menu glass');
    list.dataset.surface = 'menu';
    list.setAttribute('role', 'menu');
    // The glass module keeps the scrim it finds at registration, so every
    // opening reuses this one.
    scrim = el('div', 'scrim');
    scrim.setAttribute('aria-hidden', 'true');
    list.append(scrim);
    shadow.append(list);
    Inori.glass.register(list, { surface: 'menu', radius: RADIUS, backdrop: 'auto' });
    Inori.appearance.attach(host);
    // Keys and clicks in the menu belong to it, not to the site.
    for (const name of ['click', 'keyup', 'pointerdown', 'wheel']) list.addEventListener(name, event => event.stopPropagation());
    list.addEventListener('keydown', event => {
      event.stopPropagation();
      const entries = [...list.querySelectorAll('.menu-item')];
      const at = entries.indexOf(shadow.activeElement);
      const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: entries.length - 1 }[event.key];
      if (move !== undefined) {
        entries[(move + entries.length) % entries.length]?.focus();
        event.preventDefault();
      } else if (event.key === 'Escape') {
        close(true);
        event.preventDefault();
      } else if (event.key === 'Tab') close(false);
    });
  }

  // A click outside, a resize or a scroll of the page closes the menu.
  const outside = event => { if (open && !event.composedPath().includes(host)) close(false); };
  const dismiss = () => close(false);

  // focusOpener: put the keyboard back on the control that opened it.
  function close(focusOpener = false) {
    if (!open) return;
    const { opener, doc } = open;
    open = null;
    host.hidden = true;
    doc.removeEventListener('pointerdown', outside, true);
    doc.defaultView.removeEventListener('resize', dismiss);
    doc.defaultView.removeEventListener('blur', dismiss);
    if (opener) {
      opener.setAttribute('aria-expanded', 'false');
      if (focusOpener) opener.focus({ preventScroll: true });
    }
  }

  // anchor: the control that opens the menu, or the rect of an entry in
  // the site's own menu. label: the menu's name. entries: as items()
  // returns them, with label already in words. pick(id): what a choice does.
  // heading: shows the product name first, for a menu opened from the site's menu.
  function show(anchor, { label, entries, pick, heading = false }) {
    if (!host) build();
    close(false);
    const { el } = Inori;
    const opener = anchor?.nodeType === 1 ? anchor : null;
    const doc = opener?.ownerDocument || document;
    const view = doc.defaultView;
    list.setAttribute('aria-label', label);
    const children = [scrim];
    if (heading) {
      const title = el('div', 'menu-heading');
      title.setAttribute('aria-hidden', 'true');
      const mark = el('span', 'mark');
      mark.append(el('span'), el('span'), el('span'));
      title.append(mark, el('span', '', PRODUCT));
      children.push(title);
    }
    for (const entry of entries) {
      if (entry.divider) {
        const divider = el('div', 'menu-divider');
        divider.setAttribute('role', 'separator');
        children.push(divider);
        continue;
      }
      const item = Inori.textButton('menu-item', '', () => { close(true); pick(entry.id); });
      item.setAttribute('role', entry.role || 'menuitem');
      if (entry.role === 'menuitemradio' || entry.role === 'menuitemcheckbox') item.setAttribute('aria-checked', String(entry.checked === true));
      item.dataset.item = entry.id;
      item.append(el('span', 'menu-label', entry.label));
      children.push(item);
    }
    list.replaceChildren(...children);
    // In fullscreen only the fullscreen element's subtree is drawn.
    const root = doc.fullscreenElement || doc.body || doc.documentElement;
    if (host.parentNode !== root) root.append(host);
    host.hidden = false;
    open = { opener, anchor, doc };
    place();
    opener?.setAttribute('aria-expanded', 'true');
    doc.addEventListener('pointerdown', outside, true);
    view.addEventListener('resize', dismiss);
    view.addEventListener('blur', dismiss);
    focusChoice();
  }

  // The keyboard starts on the current choice, else on the first entry.
  const focusChoice = () => (list.querySelector('[aria-checked="true"]') || list.querySelector('.menu-item'))?.focus({ preventScroll: true });

  // Below the opener, right edges aligned, or above it when there is more
  // room there; within the window.
  function place() {
    if (!styled) return;
    const { opener, anchor, doc } = open;
    const view = doc.defaultView;
    const rect = opener ? opener.getBoundingClientRect() : anchor;
    const width = list.offsetWidth;
    const height = list.offsetHeight;
    const room = { below: view.innerHeight - (rect?.bottom ?? 0), above: rect?.top ?? 0 };
    const x = rect?.width ? Math.min(rect.right - width, view.innerWidth - width - EDGE) : (view.innerWidth - width) / 2;
    const y = !rect?.width ? 100 : room.below >= height + GAP + EDGE || room.below >= room.above ? rect.bottom + GAP : rect.top - height - GAP;
    host.style.left = `${Math.round(Math.max(EDGE, x))}px`;
    host.style.top = `${Math.round(Math.max(EDGE, Math.min(y, view.innerHeight - height - EDGE)))}px`;
  }

  // The display-mode menu. ctx: capabilities, state() (as items() takes
  // it), choose(id), and heading for the site's own menu.
  function openModes(anchor, ctx, heading = false) {
    show(anchor, { label: t('menu.label'), entries: items(ctx.capabilities, ctx.state()), pick: ctx.choose, heading });
  }

  // The entry in the site's player menu, when the site has one. Returns the
  // handle of adapter.installMenu ({ refresh, uninstall }), or null.
  function install(adapter, ctx) {
    if (!adapter.capabilities.playerMenu) return null;
    return adapter.installMenu(anchor => openModes(anchor, ctx, true));
  }

  // Taken off the page, as when the site is switched off.
  function remove() {
    close(false);
    host?.remove();
  }

  Inori.menu = Object.freeze({ items, open: openModes, show, close, remove, install });
})();
