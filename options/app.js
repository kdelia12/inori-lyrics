/* Inori Lyrics settings page. InoriOptions holds the section and
   mount registries; the section files register themselves while they load,
   and the page is built once every deferred script has run.

     InoriOptions.section({ id, order, title, intro?, render(container, ctx) })
       id is the location hash (#tampilan); title and intro are InoriI18n keys.
     InoriOptions.mount(name, render(container, ctx))
       fills each [data-mount="name"] element a section renders.
     ctx = { settings, save(patch, slot?) -> Promise<{ ok, error }>, send(message), t,
             onSettings(fn), library: () => InoriLibrary.open(), ui }

   Each control saves on its own, awaits the worker's reply and shows
   "Tersimpan" or the real error next to itself; a failed
   save puts the control back to the stored value. Changes made elsewhere (the
   panel, another settings tab) arrive through chrome.storage.onChanged. The
   page is light or dark by the "Terang dan gelap" setting. */
(function (root) {
  'use strict';
  const I18n = root.InoriI18n;
  const { t } = I18n;

  const SETTINGS_KEY = 'inori:youtube:settings:v1';
  const MOUNTS = Object.freeze(['theme-editor', 'fonts', 'data', 'ai']);
  const SECTION_ID = /^[a-z][a-z0-9-]*$/;
  const UNREACHABLE = Object.freeze({ ok: false, error: Object.freeze({ code: 'unreachable' }) });
  const sections = new Map();
  const mounts = new Map();

  I18n.define('options', {
    id: {
      pageTitle: 'Pengaturan Inori Lyrics',
      tagline: 'Lirik yang berjalan mengikuti lagu, lengkap dengan cara baca dan terjemahannya.',
      sections: 'Bagian pengaturan',
      language: { label: 'Bahasa', auto: 'Otomatis', id: 'Indonesia', en: 'English' },
      scheme: { label: 'Terang dan gelap', dark: 'Gelap', light: 'Terang', system: 'Ikut sistem' },
      unreachable: 'Ekstensi tidak merespons. Muat ulang halaman ini, lalu coba lagi.',
      loadFailed: 'Pengaturan belum bisa dimuat.',
      reload: 'Muat ulang',
      sectionFailed: 'Bagian ini gagal dimuat: {message}',
    },
    en: {
      pageTitle: 'Inori Lyrics settings',
      tagline: 'Synced lyrics, with a reading and a translation, for whatever you’re playing.',
      sections: 'Settings sections',
      language: { label: 'Language', auto: 'Automatic', id: 'Indonesia', en: 'English' },
      scheme: { label: 'Light and dark', dark: 'Dark', light: 'Light', system: 'Match system' },
      unreachable: 'The extension isn’t responding. Reload this page, then try again.',
      loadFailed: 'The settings could not be loaded.',
      reload: 'Reload',
      sectionFailed: 'This section could not be loaded: {message}',
    },
  });

  /* ------------------------------------------------------------ registries */

  function section(definition) {
    const { id, order, title, intro, render } = definition ?? {};
    if (typeof id !== 'string' || !SECTION_ID.test(id) || !Number.isFinite(order) || typeof title !== 'string'
      || (intro !== undefined && typeof intro !== 'string') || typeof render !== 'function') {
      throw new TypeError('InoriOptions.section({ id, order, title, intro?, render })');
    }
    if (sections.has(id)) throw new Error(`The settings section "${id}" is registered twice`);
    sections.set(id, Object.freeze({ id, order, title, intro, render }));
  }

  function mount(name, render) {
    if (!MOUNTS.includes(name) || typeof render !== 'function') {
      throw new TypeError(`InoriOptions.mount(name, render): name is one of ${MOUNTS.join(', ')}`);
    }
    if (mounts.has(name)) throw new Error(`The settings mount "${name}" is registered twice`);
    mounts.set(name, render);
  }

  const ordered = () => [...sections.values()].sort((a, b) => a.order - b.order);

  // The section a location hash names; the first section when it names none.
  function sectionFor(hash) {
    const all = ordered();
    const wanted = String(hash ?? '').replace(/^#/, '');
    return (all.find(item => item.id === wanted) ?? all[0])?.id ?? null;
  }

  // 'system' follows the browser; anything unknown is dark, like the lyrics.
  const schemeOf = (pageScheme, systemLight) =>
    pageScheme === 'light' || (pageScheme === 'system' && systemLight === true) ? 'light' : 'dark';

  /* -------------------------------------------------------------- feedback */

  // What went wrong, in words: the worker's own text, or ours for a known code.
  function errorText(error) {
    if (typeof error === 'string' && error.trim()) return error.trim();
    const code = error?.code;
    if (code === 'quota' || code === 'blocked') return t('common.saveError.' + code);
    if (code === 'unreachable') return t('options.unreachable');
    if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim();
    return t('common.saveError.unknown');
  }

  const outcome = reply => reply?.ok === true
    ? { ok: true, text: t('common.saved') }
    : { ok: false, text: errorText(reply?.error) };

  // Writes an outcome into a feedback slot. "Tersimpan" fades by itself
  // (components.css); flipping data-pulse restarts the fade on every save.
  function showOutcome(slot, result) {
    slot.textContent = result.text;
    slot.className = 'feedback ' + (result.ok ? 'saved' : 'error');
    if (result.ok) slot.dataset.pulse = slot.dataset.pulse === 'a' ? 'b' : 'a';
    else delete slot.dataset.pulse;
  }

  // save(patch, slot): sends the patch, hands the stored settings to
  // `settled` (null when nothing was stored) and shows the outcome in the
  // slot. A slot shows only its newest save.
  function createSaver({ send, settled }) {
    const newest = new WeakMap();
    return async function save(patch, slot) {
      const ticket = {};
      if (slot) newest.set(slot, ticket);
      const reply = await send({ type: 'INORI_SET_SETTINGS', patch });
      const ok = reply?.ok === true;
      settled(ok && reply.settings ? reply.settings : null);
      if (slot && newest.get(slot) === ticket) showOutcome(slot, outcome(reply));
      return { ok, error: ok ? null : reply?.error ?? null };
    };
  }

  async function send(message) {
    try { return (await chrome.runtime.sendMessage(message)) ?? UNREACHABLE; }
    catch { return UNREACHABLE; }
  }

  /* ------------------------------------------------------------- DOM helpers */

  let lastId = 0;
  const nextId = () => `opt-${++lastId}`;

  // el('button', { className, text, type, onclick, … }, ...children). Other
  // props become attributes; null, undefined and false are left out, and
  // nested arrays of children are flattened.
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'className') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    node.append(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false));
    return node;
  }

  const feedback = () => el('span', { className: 'feedback', role: 'status' });

  // Buttons with aria-pressed. pick(value) runs when another one is chosen;
  // focusKey lets focus come back to the same button after a re-render.
  function segmented(options, pick, { label, labelledBy, focusKey } = {}) {
    const buttons = options.map(([value, text]) => el('button', {
      type: 'button', 'aria-pressed': 'false', 'data-value': value,
      'data-focus-key': focusKey ? `${focusKey}-${value}` : null,
      onclick: event => {
        if (event.currentTarget.getAttribute('aria-pressed') === 'true') return;
        set(value);
        pick(value);
      },
    }, text));
    function set(value) {
      for (const button of buttons) button.setAttribute('aria-pressed', String(button.dataset.value === value));
    }
    return { node: el('div', { className: 'seg', role: 'group', 'aria-label': label, 'aria-labelledby': labelledBy }, buttons), set };
  }

  // The helpers every section builds with; rows keep themselves in step
  // with the settings and save through ctx.save with their own slot.
  function helpers(ctx) {
    function card({ title, hint, aside } = {}, ...children) {
      const heading = title ? el('h3', { className: 'card-title', text: title }) : null;
      return el('section', { className: 'card' },
        aside ? el('div', { className: 'title-row' }, heading, aside) : heading,
        hint ? el('p', { className: 'row-hint', text: hint }) : null,
        children);
    }

    // Label (text or nodes) and hint on the left, then the slot and the control.
    function row({ label, hint, control, labelFor, labelId = nextId() }) {
      const hintId = hint ? nextId() : null;
      const slot = feedback();
      const node = el('div', { className: 'row' },
        el('div', {},
          el(labelFor ? 'label' : 'span', { className: 'row-label', id: labelId, for: labelFor }, label),
          hint ? el('p', { className: 'row-hint', id: hintId, text: hint }) : null),
        slot, control);
      return { node, slot, hintId };
    }

    function switchRow({ label, hint, get, patch }) {
      const id = nextId();
      const input = el('input', { type: 'checkbox', role: 'switch', className: 'switch', id });
      const { node, slot, hintId } = row({ label, hint, control: input, labelFor: id });
      if (hintId) input.setAttribute('aria-describedby', hintId);
      const sync = settings => { input.checked = get(settings) === true; };
      sync(ctx.settings);
      ctx.onSettings(sync);
      input.addEventListener('change', () => ctx.save(patch(input.checked), slot));
      return node;
    }

    function segRow({ label, hint, options, get, patch }) {
      const labelId = nextId();
      const group = segmented(options, value => ctx.save(patch(value), built.slot), { labelledBy: labelId });
      const built = row({ label, hint, control: group.node, labelId });
      const sync = settings => group.set(get(settings));
      sync(ctx.settings);
      ctx.onSettings(sync);
      return built.node;
    }

    return { el, feedback, segmented, card, row, switchRow, segRow };
  }

  /* ------------------------------------------------------------------ page */

  const state = { settings: null, listeners: [], saver: null, lightQuery: null, slots: {} };
  const normalize = value => root.InoriSettings.migrate(value, navigator.language).settings;

  function context() {
    const listeners = [];
    const ctx = {
      get settings() { return state.settings; },
      save: (patch, slot) => state.saver(patch, slot),
      send,
      t,
      onSettings: fn => { listeners.push(fn); },
      library: () => root.InoriLibrary.open(),
    };
    ctx.ui = helpers(ctx);
    return { ctx, listeners };
  }

  function applyPage(settings) {
    const page = root.InoriLook.resolvePage(settings.look, schemeOf(settings.pageScheme, state.lightQuery.matches));
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(page.tokens)) style.setProperty(name, value);
    style.colorScheme = page.scheme;
  }

  // Resolves the interface language; true when it changed.
  function applyLanguage(uiLang) {
    const before = I18n.lang();
    const lang = I18n.setLang(I18n.resolve(uiLang, navigator.language));
    document.documentElement.lang = lang;
    document.title = t('options.pageTitle');
    return lang !== before;
  }

  // The header's two page switches. Their feedback slots outlive a re-render,
  // so "Tersimpan" appears in the new language after a language change.
  function pageSwitch(ctx, { key, label, options, get, patch }) {
    const labelId = nextId();
    const slot = state.slots[key] ??= feedback();
    const group = segmented(options, value => ctx.save(patch(value), slot), { labelledBy: labelId, focusKey: key });
    group.set(get(ctx.settings));
    ctx.onSettings(settings => group.set(get(settings)));
    return el('div', { className: 'page-switch' },
      el('span', { className: 'page-switch-label' }, el('span', { id: labelId, text: label }), slot),
      group.node);
  }

  function masthead(ctx) {
    const mark = el('span', { className: 'mark', 'aria-hidden': 'true' }, el('span'), el('span'), el('span'));
    return [
      el('div', { className: 'brand' }, mark, el('div', {}, el('h1', { text: 'Inori Lyrics' }), el('p', { text: t('options.tagline') }))),
      el('div', { className: 'page-switches' },
        pageSwitch(ctx, {
          key: 'language', label: t('options.language.label'),
          options: ['auto', 'id', 'en'].map(value => [value, t('options.language.' + value)]),
          get: settings => settings.uiLang, patch: uiLang => ({ uiLang }),
        }),
        pageSwitch(ctx, {
          key: 'scheme', label: t('options.scheme.label'),
          options: ['dark', 'light', 'system'].map(value => [value, t('options.scheme.' + value)]),
          get: settings => settings.pageScheme, patch: pageScheme => ({ pageScheme }),
        })),
    ];
  }

  function sectionNode(item, ctx) {
    const headingId = nextId();
    const body = el('div', { className: 'section-body' });
    try {
      item.render(body, ctx);
      for (const slot of body.querySelectorAll('[data-mount]')) mounts.get(slot.dataset.mount)?.(slot, ctx);
    } catch (error) {
      console.error(error);
      body.replaceChildren(el('p', { className: 'error', text: t('options.sectionFailed', { message: error?.message ?? String(error) }) }));
    }
    return el('section', { 'data-section': item.id, 'aria-labelledby': headingId },
      el('header', { className: 'section-head' },
        el('h2', { id: headingId, text: t(item.title) }),
        item.intro ? el('p', { text: t(item.intro) }) : null),
      body);
  }

  const nodes = () => ({ masthead: document.getElementById('masthead'), nav: document.getElementById('nav'),
    main: document.getElementById('sections') });

  function route() {
    const id = sectionFor(location.hash);
    for (const node of document.querySelectorAll('[data-section]')) node.hidden = node.dataset.section !== id;
    for (const link of document.querySelectorAll('[data-section-link]')) {
      if (link.dataset.sectionLink === id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  // Builds the whole page in the current language.
  function render() {
    const focusKey = document.activeElement?.dataset?.focusKey;
    const { ctx, listeners } = context();
    state.listeners = listeners;
    const { masthead: head, nav, main } = nodes();
    const items = ordered();
    head.replaceChildren(...masthead(ctx));
    nav.setAttribute('aria-label', t('options.sections'));
    nav.replaceChildren(el('ul', { className: 'list' }, items.map(item =>
      el('li', {}, el('a', { className: 'list-item', href: '#' + item.id, 'data-section-link': item.id, text: t(item.title) })))));
    main.replaceChildren(...items.map(item => sectionNode(item, ctx)));
    route();
    if (focusKey) document.querySelector(`[data-focus-key="${CSS.escape(focusKey)}"]`)?.focus();
  }

  function update(next) {
    const previous = state.settings;
    state.settings = next;
    applyPage(next);
    if (applyLanguage(next.uiLang)) { render(); return; }
    if (!root.InoriSettings.diff(previous, next).changed.length) return;
    for (const fn of state.listeners) fn(next, previous);
  }

  // After a failed save the controls show the stored settings again.
  function settled(stored) {
    if (stored) update(normalize(stored));
    else for (const fn of state.listeners) fn(state.settings, state.settings);
  }

  function showLoadError(reply) {
    applyLanguage('auto');
    const { main } = nodes();
    main.replaceChildren(el('section', { className: 'card' },
      el('h2', { className: 'card-title', text: t('options.loadFailed') }),
      el('p', { className: 'error', role: 'alert', text: errorText(reply?.error) }),
      el('div', { className: 'actions' }, el('button', { type: 'button', className: 'btn', text: t('options.reload'), onclick: () => location.reload() }))));
  }

  async function start() {
    state.lightQuery = matchMedia('(prefers-color-scheme: light)');
    state.saver = createSaver({ send, settled });
    const reply = await send({ type: 'INORI_GET_SETTINGS' });
    if (reply?.ok !== true || !reply.settings) {
      applyPage(normalize(undefined));
      showLoadError(reply);
      return;
    }
    state.settings = normalize(reply.settings);
    applyPage(state.settings);
    applyLanguage(state.settings.uiLang);
    render();
    window.addEventListener('hashchange', () => { route(); window.scrollTo(0, 0); });
    state.lightQuery.addEventListener('change', () => applyPage(state.settings));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.hasOwn(changes, SETTINGS_KEY)) update(normalize(changes[SETTINGS_KEY].newValue));
    });
  }

  root.InoriOptions = Object.freeze({
    MOUNTS, section, mount, sections: ordered, sectionFor, schemeOf, errorText, outcome, showOutcome, createSaver,
  });
  if (typeof document === 'object' && document) document.addEventListener('DOMContentLoaded', start, { once: true });
})(globalThis);
