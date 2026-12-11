/* Inori Lyrics: Warna ikut lagu. While the colours
   follow the song (look.color 'auto', or a glass tint set to the song's),
   each song gets a colour seed: the one kept in its library record, else
   one read once from its cover and then kept. A new seed takes over only
   when it differs enough from the colours on screen, never while
   an ad plays, and, once a timed line is being sung, only when the next line
   starts, so no word changes colour while it is sung. The glass tint follows
   in five steps over the 600 ms cross-fade.

     start({ adapter }) · stop()
     current() -> { active, key, seed, pinned, grey, remembered }
     onChange(fn) -> unsubscribe
     pin(on), choose(hue) -> Promise<{ ok, error? }>   (the Tampilan sheet) */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Look = globalThis.InoriLook;

  // The cover drawn small: wide thumbnails at 64x36, square art at 48x48.
  const DRAW = Object.freeze({ wide: Object.freeze([64, 36]), square: Object.freeze([48, 48]) });
  const WIDE = 1.3;
  const TINT_STEPS = 5;
  const FADE_MS = 600;
  // How vivid a colour chosen on the hue strip is.
  const CHOSEN_CHROMA = 40;
  const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  let adapter = null;
  let unsubscribe = [];
  const listeners = new Set();
  const state = {
    active: false,
    key: '', meta: null,
    // The song's colour: { seed, source, pinned, grey, remembered }, once known.
    song: null,
    // The seed on screen (null: the theme's own colours), and one waiting for its moment.
    shown: null, pending: undefined,
    // index: the line on screen; undefined until the lyrics are first painted.
    timed: false, ad: false, index: undefined,
    token: 0, stepTimer: 0,
  };

  const validSeed = value => plainObject(value) && Number.isFinite(value.h) && Number.isFinite(value.c) && value.c >= 0
    ? { h: value.h, c: value.c } : null;
  const sameSeed = (a, b) => (!a && !b) || (!!a && !!b && a.h === b.h && a.c === b.c);
  const sameTint = (a, b) => a.hex === b.hex && a.amount === b.amount;

  function isActive() {
    const look = Inori.appearance.settings();
    return !!look && (look.color === 'auto' || look.glass?.tintColor === 'song');
  }

  function current() {
    return { active: state.active, key: state.key, seed: state.shown, pinned: state.song?.pinned === true,
      grey: state.song?.grey === true, remembered: state.song?.remembered === true };
  }
  function notify() {
    const now = current();
    for (const fn of [...listeners]) fn(now);
  }

  /* ---------------------------------------------------------------- tint */

  // Midway between two colours in LCh, the hue the short way round.
  function mixColour(a, b, k) {
    const x = Look.hexToLch(a), y = Look.hexToLch(b);
    const turn = ((y.h - x.h + 540) % 360) - 180;
    return Look.lchToHex(x.l + (y.l - x.l) * k, x.c + (y.c - x.c) * k, x.h + turn * k);
  }
  // A glass tint k of the way from one to another; "no tint" fades by its amount.
  function mixTint(from, to, k) {
    const hex = !from.hex ? to.hex : !to.hex ? from.hex : mixColour(from.hex, to.hex, k);
    const amount = (from.hex ? from.amount : 0) * (1 - k) + (to.hex ? to.amount : 0) * k;
    return { hex, rgb: Look.parseHex(hex), amount, t: Look.tintMatrix(hex, amount).t };
  }
  // The lens tint cannot cross-fade in CSS: it moves in five steps across
  // the fade, five filter updates and then nothing. The first
  // step replaces, in the same task, the full change the glass module just
  // heard of from appearance.
  function stepTint(before, after) {
    clearTimeout(state.stepTimer);
    const from = before?.glass?.tint, to = after?.glass?.tint;
    if (!from || !to || sameTint(from, to) || matchMedia(REDUCED_MOTION).matches) return;
    let step = 0;
    const next = () => {
      // A newer look went to the glass in the meantime.
      if (Inori.appearance.current() !== after) return;
      step++;
      Inori.glass.setLook(step === TINT_STEPS ? after : { ...after, glass: { ...after.glass, tint: mixTint(from, to, step / TINT_STEPS) } });
      if (step < TINT_STEPS) state.stepTimer = setTimeout(next, FADE_MS / (TINT_STEPS - 1));
    };
    next();
  }

  /* --------------------------------------------------------------- seeds */

  function show() {
    if (state.pending === undefined) return;
    const seed = state.pending;
    state.pending = undefined;
    state.shown = seed;
    const before = Inori.appearance.current();
    stepTint(before, Inori.appearance.setSeed(seed));
    notify();
  }
  // Nothing is being sung: no ad, and no timed lyrics on screen or the song
  // still before their first line (index -1). Until the lyrics are painted
  // the index is undefined, and their line may already be sung.
  const free = () => !state.ad && (!state.timed || state.index === -1);

  // A song's seed takes over when it differs enough from the colours shown
  // (12° of hue or 6 of chroma); a pinned one whenever it differs at all.
  function offer(seed, exact) {
    const changes = exact ? !sameSeed(state.shown, seed) : Look.seedChanged(state.shown, seed);
    state.pending = changes ? seed : undefined;
    if (changes && free()) show();
    else notify();
  }
  // The viewer's own choice shows at once.
  function showNow(seed) {
    state.pending = seed;
    show();
  }

  // { seed } from the cover, seed null for a grey one; null when the cover
  // is missing, does not load or cannot be read (a tainted canvas).
  async function readCover(key, meta) {
    const url = meta && adapter ? adapter.coverUrl({ key, title: meta.title, artist: meta.artist }) : '';
    if (!url) return null;
    try {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.src = url;
      await image.decode();
      const [width, height] = image.naturalWidth / image.naturalHeight > WIDE ? DRAW.wide : DRAW.square;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const g = canvas.getContext('2d', { willReadFrequently: true });
      g.drawImage(image, 0, 0, width, height);
      return { seed: Look.seedFromPixels(g.getImageData(0, 0, width, height).data, width, height) };
    } catch {
      return null;
    }
  }
  const fromCover = read => ({ seed: read.seed, source: 'cover', pinned: false, grey: !read.seed, remembered: false });

  async function store(key, song) {
    const reply = await Inori.send({ type: 'INORI_SONG_LOOK_SET', key, seed: song.seed, source: song.source, pinned: song.pinned });
    if (!reply?.ok) console.warn('Inori Lyrics: the song colour was not saved', reply?.error);
    return reply?.ok ? { ok: true } : { ok: false, error: reply?.error };
  }

  // The song's colour: kept in the library (pinned, then
  // remembered), else read from its cover and kept. A cover that cannot be
  // read leaves the theme's accent, and is tried again next time.
  async function follow() {
    const token = ++state.token;
    const key = state.key;
    const reply = await Inori.send({ type: 'INORI_SONG_LOOK_GET', key });
    if (token !== state.token) return;
    const kept = reply?.ok && plainObject(reply.look) ? reply.look : null;
    if (kept) {
      const seed = validSeed(kept.seed);
      const pinned = kept.pinned === true;
      state.song = { seed, source: kept.source, pinned, grey: !seed && !pinned && kept.source === 'cover', remembered: true };
      offer(seed, pinned);
      return;
    }
    const read = await readCover(key, state.meta);
    if (token !== state.token) return;
    if (!read) {
      state.song = { seed: null, source: '', pinned: false, grey: false, remembered: false };
      offer(null, false);
      return;
    }
    state.song = fromCover(read);
    void store(key, state.song);
    offer(read.seed, false);
  }

  /* -------------------------------------------------------------- events */

  // Switched off, the song's colour leaves: the next time it starts from
  // the theme's colours and takes the song's at a line boundary.
  function syncActive() {
    const active = isActive();
    if (active === state.active) return;
    state.active = active;
    state.token++;
    state.song = null;
    state.pending = undefined;
    if (active) {
      if (state.key) { notify(); void follow(); return; }
    } else if (state.shown) {
      clearTimeout(state.stepTimer);
      state.shown = null;
      Inori.appearance.setSeed(null);
    }
    notify();
  }

  function onTrack({ key = '', meta = null } = {}) {
    syncActive();
    if (key === state.key) {
      if (meta) state.meta = meta;
      return;
    }
    state.key = key; state.meta = meta;
    state.token++;
    state.song = null;
    state.pending = undefined;
    // Without a song the colours on screen stay.
    if (state.active && key) void follow();
    notify();
  }
  function onLyrics({ lines } = {}) {
    state.timed = Array.isArray(lines) && lines.length > 0 && lines.every(line => Number.isFinite(line?.time));
    state.index = undefined;
    if (free()) show();
  }
  // A line boundary is a move to another line. The first paint of new
  // lyrics is none (their line is already being sung), and the view repeats
  // the index whenever it paints again.
  function onLine({ index } = {}) {
    const first = state.index === undefined;
    if (index === state.index) return;
    state.index = index;
    if ((!first && !state.ad) || free()) show();
  }
  function onAd({ on } = {}) {
    state.ad = on === true;
    if (free()) show();
  }

  function start(context) {
    if (adapter) return;
    adapter = context?.adapter ?? null;
    const { bus } = Inori;
    unsubscribe = [
      bus.on('track', onTrack), bus.on('lyrics', onLyrics), bus.on('line', onLine), bus.on('ad', onAd),
      bus.on('settings', syncActive),
    ];
  }
  function stop() {
    for (const off of unsubscribe) off();
    unsubscribe = [];
    adapter = null;
    clearTimeout(state.stepTimer);
    Object.assign(state, { active: false, key: '', meta: null, song: null, pending: undefined, timed: false, ad: false,
      index: undefined, token: state.token + 1 });
    if (state.shown) {
      state.shown = null;
      Inori.appearance.setSeed(null);
    }
    notify();
  }

  /* ------------------------------------------------- the Tampilan sheet */

  // "Sematkan warna lagu ini" keeps the colour on screen for the
  // song. Unpinned, the song takes its cover's colour again.
  async function pin(on) {
    if (!state.active || !state.key) return { ok: false };
    const key = state.key;
    const token = ++state.token;
    if (on) {
      state.song = { ...state.song, seed: state.shown, source: state.song?.source || 'cover', pinned: true, grey: false };
      state.pending = undefined;
      notify();
      return store(key, state.song);
    }
    state.song = { ...state.song, pinned: false };
    notify();
    const read = await readCover(key, state.meta);
    if (token !== state.token) return { ok: true };
    if (!read) return store(key, state.song);
    state.song = fromCover(read);
    showNow(read.seed);
    return store(key, state.song);
  }
  // "Ganti warna lagu ini…": a hue from the strip, pinned for the song.
  function choose(hue) {
    if (!state.active || !state.key || !Number.isFinite(hue)) return Promise.resolve({ ok: false });
    state.token++;
    const seed = { h: ((Math.round(hue) % 360) + 360) % 360, c: CHOSEN_CHROMA };
    state.song = { seed, source: 'chosen', pinned: true, grey: false, remembered: false };
    showNow(seed);
    return store(state.key, state.song);
  }

  Inori.autoColour = Object.freeze({
    start, stop, current, pin, choose,
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    CHOSEN_CHROMA,
  });
})();
