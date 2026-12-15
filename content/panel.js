/* Inori Lyrics: the lyrics view. One factory builds the view for
   every place it shows: on the page (as a panel, a caption or a launcher
   capsule), in the floating window, and in the previews of the extension's
   own pages. It owns its shadow root, the header, the lyrics, the sheets,
   the footer, the controls of subtitle mode and the karaoke. It knows
   nothing of sites or lookups: the controller feeds it, and what the viewer
   asks for leaves as events (view.on). The one request it sends itself is
   the song search of its Lagu sheet.

   Every surface is glass: the panel (or docked card, PiP
   window, preview), the launcher, the hover capsule, its Waktu and Tampilan
   popovers and a Kaca caption. Sheets and controls inside them are tinted
   wells.

   Events: menu (the display-mode button), open (bool), retry, offset
   (seconds), scale (step), setting ({ key, value }), look ({ patch, commit }:
   a change of settings.look, previewed while commit is false), options
   (the settings page's hash), research, pick (candidate id), reset,
   retranslate, styles (the Gaya button), display (mode), action (a status
   chip's action), seek (line time), line (index), boundary (the next line
   is due: render again), sheet (a sheet opened, closed or changed size),
   reflow (its size may have changed), styled (its stylesheets apply). */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const I18n = globalThis.InoriI18n;
  const t = (key, vars) => I18n.t(key, vars);

  I18n.define('panel', {
    id: {
      dragHint: 'Geser untuk memindahkan. Klik dua kali untuk kembali ke pojok.',
      displayMenu: 'Cara menampilkan lirik',
      close: 'Tutup panel lirik',
      lyrics: 'Lirik lagu',
      searching: 'Mencari lirik',
      idle: 'Putar lagu untuk menampilkan lirik.',
      later: 'Lirik 0,5 detik lebih lambat',
      sooner: 'Lirik 0,5 detik lebih cepat',
      offset: 'Setelan waktu lirik',
      offsetHint: 'Naikkan kalau liriknya telat dari lagu. Diingat untuk video ini.',
      reset: 'Reset',
      resetOffset: 'Kembalikan waktu lirik ke 0',
      seconds: '{value} dtk',
      tools: { time: 'Waktu', look: 'Tampilan', song: 'Lagu', notes: 'Anotasi' },
      timingNow: 'Atur waktu lirik, sekarang {value}',
      songHint: 'Cari atau ganti lagu',
      notesHint: 'Anotasi Genius (Alt+R)',
      theme: 'Tema',
      themes: 'Pilih tema',
      autoColour: 'Warna ikut lagu',
      pinColour: 'Sematkan warna lagu ini',
      pinnedColour: 'Warna ini disematkan untuk lagu ini.',
      chooseColour: 'Ganti warna lagu ini…',
      songHue: 'Warna lagu ini',
      greyCover: 'Sampul lagu ini hampir tanpa warna, jadi warnanya ikut tema.',
      colour: 'Warna',
      colourRole: { ink: 'Lirik', accent: 'Utama' },
      colourRoleLabel: { ink: 'Warna lirik', accent: 'Warna utama, untuk baris yang sedang dinyanyikan' },
      colourSwatch: 'Warna {code}',
      myTheme: 'Tema saya {n}',
      savedAsTheme: 'Disimpan sebagai tema “{name}”.',
      themesFull: 'Sudah ada 12 tema. Hapus satu dulu di pengaturan.',
      accentBySong: 'Warna utama ikut lagu selama Warna ikut lagu menyala.',
      glass: 'Kaca',
      glassLevel: { label: 'Gaya kaca', clear: 'Bening', frost: 'Buram', solid: 'Pekat' },
      byTheme: 'Diatur oleh tema {theme}',
      strength: 'Kekuatan',
      strengthLabel: 'Kekuatan kaca, dari datar ke melengkung',
      clarity: 'Kebeningan',
      clarityLabel: 'Kebeningan kaca, dari gelap ke bening',
      size: 'Ukuran',
      smaller: 'Perkecil teks lirik',
      larger: 'Perbesar teks lirik',
      primary: { label: 'Baris utama', row: 'Baris utama', original: 'Asli', romanization: 'Cara baca', translation: 'Terjemahan' },
      subsStyle: { label: 'Gaya subtitle', row: 'Gaya', theme: 'Ikut tema', box: 'Kotak', outline: 'Garis tepi', neon: 'Neon',
        'neon-classic': 'Neon klasik', glass: 'Kaca' },
      moreLook: 'Pengaturan tampilan lainnya',
      capsule: 'Kontrol subtitle',
      styleNow: 'Gaya: {style}',
      backToPanel: 'Panel',
      backToPanelHint: 'Kembali ke panel lirik',
      lookMore: 'Tampilan…',
      searchPlaceholder: 'Judul lagu atau artis',
      searchLabel: 'Cari judul lagu atau artis',
      searchSubmit: 'Cari',
      searchResults: 'Hasil pencarian lagu',
      searchBusy: 'Mencari lagu…',
      searchFailed: 'Pencarian belum berhasil. Coba lagi.',
      searchEmpty: 'Belum ditemukan. Coba judul dan nama artisnya saja.',
      untitled: 'Tanpa judul',
      timingWords: 'Per kata',
      timingLines: 'Per baris',
      timingNone: 'Tanpa waktu',
      inUse: 'Dipakai',
      suggested: 'Dipakai untuk versi lain lagu ini',
      lengthSame: 'Durasi sama',
      lengthDiff: 'Selisih {value}',
      wrongLyrics: 'Lirik salah? Cari lagi',
      wrongLyricsHint: 'Hapus pilihan dan lirik tersimpan lagu ini, lalu cari lagi',
      source: 'Lirik dari {provider}',
      sourceWords: ', waktu per kata',
      sourceWordsFrom: ', waktu per kata dari {source}',
      translatedBy: 'Terjemahan oleh {name}',
      readingBy: 'Cara baca oleh {name}',
      voicedBy: 'Terjemahan dan cara baca oleh {name}',
      retranslate: 'Terjemahkan ulang dengan model ini',
      show: 'Tampilkan Inori Lyrics',
      openPanel: 'Buka panel lirik',
    },
    en: {
      dragHint: 'Drag to move. Double-click to return it to the corner.',
      displayMenu: 'Display mode',
      close: 'Close the lyrics panel',
      lyrics: 'Song lyrics',
      searching: 'Looking for lyrics',
      idle: 'Play a song to show its lyrics.',
      later: 'Lyrics 0.5 seconds later',
      sooner: 'Lyrics 0.5 seconds sooner',
      offset: 'Lyric timing',
      offsetHint: 'Raise this if the lyrics come in late. Saved for this video.',
      reset: 'Reset',
      resetOffset: 'Set the lyric timing back to 0',
      seconds: '{value} s',
      tools: { time: 'Timing', look: 'Appearance', song: 'Song', notes: 'Notes' },
      timingNow: 'Adjust the lyric timing, now {value}',
      songHint: 'Find or change the song',
      notesHint: 'Genius annotations (Alt+R)',
      theme: 'Theme',
      themes: 'Choose a theme',
      autoColour: 'Colours follow the song',
      pinColour: 'Pin this song’s colour',
      pinnedColour: 'This colour is pinned to this song.',
      chooseColour: 'Change this song’s colour…',
      songHue: 'This song’s colour',
      greyCover: 'This cover has almost no colour, so the colours follow the theme.',
      colour: 'Colour',
      colourRole: { ink: 'Lyrics', accent: 'Main' },
      colourRoleLabel: { ink: 'Lyric colour', accent: 'Main colour, for the line being sung' },
      colourSwatch: 'Colour {code}',
      myTheme: 'My theme {n}',
      savedAsTheme: 'Saved as the theme “{name}”.',
      themesFull: 'There are already 12 themes. Delete one in the settings first.',
      accentBySong: 'The main colour follows the song while Colours follow the song is on.',
      glass: 'Glass',
      glassLevel: { label: 'Glass style', clear: 'Clear', frost: 'Frosted', solid: 'Solid' },
      byTheme: 'Set by the {theme} theme',
      strength: 'Strength',
      strengthLabel: 'Glass strength, from flat to curved',
      clarity: 'Clarity',
      clarityLabel: 'Glass clarity, from dark to clear',
      size: 'Size',
      smaller: 'Smaller lyrics',
      larger: 'Larger lyrics',
      primary: { label: 'Main line', row: 'Main line', original: 'Original', romanization: 'Reading', translation: 'Translation' },
      subsStyle: { label: 'Subtitle style', row: 'Style', theme: 'Theme default', box: 'Box', outline: 'Outline', neon: 'Neon',
        'neon-classic': 'Classic neon', glass: 'Glass' },
      moreLook: 'More appearance settings',
      capsule: 'Subtitle controls',
      styleNow: 'Style: {style}',
      backToPanel: 'Panel',
      backToPanelHint: 'Back to the lyrics panel',
      lookMore: 'Appearance…',
      searchPlaceholder: 'Song title or artist',
      searchLabel: 'Search for a song title or artist',
      searchSubmit: 'Search',
      searchResults: 'Song search results',
      searchBusy: 'Searching…',
      searchFailed: 'The search failed. Try again.',
      searchEmpty: 'Nothing found. Try just the title and the artist.',
      untitled: 'Untitled',
      timingWords: 'Per word',
      timingLines: 'Per line',
      timingNone: 'No timing',
      inUse: 'In use',
      suggested: 'Used for another version of this song',
      lengthSame: 'Same length',
      lengthDiff: '{value} off',
      wrongLyrics: 'Wrong lyrics? Search again',
      wrongLyricsHint: 'Delete your pick and the saved lyrics for this song, then search again',
      source: 'Lyrics from {provider}',
      sourceWords: ', word timing',
      sourceWordsFrom: ', word timing from {source}',
      translatedBy: 'Translated by {name}',
      readingBy: 'Reading by {name}',
      voicedBy: 'Translation and reading by {name}',
      retranslate: 'Translate again with this model',
      show: 'Show Inori Lyrics',
      openPanel: 'Open the lyrics panel',
    },
  });

  const PRODUCT = 'Inori Lyrics';
  // Seconds of song time a caption line appears before it is sung.
  const CAPTION_LEAD = 0.4;
  const VOICES = Object.freeze(['original', 'romanization', 'translation']);
  const GLASS_LEVELS = Object.freeze(['clear', 'frost', 'solid']);
  // The colours of the Warna row: the lyrics and the main colour (the sung
  // line, and the reading while it follows the main colour).
  const COLOUR_PICKS = Object.freeze(['ink', 'accent']);
  // Colour stops of the hue strip, one every 30°.
  const HUE_STOPS = 12;
  // Corner radii of the lens maps; a capsule's is half its fixed height.
  const RADIUS = Object.freeze({ surface: 28, popover: 14, capsule: 18, launcher: 23 });
  // The capsule hides after this long without movement in fullscreen,
  // and this long after the pointer leaves it elsewhere.
  const CAPSULE_IDLE_MS = 2000;
  const CAPSULE_LEAVE_MS = 400;
  // The space between an overlaid sheet and the lyrics' bottom edge (content.css).
  const SHEET_GAP = 4;
  // Brand names of the services a voice can come from.
  const PROVIDER_NAMES = Object.freeze({ google: 'Google', deepl: 'DeepL', openai: 'OpenAI', deepseek: 'DeepSeek',
    gemini: 'Gemini', openrouter: 'OpenRouter', groq: 'Groq', mistral: 'Mistral', xai: 'xAI', ollama: 'Ollama',
    lmstudio: 'LM Studio', claude: 'Claude' });

  // The language of a lyric line, for its font slot: Hangul is
  // Korean, kana Japanese, and Han without kana Chinese, unless the song is
  // Japanese (Han-only lines of a Japanese song are Japanese). '' otherwise.
  const HANGUL = /\p{Script=Hangul}/u;
  const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const HAN = /\p{Script=Han}/u;
  function lineLang(text, songLang = '') {
    const value = String(text || '');
    if (HANGUL.test(value)) return 'ko';
    if (KANA.test(value)) return 'ja';
    if (HAN.test(value)) return songLang === 'ja' ? 'ja' : 'zh';
    return '';
  }
  // A song with kana anywhere is sung in Japanese.
  const songLanguage = lines => (lines || []).some(line => KANA.test(line?.text || '')) ? 'ja' : '';
  // The selectedId INORI_LOOKUP takes for a saved pick's reference: the
  // LRCLIB number, or the provider reference itself. null for anything else.
  function pickId(ref) {
    const value = String(ref ?? '');
    const lrclib = /^lrclib:(\d{1,15})$/.exec(value);
    if (lrclib) return Number(lrclib[1]);
    return /^(?:unison|apple):\d{1,15}$/.test(value) ? value : null;
  }
  const providerName = name => PROVIDER_NAMES[name] || String(name || '').slice(0, 30);
  // A title or name from a provider as shown: without control characters
  // and the U+FFFD a provider leaves for bytes it could not decode.
  const shownName = value => String(value ?? '').replace(/[\u0000-\u001F\u007F\uFFFD]/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, 300);
  // Who made a voice: { provider, model } as the worker tags it.
  const voiceName = voice => voice?.provider ? [providerName(voice.provider), voice.model].filter(Boolean).join(' · ') : '';

  // Timing correction per song, in seconds.
  function formatSeconds(value) {
    const number = new Intl.NumberFormat(I18n.lang() === 'id' ? 'id-ID' : 'en-US',
      { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(value);
    return t('panel.seconds', { value: number });
  }
  // The name of the Waktu tool and of the capsule's Waktu button. It is the
  // value when that is not zero, so a correction in effect is never forgotten.
  const timeName = offset => offset ? formatSeconds(offset) : t('panel.tools.time');

  // The timing controls: −, a slider, +, the value, a hint and Reset. Built
  // for the Waktu sheet and again for the popover of subtitle mode, so both
  // say the same. change(seconds): the offset asked for.
  function timeControls(change) {
    const { el, textButton, setLabel } = Inori;
    let offset = 0;
    const node = el('div', 'time-rows');
    const row = el('div', 'sheet-row');
    const later = textButton('step', '−', () => change(offset - 0.5));
    const range = el('input', 'slider offset-range');
    Object.assign(range, { type: 'range', min: '-15', max: '15', step: '0.5', value: '0' });
    range.addEventListener('input', () => change(Number(range.value)));
    const sooner = textButton('step', '+', () => change(offset + 0.5));
    row.append(later, range, sooner);
    const foot = el('div', 'sheet-row');
    const value = el('span', 'offset-value');
    const hint = el('p', 'hint');
    const reset = textButton('btn btn-quiet', '', () => change(0));
    foot.append(value, hint, reset);
    node.append(row, foot);

    function texts() {
      setLabel(later, t('panel.later'));
      range.setAttribute('aria-label', t('panel.offset'));
      setLabel(sooner, t('panel.sooner'));
      hint.textContent = t('panel.offsetHint');
      reset.textContent = t('panel.reset');
      setLabel(reset, t('panel.resetOffset'));
    }
    function update(seconds) {
      offset = seconds;
      value.textContent = formatSeconds(offset);
      if (Number(range.value) !== offset) range.value = String(offset);
      range.setAttribute('aria-valuetext', value.textContent);
      range.style.setProperty('--fill', `${((offset + 15) / 30) * 100}%`);
    }
    return { el: node, texts, update };
  }

  // root: where the host goes. mode: 'panel' | 'caption' | 'pip' | 'preview'.
  // label: the site, shown while no song is named. capabilities: the
  // site's.
  function createView({ root, mode = 'panel', label = '', capabilities = {} } = {}) {
    const Core = globalThis.InoriYouTubeCore;
    const Look = globalThis.InoriLook;
    const { el, icon, setLabel, button, textButton, segmented, markPressed } = Inori;
    const glass = Inori.glass;
    const handlers = new Map();
    const emit = (name, data) => { for (const fn of [...(handlers.get(name) || [])]) fn(data); };

    const model = {
      lines: [], timed: false, words: true, songLang: '', targetLang: '',
      voices: { romanization: true, translation: true, primary: 'original', view: 'scroll' },
      open: true, subs: mode === 'caption', pip: mode === 'pip', docked: false, pillLines: false,
      display: mode === 'caption' ? 'subs' : 'panel', offset: 0, floatScale: 1, subsStyle: 'box',
      status: { kind: 'idle', text: '', chips: [], loading: false, failed: false, empty: '', paused: false },
      index: -2, rowsKey: '', browse: 0, sheet: '', cover: 0, popover: '',
      marks: new Map(), query: '', duration: 0, candidates: [], suggested: null, current: null,
      clock: null, wordsDirty: false, searchSequence: 0,
    };
    const timers = { boundary: null, browse: null, notice: null, capsule: null };
    // What the view listens to outside itself, let go by destroy().
    const detachers = [];

    const host = el('div');
    if (mode !== 'preview') host.id = 'inori-youtube-lyrics';
    host.dataset.inoriLyrics = 'true';
    host.classList.toggle('preview', mode === 'preview');
    const shadow = host.attachShadow({ mode: 'open' });
    // Until the stylesheets apply, the host is a hidden full-width block,
    // which would freeze the type scale at its maximum: whatever was
    // measured before must be measured again.
    Inori.appearance.style(shadow, mode === 'preview' ? 'preview' : 'lyrics').then(() => emit('styled'));

    // A glass surface: the class, its kind, and a scrim as
    // its first child.
    const scrim = () => {
      const node = el('div', 'scrim');
      node.setAttribute('aria-hidden', 'true');
      return node;
    };
    function surface(tag, className, kind, radius, backdrop = 'auto') {
      const node = el(tag, `${className} glass`);
      node.dataset.surface = kind;
      node.append(scrim());
      glass.register(node, { surface: kind, radius, backdrop });
      return node;
    }

    // Header: what is playing, how it shows, close.
    const panel = el('section', 'panel');
    panel.append(scrim());
    const header = el('header', 'header');
    const identity = el('div', 'identity');
    const trackTitle = el('div', 'track-title', PRODUCT);
    const trackArtist = el('div', 'track-artist', label);
    identity.append(trackTitle, trackArtist);
    const modeButton = button('lyrics', () => emit('menu', modeButton), 'icon-button mode-button');
    modeButton.append(icon('expand'));
    modeButton.setAttribute('aria-haspopup', 'menu');
    modeButton.setAttribute('aria-expanded', 'false');
    const close = button('close', () => emit('open', false));
    header.append(identity, modeButton, close);

    // Lyrics: one line at a time, a scrolling column, plain text, or a state.
    const viewport = el('div', 'lyrics');
    viewport.setAttribute('role', 'region');
    const single = el('div', 'single');
    const previous = el('div', 'previous');
    const current = el('div', 'current line-block');
    const original = el('div', 'original');
    const romanization = el('div', 'romanization');
    const translation = el('div', 'translation');
    current.append(original, romanization, translation);
    single.append(previous, current);
    const scroller = el('div', 'scroller');
    const track = el('div', 'track');
    scroller.append(track);
    const unsynced = el('div', 'unsynced');
    const skeleton = el('div', 'skeleton');
    skeleton.append(el('span'), el('span'), el('span'));
    const empty = el('div', 'empty');
    const emptyText = el('p', 'empty-text');
    const retryButton = textButton('btn', '', () => emit('retry'));
    empty.append(emptyText, retryButton);
    // Caption mode has no room for the panel's messages; this short notice
    // says why no lyric line is showing and then steps aside.
    const notice = el('div', 'notice');
    notice.setAttribute('role', 'status');
    viewport.append(single, scroller, unsynced, skeleton, empty, notice);

    // While the colours follow the song, the song's own colour under the
    // switch: pinned for the song, or chosen on a hue strip, and
    // a word when the cover has almost no colour. Also the seed dot on the
    // theme swatches. Only a page with a song playing has a song colour; the
    // previews of the extension's pages do not load auto-colour.js.
    function songColourRow(rows) {
      const colours = Inori.autoColour;
      const row = el('div', 'song-colour');
      row.hidden = true;
      if (!colours) return { el: row, texts() {}, update() {} };
      const pinButton = textButton('btn song-button', '', () => pin());
      const chooseButton = textButton('btn song-button', '', () => showHues(hueBox.hidden));
      chooseButton.setAttribute('aria-expanded', 'false');
      const hueBox = el('div', 'hue-box');
      hueBox.hidden = true;
      const hues = el('input', 'slider hue-strip');
      Object.assign(hues, { type: 'range', min: '0', max: '359', step: '1' });
      hueBox.append(hues);
      const note = el('span', 'look-note song-note');
      note.setAttribute('role', 'status');
      row.append(pinButton, chooseButton, hueBox, note);

      let theme = null;
      let strength = 'soft';
      let said = '';
      // The colour a seed gives the accent, as the song's look would show it.
      const songAccent = seed => Look.derive(theme.palette, { seed, auto: { strength, accent: true, glass: false, subs: false } }).accent;
      const failed = reply => {
        if (reply.ok) return '';
        const error = reply.error;
        return (typeof error === 'string' ? error : error?.message) || t('common.saveError.unknown');
      };

      async function pin() {
        const pinned = pinButton.getAttribute('aria-pressed') !== 'true';
        const reply = await colours.pin(pinned);
        said = failed(reply) || (pinned && reply.ok ? t('panel.pinnedColour') : '');
        show();
      }
      function showHues(open) {
        hueBox.hidden = !open;
        chooseButton.setAttribute('aria-expanded', String(open));
        if (!open) return;
        const seed = colours.current().seed;
        hues.value = String(Math.round(seed ? seed.h : 0));
        paintStrip();
        hues.focus({ preventScroll: true });
      }
      // The strip runs through the song colours of this theme and strength;
      // its thumb is the colour under it.
      const chosen = hue => songAccent({ h: hue, c: colours.CHOSEN_CHROMA });
      const showHue = () => hues.style.setProperty('--hue', chosen(Number(hues.value)));
      function paintStrip() {
        const stops = Array.from({ length: HUE_STOPS + 1 }, (_, step) => chosen(step * 360 / HUE_STOPS));
        hues.style.setProperty('--hues', `linear-gradient(to right, ${stops.join(', ')})`);
        showHue();
      }
      hues.addEventListener('input', showHue);
      hues.addEventListener('change', async () => {
        said = failed(await colours.choose(Number(hues.value)));
        show();
      });

      function show() {
        const colour = colours.current();
        const on = colour.active && !!colour.key && rows.classList.contains('auto-colour');
        row.hidden = !on;
        if (!on) {
          showHues(false);
          said = '';
        }
        pinButton.setAttribute('aria-pressed', String(colour.pinned));
        rows.classList.toggle('no-seed', !colour.seed);
        if (colour.seed && theme) rows.style.setProperty('--seed-dot', songAccent(colour.seed));
        note.textContent = said || (colour.grey ? t('panel.greyCover') : '');
        note.hidden = !note.textContent;
      }
      // A new song starts without what was said about the last one.
      let key = '';
      detachers.push(colours.onChange(colour => {
        if (colour.key !== key) { key = colour.key; said = ''; }
        show();
      }));

      return {
        el: row,
        texts() {
          pinButton.textContent = t('panel.pinColour');
          chooseButton.textContent = t('panel.chooseColour');
          hues.setAttribute('aria-label', t('panel.songHue'));
          said = '';
          show();
        },
        update(resolved, look) {
          theme = resolved.theme;
          strength = look.auto?.strength === 'vivid' ? 'vivid' : 'soft';
          if (!hueBox.hidden) paintStrip();
          show();
        },
      };
    }

    // The look controls: the rows of the Tampilan sheet, built again for the
    // popover of subtitle mode so both say the same.
    function lookRows() {
      const rows = el('div', 'look-rows');
      const labelFor = () => el('span', 'look-label');
      const themeLabel = labelFor();
      const themeCell = el('div', 'look-cell look-themes');
      const strip = el('div', 'theme-strip');
      strip.setAttribute('role', 'group');
      const auto = el('label', 'switch-row');
      const autoSwitch = el('input', 'switch');
      autoSwitch.type = 'checkbox';
      autoSwitch.setAttribute('role', 'switch');
      autoSwitch.addEventListener('change', () => emit('look', { patch: { color: autoSwitch.checked ? 'auto' : 'theme' }, commit: true }));
      const autoText = el('span');
      auto.append(autoSwitch, autoText);
      const song = songColourRow(rows);
      themeCell.append(strip, auto, song.el);

      // Warna: a colour picked here is kept in a theme of one's own, the one
      // in use or a new one made from it, as "Buat tema sendiri" would.
      const colourLabel = labelFor();
      const colourCell = el('div', 'look-cell look-colours');
      const picks = COLOUR_PICKS.map(role => {
        const group = el('div', 'colour-picks');
        group.setAttribute('role', 'group');
        const name = el('span', 'look-label');
        const dots = el('div', 'colour-dots');
        for (const { hex } of Look.colourSwatches(role)) {
          const dot = textButton('colour-dot', '', () => recolour(role, hex));
          dot.dataset.value = hex;
          dot.style.setProperty('--swatch', hex);
          dots.append(dot);
        }
        group.append(name, dots);
        return { role, group, name, dots };
      });
      const colourNote = el('span', 'look-note');
      colourCell.append(...picks.map(pick => pick.group), colourNote);

      const glassLabel = labelFor();
      const glassCell = el('div', 'look-cell');
      const levels = segmented(GLASS_LEVELS, level => emit('look', { patch: { glass: { level } }, commit: true }));
      levels.classList.add('seg');
      const strength = glassSlider('strength');
      const clarity = glassSlider('clarity');
      const themeNote = el('span', 'look-note');
      glassCell.append(levels, strength.el, clarity.el, themeNote);

      const sizeLabel = labelFor();
      const sizeCell = el('div', 'look-cell');
      const smaller = textButton('step', 'A−', () => emit('scale', -0.1));
      const sizeValue = el('span', 'look-value', '100%');
      const larger = textButton('step', 'A+', () => emit('scale', 0.1));
      const primaryText = el('span', 'look-label');
      const primary = segmented(VOICES, value => emit('setting', { key: 'primary', value }));
      primary.classList.add('seg');
      // The main line's name stays with its choices when the row wraps.
      const primaryGroup = el('span', 'look-group');
      primaryGroup.append(primaryText, primary);
      sizeCell.append(smaller, sizeValue, larger, primaryGroup);

      const more = textButton('link-button', '', () => emit('options', '#tampilan'));
      rows.append(themeLabel, themeCell, colourLabel, colourCell, glassLabel, glassCell, sizeLabel, sizeCell, more);

      let themesKey = '';
      let choice = { theme: 'inori' };
      // What the Warna row last said, while its theme is still in use.
      let colourSaid = null;
      function recolour(role, hex) {
        const look = { ...choice, custom: Array.isArray(choice.custom) ? choice.custom : [] };
        const own = look.custom.some(entry => entry.id === look.theme) ? look.theme : null;
        const draft = Look.themeDraft(look, own, Look.unusedThemeName(look.custom, n => t('panel.myTheme', { n })));
        if (!draft.id) {
          colourSaid = { theme: look.theme, text: t('panel.themesFull') };
          showColourNote();
          return;
        }
        colourSaid = draft.saved ? null : { theme: draft.id, text: t('panel.savedAsTheme', { name: draft.name }) };
        emit('look', { patch: Look.draftPatch(look, Look.draftColour(draft, role, hex)).look, commit: true });
      }
      const accentBySong = () => choice.color === 'auto' && choice.auto?.accent !== false;
      function showColourNote() {
        colourNote.textContent = colourSaid?.text || (accentBySong() ? t('panel.accentBySong') : '');
        colourNote.hidden = !colourNote.textContent;
      }
      // A 0-100 slider of look.glass[key], named panel.<key>. The glass
      // follows it at once; the setting is saved when it is let go.
      function glassSlider(key) {
        const box = el('label', 'strength');
        const text = el('span', 'look-label');
        const input = el('input', 'slider');
        Object.assign(input, { type: 'range', min: '0', max: '100', step: '1' });
        const value = el('span', 'look-value');
        const show = number => {
          input.style.setProperty('--fill', `${number}%`);
          value.textContent = String(number);
        };
        const patch = () => ({ glass: { [key]: Number(input.value) } });
        input.addEventListener('input', () => { show(Number(input.value)); emit('look', { patch: patch(), commit: false }); });
        input.addEventListener('change', () => emit('look', { patch: patch(), commit: true }));
        box.append(text, input, value);
        return {
          el: box,
          texts() {
            text.textContent = t(`panel.${key}`);
            input.setAttribute('aria-label', t(`panel.${key}Label`));
          },
          update(number, disabled) {
            input.disabled = disabled;
            if (input.getRootNode().activeElement === input) return;
            input.value = String(number);
            show(number);
          },
        };
      }
      // The built-in themes, then the viewer's own: each swatch
      // is the theme's accent on its base, named under it.
      function drawThemes(look) {
        const custom = Array.isArray(look.custom) ? look.custom : [];
        const entries = [...Object.values(Look.THEMES), ...custom.map(entry => Look.themeFor({ theme: entry.id, custom: [entry] }))];
        const key = I18n.lang() + JSON.stringify(custom);
        if (key === themesKey) return;
        themesKey = key;
        strip.replaceChildren(...entries.map(theme => {
          const swatch = textButton('theme', '', () => emit('look', { patch: { theme: theme.id }, commit: true }));
          swatch.dataset.theme = theme.id;
          const dot = el('span', 'theme-dot');
          dot.style.setProperty('--theme-base', theme.palette.base);
          dot.style.setProperty('--theme-accent', theme.palette.accent);
          swatch.append(dot, el('span', 'theme-name', theme.name[I18n.lang()] || theme.name.id));
          return swatch;
        }));
      }
      function texts() {
        themeLabel.textContent = t('panel.theme');
        colourLabel.textContent = t('panel.colour');
        for (const { role, group, name, dots } of picks) {
          name.textContent = t(`panel.colourRole.${role}`);
          group.setAttribute('aria-label', t(`panel.colourRoleLabel.${role}`));
          for (const dot of dots.children) setLabel(dot, t('panel.colourSwatch', { code: dot.dataset.value.toUpperCase() }));
        }
        colourSaid = null;
        showColourNote();
        strip.setAttribute('aria-label', t('panel.themes'));
        autoText.textContent = t('panel.autoColour');
        song.texts();
        glassLabel.textContent = t('panel.glass');
        levels.setAttribute('aria-label', t('panel.glassLevel.label'));
        for (const option of levels.children) option.textContent = t(`panel.glassLevel.${option.dataset.value}`);
        strength.texts();
        clarity.texts();
        sizeLabel.textContent = t('panel.size');
        setLabel(smaller, t('panel.smaller'));
        setLabel(larger, t('panel.larger'));
        primaryText.textContent = t('panel.primary.row');
        primary.setAttribute('aria-label', t('panel.primary.label'));
        for (const option of primary.children) option.textContent = t(`panel.primary.${option.dataset.value}`);
        more.textContent = `${t('panel.moreLook')} ›`;
        themesKey = '';
        drawThemes(choice);
      }
      // resolved: the look in force; look: the viewer's choices (settings.look).
      function update(resolved, look) {
        choice = look;
        drawThemes(look);
        for (const swatch of strip.children) swatch.setAttribute('aria-pressed', String(swatch.dataset.theme === resolved.theme.id));
        autoSwitch.checked = look.color === 'auto';
        rows.classList.toggle('auto-colour', autoSwitch.checked);
        song.update(resolved, look);
        if (colourSaid && colourSaid.theme !== resolved.theme.id) colourSaid = null;
        for (const { role, dots } of picks) {
          markPressed(dots, resolved.theme.palette[role]);
          for (const dot of dots.children) dot.disabled = role === 'accent' && accentBySong();
        }
        showColourNote();
        // A theme with its own material (Klasik, Kontras Tinggi) or the
        // system's reduced transparency decides the glass; the row says so.
        const level = resolved.glass.level;
        const chosen = GLASS_LEVELS.includes(look.glass?.level) ? look.glass.level : 'clear';
        const decided = level !== chosen;
        markPressed(levels, level);
        for (const option of levels.children) option.disabled = decided;
        themeNote.textContent = decided && resolved.theme.material ? t('panel.byTheme', { theme: resolved.theme.name[I18n.lang()] || resolved.theme.name.id }) : '';
        themeNote.hidden = !themeNote.textContent;
        // Strength bends the clear lens only; Pekat has nothing to see through.
        strength.update(resolved.glass.strength, level !== 'clear');
        clarity.update(resolved.glass.clarity, level === 'solid');
      }
      function controls({ primary: voice, floatScale }) {
        sizeValue.textContent = `${Math.round((floatScale || 1) * 100)}%`;
        markPressed(primary, voice);
      }
      return { el: rows, texts, update, controls };
    }

    // Sheets: one small settings area at a time, opened from the footer,
    // with a title and a close button. A tinted well, never glass on glass.
    const sheet = el('div', 'sheet');
    sheet.hidden = true;
    sheet.setAttribute('role', 'region');
    const sheetHead = el('div', 'sheet-head');
    const sheetTitle = el('h2', 'sheet-title');
    const sheetClose = button('close', () => showSheet(''), 'icon-button sheet-close');
    sheetHead.append(sheetTitle, sheetClose);

    const changeOffset = seconds => emit('offset', seconds);
    const timeSheet = el('div', 'sheet-part');
    const sheetTime = timeControls(changeOffset);
    timeSheet.append(sheetTime.el);

    const lookSheet = el('div', 'sheet-part');
    const sheetLook = lookRows();
    lookSheet.append(sheetLook.el);

    const songSheet = el('div', 'sheet-part');
    // Where the lyrics on screen come from, and who read and translated them.
    const sourceNote = el('p', 'hint source-note');
    const voiceRow = el('div', 'sheet-row voice-row');
    const voiceNote = el('p', 'hint');
    const retranslateButton = textButton('link-button', '', () => emit('retranslate'));
    voiceRow.append(voiceNote, retranslateButton);
    const searchForm = el('form', 'search-form');
    const searchInput = el('input', 'field search-input');
    searchInput.type = 'search'; searchInput.maxLength = 200;
    const searchSubmit = el('button', 'btn btn-primary');
    searchSubmit.type = 'submit';
    const searchResults = el('div', 'search-results');
    searchForm.append(searchInput, searchSubmit);
    const resetButton = textButton('link-button', '', () => emit('reset'));
    songSheet.append(sourceNote, voiceRow, searchForm, searchResults, resetButton);
    searchForm.addEventListener('submit', searchTracks);
    sheet.append(sheetHead, timeSheet, lookSheet, songSheet);
    const SHEETS = { time: timeSheet, look: lookSheet, song: songSheet };

    // Footer: the open sheet, then what is not right (chips, only when
    // something is not OK), then the tools.
    const footer = el('footer', 'footer');
    const statusRow = el('div', 'status-row');
    const status = el('div', 'status');
    status.setAttribute('role', 'status');
    statusRow.append(status);
    const tools = el('div', 'tools');
    const tool = (iconName, name, action) => {
      const node = button(iconName, action, 'tool');
      node.append(el('span', 'tool-name'));
      node.dataset.tool = name;
      return node;
    };
    const timeTool = tool('clock', 'time', event => toggleSheet('time', event));
    const lookTool = tool('', 'look', event => toggleSheet('look', event));
    lookTool.prepend(el('span', 'aa', 'Aa'));
    const songTool = tool('search', 'song', event => toggleSheet('song', event));
    const notesTool = tool('notes', 'notes', () => emit('research'));
    const SHEET_TOOLS = { time: timeTool, look: lookTool, song: songTool };
    for (const node of Object.values(SHEET_TOOLS)) node.setAttribute('aria-expanded', 'false');
    tools.append(timeTool, lookTool, songTool, notesTool);
    footer.append(sheet, statusRow, tools);

    const resizeHandle = el('div', 'resize-handle');
    resizeHandle.setAttribute('aria-hidden', 'true');
    panel.append(header, viewport, footer, resizeHandle);

    // Subtitle mode: a capsule of controls above the caption, its sibling
    // and never inside it, and its Waktu and Tampilan popovers.
    const capsule = surface('div', 'capsule', 'capsule', RADIUS.capsule);
    capsule.setAttribute('role', 'toolbar');
    const styleButton = textButton('capsule-button style-button', '', () => emit('styles', styleButton));
    styleButton.setAttribute('aria-haspopup', 'menu');
    styleButton.setAttribute('aria-expanded', 'false');
    const styleText = el('span');
    styleButton.append(styleText, icon('expand'));
    const capsuleSmaller = textButton('capsule-button', 'A−', () => emit('scale', -0.1));
    const capsuleLarger = textButton('capsule-button', 'A+', () => emit('scale', 0.1));
    // Named like the Waktu tool; only its icon shows where the capsule is short of room.
    const timeButton = textButton('capsule-button time-button', '', () => togglePopover('time'));
    const timeText = el('span', 'time-name');
    timeButton.append(icon('clock'), timeText);
    const subsExit = textButton('capsule-button subs-exit', '', () => { emit('display', 'panel'); emit('open', true); });
    const lookButton = textButton('capsule-button', '', () => togglePopover('look'));
    capsule.append(styleButton, capsuleSmaller, capsuleLarger, timeButton, subsExit, lookButton);

    // A popover of the capsule: a glass sibling of it, with a title and a
    // close button over its controls. One is open at a time (setPopover).
    function capsulePopover(name, opener, content) {
      opener.setAttribute('aria-haspopup', 'dialog');
      opener.setAttribute('aria-expanded', 'false');
      const node = surface('div', `capsule-popover ${name}-popover`, 'popover', RADIUS.popover);
      node.setAttribute('role', 'dialog');
      node.hidden = true;
      const head = el('div', 'sheet-head');
      const title = el('h2', 'sheet-title');
      const close = button('close', () => setPopover(''), 'icon-button sheet-close');
      head.append(title, close);
      node.append(head, content);
      return { el: node, opener, title, close };
    }
    const popoverTime = timeControls(changeOffset);
    const popoverLook = lookRows();
    const POPOVERS = { time: capsulePopover('time', timeButton, popoverTime.el), look: capsulePopover('look', lookButton, popoverLook.el) };
    const popovers = Object.values(POPOVERS).map(part => part.el);

    // Closed, the panel shrinks to a capsule. It shows the line being sung
    // when the lyrics surely belong to this song, otherwise just the icon.
    const launcher = surface('div', 'launcher', 'capsule', RADIUS.launcher);
    const launcherButton = button('lyrics', () => emit('open', true), 'launcher-button');
    const pillText = el('span', 'pill-text');
    launcherButton.append(pillText);
    launcher.append(launcherButton);
    launcher.hidden = true;
    shadow.append(panel, capsule, ...popovers, launcher);

    // Clicks and keys in the view belong to it, not to the site's shortcuts
    // or to the player underneath.
    for (const part of [panel, capsule, ...popovers]) {
      for (const name of ['click', 'dblclick', 'keydown', 'keyup', 'pointerdown', 'wheel']) part.addEventListener(name, event => event.stopPropagation());
    }
    launcher.addEventListener('click', event => event.stopPropagation());
    panel.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || !model.sheet) return;
      const opener = SHEET_TOOLS[model.sheet];
      showSheet('');
      opener.focus({ preventScroll: true });
      event.preventDefault();
    });
    for (const part of Object.values(POPOVERS)) {
      part.el.addEventListener('keydown', event => {
        if (event.key !== 'Escape') return;
        setPopover('');
        part.opener.focus({ preventScroll: true });
        event.preventDefault();
      });
    }

    // The panel's own surface follows where it is: floating, docked in the
    // column, the floating window or a preview; a caption has none. The
    // glass module chooses what lights each one.
    let panelSurface = '';
    let captionStyle = '';
    function placeSurfaces() {
      const kind = model.subs ? '' : model.pip ? 'pip' : model.docked ? 'dock' : mode === 'preview' ? 'preview' : 'panel';
      if (kind !== panelSurface) {
        if (panelSurface) glass.unregister(panel);
        panelSurface = kind;
        panel.classList.toggle('glass', !!kind);
        if (kind) {
          panel.dataset.surface = kind;
          glass.register(panel, { surface: kind, radius: RADIUS.surface });
        } else delete panel.dataset.surface;
      }
      // The caption is registered in every style, so the Kotak box takes its
      // alpha from the video under it; only Kaca makes it a lens box with a
      // scrim. The glass module reads the scrim at registration, so a new
      // style registers the caption again.
      const style = model.subs ? model.subsStyle : '';
      if (style === captionStyle) return;
      if (captionStyle) glass.unregister(current);
      captionStyle = style;
      const lens = style === 'glass';
      current.classList.toggle('glass', lens);
      current.querySelector(':scope > .scrim')?.remove();
      if (lens) current.prepend(scrim());
      if (style) {
        current.dataset.surface = 'caption';
        glass.register(current, { surface: 'caption', radius: RADIUS.surface, backdrop: 'auto' });
      } else delete current.dataset.surface;
    }
    function updateModeButton() {
      const name = model.pip ? 'popout' : model.subs ? 'subs' : model.docked ? 'dock' : 'lyrics';
      if (modeButton.firstElementChild?.dataset.mode === name) return;
      const glyph = icon(name);
      glyph.dataset.mode = name;
      modeButton.firstElementChild.replaceWith(glyph);
    }

    function applyTexts() {
      panel.setAttribute('aria-label', PRODUCT);
      identity.title = t('panel.dragHint');
      setLabel(modeButton, t('panel.displayMenu'));
      setLabel(close, t('panel.close'));
      viewport.setAttribute('aria-label', t('panel.lyrics'));
      skeleton.setAttribute('aria-label', t('panel.searching'));
      retryButton.textContent = t('common.retry');
      setLabel(sheetClose, t('common.close'));
      sheetTime.texts();
      searchInput.placeholder = t('panel.searchPlaceholder');
      searchInput.setAttribute('aria-label', t('panel.searchLabel'));
      searchSubmit.textContent = t('panel.searchSubmit');
      searchResults.setAttribute('aria-label', t('panel.searchResults'));
      resetButton.textContent = t('panel.wrongLyrics');
      setLabel(resetButton, t('panel.wrongLyricsHint'));
      retranslateButton.textContent = t('panel.retranslate');
      for (const node of [timeTool, lookTool, songTool, notesTool]) node.lastElementChild.textContent = t(`panel.tools.${node.dataset.tool}`);
      setLabel(lookTool, t('panel.tools.look'));
      setLabel(songTool, t('panel.songHint'));
      setLabel(notesTool, t('panel.notesHint'));
      // Their spoken names also carry the offset (updateOffset).
      timeTool.title = t('panel.tools.time');
      timeButton.title = t('panel.tools.time');
      capsule.setAttribute('aria-label', t('panel.capsule'));
      setLabel(capsuleSmaller, t('panel.smaller'));
      setLabel(capsuleLarger, t('panel.larger'));
      subsExit.textContent = t('panel.backToPanel');
      setLabel(subsExit, t('panel.backToPanelHint'));
      lookButton.textContent = t('panel.lookMore');
      for (const [name, part] of Object.entries(POPOVERS)) {
        part.el.setAttribute('aria-label', t(`panel.tools.${name}`));
        part.title.textContent = t(`panel.tools.${name}`);
        setLabel(part.close, t('common.close'));
      }
      popoverTime.texts();
      sheetLook.texts();
      popoverLook.texts();
      updateStyleButton();
      if (model.sheet) sheetTitle.textContent = t(`panel.tools.${model.sheet}`);
      // Its hover text says what a click does now (updatePill).
      launcherButton.setAttribute('aria-label', t('panel.show'));
    }

    const setText = (node, value) => { if (node.textContent !== value) node.textContent = value; };
    const setVoice = (node, value, enabled) => { setText(node, value || ''); node.hidden = !value || !enabled; };
    const setAttribute = (node, name, value) => {
      if (!value) node.removeAttribute(name);
      else if (node.getAttribute(name) !== value) node.setAttribute(name, value);
    };
    // Language tags of a line's voices: the sung line's script,
    // its reading in Latin letters of that language, the translation in the
    // chosen language. Tooltips name who read and translated it.
    function tagLine(nodes, line) {
      const lang = lineLang(line?.text, model.songLang);
      setAttribute(nodes.original, 'lang', lang);
      if (nodes.romanization) {
        setAttribute(nodes.romanization, 'lang', lang && `${lang}-Latn`);
        const reading = voiceName(line?.voice?.romanization);
        setAttribute(nodes.romanization, 'title', reading && t('panel.readingBy', { name: reading }));
      }
      if (nodes.translation) {
        setAttribute(nodes.translation, 'lang', model.targetLang);
        nodes.translation.dir = 'auto';
        const translator = voiceName(line?.voice?.translation);
        setAttribute(nodes.translation, 'title', translator && t('panel.translatedBy', { name: translator }));
      }
    }
    const scrollView = () => model.voices.view !== 'single' && !model.subs;
    // The launcher shows the sung line only when the lyrics surely belong here.
    const pillShowsLines = () => !model.open && model.pillLines && model.timed;

    function showNotice(message) {
      clearTimeout(timers.notice); timers.notice = null;
      notice.textContent = message || '';
      host.classList.toggle('notice', !!message);
      if (message) timers.notice = setTimeout(() => host.classList.remove('notice'), 5000);
    }

    // Timing correction per song: the Waktu tool, the capsule's Waktu
    // button and both sets of timing controls.
    function updateOffset() {
      const label = t('panel.timingNow', { value: formatSeconds(model.offset) });
      for (const [control, name] of [[timeTool, timeTool.lastElementChild], [timeButton, timeText]]) {
        name.textContent = timeName(model.offset);
        control.classList.toggle('has-value', !!model.offset);
        control.setAttribute('aria-label', label);
      }
      for (const controls of [sheetTime, popoverTime]) controls.update(model.offset);
      fitCapsule();
    }

    // focus: the Lagu sheet puts the cursor in its search box. keyboard: the
    // sheet was opened from the keyboard, so focus moves into it.
    function showSheet(name, focus = true, keyboard = false) {
      model.sheet = SHEETS[name] ? name : '';
      sheet.hidden = !model.sheet;
      for (const [key, part] of Object.entries(SHEETS)) part.hidden = key !== model.sheet;
      for (const [key, node] of Object.entries(SHEET_TOOLS)) node.setAttribute('aria-expanded', String(key === model.sheet));
      if (model.sheet) {
        sheetTitle.textContent = t(`panel.tools.${model.sheet}`);
        sheet.setAttribute('aria-label', sheetTitle.textContent);
      }
      if (model.sheet === 'song') {
        if (!searchInput.value) searchInput.value = model.query;
        if (!searchResults.childElementCount && (model.candidates.length || model.suggested)) showCandidates(model.candidates, true);
        if (focus) searchInput.focus({ preventScroll: true });
      } else if (model.sheet && keyboard) {
        SHEETS[model.sheet].querySelector('button:not(:disabled), input:not(:disabled)')?.focus({ preventScroll: true });
      }
      requestAnimationFrame(() => emit('sheet', model.sheet));
    }
    // A click without a pointer (detail 0) came from the keyboard.
    const toggleSheet = (name, event) => showSheet(model.sheet === name ? '' : name, true, event?.detail === 0);
    // How the open sheet fits (layout.js decides): 'grow' makes the panel
    // taller by the sheet, 'overlay' lays it over the lower part of the
    // lyrics, whose sung line then stays above it.
    function setSheetFit(fit) {
      const overlay = fit === 'overlay' && !!model.sheet;
      host.classList.toggle('sheet-overlay', overlay);
      if (overlay) fitOverlay();
      else {
        for (const name of ['--sheet-room', '--sheet-cover']) host.style.removeProperty(name);
        model.cover = 0;
      }
      centerActive(false);
    }
    // An overlaid sheet leaves the sung line in view above it, and the lines
    // under it fade out (--sheet-cover). Lines differ in height, so this is
    // measured again with every line sung while the sheet is open.
    function fitOverlay() {
      const line = track.querySelector('.row.active')?.offsetHeight || current.offsetHeight || 48;
      const room = `${Math.max(120, viewport.offsetHeight - line - 16)}px`;
      if (host.style.getPropertyValue('--sheet-room') !== room) host.style.setProperty('--sheet-room', room);
      model.cover = sheet.offsetHeight;
      const cover = `${model.cover + SHEET_GAP}px`;
      if (host.style.getPropertyValue('--sheet-cover') !== cover) host.style.setProperty('--sheet-cover', cover);
    }

    // name: the capsule's popover to open ('time' or 'look'), or '' to close
    // the one that is open.
    function setPopover(name) {
      model.popover = model.subs && POPOVERS[name] ? name : '';
      for (const [key, part] of Object.entries(POPOVERS)) {
        part.el.hidden = key !== model.popover;
        part.opener.setAttribute('aria-expanded', String(key === model.popover));
      }
      host.classList.toggle('popover-open', !!model.popover);
      if (model.popover) {
        wakeCapsule();
        placePopover();
        POPOVERS[model.popover].close.focus({ preventScroll: true });
      } else leaveCapsule();
    }
    const togglePopover = name => setPopover(model.popover === name ? '' : name);
    // A popover stands above the capsule, or below the caption when the
    // caption is near the top; its height fits the room there.
    function placePopover() {
      const box = host.getBoundingClientRect();
      const frame = host.parentElement && host.parentElement !== host.ownerDocument.body
        ? host.parentElement.getBoundingClientRect() : { top: 0, bottom: host.ownerDocument.defaultView.innerHeight };
      const below = host.classList.contains('capsule-below');
      const gap = capsule.offsetHeight + 24;
      const room = below ? frame.bottom - box.bottom - gap : box.top - frame.top - gap;
      host.style.setProperty('--popover-room', `${Math.max(120, Math.round(room))}px`);
    }

    // The capsule wakes when the pointer moves over the caption or itself.
    // In fullscreen it hides again after 2 s without movement; elsewhere a
    // moment after the pointer leaves, long enough to cross the gap.
    function wakeCapsule() {
      if (!model.subs || !model.open) return;
      const frameTop = host.parentElement && host.parentElement !== host.ownerDocument.body ? host.parentElement.getBoundingClientRect().top : 0;
      host.classList.toggle('capsule-below', host.getBoundingClientRect().top - frameTop < capsule.offsetHeight + 16);
      if (!host.classList.contains('capsule-on')) {
        host.classList.add('capsule-on');
        fitCapsule();
      }
      clearTimeout(timers.capsule);
      timers.capsule = host.ownerDocument.fullscreenElement ? setTimeout(sleepCapsule, CAPSULE_IDLE_MS) : null;
    }
    // A capsule wider than the caption's column shows the Waktu button as its
    // icon. Measured as it appears, whenever its names change, and when the
    // column follows the player into theater mode or fullscreen.
    function fitCapsule() {
      if (!host.classList.contains('capsule-on')) return;
      capsule.classList.remove('compact');
      capsule.classList.toggle('compact', capsule.scrollWidth > host.offsetWidth);
    }
    function leaveCapsule() {
      clearTimeout(timers.capsule);
      timers.capsule = setTimeout(sleepCapsule, CAPSULE_LEAVE_MS);
    }
    function sleepCapsule() {
      if (model.popover || capsule.contains(shadow.activeElement)) return;
      // Its style menu is open: look again once that may have closed.
      if (styleButton.getAttribute('aria-expanded') === 'true') {
        timers.capsule = setTimeout(sleepCapsule, CAPSULE_LEAVE_MS);
        return;
      }
      host.classList.remove('capsule-on');
    }
    for (const part of [current, capsule]) {
      part.addEventListener('pointermove', wakeCapsule);
      part.addEventListener('pointerleave', leaveCapsule);
    }
    capsule.addEventListener('focusin', wakeCapsule);
    capsule.addEventListener('focusout', leaveCapsule);
    const columnSize = new ResizeObserver(fitCapsule);
    columnSize.observe(host);
    detachers.push(() => columnSize.disconnect());
    // A click elsewhere closes the popover.
    host.ownerDocument.addEventListener('pointerdown', event => {
      if (model.popover && !event.composedPath().some(node => node === POPOVERS[model.popover].el || node === capsule)) setPopover('');
    }, true);

    function resetSearch() {
      model.searchSequence++;
      searchResults.replaceChildren();
      searchInput.value = '';
    }

    async function searchTracks(event) {
      event.preventDefault();
      const query = searchInput.value.trim();
      if (!query) return;
      // A later search replaces an earlier one; the button stays enabled, so
      // the keyboard stays in the sheet.
      const sequence = ++model.searchSequence;
      searchResults.replaceChildren(el('p', 'search-message', t('panel.searchBusy')));
      emit('sheet', model.sheet);
      const response = await Inori.send({ type: 'INORI_SEARCH', query });
      if (sequence !== model.searchSequence) return;
      if (!response?.ok) {
        searchResults.replaceChildren(el('p', 'search-message', typeof response?.error === 'string' ? response.error : t('panel.searchFailed')));
      } else showCandidates(response.candidates || []);
      emit('sheet', model.sheet);
    }
    // Where a candidate's lyrics come from: its provider, else its id's form.
    function sourceOf(candidate) {
      if (typeof candidate.provider === 'string' && candidate.provider) return candidate.provider.slice(0, 20);
      const id = String(candidate.id ?? '');
      return id.startsWith('unison:') ? 'Unison' : id.startsWith('apple:') ? 'Apple Music' : 'LRCLIB';
    }
    const inUse = candidate => !!model.current
      && (typeof candidate.id === 'number' ? candidate.id > 0 && candidate.id === model.current.id : candidate.id === model.current.key);
    function lengthNote(seconds) {
      if (!Number.isFinite(seconds) || seconds <= 0 || !model.duration) return '';
      const difference = seconds - model.duration;
      if (Math.abs(difference) < 1) return t('panel.lengthSame');
      const number = new Intl.NumberFormat(I18n.lang() === 'id' ? 'id-ID' : 'en-US',
        { maximumFractionDigits: 0, signDisplay: 'always' }).format(Math.round(difference));
      return t('panel.lengthDiff', { value: t('panel.seconds', { value: number }) });
    }
    function candidateRow(candidate, note = '') {
      const row = el('button', 'candidate');
      row.type = 'button';
      const head = el('span', 'candidate-head');
      head.append(el('span', 'badge', sourceOf(candidate)), el('span', 'candidate-title', shownName(candidate.title) || t('panel.untitled')));
      const used = !note && inUse(candidate);
      if (used) head.append(el('span', 'chip chip-ok', t('panel.inUse')));
      row.setAttribute('aria-current', String(used));
      const detail = el('span', 'candidate-detail');
      // Apple Music results only show whether lyrics exist once picked.
      const timing = candidate.words ? t('panel.timingWords') : candidate.synced === true ? t('panel.timingLines')
        : candidate.synced === false ? t('panel.timingNone') : '';
      if (timing) detail.append(el('span', 'chip', timing));
      const facts = [shownName(candidate.artist), typeof candidate.album === 'string' ? shownName(candidate.album) : '', lengthNote(candidate.duration)];
      detail.append(el('span', 'candidate-facts', facts.filter(Boolean).join(' · ')));
      row.append(head, detail);
      if (note) row.append(el('span', 'candidate-note', note));
      return row;
    }
    // with suggestion: the pick saved for another version of this song first.
    function showCandidates(candidates, withSuggestion = false) {
      searchResults.replaceChildren();
      const suggested = withSuggestion && model.suggested;
      if (suggested) {
        const row = candidateRow({ id: suggested.id, title: suggested.title, artist: [suggested.artist, suggested.site].filter(Boolean).join(' · ') },
          t('panel.suggested'));
        row.classList.add('suggested');
        row.addEventListener('click', () => { showSheet(''); emit('pick', suggested.id); });
        searchResults.append(row);
      }
      if (!candidates.length && !suggested) { searchResults.append(el('p', 'search-message', t('panel.searchEmpty'))); return; }
      for (const candidate of candidates.slice(0, 20)) {
        const row = candidateRow(candidate);
        row.addEventListener('click', () => { showSheet(''); emit('pick', candidate.id); });
        searchResults.append(row);
      }
    }

    // Karaoke: the sung line is split into its words, and each word fills
    // from left to right while it is sung. The fill is a CSS animation
    // started at the right point of each word, so nothing runs per frame; it
    // is set up again whenever playback jumps, pauses, resumes or changes
    // speed. Nodes currently split into words: { node, index, voice }.
    let wordsShown = [];
    function showWords(node, pieces, lineTime, now, rate, running) {
      const fragment = document.createDocumentFragment();
      const speed = Math.max(0.1, rate || 1);
      for (const [start, end, text] of pieces) {
        // The word in its unsung colour, and its sung copy for the reveal.
        const clip = el('span', 'w-clip');
        clip.setAttribute('aria-hidden', 'true');
        clip.append(el('span', 'w-fill', text));
        const word = el('span', 'w', text);
        word.append(clip);
        const duration = (end - start) / speed;
        word.style.setProperty('--d', `${Math.max(0.05, duration).toFixed(3)}s`);
        word.style.setProperty('--o', `${((lineTime + start - now) / speed).toFixed(3)}s`);
        // A held note glows while it lasts.
        if (duration >= 0.9) word.classList.add('long');
        fragment.append(word);
      }
      node.replaceChildren(fragment);
      node.dataset.words = 'true';
      node.classList.toggle('words-paused', !running);
    }
    // Lines that are no longer sung go back to plain text.
    function clearWords(keep = []) {
      wordsShown = wordsShown.filter(entry => {
        if (keep.includes(entry.node)) return true;
        if (entry.node.dataset.words) {
          delete entry.node.dataset.words;
          entry.node.classList.remove('words-paused');
          // A row keeps its own line; the single-line view shows the line sung now.
          const row = Number(entry.node.closest('.row')?.dataset.index);
          const inRow = Number.isInteger(row);
          const line = model.lines[inRow ? row : Math.max(0, model.index)];
          entry.node.textContent = entry.voice === 'original' ? line?.text || (inRow ? '' : '♪') : line?.[entry.voice] || '';
        }
        return false;
      });
    }
    function currentIndex(time) {
      let low = 0; let high = model.lines.length - 1; let found = -1;
      while (low <= high) {
        const mid = (low + high) >> 1;
        if (model.lines[mid].time <= time) { found = mid; low = mid + 1; } else high = mid - 1;
      }
      return found;
    }

    // The scrolling column: one row per line, built once per song and
    // updated in place while romanization and translation stream in.
    function syncRows() {
      const lines = model.lines;
      const key = lines.length + '\n' + lines.map(line => line.time + '|' + line.text).join('\n');
      if (key !== model.rowsKey) {
        model.rowsKey = key;
        const fragment = document.createDocumentFragment();
        lines.forEach((line, index) => {
          const row = el('div', line.text ? 'row line-block' : 'row gap');
          row.dataset.index = String(index);
          if (line.text) row.append(el('div', 'original', line.text), el('div', 'romanization'), el('div', 'translation'));
          else row.append(el('div', 'gap-mark', '♪'));
          fragment.append(row);
        });
        track.replaceChildren(fragment);
        model.browse = 0;
        markRows();
      }
      const rows = track.children;
      lines.forEach((line, index) => {
        const row = rows[index];
        if (!row || !line.text) return;
        const [originalNode, romanNode, translationNode] = row.children;
        setVoice(romanNode, line.romanization, model.voices.romanization);
        setVoice(translationNode, line.translation, model.voices.translation);
        tagLine({ original: originalNode, romanization: romanNode, translation: translationNode }, line);
      });
    }
    // Lines with a Genius annotation carry a faint bar while annotations are on.
    function markRows() {
      const rows = track.children;
      for (let i = 0; i < rows.length; i++) rows[i].classList.toggle('annotated', model.marks.has(i));
    }
    function setActiveRow(index) {
      const rows = track.children;
      for (let i = 0; i < rows.length; i++) {
        rows[i].classList.toggle('active', i === index);
        rows[i].classList.toggle('next', i === index + 1);
        rows[i].classList.toggle('past', i < index);
      }
    }
    // The active line sits a little above the middle, so more of what comes
    // next is visible than what has passed. A sheet laid over the lower part
    // moves it into the room above the sheet.
    function centerActive(animate = true) {
      if (!scrollView() || scroller.hidden || !track.children.length) return;
      const height = scroller.clientHeight;
      if (!height) return;
      const row = track.children[Math.min(Math.max(0, model.index), track.children.length - 1)];
      const room = Math.max(row.offsetHeight + 16, height - model.cover);
      const anchor = model.cover ? room / 2 : height * 0.36;
      const y = Math.round(anchor - (row.offsetTop + row.offsetHeight / 2) + model.browse);
      track.classList.toggle('instant', !animate);
      track.style.transform = `translateY(${y}px)`;
    }
    // Scrolling the wheel browses the lyrics; the column returns to the sung
    // line a few seconds after the wheel stops.
    scroller.addEventListener('wheel', event => {
      if (!model.timed) return;
      event.preventDefault();
      const limit = track.scrollHeight;
      model.browse = Math.max(-limit, Math.min(limit, model.browse - event.deltaY));
      centerActive(false);
      clearTimeout(timers.browse);
      timers.browse = setTimeout(() => { model.browse = 0; centerActive(true); }, 3000);
    }, { passive: false });
    // Clicking a line jumps the song to it.
    track.addEventListener('click', event => {
      const row = event.target instanceof Element ? event.target.closest('.row') : null;
      if (row) jump(Number(row.dataset.index));
    });
    function jump(index) {
      const line = model.lines[index];
      if (!line || !Number.isFinite(line.time)) return;
      model.browse = 0;
      emit('seek', line.time);
    }

    function paintStatic(force) {
      const lines = model.lines;
      const timed = model.timed;
      const scroll = scrollView();
      skeleton.hidden = !(model.status.loading && !lines.length);
      empty.hidden = lines.length > 0 || !skeleton.hidden;
      retryButton.hidden = !model.status.failed;
      single.hidden = !timed || scroll;
      scroller.hidden = !timed || !scroll;
      unsynced.hidden = timed || !lines.length;
      timeTool.disabled = !timed;
      timeButton.disabled = !timed;
      if (!lines.length) { setText(emptyText, model.status.empty || t('panel.idle')); return; }
      if (!timed) {
        if (force) {
          const fragment = document.createDocumentFragment();
          for (const line of lines) {
            const block = el('div', 'line-block');
            const nodes = { original: el('div', 'original', line.text) };
            block.append(nodes.original);
            if (model.voices.romanization && line.romanization) block.append(nodes.romanization = el('div', 'romanization', line.romanization));
            if (model.voices.translation && line.translation) block.append(nodes.translation = el('div', 'translation', line.translation));
            tagLine(nodes, line);
            fragment.append(block);
          }
          unsynced.replaceChildren(fragment);
        }
        return;
      }
      if (scroll && force) syncRows();
    }
    function paintLine(index, force) {
      const overlaid = host.classList.contains('sheet-overlay');
      if (scrollView()) {
        setActiveRow(index);
        if (overlaid) fitOverlay();
        centerActive(!force);
        return;
      }
      const lines = model.lines;
      const line = lines[Math.max(0, index)];
      setText(previous, index > 0 ? lines[index - 1].text : '');
      previous.hidden = index <= 0;
      setText(original, line.text || '♪');
      setVoice(romanization, line.romanization, model.voices.romanization);
      setVoice(translation, line.translation, model.voices.translation);
      tagLine({ original, romanization, translation }, line);
      current.classList.toggle('upcoming', index < 0);
      if (overlaid) fitOverlay();
    }
    let lastPaintedIndex = -3;
    const changedLine = index => { const changed = index !== lastPaintedIndex; lastPaintedIndex = index; return changed; };
    function paintWords(index, now, playback) {
      const line = index >= 0 ? model.lines[index] : null;
      const block = !model.words || !line?.text || !line.words ? null : scrollView() ? track.children[index] : current;
      const targets = [];
      if (block) {
        // One piece fills at a time, in the sung line and in its
        // romanization (whose words are timed against the sung ones).
        const sung = Core.inTurn(line.words);
        const originalNode = block.querySelector('.original');
        if (originalNode) targets.push({ node: originalNode, voice: 'original', pieces: sung });
        const romanNode = block.querySelector('.romanization');
        const pieces = model.voices.romanization && line.romanization && !romanNode?.hidden ? Core.romanTiming(line.romanization, sung) : null;
        if (romanNode && pieces) targets.push({ node: romanNode, voice: 'romanization', pieces });
      }
      clearWords();
      for (const target of targets) {
        showWords(target.node, target.pieces, line.time, now, playback.rate, playback.running);
        wordsShown.push({ node: target.node, index, voice: target.voice });
      }
      // A new caption line slides in.
      if (changedLine(index) && !scrollView()) {
        current.classList.remove('enter'); void current.offsetWidth; current.classList.add('enter');
      }
    }
    function updatePill(index) {
      let text = '';
      if (pillShowsLines() && index >= 0) {
        const line = model.lines[index];
        const primary = model.voices.primary;
        text = !line.text ? '♪' : (primary === 'romanization' && line.romanization) || (primary === 'translation' && line.translation) || line.text;
      }
      setText(pillText, text);
      launcher.classList.toggle('with-line', !!text);
      launcherButton.title = text ? t('panel.openPanel') : t('panel.show');
    }

    // Paints the lyrics at the clock's time. While a line is playing, the
    // next one is announced with a 'boundary' event, so the owner renders
    // again through its own checks (ads, hidden tabs).
    function render(force = false) {
      clearTimeout(timers.boundary); timers.boundary = null;
      if (model.open) paintStatic(force);
      if (!model.timed || (!model.open && !pillShowsLines())) { updatePill(-1); return; }
      const playback = model.clock ? model.clock() : { time: 0, running: false, rate: 1 };
      // A caption has no next line on view to read ahead, so it changes a
      // moment before the line is sung, the way film subtitles do.
      const lead = model.open && model.subs ? CAPTION_LEAD : 0;
      const time = playback.time + lead;
      const index = currentIndex(time);
      const changed = index !== model.index || force;
      if (changed) {
        model.index = index;
        host.dataset.lineIndex = String(index);
        if (model.open) paintLine(index, force);
        emit('line', index);
      }
      if (model.open && (changed || model.wordsDirty)) paintWords(index, playback.time, playback);
      model.wordsDirty = false;
      updatePill(index);
      const next = model.lines[index + 1];
      if (playback.running && next) {
        const remaining = (next.time - time) / Math.max(0.1, playback.rate || 1);
        timers.boundary = setTimeout(() => emit('boundary'), Math.min(2147483647, Math.max(25, remaining * 1000 + 12)));
      }
    }
    // Nothing moves while an ad plays or the tab is hidden.
    function hold() {
      clearTimeout(timers.boundary); timers.boundary = null;
      updatePill(-1);
    }

    // Song data, for the header and the Lagu sheet.
    function setTrack(meta) {
      if (!meta) { trackTitle.textContent = PRODUCT; trackArtist.textContent = label; return; }
      if (typeof meta.title === 'string') trackTitle.textContent = shownName(meta.title);
      if (typeof meta.artist === 'string') trackArtist.textContent = shownName(meta.artist);
    }
    // lines: [{ time, text, romanization, translation, words, voice }],
    // sorted; voice: { romanization?, translation? } as { provider, model }.
    // words: false shows sung lines whole, without the karaoke fill.
    function setLines(lines, { words = true } = {}) {
      model.lines = Array.isArray(lines) ? lines : [];
      model.timed = model.lines.length > 0 && model.lines.every(line => Number.isFinite(line.time));
      model.words = words !== false;
      model.songLang = songLanguage(model.lines);
      showVoices();
    }
    // Who read and translated the lyrics, and the way to translate again.
    function showVoices() {
      const first = kind => voiceName(model.lines.find(line => line.voice?.[kind])?.voice[kind]);
      const reading = first('romanization');
      const translator = first('translation');
      // One line per voice; one for both when the same model made them.
      voiceNote.textContent = translator && translator === reading ? t('panel.voicedBy', { name: translator })
        : [translator && t('panel.translatedBy', { name: translator }), reading && t('panel.readingBy', { name: reading })].filter(Boolean).join('\n');
      voiceNote.hidden = !voiceNote.textContent;
      retranslateButton.hidden = !model.lines.some(line => line.translation);
      voiceRow.hidden = voiceNote.hidden && retranslateButton.hidden;
    }
    // A fixed moment for views without a live clock (previews).
    function setTime(seconds, playing) {
      model.clock = () => ({ time: seconds, running: !!playing, rate: 1 });
      render();
    }
    // { kind: 'ok' | 'note' | 'busy' | 'warn' | 'idle', text, chips, loading,
    // failed, empty (what the lyric area says without lines), paused (the
    // site plays something else, such as an ad: the lyric area steps aside) }.
    // chips: [{ tone: 'note' | 'warn' | 'busy', label, text?, action?: { label, name } }],
    // shown only when something is not OK.
    function setStatus(next) {
      Object.assign(model.status, next);
      const { kind, chips } = model.status;
      host.dataset.status = kind;
      const items = (Array.isArray(chips) ? chips : []).map(chip => {
        const item = el('span', 'status-item');
        item.append(el('span', `chip chip-${chip.tone === 'warn' ? 'warn' : 'note'}${chip.tone === 'busy' ? ' busy' : ''}`, chip.label));
        if (chip.text) item.append(el('span', 'status-text', chip.text));
        if (chip.action) item.append(textButton('btn btn-quiet status-action', chip.action.label, () => emit('action', chip.action.name)));
        return item;
      });
      const before = statusRow.hidden;
      status.replaceChildren(...items);
      statusRow.hidden = !items.length;
      viewport.hidden = !!model.status.paused;
      if (before !== statusRow.hidden) requestAnimationFrame(() => emit('reflow'));
    }
    // romanization, translation: whether those lines show; primary: the
    // main line; view: 'scroll' | 'single'; targetLang: the translation's.
    function setVoices(voices) {
      model.voices = {
        romanization: voices.romanization !== false, translation: voices.translation !== false,
        primary: VOICES.includes(voices.primary) ? voices.primary : 'original',
        view: voices.view === 'single' ? 'single' : 'scroll',
      };
      model.targetLang = typeof voices.targetLang === 'string' ? voices.targetLang : '';
      const { primary, view } = model.voices;
      host.classList.toggle('view-scroll', view === 'scroll');
      host.classList.toggle('view-single', view === 'single');
      for (const voice of VOICES) host.classList.toggle('primary-' + voice, primary === voice);
      for (const rows of [sheetLook, popoverLook]) rows.controls({ primary, floatScale: model.floatScale });
    }
    // The state of the display and size controls.
    function setControls({ display, research, floatScale }) {
      model.display = display === 'subs' ? 'subs' : 'panel';
      model.floatScale = floatScale || 1;
      notesTool.setAttribute('aria-pressed', String(research === true));
      for (const rows of [sheetLook, popoverLook]) rows.controls({ primary: model.voices.primary, floatScale: model.floatScale });
    }
    function updateStyleButton() {
      const style = model.subsStyle;
      styleText.textContent = t('panel.styleNow', { style: t(`panel.subsStyle.${style}`) });
      styleButton.setAttribute('aria-label', `${t('panel.subsStyle.label')}: ${t(`panel.subsStyle.${style}`)}`);
      fitCapsule();
    }
    // The look itself is on the host (Inori.appearance.apply). resolved: the
    // look in force; look: the viewer's choices (settings.look), else read
    // from the resolved look.
    function applyLook(resolved, look) {
      if (!resolved) return;
      const choice = look || { theme: resolved.theme.id, color: 'theme', glass: { level: resolved.glass.level }, custom: [] };
      model.subsStyle = resolved.subs.style;
      for (const rows of [sheetLook, popoverLook]) rows.update(resolved, choice);
      updateStyleButton();
      placeSurfaces();
    }
    // open: the panel shows (else the launcher, when launcher is true); subs:
    // the panel is a caption; pip: it is in the floating window; pillLines:
    // the launcher may show the sung line.
    function setChrome(next) {
      model.open = !!next.open; model.subs = !!next.subs; model.pip = !!next.pip; model.pillLines = !!next.pillLines;
      host.classList.toggle('subs', model.subs);
      host.classList.toggle('pip', model.pip);
      panel.hidden = !model.open;
      launcher.hidden = !next.launcher;
      host.dataset.open = String(model.open);
      if (!model.subs || !model.open) {
        if (model.popover) setPopover('');
        host.classList.remove('capsule-on');
      }
      placeSurfaces();
      updateModeButton();
    }
    // Docked in the site's column (layout.js).
    function setDocked(docked) {
      model.docked = !!docked;
      placeSurfaces();
      updateModeButton();
    }
    function setOffset(value) {
      model.offset = value;
      updateOffset();
    }
    // The candidates a lookup found, shown when the Lagu sheet opens, and the
    // pick saved for another version of the song ({ ref, title, artist, site }).
    function setCandidates(candidates, suggestion = null) {
      model.candidates = Array.isArray(candidates) ? candidates : [];
      const id = pickId(suggestion?.ref);
      model.suggested = id === null ? null : { id, title: String(suggestion.title || ''), artist: String(suggestion.artist || ''),
        site: String(suggestion.site || '') };
      if (model.sheet === 'song' && !searchInput.matches(':focus')) showCandidates(model.candidates, true);
    }
    // provider, wordSource: the lyrics' sources; track: { id, key } of the
    // lyrics in use, marked "Dipakai" among the results.
    function setSource({ provider = '', wordSource = '', track: using = null } = {}) {
      sourceNote.textContent = !provider ? '' : t('panel.source', { provider })
        + (!wordSource ? '' : wordSource === provider ? t('panel.sourceWords') : t('panel.sourceWordsFrom', { source: wordSource }));
      sourceNote.hidden = !provider;
      model.current = using && (Number.isSafeInteger(using.id) || typeof using.key === 'string') ? { id: using.id, key: using.key } : null;
    }
    function setMarks(marks) {
      model.marks = marks instanceof Map ? marks : new Map();
      markRows();
    }
    function setResetting(busy) {
      resetButton.disabled = !!busy;
    }
    function setRetranslating(busy) {
      retranslateButton.disabled = !!busy;
    }
    function setLanguage() {
      applyTexts();
      updateOffset();
      setStatus({});
      showVoices();
      updatePill(model.index);
    }
    // Back to "no song": rows, the sung line, the header, the Lagu sheet.
    function clear() {
      clearTimeout(timers.boundary); timers.boundary = null;
      model.index = -2; model.rowsKey = ''; model.browse = 0; model.suggested = null; model.current = null;
      resetSearch();
      showSheet('');
      // The Waktu popover belongs to the song that ended, like the Waktu sheet.
      if (model.popover === 'time') setPopover('');
      track.replaceChildren();
      track.style.removeProperty('transform');
      previous.textContent = ''; original.textContent = ''; romanization.textContent = ''; translation.textContent = '';
      setTrack(null);
      setSource();
      showNotice('');
    }
    function destroy() {
      for (const timer of Object.values(timers)) clearTimeout(timer);
      for (const node of [panel, capsule, ...popovers, launcher, current]) glass.unregister(node);
      for (const off of detachers.splice(0)) off();
      handlers.clear();
      host.remove();
    }

    applyTexts();
    updateOffset();
    setChrome({ open: true, subs: model.subs, pip: model.pip, launcher: false, pillLines: false });
    setStatus({});
    showVoices();
    root.append(host);

    return Object.freeze({
      el: host,
      // The parts layout.js moves, resizes and lifts, and the sheet it fits.
      parts: Object.freeze({ panel, header, current, resizeHandle, sheet, capsule }),
      setTrack, setLines, setTime, setStatus, setVoices, applyLook,
      on(name, fn) {
        if (!handlers.has(name)) handlers.set(name, new Set());
        handlers.get(name).add(fn);
        return () => handlers.get(name)?.delete(fn);
      },
      destroy,
      // For the content controller, which drives a live clock.
      setClock: fn => { model.clock = fn; },
      render, hold, setChrome, setDocked, setControls, setOffset, setCandidates, setSource, setMarks, setResetting,
      setRetranslating, setLanguage, clear,
      // The song as the page names it: the search box's text and its length.
      setQuery: (text, duration) => { model.query = text || ''; model.duration = Number.isFinite(duration) && duration > 0 ? duration : 0; },
      showSheet, setSheetFit, resetSearch, centerActive, jump,
      currentSheet: () => model.sheet,
      notice: showNotice,
      retime: () => { model.wordsDirty = true; },
      focus: () => close.focus({ preventScroll: true }),
    });
  }

  Inori.panel = Object.freeze({ createView, lineLang, songLanguage, pickId, timeName, timeControls });
})();
