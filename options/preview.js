/* Settings: the live preview beside Tampilan. It is the real
   lyrics view (Inori.panel.createView) in its own shadow root, drawn by
   Inori.appearance and Inori.glass exactly as on a site, over a sample
   backdrop painted on a canvas, looping a 6-second karaoke sample in four
   scripts. It follows the saved settings, and a control can show a value
   before it is saved:

     InoriPreview.create(ctx) -> { node, draft(key, patch | null), destroy() }

   draft(key, patch) previews a settings patch under its own key until it is
   cleared with draft(key, null). Only one preview lives at a time: creating
   another (the section is built again after a language change) ends the
   first. */
(function (root) {
  'use strict';
  const { t } = root.InoriI18n;
  const Look = root.InoriLook;
  const Settings = root.InoriSettings;
  const Inori = root.Inori;
  const k = (key, vars) => t('options.preview.' + key, vars);

  root.InoriI18n.define('options', {
    id: {
      preview: {
        title: 'Pratinjau',
        mode: { label: 'Tampilkan pratinjau sebagai', panel: 'Panel', subs: 'Subtitle' },
        stage: 'Pratinjau lirik dengan tampilan yang dipilih',
        backdrop: { label: 'Latar', cover: 'Sampul terakhir', light: 'Terang', dark: 'Gelap' },
        brightTest: 'Uji latar terang',
        brightHint: 'Separuh kiri latar jadi putih, seperti video yang sangat terang.',
        noCover: 'Belum ada lagu YouTube yang diputar, jadi latarnya gradasi warna tema.',
        sampleTitle: 'Contoh karaoke',
        sampleArtist: 'Jepang, Korea, Cina, Latin',
      },
    },
    en: {
      preview: {
        title: 'Preview',
        mode: { label: 'Preview as', panel: 'Panel', subs: 'Subtitles' },
        stage: 'Preview of the lyrics with the chosen look',
        backdrop: { label: 'Backdrop', cover: 'Last cover', light: 'Light', dark: 'Dark' },
        brightTest: 'Bright backdrop test',
        brightHint: 'Turns the left half of the backdrop white, like a very bright video.',
        noCover: 'No YouTube song has played yet, so the backdrop is a gradient in the theme colour.',
        sampleTitle: 'Karaoke sample',
        sampleArtist: 'Japanese, Korean, Chinese, Latin',
      },
    },
  });

  // The sample: one line per script, 1.5 s each, so the four
  // make the 6-second loop. Word times are relative to the line.
  const LINE_SECONDS = 1.5;
  const SAMPLES = Object.freeze([
    { text: '一緒に歌おう', romanization: 'issho ni utaou', words: [[0, 0.4, '一緒'], [0.4, 0.6, 'に'], [0.6, 1.35, '歌おう']] },
    { text: '너와 나 사이의 거리', romanization: 'neowa na sai-ui geori',
      words: [[0, 0.3, '너와 '], [0.3, 0.45, '나 '], [0.45, 0.85, '사이의 '], [0.85, 1.35, '거리']] },
    { text: '月亮代表我的心', romanization: 'yuèliàng dàibiǎo wǒ de xīn',
      words: [[0, 0.3, '月亮'], [0.3, 0.6, '代表'], [0.6, 0.75, '我'], [0.75, 0.9, '的'], [0.9, 1.35, '心']] },
    // The held last word glows, as long notes do.
    { text: 'Stay with me until the morning', romanization: '',
      words: [[0, 0.12, 'Stay '], [0.12, 0.22, 'with '], [0.22, 0.34, 'me '], [0.34, 0.48, 'until '], [0.48, 0.56, 'the '], [0.56, 1.46, 'morning']] },
  ]);
  // The translation line in every language the translator offers
  // (InoriSettings.TARGET_LANGS), in the order of SAMPLES. A line already in
  // that language gets none, as with a real song.
  const TRANSLATIONS = Object.freeze({
    id: ['Ayo bernyanyi bersama', 'Jarak antara kau dan aku', 'Bulan mewakili hatiku', 'Tetaplah bersamaku sampai pagi'],
    en: ['Let’s sing together', 'The distance between you and me', 'The moon represents my heart', null],
    ja: [null, '君と僕のあいだの距離', '月が私の心を伝えてくれる', '朝までそばにいて'],
    ko: ['함께 노래하자', null, '달빛이 내 마음을 대신해', '아침까지 곁에 있어 줘'],
    'zh-Hans': ['一起唱吧', '你和我之间的距离', null, '陪我到天亮'],
    es: ['Cantemos juntos', 'La distancia entre tú y yo', 'La luna representa mi corazón', 'Quédate conmigo hasta el amanecer'],
    'pt-BR': ['Vamos cantar juntos', 'A distância entre você e eu', 'A lua representa o meu coração', 'Fica comigo até o amanhecer'],
    fr: ['Chantons ensemble', 'La distance entre toi et moi', 'La lune représente mon cœur', 'Reste avec moi jusqu’au matin'],
    de: ['Lass uns zusammen singen', 'Die Entfernung zwischen dir und mir', 'Der Mond steht für mein Herz', 'Bleib bei mir bis zum Morgen'],
    th: ['มาร้องเพลงด้วยกันนะ', 'ระยะห่างระหว่างเธอกับฉัน', 'ดวงจันทร์แทนใจฉัน', 'อยู่กับฉันจนถึงเช้า'],
    vi: ['Cùng nhau hát nào', 'Khoảng cách giữa anh và em', 'Ánh trăng nói hộ lòng tôi', 'Ở lại bên em đến sáng'],
    ms: ['Mari menyanyi bersama', 'Jarak antara engkau dan aku', 'Bulan mewakili hatiku', 'Tinggallah bersamaku hingga pagi'],
  });
  // The sample repeats, so the scrolling column keeps moving down; it starts
  // over once a minute.
  const ROUNDS = 10;
  const LOOP_SECONDS = LINE_SECONDS * SAMPLES.length * ROUNDS;

  // The preview stands for a YouTube tab.
  const SITE = 'youtube';
  const CAPABILITIES = Object.freeze({ video: true, inPlayerCaption: true, hideCaptions: true, dock: true, playerMenu: true,
    sameRecordingToggle: false, ads: 'detected', bar: false, coverForColour: true });
  // How layout.js sizes the lyrics: by the width, times the Ukuran factor.
  const SCALE = Object.freeze({ panel: { width: 420, min: 0.85, max: 1.6 }, subs: { width: 900, min: 0.75, max: 1.15 } });
  const COVER_SIZE = { width: 64, height: 36 };
  const coverUrl = key => `https://i.ytimg.com/vi/${key}/mqdefault.jpg`;

  // Sample backdrops: lightness and chroma are ours, the hue is the look's,
  // as with every Inori colour. stops are [L*, C, hue shift] from the top
  // left to the bottom right; spots are soft discs, [x, y, radius] as parts
  // of the stage, then [L*, C, hue shift, opacity], so the glass has edges
  // to bend.
  const SCENES = Object.freeze({
    cover: {
      stops: [[20, 26, 0], [44, 34, 30], [12, 16, -40]],
      spots: [[0.24, 0.26, 0.26, 74, 40, 50, 0.6], [0.8, 0.7, 0.34, 38, 46, -60, 0.7], [0.62, 0.18, 0.12, 88, 18, 20, 0.7]],
    },
    light: {
      stops: [[97, 3, 0], [90, 9, 40], [94, 6, -30]],
      spots: [[0.3, 0.72, 0.3, 82, 18, 30, 0.5], [0.78, 0.22, 0.2, 99, 2, 0, 0.9]],
    },
    dark: {
      stops: [[6, 3, 0], [13, 6, 20], [5, 2, -20]],
      spots: [[0.7, 0.3, 0.28, 18, 10, 0, 0.6]],
    },
  });
  const SPOT_SOFTNESS = 0.04;
  const WHITE = { l: 100, c: 0, h: 0 };
  // Under a subtitle: a strip, bright on the left and dark on the right, so
  // one line shows how the style holds on both. top is a part
  // of the stage height; the tones are [L*, C, hue shift].
  const STRIP = Object.freeze({ top: 0.56, light: [93, 5, 0], dark: [9, 4, 0] });

  let active = null;
  let lastId = 0;

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);

  function sampleLines(targetLang) {
    const translated = TRANSLATIONS[targetLang] || TRANSLATIONS.en;
    const lines = [];
    for (let round = 0; round < ROUNDS; round++) {
      SAMPLES.forEach((sample, index) => lines.push({
        time: (round * SAMPLES.length + index) * LINE_SECONDS, text: sample.text, romanization: sample.romanization,
        translation: translated[index] || '', words: sample.words,
      }));
    }
    return lines;
  }

  const toned = (hue, [l, c, shift]) => Look.lchToHex(l, c, hue + shift);

  function paintScene(g, width, height, scene, hue) {
    const fill = g.createLinearGradient(0, 0, width, height);
    scene.stops.forEach((stop, index) => fill.addColorStop(index / (scene.stops.length - 1), toned(hue, stop)));
    g.fillStyle = fill;
    g.fillRect(0, 0, width, height);
    const side = Math.max(width, height);
    g.save();
    g.filter = `blur(${Math.round(side * SPOT_SOFTNESS)}px)`;
    for (const [x, y, radius, l, c, shift, opacity] of scene.spots) {
      g.globalAlpha = opacity;
      g.fillStyle = toned(hue, [l, c, shift]);
      g.beginPath();
      g.arc(x * width, y * height, radius * side, 0, 2 * Math.PI);
      g.fill();
    }
    g.restore();
  }

  // The image fills the canvas, cropped like CSS object-fit: cover.
  function paintCover(g, width, height, image) {
    const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    g.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
  }

  // The song's colour from its cover, or null when the cover
  // cannot be read.
  function seedOf(image) {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, COVER_SIZE);
    const g = canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, COVER_SIZE.width, COVER_SIZE.height);
    try { return Look.seedFromPixels(g.getImageData(0, 0, COVER_SIZE.width, COVER_SIZE.height).data, COVER_SIZE.width, COVER_SIZE.height); }
    catch { return null; }
  }

  // The cover of the YouTube song played last, read through CORS (i.ytimg.com
  // allows it), with the colour the library keeps for that song when it has
  // one. Songs on other sites keep no cover address. null without a song.
  async function lastCover(ctx) {
    const Core = root.InoriYouTubeCore;
    let songs;
    try { songs = await (await ctx.library()).listSongs(); } catch { return null; }
    const latest = songs
      .filter(song => (song.site === 'youtube' || song.site === 'ytmusic') && Core.VIDEO_ID.test(song.key) && song.playedAt > 0)
      .reduce((best, song) => !best || song.playedAt > best.playedAt ? song : best, null);
    if (!latest) return null;
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = coverUrl(latest.key);
    try { await image.decode(); } catch { return null; }
    const stored = plain(latest.look) && plain(latest.look.seed) ? latest.look.seed : null;
    return { image, seed: stored || seedOf(image) };
  }

  function create(ctx) {
    active?.destroy();
    const { el, segmented } = ctx.ui;
    const drafts = new Map();
    const state = { mode: ctx.settings.display === 'subs' ? 'subs' : 'panel', backdrop: 'cover', brightTest: false,
      cover: null, visible: false, linesFor: '', scene: '', frame: 0, relayout: false, wrapTimer: 0, origin: performance.now() };

    const canvas = el('canvas', { className: 'preview-backdrop', 'aria-hidden': 'true' });
    const stage = el('div', { className: 'preview-stage', role: 'img', 'aria-label': k('stage') }, canvas);
    const views = {
      panel: Inori.panel.createView({ root: stage, mode: 'preview', label: 'YouTube', capabilities: CAPABILITIES }),
      subs: Inori.panel.createView({ root: stage, mode: 'caption', label: 'YouTube', capabilities: CAPABILITIES }),
    };
    for (const [mode, view] of Object.entries(views)) {
      // A picture of the lyrics, not a second set of controls: it takes no
      // pointer, focus or screen reader.
      view.el.inert = true;
      // The page's one lyrics host is on the site; this is a copy of it.
      view.el.removeAttribute('id');
      view.el.classList.add('preview-' + mode);
      view.setTrack({ title: k('sampleTitle'), artist: k('sampleArtist') });
      view.setStatus({ kind: 'ok', text: '' });
      view.setClock(() => ({ time: elapsed(), running: true, rate: 1 }));
      view.on('boundary', () => drive(false));
    }

    const modes = segmented([['panel', k('mode.panel')], ['subs', k('mode.subs')]], mode => {
      state.mode = mode;
      showMode();
    }, { label: k('mode.label') });
    const backdropLabel = `preview-backdrop-${++lastId}`;
    const backdrops = segmented(['cover', 'light', 'dark'].map(value => [value, k('backdrop.' + value)]), value => {
      state.backdrop = value;
      paintBackdrop();
    }, { labelledBy: backdropLabel });
    const brightTest = el('input', { type: 'checkbox', role: 'switch', className: 'switch', title: k('brightHint') });
    brightTest.addEventListener('change', () => { state.brightTest = brightTest.checked; paintBackdrop(); });
    const note = el('p', { className: 'row-hint preview-note', text: k('noCover'), hidden: true });
    const node = el('aside', { className: 'look-preview', 'aria-label': k('title') },
      el('div', { className: 'look-preview-head' }, el('h3', { className: 'preview-title', text: k('title') }), modes.node),
      stage,
      el('div', { className: 'preview-tools' },
        el('div', { className: 'preview-tool' }, el('span', { className: 'preview-tool-label', id: backdropLabel, text: k('backdrop.label') }), backdrops.node),
        el('label', { className: 'preview-tool' }, brightTest, el('span', { className: 'preview-tool-label', text: k('brightTest') })),
        note));
    modes.set(state.mode);
    backdrops.set(state.backdrop);

    // Playback of the sample: a clock that runs from `origin`, and a render
    // at every line the views announce, plus the start of every new loop.
    function elapsed() { return ((performance.now() - state.origin) / 1000) % LOOP_SECONDS; }
    function drive(force) {
      clearTimeout(state.wrapTimer);
      if (!state.visible) return;
      views[state.mode].render(force);
      state.wrapTimer = setTimeout(() => drive(false), (LOOP_SECONDS - elapsed()) * 1000 + 20);
    }

    function look() {
      let settings = ctx.settings;
      for (const patch of drafts.values()) settings = Settings.merge(settings, patch);
      return settings;
    }

    // The view's own sizing rules, with the stage as the window.
    function fit() {
      const panelHost = views.panel.el;
      const inset = parseFloat(getComputedStyle(panelHost).top) || 0;
      panelHost.style.setProperty('--inori-height', `${Math.max(0, stage.clientHeight - 2 * inset)}px`);
      const floatScale = clamp(look().floatScale || 1, 0.5, 2.5);
      for (const [mode, view] of Object.entries(views)) {
        const rule = SCALE[mode];
        const base = clamp((view.el.offsetWidth || rule.width) / rule.width, rule.min, rule.max);
        view.el.style.setProperty('--inori-scale', String(Math.round(clamp(base * floatScale, 0.5, 2.5) * 1000) / 1000));
      }
    }

    // relayout: lines may have changed size (voices, lettering, Ukuran), so
    // the views lay their lines out again. Slider drafts only recolour.
    function paint(relayout) {
      state.frame = 0;
      state.relayout = false;
      const settings = look();
      const resolved = Inori.appearance.apply(views.panel.el, { settings, site: SITE, primary: settings.primary });
      const voices = { romanization: settings.romanization !== false, translation: settings.translation !== false,
        primary: settings.primary, view: settings.view, targetLang: settings.targetLang };
      const relines = state.linesFor !== settings.targetLang;
      for (const view of Object.values(views)) {
        view.applyLook(resolved, settings.look);
        view.setVoices(voices);
        if (relines) view.setLines(sampleLines(settings.targetLang));
      }
      state.linesFor = settings.targetLang;
      Inori.glass.setLook(resolved);
      fit();
      paintBackdrop();
      if (relayout || relines) drive(true);
    }
    // Slider drafts arrive with every input event: one paint per frame.
    function schedulePaint(relayout) {
      state.relayout ||= relayout;
      if (!state.frame) state.frame = requestAnimationFrame(() => paint(state.relayout));
    }
    const repaintAll = () => schedulePaint(true);

    function paintBackdrop() {
      const hue = Look.hexToLch(Inori.appearance.current()?.palette.accent ?? Look.THEMES.inori.palette.accent).h;
      const ratio = devicePixelRatio || 1;
      const width = Math.round(stage.clientWidth * ratio), height = Math.round(stage.clientHeight * ratio);
      const cover = state.backdrop === 'cover' ? state.cover : null;
      const scene = JSON.stringify([state.mode, state.backdrop, state.brightTest, Math.round(hue), width, height, !!cover]);
      note.hidden = state.backdrop !== 'cover' || !!state.cover;
      if (scene === state.scene || !width || !height) return;
      state.scene = scene;
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d');
      if (cover) paintCover(g, width, height, cover.image);
      else paintScene(g, width, height, SCENES[state.backdrop], hue);
      if (state.mode === 'subs') {
        const top = Math.round(height * STRIP.top), middle = Math.round(width / 2);
        g.fillStyle = toned(hue, STRIP.light);
        g.fillRect(0, top, middle, height - top);
        g.fillStyle = toned(hue, STRIP.dark);
        g.fillRect(middle, top, width - middle, height - top);
      }
      if (state.brightTest) {
        g.fillStyle = Look.lchToHex(WHITE.l, WHITE.c, WHITE.h);
        g.fillRect(0, 0, Math.round(width / 2), height);
      }
      Inori.glass.refresh();
    }

    function showMode() {
      for (const [mode, view] of Object.entries(views)) view.el.hidden = mode !== state.mode;
      fit();
      paintBackdrop();
      drive(true);
    }

    // The sample plays only while the stage is on screen.
    const seen = new IntersectionObserver(([entry]) => {
      const visible = entry.isIntersecting && !document.hidden;
      if (visible === state.visible) return;
      state.visible = visible;
      if (visible) { state.origin = performance.now(); fit(); paintBackdrop(); drive(true); }
      else clearTimeout(state.wrapTimer);
    });
    const resized = new ResizeObserver(() => { fit(); paintBackdrop(); });
    const onVisibility = () => {
      if (document.hidden) { state.visible = false; clearTimeout(state.wrapTimer); return; }
      seen.unobserve(stage);
      seen.observe(stage);
    };

    Inori.appearance.attach(views.subs.el);
    paint(true);
    showMode();
    seen.observe(stage);
    resized.observe(stage);
    document.addEventListener('visibilitychange', onVisibility);
    // A lettering that finishes loading changes the size of the lines.
    document.fonts.addEventListener('loadingdone', repaintAll);
    ctx.onSettings(repaintAll);
    lastCover(ctx).then(cover => {
      if (active !== instance || !cover) return;
      state.cover = cover;
      Inori.appearance.setSeed(cover.seed);
      paint(false);
    });

    const instance = {
      node,
      draft(key, patch) {
        if (patch) drafts.set(key, patch); else drafts.delete(key);
        schedulePaint(false);
      },
      destroy() {
        if (active === instance) active = null;
        clearTimeout(state.wrapTimer);
        cancelAnimationFrame(state.frame);
        seen.disconnect();
        resized.disconnect();
        document.removeEventListener('visibilitychange', onVisibility);
        document.fonts.removeEventListener('loadingdone', repaintAll);
        for (const view of Object.values(views)) {
          Inori.appearance.detach(view.el);
          view.destroy();
        }
      },
    };
    active = instance;
    return instance;
  }

  root.InoriPreview = Object.freeze({ create });
})(globalThis);
