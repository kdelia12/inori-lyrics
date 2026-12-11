/* Inori Lyrics welcome page. The worker opens it after an
   install, and as welcome.html#baru ("Yang baru") once after an update.

   "Pilih gaya" shows three live subtitle previews, each the real lyrics view
   (Inori.panel.createView) over generated cover art: Inori, Inori Neon, and
   Warna ikut lagu, which takes its colours from three covers in turn. "Coba
   Kaca 3D" puts the plain glass and the WebGL glass (vendor/liquidglass) side
   by side, only where WebGL really runs on the graphics card. "Yang baru"
   adds the release highlights and two quick choices.

   Like the settings page, the page speaks the interface language, follows
   "Terang dan gelap", and keeps up with changes made elsewhere. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const Look = InoriLook;
  const Inori = globalThis.Inori;
  // The release this page introduces: later fixes are in Catatan versi.
  const NEWS_VERSION = '0.7.0';

  InoriI18n.define('welcome', {
    id: {
      title: 'Selamat datang di Inori Lyrics',
      lead: 'Lirik yang berjalan mengikuti lagu, lengkap dengan cara baca dan terjemahannya.',
      startTitle: 'Cara mulai',
      start: 'Putar lagu di YouTube, YouTube Music, atau SoundCloud, lalu panel lirik muncul.',
      newTitle: 'Yang baru di Inori Lyrics',
      version: 'Versi {version}',
      openSettings: 'Buka pengaturan',
      language: { label: 'Bahasa', auto: 'Otomatis', id: 'Indonesia', en: 'English' },
      scheme: { label: 'Terang dan gelap', dark: 'Gelap', light: 'Terang', system: 'Ikut sistem' },
      pick: {
        title: 'Pilih gaya',
        use: 'Pakai gaya ini',
        inUse: 'Dipakai',
        useNamed: 'Pakai gaya {name}',
        stage: 'Pratinjau gaya {name}',
      },
      styles: {
        inori: { name: 'Inori' },
        neon: { name: 'Inori Neon' },
        auto: { name: 'Warna ikut lagu', hint: 'Aksen dan kaca mengambil warna dari sampul tiap lagu.' },
      },
      glass: {
        title: 'Coba Kaca 3D',
        hint: 'Tepi Kaca 3D membiaskan gambar di belakangnya.',
        stage: 'Kaca biasa dan Kaca 3D berdampingan',
        plain: 'Kaca biasa',
        deep: 'Kaca 3D',
        turnOn: 'Nyalakan Kaca 3D',
        on: 'Kaca 3D menyala',
      },
      openLook: 'Buka Tampilan',
      news: {
        now: 'Tampilan kamu sekarang',
        tryNeon: 'Coba Neon baru',
        classic: 'Pakai Klasik lagi',
      },
      unreachable: 'Ekstensi tidak merespons. Muat ulang halaman ini, lalu coba lagi.',
      sample: { ja: 'Ayo bernyanyi bersama', ko: 'Jarak antara kau dan aku' },
    },
    en: {
      title: 'Welcome to Inori Lyrics',
      lead: 'Synced lyrics, with a reading and a translation, for whatever you’re playing.',
      startTitle: 'Getting started',
      start: 'Play a song on YouTube, YouTube Music or SoundCloud and the lyrics panel appears.',
      newTitle: 'New in Inori Lyrics',
      version: 'Version {version}',
      openSettings: 'Open settings',
      language: { label: 'Language', auto: 'Automatic', id: 'Indonesia', en: 'English' },
      scheme: { label: 'Light and dark', dark: 'Dark', light: 'Light', system: 'Match system' },
      pick: {
        title: 'Choose a style',
        use: 'Use this style',
        inUse: 'In use',
        useNamed: 'Use the {name} style',
        stage: 'Preview of the {name} style',
      },
      styles: {
        inori: { name: 'Inori' },
        neon: { name: 'Inori Neon' },
        auto: { name: 'Colours follow the song', hint: 'The accent and the glass take their colour from each song’s cover.' },
      },
      glass: {
        title: 'Try 3D glass',
        hint: 'The edges of 3D glass bend whatever is behind it.',
        stage: 'Plain glass and 3D glass side by side',
        plain: 'Plain glass',
        deep: '3D glass',
        turnOn: 'Turn on 3D glass',
        on: '3D glass is on',
      },
      openLook: 'Open Appearance',
      news: {
        now: 'Current appearance',
        tryNeon: 'Try the new Neon',
        classic: 'Use Classic again',
      },
      unreachable: 'The extension isn’t responding. Reload this page, then try again.',
      sample: { ja: 'Let’s sing together', ko: 'The distance between you and me' },
    },
  });

  const SETTINGS_KEY = 'inori:youtube:settings:v1';
  // What the style choices set. A style is the whole look of its theme, so
  // the subtitle style, its outline and the lettering follow the theme again.
  const FOLLOW_THEME = Object.freeze({ subs: { style: 'theme', stroke: 'theme' }, font: { lyric: 'theme' } });
  // Only Warna ikut lagu needs a word under its preview.
  const STYLES = Object.freeze([
    { id: 'inori', look: { theme: 'inori', color: 'theme' }, hue: 350 },
    { id: 'neon', look: { theme: 'inori-neon', color: 'theme' }, hue: 300 },
    { id: 'auto', look: { theme: 'inori', color: 'auto' }, hint: true },
  ]);
  // Warna ikut lagu cycles through three covers in these hues.
  const SONG_HUES = Object.freeze([35, 150, 265]);
  const SONG_SECONDS = 4;

  // Two sample lines, 3 s each: Japanese and Korean, with their readings
  // and a translation in the interface language. Word times are relative to
  // the line. The pair repeats for a minute, so the boundary timers keep
  // running, then starts over.
  const SAMPLES = Object.freeze([
    { key: 'ja', text: '一緒に歌おう', romanization: 'issho ni utaou', words: [[0, 0.5, '一緒'], [0.5, 0.8, 'に'], [0.8, 2.4, '歌おう']] },
    { key: 'ko', text: '너와 나 사이의 거리', romanization: 'neowa na sai-ui geori',
      words: [[0, 0.5, '너와 '], [0.5, 0.8, '나 '], [0.8, 1.5, '사이의 '], [1.5, 2.5, '거리']] },
  ]);
  const LINE_SECONDS = 3;
  const ROUNDS = 10;
  const LOOP_SECONDS = LINE_SECONDS * SAMPLES.length * ROUNDS;

  // Generated cover art: a gradient and soft discs in one hue family, as
  // [L*, C, hue shift] stops and [x, y, radius, L*, C, hue shift, opacity]
  // spots, both relative to the cover.
  const COVER = Object.freeze({ width: 480, height: 270 });
  const ART = Object.freeze({
    stops: [[30, 42, -20], [52, 56, 15], [18, 30, 40]],
    spots: [[0.2, 0.3, 0.3, 78, 50, 30, 0.7], [0.78, 0.66, 0.36, 40, 60, -35, 0.8], [0.62, 0.16, 0.14, 90, 24, 10, 0.8],
      [0.38, 0.86, 0.18, 64, 44, 60, 0.6]],
  });
  // Behind the glass demo: bands that make the bend of each lens visible.
  const BANDS = Object.freeze({ count: 9, light: [86, 30, 0], dark: [26, 36, 40] });
  const SEED_SIZE = Object.freeze({ width: 64, height: 36 });

  const FADE_MS = 600;
  const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
  // Software renderers do not count as WebGL.
  const SOFTWARE_GL = /SwiftShader|llvmpipe|Basic Render/i;
  const GLASS = Object.freeze({ radius: 28, strength: 60, frost: 15 });
  // The plain slab's surface fills its host and centres the line; its
  // material comes from glass.css.
  const SLAB_LAYOUT = '.slab-glass { display: grid; place-content: center; gap: 2px; height: 100%; border-radius: inherit; }';

  const state = { settings: null, lightQuery: null, page: null };
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const normalize = value => InoriSettings.migrate(value, navigator.language).settings;
  const matches = query => matchMedia(query).matches;

  /* ------------------------------------------------------------- helpers */

  // el('button', { className, text, type, onclick, … }, ...children); other
  // props become attributes, and null, undefined and false are left out.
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

  async function send(message) {
    try { return (await chrome.runtime.sendMessage(message)) ?? null; } catch { return null; }
  }

  function errorText(error) {
    if (typeof error === 'string' && error.trim()) return error.trim();
    const code = error?.code;
    if (code === 'quota' || code === 'blocked') return t('common.saveError.' + code);
    if (typeof error?.message === 'string' && error.message.trim()) return error.message.trim();
    return t('common.saveError.unknown');
  }

  // Saves a patch and writes the outcome into the slot: "Tersimpan", which
  // fades (components.css), or the real error.
  async function save(patch, slot) {
    const reply = await send({ type: 'INORI_SET_SETTINGS', patch });
    const ok = reply?.ok === true;
    if (ok && reply.settings) update(normalize(reply.settings));
    slot.textContent = ok ? t('common.saved') : reply ? errorText(reply.error) : t('welcome.unreachable');
    slot.className = 'feedback ' + (ok ? 'saved' : 'error');
    if (ok) slot.dataset.pulse = slot.dataset.pulse === 'a' ? 'b' : 'a';
    else delete slot.dataset.pulse;
    return ok;
  }

  const feedback = () => el('span', { className: 'feedback', role: 'status' });

  // A button that saves only when it is not the choice in force already.
  const choiceButton = (props, pick) => el('button', { type: 'button', 'aria-pressed': 'false', ...props,
    onclick: event => { if (event.currentTarget.getAttribute('aria-pressed') !== 'true') pick(); } });
  const press = (button, on) => button.setAttribute('aria-pressed', String(on));

  function segmented(options, pick, labelledBy) {
    const buttons = options.map(([value, text]) => choiceButton({ 'data-value': value, text }, () => pick(value)));
    return {
      node: el('div', { className: 'seg', role: 'group', 'aria-labelledby': labelledBy }, buttons),
      set: value => { for (const button of buttons) press(button, button.dataset.value === value); },
    };
  }

  /* ---------------------------------------------------------------- looks */

  // A look on one host, without joining the page-wide look: each preview
  // here shows a different one.
  const paintLook = (host, settings, seed = null) => Inori.appearance.paint(host, { settings, seed, primary: settings.primary });

  const withStyle = (settings, style) => InoriSettings.merge(settings, { look: { ...style.look, ...FOLLOW_THEME } });
  // Whether the settings already are this style.
  function isStyle(settings, style) {
    const { look } = settings;
    return look.theme === style.look.theme && look.color === style.look.color && look.subs.style === 'theme'
      && look.subs.stroke === 'theme' && look.font.lyric === 'theme';
  }

  /* --------------------------------------------------------------- covers */

  const toned = (hue, [l, c, shift]) => Look.lchToHex(l, c, hue + shift);
  // Cover art in the hue of the look's accent.
  const accentHue = settings => Look.hexToLch(Look.resolveLook(settings.look, { primary: settings.primary }).palette.accent).h;

  function coverArt(hue) {
    const canvas = el('canvas', { className: 'cover', 'aria-hidden': 'true' });
    Object.assign(canvas, COVER);
    const g = canvas.getContext('2d');
    const fill = g.createLinearGradient(0, 0, COVER.width, COVER.height);
    ART.stops.forEach((stop, index) => fill.addColorStop(index / (ART.stops.length - 1), toned(hue, stop)));
    g.fillStyle = fill;
    g.fillRect(0, 0, COVER.width, COVER.height);
    g.filter = `blur(${Math.round(COVER.width * 0.04)}px)`;
    for (const [x, y, radius, l, c, shift, opacity] of ART.spots) {
      g.globalAlpha = opacity;
      g.fillStyle = toned(hue, [l, c, shift]);
      g.beginPath();
      g.arc(x * COVER.width, y * COVER.height, radius * COVER.width, 0, 2 * Math.PI);
      g.fill();
    }
    return canvas;
  }

  function bandArt(hue) {
    const canvas = coverArt(hue);
    const g = canvas.getContext('2d');
    g.filter = 'none';
    g.globalAlpha = 0.85;
    const step = COVER.width / BANDS.count;
    for (let index = 0; index < BANDS.count; index++) {
      g.fillStyle = toned(hue, index % 2 ? BANDS.dark : BANDS.light);
      g.fillRect(index * step, 0, step / 3, COVER.height);
    }
    return canvas;
  }

  function seedOf(canvas) {
    const sample = el('canvas');
    Object.assign(sample, SEED_SIZE);
    const g = sample.getContext('2d', { willReadFrequently: true });
    g.drawImage(canvas, 0, 0, SEED_SIZE.width, SEED_SIZE.height);
    return Look.seedFromPixels(g.getImageData(0, 0, SEED_SIZE.width, SEED_SIZE.height).data, SEED_SIZE.width, SEED_SIZE.height);
  }

  /* ------------------------------------------------------------- previews */

  function sampleLines() {
    const lines = [];
    for (let round = 0; round < ROUNDS; round++) {
      SAMPLES.forEach((sample, index) => lines.push({
        time: (round * SAMPLES.length + index) * LINE_SECONDS, text: sample.text, romanization: sample.romanization,
        translation: t('welcome.sample.' + sample.key), words: sample.words,
      }));
    }
    return lines;
  }

  // The previews of one page build: caption views over cover art, all on one
  // clock that runs while the page is visible.
  function createPreviews() {
    const views = new Set();
    let origin = performance.now();
    let wrap = 0;
    const elapsed = () => ((performance.now() - origin) / 1000) % LOOP_SECONDS;
    function renderAll(force) {
      clearTimeout(wrap);
      if (document.hidden) { for (const view of views) view.hold(); return; }
      for (const view of views) view.render(force);
      wrap = setTimeout(() => renderAll(false), (LOOP_SECONDS - elapsed()) * 1000 + 20);
    }
    const onVisibility = () => {
      if (!document.hidden) origin = performance.now();
      renderAll(true);
    };
    document.addEventListener('visibilitychange', onVisibility);
    const stages = new Map();
    const resized = new ResizeObserver(entries => { for (const entry of entries) fit(stages.get(entry.target), entry.target); });

    // A stage: the covers (one shows at a time) and a live caption over them.
    function caption(label, covers) {
      const stage = el('div', { className: 'stage', role: 'img', 'aria-label': label }, covers);
      const view = Inori.panel.createView({ root: stage, mode: 'caption', label: 'YouTube' });
      view.el.inert = true;
      view.el.removeAttribute('id');
      view.el.classList.add('stage-caption');
      view.setLines(sampleLines());
      view.setClock(() => ({ time: elapsed(), running: true, rate: 1 }));
      view.on('boundary', () => { if (!document.hidden) view.render(); });
      views.add(view);
      stages.set(stage, view);
      resized.observe(stage);
      return { stage, view };
    }

    // The caption's type scale, as layout.js sets it on a site.
    function fit(view, stage) {
      const scale = clamp(stage.clientWidth / 900, 0.75, 1.15) * clamp(state.settings.floatScale || 1, 0.5, 2.5);
      view.el.style.setProperty('--inori-scale', String(Math.round(clamp(scale, 0.5, 2.5) * 1000) / 1000));
    }

    function show(view, stage, settings, seed) {
      view.applyLook(paintLook(view.el, settings, seed), settings.look);
      view.setVoices({ romanization: settings.romanization !== false, translation: settings.translation !== false,
        primary: settings.primary, view: settings.view, targetLang: settings.targetLang });
      fit(view, stage);
    }

    return {
      caption, show,
      start: () => renderAll(true),
      refresh: () => renderAll(true),
      destroy() {
        clearTimeout(wrap);
        document.removeEventListener('visibilitychange', onVisibility);
        resized.disconnect();
        for (const view of views) view.destroy();
        views.clear();
      },
    };
  }

  // A style tile: its live preview, name, words and the choice.
  function styleTile(previews, style, cleanup) {
    const name = t(`welcome.styles.${style.id}.name`);
    const hues = style.id === 'auto' ? SONG_HUES : [style.hue];
    const covers = hues.map(coverArt);
    const seeds = style.id === 'auto' ? covers.map(seedOf) : [null];
    const { stage, view } = previews.caption(t('welcome.pick.stage', { name }), covers);
    const slot = feedback();
    const use = choiceButton({ className: 'btn', 'aria-label': t('welcome.pick.useNamed', { name }) },
      () => save({ look: { ...style.look, ...FOLLOW_THEME } }, slot));
    let turn = 0;
    function sync() {
      covers.forEach((cover, index) => cover.classList.toggle('shown', index === turn));
      previews.show(view, stage, withStyle(state.settings, style), seeds[turn]);
      const chosen = isStyle(state.settings, style);
      press(use, chosen);
      use.textContent = t(chosen ? 'welcome.pick.inUse' : 'welcome.pick.use');
    }
    // The next song: a new cover, and the palette cross-fades.
    if (covers.length > 1) {
      const timer = setInterval(() => {
        if (document.hidden) return;
        turn = (turn + 1) % covers.length;
        if (!matches(REDUCED_MOTION)) {
          view.el.classList.add('palette-fading');
          setTimeout(() => view.el.classList.remove('palette-fading'), FADE_MS);
        }
        sync();
      }, SONG_SECONDS * 1000);
      cleanup.push(() => clearInterval(timer));
    }
    sync();
    return {
      node: el('article', { className: 'tile' }, stage,
        el('h3', { className: 'tile-name', text: name }),
        style.hint ? el('p', { className: 'tile-hint', text: t(`welcome.styles.${style.id}.hint`) }) : null,
        el('div', { className: 'actions' }, use, slot)),
      sync,
    };
  }

  /* ------------------------------------------------------------ Kaca 3D */

  // The WebGL renderer, when WebGL runs on the graphics card; else null.
  function glassRenderer() {
    let renderer;
    try { renderer = new InoriGlassLib.GlassRenderer({ failIfMajorPerformanceCaveat: true }); } catch { return null; }
    const gl = renderer.canvas.getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    if (!gl || SOFTWARE_GL.test(name)) { renderer.dispose(); return null; }
    return renderer;
  }

  // Two slabs over one picture: on the left the glass every surface has
  // (Inori.glass, a .glass surface), on the right the same
  // slab drawn by the Kaca 3D renderer. Both carry the same line.
  function glassDemo(renderer, cleanup) {
    const art = bandArt(accentHue(state.settings));
    art.classList.add('shown');
    const line = () => [el('span', { className: 'slab-line', text: SAMPLES[0].text }),
      el('span', { className: 'slab-reading', text: SAMPLES[0].romanization })];

    const plainHost = el('div', { className: 'slab' }, line());
    const shadow = plainHost.attachShadow({ mode: 'open' });
    const surface = el('div', { className: 'slab-glass glass', 'data-surface': 'preview' },
      el('div', { className: 'scrim', 'aria-hidden': 'true' }), el('slot'));
    shadow.append(...Inori.appearance.stylesheets('preview').map(path => el('link', { rel: 'stylesheet', href: chrome.runtime.getURL(path) })),
      el('style', { text: SLAB_LAYOUT }), surface);
    const output = el('canvas', { className: 'slab-render', 'aria-hidden': 'true' });
    const deepHost = el('div', { className: 'slab slab-deep' }, output, line());
    const stage = el('div', { className: 'stage glass-stage', role: 'img', 'aria-label': t('welcome.glass.stage') }, art,
      el('figure', { className: 'slab-cell' }, plainHost, el('figcaption', { text: t('welcome.glass.plain') })),
      el('figure', { className: 'slab-cell' }, deepHost, el('figcaption', { text: t('welcome.glass.deep') })));

    Inori.glass.register(surface, { surface: 'preview', radius: GLASS.radius, backdrop: 'page' });
    renderer.setSource(art);

    function draw() {
      const resolved = paintLook(plainHost, state.settings);
      paintLook(deepHost, state.settings);
      Inori.glass.setLook(resolved);
      const box = deepHost.getBoundingClientRect(), behind = stage.getBoundingClientRect();
      if (!box.width || !behind.width) return;
      const dpr = devicePixelRatio || 1;
      const scale = COVER.width / behind.width;
      const lens = Look.glassParams(GLASS.strength, GLASS.frost, dpr, GLASS.radius, box).webgl;
      const tint = resolved.glass.tint;
      const pad = InoriGlassLib.defaults.pad;
      const result = renderer.render({
        width: box.width, height: box.height, dpr,
        sourceRect: { x: (box.left - behind.left) * scale, y: (box.top - behind.top) * scale, width: box.width * scale, height: box.height * scale },
        radius: lens.cornerRadius, zRadius: lens.zRadius, refraction: lens.refraction, chroma: lens.chromAberration,
        blur: lens.blurAmount, brightness: lens.brightness, saturation: lens.saturation,
        tint: tint.rgb || [1, 1, 1], tintAmount: tint.t,
        shadow: { opacity: lens.shadowOpacity, spread: lens.shadowSpread, offsetY: lens.shadowOffsetY },
      });
      if (!result) return;
      Object.assign(output, { width: result.width, height: result.height });
      Object.assign(output.style, { inset: `${-pad}px`, width: `${box.width + 2 * pad}px`, height: `${box.height + 2 * pad}px` });
      output.getContext('2d').drawImage(renderer.canvas, 0, 0, result.width, result.height, 0, 0, result.width, result.height);
    }
    const resized = new ResizeObserver(draw);
    resized.observe(stage);
    cleanup.push(() => { resized.disconnect(); Inori.glass.unregister(surface); });

    const slot = feedback();
    const turnOn = choiceButton({ className: 'btn btn-primary' }, () => save({ look: { glass: { webgl: true } } }, slot));
    function sync() {
      const on = state.settings.look.glass.webgl === true;
      press(turnOn, on);
      turnOn.textContent = t(on ? 'welcome.glass.on' : 'welcome.glass.turnOn');
      draw();
    }
    sync();
    return {
      node: el('section', { className: 'block', 'aria-labelledby': 'glass-title' },
        el('h2', { id: 'glass-title', text: t('welcome.glass.title') }),
        el('p', { className: 'block-hint', text: t('welcome.glass.hint') }),
        stage,
        el('div', { className: 'actions' }, turnOn, slot)),
      sync,
    };
  }

  /* ----------------------------------------------------------------- page */

  function applyPage(settings) {
    const light = settings.pageScheme === 'light' || (settings.pageScheme === 'system' && state.lightQuery.matches);
    const page = Look.resolvePage(settings.look, light ? 'light' : 'dark');
    const style = document.documentElement.style;
    for (const [name, value] of Object.entries(page.tokens)) style.setProperty(name, value);
    style.colorScheme = page.scheme;
  }

  // The language and light/dark switches of the header.
  function pageSwitch(key, values, get, patch) {
    const labelId = `switch-${key}`;
    const slot = feedback();
    const group = segmented(values.map(value => [value, t(`welcome.${key}.${value}`)]), value => save(patch(value), slot), labelId);
    const sync = () => group.set(get(state.settings));
    sync();
    return {
      node: el('div', { className: 'page-switch' },
        el('span', { className: 'page-switch-label' }, el('span', { id: labelId, text: t(`welcome.${key}.label`) }), slot),
        group.node),
      sync,
    };
  }

  function newsCard(previews, latest, lang) {
    const cover = coverArt(accentHue(state.settings));
    cover.classList.add('shown');
    const { stage, view } = previews.caption(t('welcome.news.now'), [cover]);
    const slot = feedback();
    const choice = (text, patch, chosen) => ({ button: choiceButton({ className: 'btn', text }, () => save(patch, slot)), chosen });
    const choices = [
      choice(t('welcome.news.tryNeon'), { look: { subs: { style: 'neon' } } }, settings => settings.look.subs.style === 'neon'),
      choice(t('welcome.news.classic'), { look: { theme: 'klasik' } }, settings => settings.look.theme === 'klasik'),
    ];
    function sync() {
      previews.show(view, stage, state.settings, null);
      for (const { button, chosen } of choices) press(button, chosen(state.settings));
    }
    sync();
    return {
      node: el('section', { className: 'card news', 'aria-labelledby': 'news-title' },
        el('h2', { className: 'card-title', id: 'news-title', text: t('welcome.version', { version: latest.version }) }),
        el('ul', { className: 'highlights' }, (latest[lang] ?? latest.id).map(item => el('li', { text: item }))),
        el('div', { className: 'news-try' },
          el('figure', { className: 'news-now' }, stage, el('figcaption', { text: t('welcome.news.now') })),
          el('div', { className: 'news-choices' }, choices.map(entry => entry.button), slot))),
      sync,
    };
  }

  function render() {
    state.page?.destroy();
    const latest = InoriChangelog.entries.find(entry => entry.version === NEWS_VERSION);
    const whatsNew = location.hash === '#baru' && !!latest;
    const lang = InoriI18n.lang();
    const title = t(whatsNew ? 'welcome.newTitle' : 'welcome.title');
    document.title = title;
    document.documentElement.lang = lang;

    const cleanup = [];
    const previews = createPreviews();
    const switches = [
      pageSwitch('language', ['auto', 'id', 'en'], settings => settings.uiLang, uiLang => ({ uiLang })),
      pageSwitch('scheme', ['dark', 'light', 'system'], settings => settings.pageScheme, pageScheme => ({ pageScheme })),
    ];
    const parts = [...switches];
    const news = whatsNew ? newsCard(previews, latest, lang) : null;
    if (news) parts.push(news);
    const tiles = STYLES.map(style => styleTile(previews, style, cleanup));
    parts.push(...tiles);
    const renderer = glassRenderer();
    const glass = renderer ? glassDemo(renderer, cleanup) : null;
    if (glass) { parts.push(glass); cleanup.push(() => renderer.dispose()); }

    const open = el('button', { type: 'button', className: 'btn btn-primary', text: t('welcome.openSettings'),
      onclick: () => chrome.runtime.openOptionsPage() });
    document.getElementById('welcome').replaceChildren(...[
      el('header', { className: 'welcome-head' },
        el('div', { className: 'brand' },
          el('span', { className: 'mark', 'aria-hidden': 'true' }, el('span'), el('span'), el('span')),
          el('div', {}, el('h1', { text: title }), el('p', { className: 'lead', text: t('welcome.lead') }))),
        el('div', { className: 'page-switches' }, switches.map(part => part.node))),
      news?.node,
      el('section', { className: 'block', 'aria-labelledby': 'pick-title' },
        el('h2', { id: 'pick-title', text: t('welcome.pick.title') }),
        el('div', { className: 'tiles' }, tiles.map(tile => tile.node))),
      glass?.node,
      el('p', { className: 'later' }, el('a', { href: 'options.html#tampilan', text: t('welcome.openLook') })),
      whatsNew ? el('div', { className: 'actions' }, open)
        : el('section', { className: 'card start' },
          el('h2', { className: 'card-title', text: t('welcome.startTitle') }),
          el('p', { text: t('welcome.start') }),
          el('div', { className: 'actions' }, open)),
    ].filter(Boolean));
    previews.start();
    state.page = {
      sync: () => { for (const part of parts) part.sync(); previews.refresh(); },
      destroy: () => { for (const fn of cleanup) fn(); previews.destroy(); },
    };
  }

  // New settings from a save, another tab or the panel. A new language
  // builds the page again; anything else repaints the previews.
  function update(next) {
    const before = InoriI18n.lang();
    const changed = InoriSettings.diff(state.settings, next).changed.length > 0;
    state.settings = next;
    applyPage(next);
    if (InoriI18n.setLang(InoriI18n.resolve(next.uiLang, navigator.language)) !== before) { render(); return; }
    if (changed) state.page?.sync();
  }

  // Without an answer from the worker the page still shows, in the browser's
  // language and scheme, with the default look.
  async function start() {
    state.lightQuery = matchMedia('(prefers-color-scheme: light)');
    const reply = await send({ type: 'INORI_GET_SETTINGS' });
    state.settings = normalize(reply?.ok === true ? reply.settings : undefined);
    InoriI18n.setLang(InoriI18n.resolve(state.settings.uiLang, navigator.language));
    applyPage(state.settings);
    render();
    window.addEventListener('hashchange', render);
    state.lightQuery.addEventListener('change', () => applyPage(state.settings));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.hasOwn(changes, SETTINGS_KEY)) update(normalize(changes[SETTINGS_KEY].newValue));
    });
  }

  if (typeof document === 'object' && document) document.addEventListener('DOMContentLoaded', start, { once: true });
})();
