/* Inori Lyrics: how the lyrics look. apply() resolves the settings
   into a look (InoriLook.resolveLook) and writes it onto a host: every token
   as an inline custom property on the host, where the shadow root's sheets
   read it, and the look's classes on the inner root (the top-level elements
   of the shadow root). Hosts attached with attach() (the annotations,
   previews) get the same look and follow every later change until
   detach(); paint() draws a look of its own on one host. style() gives a
   shadow root its stylesheets. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Look = globalThis.InoriLook;
  const Settings = globalThis.InoriSettings;

  // Fetched in parallel, never an @import chain.
  const SHARED = ['tokens.css', 'components.css', 'glass.css'];
  const STYLESHEETS = Object.freeze({
    lyrics: Object.freeze([...SHARED, 'content.css']),
    preview: Object.freeze([...SHARED, 'content.css']),
    research: Object.freeze([...SHARED, 'research.css']),
  });
  // Until the video sampler measures the frame under the caption, the Kotak
  // box is sized for a mid-grey frame, the rule for an unsampled video.
  const CAPTION_BACKDROP = 0.45;
  const FADE_MS = 600;
  const STROKES = ['thin', 'medium', 'thick'];
  // Classes this module owns on the inner root; panel.js and research.js own
  // the rest (and the primary-* classes, which they keep on the host).
  const OWNED = /^(?:(?:glass|subs|font|theme|stroke)-.+|saver|own-surface|reduced-motion|reduced-transparency)$/;
  const SYSTEM = Object.freeze({
    reducedMotion: '(prefers-reduced-motion: reduce)',
    reducedTransparency: '(prefers-reduced-transparency: reduce)',
    forcedColors: '(forced-colors: active)',
  });
  // Tokens that are not colours: a change in them is not a palette change.
  const NOT_COLOUR = /^--(?:font|size|sub-stroke)-/;

  const hosts = new Set();
  const listeners = new Set();
  // The text of each stylesheet, fetched once per page.
  const texts = new Map();
  let media = null;
  let seed = null;
  let last = null;
  let drawn = null;
  let fadeTimer = 0;

  // The system preferences, watched from the first look on.
  function system() {
    if (!media) {
      media = Object.entries(SYSTEM).map(([key, query]) => {
        const list = matchMedia(query);
        list.addEventListener('change', () => { if (last) apply(last.host, last.context); });
        return [key, list];
      });
    }
    return Object.fromEntries(media.map(([key, list]) => [key, list.matches]));
  }

  // The stroke width in force: the user's choice, else the theme's. Neon
  // klasik keeps its own .17em on every line.
  function strokeName(look, resolved) {
    if (resolved.subs.style === 'neon-classic') return 'classic';
    return STROKES.includes(look.subs?.stroke) ? look.subs.stroke : resolved.theme.stroke;
  }

  function draw(settings, context, songSeed = seed) {
    const look = Settings.migrate(settings, navigator.language).settings.look;
    const prefs = system();
    const resolved = Look.resolveLook(look, { ...prefs, seed: songSeed, site: context.site, primary: context.primary });
    const boxAlpha = Look.boxAlpha(resolved.subs.boxFloor * 100, CAPTION_BACKDROP, resolved.palette, context.primary);
    const tokens = { ...resolved.tokens, '--sub-box-alpha': String(Math.round(boxAlpha * 1000) / 1000) };
    const classes = [
      ...resolved.classes.filter(name => !name.startsWith('primary-')),
      `theme-${resolved.theme.id}`,
      `stroke-${strokeName(look, resolved)}`,
      // Klasik and copies of it draw their own surface layers instead of the scrim.
      ...(resolved.theme.surface ? ['own-surface'] : []),
      ...(prefs.reducedMotion ? ['reduced-motion'] : []),
      ...(prefs.reducedTransparency ? ['reduced-transparency'] : []),
    ];
    const palette = Object.entries(tokens).filter(([name]) => !NOT_COLOUR.test(name)).join(';');
    return { look, resolved, tokens, classes, palette, reducedMotion: prefs.reducedMotion, key: JSON.stringify([tokens, classes]) };
  }

  // A host without a shadow root (a plain preview element) takes the tokens only.
  function write(host, look) {
    for (const [name, value] of Object.entries(look.tokens)) host.style.setProperty(name, value);
    for (const root of host.shadowRoot?.children ?? []) {
      if (root.localName === 'link' || root.localName === 'style') continue;
      for (const name of [...root.classList]) if (OWNED.test(name) && !look.classes.includes(name)) root.classList.remove(name);
      root.classList.add(...look.classes);
    }
    // The page's document, and the floating window's while the host is
    // there. The welcome page has no fonts module: welcome.css declares the
    // one lettering its previews offer.
    for (const doc of new Set([document, host.ownerDocument])) Inori.fonts?.ensure(look.resolved.fonts.latin.value, doc);
  }

  // A new palette cross-fades for 600 ms; the class switches the
  // long colour transitions on only for that time.
  function fade() {
    for (const host of hosts) host.classList.add('palette-fading');
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => { for (const host of hosts) host.classList.remove('palette-fading'); }, FADE_MS);
  }

  function apply(host, context) {
    last = { host, context };
    hosts.add(host);
    const look = draw(context.settings, context);
    const previous = drawn;
    drawn = look;
    if (previous && previous.palette !== look.palette && !look.reducedMotion) fade();
    for (const each of hosts) write(each, look);
    if (!previous || previous.key !== look.key) for (const fn of [...listeners]) fn(look.resolved);
    return look.resolved;
  }

  // Every kind of host (research, preview) takes the same look.
  function attach(host) {
    hosts.add(host);
    if (drawn) write(host, drawn);
  }

  // A host that goes away stops following the look.
  function detach(host) {
    hosts.delete(host);
  }

  // One look on one host, outside the page-wide look: the welcome page shows
  // a different look in each preview. seed: that preview's song colour.
  function paint(host, { settings, seed: songSeed = null, site = null, primary = 'original' } = {}) {
    const look = draw(settings, { site, primary }, songSeed);
    write(host, look);
    return look.resolved;
  }

  function onChange(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  const stylesheets = kind => [...(STYLESHEETS[kind] || STYLESHEETS.lyrics)];
  function sheetText(path) {
    if (!texts.has(path)) texts.set(path, fetch(chrome.runtime.getURL(path)).then(reply => reply.text()));
    return texts.get(path);
  }
  // Puts a shadow root's stylesheets into it as <style> elements and
  // resolves once they apply. A <link> loads its sheet again whenever the
  // host moves (to the docked column, the floating window, a caption on the
  // video and back), and the content shows unstyled until it has; a <style>
  // applies the moment it is in place. Until the text has arrived, a
  // stand-in keeps the content hidden. Inline, a url() would resolve against
  // the page, so these sheets have none (tests/appearance.test.cjs).
  async function style(shadow, kind) {
    const sheet = text => Object.assign(document.createElement('style'), { textContent: text });
    const hold = sheet(':host { visibility: hidden !important; }');
    shadow.prepend(hold);
    const sources = await Promise.all(stylesheets(kind).map(sheetText));
    hold.replaceWith(...sources.map(sheet));
  }

  // The song's colour seed (Warna ikut lagu), or null for the theme's own
  // colours. It holds for every later look until it is set again. Which
  // roles take it is the viewer's choice (look.auto: accent and reading,
  // glass, subtitle neon), applied by resolveLook.
  function setSeed(next) {
    seed = next || null;
    return last ? apply(last.host, last.context) : null;
  }

  Inori.appearance = Object.freeze({
    apply, attach, detach, paint, onChange, setSeed, stylesheets, style,
    current: () => drawn?.resolved ?? null,
    // The viewer's look settings (settings.look) behind current().
    settings: () => drawn?.look ?? null,
  });
})();
