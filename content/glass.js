/* Inori Lyrics: the glass material.

   A surface is an element with class glass, data-surface and a .scrim as
   its first child. This module gives it a level (3 Kaca 3D, 2 Bening,
   1 Buram, 0 Pekat), bends what lies behind a level-2 surface through an
   SVG lens kept in the surface's own tree, hands a level-3 surface to
   Inori.glass3d with the video frame or the cover behind it, lights
   cover-lit surfaces with the song's artwork, holds the scrim at the least
   alpha that keeps the lyrics readable over what lies right behind them,
   and steps the glass down when the video would stutter. It
   writes attributes and custom properties only: every material rule lives
   in glass.css.

   Nothing runs at load. The first register() starts the watchers. The pure
   maths is exposed as Inori.glass.math for the unit tests. */
(() => {
  'use strict';

  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Look = globalThis.InoriLook;
  const I18n = globalThis.InoriI18n;

  I18n.define('glass', {
    id: {
      simplified: 'Kaca disederhanakan supaya video tetap lancar.',
      unavailable: 'Kaca 3D tidak bisa dipakai di komputer ini.',
      retry: 'Coba lagi',
    },
    en: {
      simplified: 'The glass was simplified to keep the video smooth.',
      unavailable: '3D glass can’t run on this computer.',
      retry: 'Try again',
    },
  });

  const SVG_NS = 'http://www.w3.org/2000/svg';
  // The feFlood behind the lens map: no displacement in R and G. A map
  // value, not a colour.
  const NO_SHIFT = 'rgb(128 128 128)';
  const LEVELS = Object.freeze({ clear: 2, frost: 1, solid: 0 });
  const DEEP = 3;
  // Backdrops per surface: the floating window is lit by the cover;
  // the floating panel and the docked card follow "Di balik panel";
  // everything else refracts the page. The floating window is itself the
  // surface, so it has nothing behind it to bend.
  const COVER_LIT = new Set(['pip']);
  const KNOB = new Set(['panel', 'dock']);
  const NO_LENS = new Set(['pip']);
  const FLOOR_KIND = Object.freeze({ annotations: 'annotations', menu: 'menu', popover: 'menu' });
  // Controls stay readable over any backdrop: Kebeningan clears the lyric
  // surfaces only, not the capsules (subtitle toolbar, closed panel), their
  // popovers or the menu.
  const CONTROLS = new Set(['capsule', 'popover', 'menu']);
  // Assumed backdrop luminances: page imagery, a frame that reads
  // as all zero while playing, and a video that is not sampled. Imagery is
  // a picture we cannot read, so it takes the unknown frame's 0.8 rather
  // than the 0.18 used for flat pages: YouTube's related column measured p90 up to
  // 0.65 under the default panel, and 0.18 and 0.6 left text unreadable.
  const LB = Object.freeze({ imagery: 0.8, unknownFrame: 0.8, unsampled: 0.45 });
  const SAMPLER = Object.freeze({ width: 32, intervalMs: 1000, maxIntervalMs: 4000, budgetMs: 10 });
  // What the scrim reads (tightened because text over the
  // bright, busy thumbnail column was hard to read). The brightest 2% of
  // what lies behind a surface sets Lb, not its p90; and detail behind the
  // text (page text, the edges in a picture) is dimmed until it stands at
  // most 1.5:1 against what surrounds it. A calm, dark backdrop needs
  // neither, so the glass stays clear there.
  // A line of page text covers about a fifth of its cell with its colour.
  const LEGIBILITY = Object.freeze({ tail: 0.98, busyRatio: 1.5, ink: 0.2 });
  // The page behind a surface is read in cells: about 64 over a surface,
  // none narrower than 32 px.
  const GRID = Object.freeze({ cells: 64, minStep: 32 });
  // Pictures on the page are read again with CORS, 48 px wide; the last 64
  // are kept.
  const PICTURE = Object.freeze({ width: 48, keep: 64 });
  // Our own hosts never count as the page behind a surface.
  const OWN = '[id^="inori-"], [data-inori-lyrics]';
  const MIN_BEVEL = 2;
  const MIN_STRIP = 8;
  // page: how often the page under a still surface is looked at again.
  const SETTLE_MS = Object.freeze({ move: 150, scroll: 300, page: 2000 });
  const FALL_TICK_MS = 250;
  // Frame-time rules for stepping the glass down.
  const FRAMES = Object.freeze({ windowMs: 10000, minFrames: 60, margin: 2, longMs: 50, longMax: 5, failures: 2 });
  // The cover light: drawn 640 px wide, so a 2 px blur reads as about 6 px
  // on a 1920 px viewport.
  const COVER = Object.freeze({ width: 640, blur: 2, quality: 0.9 });
  const PARTS = Object.freeze(['top', 'bottom', 'left', 'right', 'tl', 'tr', 'bl', 'br']);
  const TAB_KEY = 'inori-lyrics:tab';

  /* ------------------------------------------------------------ lens maps */

  // The tile set of a corner radius and a bevel (CSS px) at a pixel ratio.
  // The tiles are smoothed by b/8; the margin keeps the blur clear of
  // the seams, so a corner tile ends where its edge ramps take over.
  function tileSpec(radius, bevel, dpr) {
    const sigma = bevel / 8;
    const margin = Math.ceil(3 * sigma);
    return { radius, bevel, dpr, sigma, size: Math.max(radius, bevel) + margin, ramp: bevel + margin };
  }

  // The displacement at (x, y) inside the top-left corner of a rounded
  // rectangle, before smoothing: the lens profile along the inward normal
  // of the arc inside the corner square, else of the nearer straight edge.
  function cornerField(x, y, radius, profile) {
    if (x < radius && y < radius) {
      const dx = radius - x, dy = radius - y, length = Math.hypot(dx, dy);
      const strength = profile(radius - length);
      return length ? [strength * dx / length, strength * dy / length] : [0, 0];
    }
    if (x >= radius && (y < radius || y <= x)) return [0, profile(y)];
    return [profile(x), 0];
  }

  function gaussian(sigma) {
    const reach = Math.ceil(3 * sigma);
    const weights = Array.from({ length: 2 * reach + 1 }, (_, k) => Math.exp(-((k - reach) ** 2) / (2 * sigma * sigma)));
    const sum = weights.reduce((a, b) => a + b, 0);
    return { reach, weights: weights.map(weight => weight / sum) };
  }

  // A field of width × height pixels blurred by sigma pixels. field(i, j)
  // is read on a margin around the tile, so the crop has no edge effects.
  function smoothField(width, height, sigma, field) {
    const { reach, weights } = gaussian(sigma);
    const paddedWidth = width + 2 * reach, paddedHeight = height + 2 * reach;
    const raw = [new Float32Array(paddedWidth * paddedHeight), new Float32Array(paddedWidth * paddedHeight)];
    for (let j = 0; j < paddedHeight; j++) {
      for (let i = 0; i < paddedWidth; i++) {
        const [vx, vy] = field(i - reach, j - reach);
        raw[0][j * paddedWidth + i] = vx;
        raw[1][j * paddedWidth + i] = vy;
      }
    }
    return raw.map(channel => {
      const across = new Float32Array(width * paddedHeight);
      for (let j = 0; j < paddedHeight; j++) {
        for (let i = 0; i < width; i++) {
          let sum = 0;
          for (let k = 0; k < weights.length; k++) sum += weights[k] * channel[j * paddedWidth + i + k];
          across[j * width + i] = sum;
        }
      }
      const out = new Float32Array(width * height);
      for (let j = 0; j < height; j++) {
        for (let i = 0; i < width; i++) {
          let sum = 0;
          for (let k = 0; k < weights.length; k++) sum += weights[k] * across[(j + k) * width + i];
          out[j * width + i] = sum;
        }
      }
      return out;
    });
  }

  // RGBA of a map tile, mirrored for the other corners and edges: R and G
  // carry the displacement around 128.
  function mapPixels(width, height, [vx, vy], flipX, flipY) {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let j = 0; j < height; j++) {
      for (let i = 0; i < width; i++) {
        const from = (flipY ? height - 1 - j : j) * width + (flipX ? width - 1 - i : i);
        const at = (j * width + i) * 4;
        data[at] = 128 + 127 * (flipX ? -vx[from] : vx[from]);
        data[at + 1] = 128 + 127 * (flipY ? -vy[from] : vy[from]);
        data[at + 2] = 128;
        data[at + 3] = 255;
      }
    }
    return { width, height, data };
  }

  // Four corner tiles and four one-pixel ramps, at device resolution.
  function tileImages(spec) {
    const profile = Look.lensProfile(spec.bevel);
    const n = Math.max(1, Math.round(spec.size * spec.dpr)), step = spec.size / n;
    const corner = smoothField(n, n, spec.sigma / step,
      (i, j) => cornerField(Math.max(0, (i + 0.5) * step), Math.max(0, (j + 0.5) * step), spec.radius, profile));
    const m = Math.max(1, Math.round(spec.ramp * spec.dpr)), rampStep = spec.ramp / m;
    const along = i => profile(Math.max(0, (i + 0.5) * rampStep));
    const down = smoothField(1, m, spec.sigma / rampStep, (i, j) => [0, along(j)]);
    const across = smoothField(m, 1, spec.sigma / rampStep, i => [along(i), 0]);
    return {
      top: mapPixels(1, m, down, false, false), bottom: mapPixels(1, m, down, false, true),
      left: mapPixels(m, 1, across, false, false), right: mapPixels(m, 1, across, true, false),
      tl: mapPixels(n, n, corner, false, false), tr: mapPixels(n, n, corner, true, false),
      bl: mapPixels(n, n, corner, false, true), br: mapPixels(n, n, corner, true, true),
    };
  }

  // The lens of a width × height surface: its corner radius (at most half
  // the shorter side), the bevel step and the tile set, or null when
  // the surface is too small to bend.
  function lensGeometry(width, height, radius, strength, frost, dpr) {
    const r = Math.round(Math.min(radius ?? height / 2, width / 2, height / 2));
    const params = Look.glassParams(strength, frost, dpr, r, { width, height });
    if (params.bevel < MIN_BEVEL) return null;
    return { radius: r, bevel: params.bevel, scale: params.svg.scale, blur: params.svg.blur, spec: tileSpec(r, params.bevel, dpr) };
  }

  // feImage x, y, width and height for a surface: the corners at the
  // corners, the ramps stretched between them. A resize changes only these.
  function lensLayout(width, height, spec) {
    const t = spec.size, l = spec.ramp;
    const across = Math.max(0, width - 2 * t), down = Math.max(0, height - 2 * t);
    return {
      top: [t, 0, across, l], bottom: [t, height - l, across, l],
      left: [0, t, l, down], right: [width - l, t, l, down],
      tl: [0, 0, t, t], tr: [width - t, 0, t, t], bl: [0, height - t, t, t], br: [width - t, height - t, t, t],
    };
  }

  /* --------------------------------------------------- backdrop luminance */

  const LINEAR = Float32Array.from({ length: 256 }, (_, v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminanceOf = (r, g, b) => 0.2126 * LINEAR[r] + 0.7152 * LINEAR[g] + 0.0722 * LINEAR[b];
  const LUMA = [0.2126, 0.7152, 0.0722];
  const toLinear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const fromLinear = y => y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055;
  const contrastOf = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

  // The luminance of base (sRGB channels 0-1) laid at alpha over a grey of
  // luminance y, composited in sRGB as the scrim is.
  function composite(base, y, alpha) {
    const grey = fromLinear(y);
    return base.reduce((sum, channel, k) => sum + LUMA[k] * toLinear(alpha * channel + (1 - alpha) * grey), 0);
  }

  // The least scrim alpha at which detail behind the text, bright over
  // dark, stands at most LEGIBILITY.busyRatio against its surroundings: it
  // no longer competes with the lyrics. 0 for a calm backdrop.
  function busyAlpha(bright, dark, base) {
    if (contrastOf(bright, dark) <= LEGIBILITY.busyRatio) return 0;
    let low = 0, high = 1;
    for (let step = 0; step < 24; step++) {
      const middle = (low + high) / 2;
      if (contrastOf(composite(base, bright, middle), composite(base, dark, middle)) <= LEGIBILITY.busyRatio) high = middle;
      else low = middle;
    }
    return high;
  }

  // A sampled picture: the relative luminance of each cell, and whether
  // every pixel read as zero.
  function frameOf(rgba, cols, rows) {
    const cells = new Float32Array(cols * rows);
    let lit = false;
    for (let i = 0; i < cells.length; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      lit ||= r > 0 || g > 0 || b > 0;
      cells[i] = luminanceOf(r, g, b);
    }
    return { cols, rows, cells, unknown: cells.length > 0 && !lit };
  }

  const EMPTY_FRAME = Object.freeze({ cols: 0, rows: 0, cells: new Float32Array(0), unknown: false });

  // The q-th quantile of [value, weight] pairs: the value under which q of
  // the weight lies (q 0.9: what lies under 90% of a surface's area). null
  // for no weight.
  function percentile(pairs, q) {
    const total = pairs.reduce((sum, [, weight]) => sum + weight, 0);
    if (!(total > 0)) return null;
    const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
    let seen = 0;
    for (const [value, weight] of sorted) {
      seen += weight;
      if (seen >= q * total - 1e-9) return value;
    }
    return sorted[sorted.length - 1][0];
  }

  // What lies behind a surface as samples { lb, bright, dark, weight }: the
  // mean luminance of an area, its brightest detail and what surrounds that
  // detail. Lb is the bright tail of the means; busy is the alpha the
  // detail needs, at the same tail.
  function legibility(samples, base) {
    return {
      lb: percentile(samples.map(sample => [sample.lb, sample.weight]), LEGIBILITY.tail) ?? 0,
      busy: percentile(samples.map(sample => [busyAlpha(sample.bright, sample.dark, base), sample.weight]), LEGIBILITY.tail) ?? 0,
    };
  }
  // [Lb, area] pairs of a backdrop without known detail (video cells, the
  // cover light) as samples.
  const uniform = pairs => pairs.map(([lb, weight]) => ({ lb, bright: lb, dark: lb, weight }));

  const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  const overlap = (a, b) => Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
    * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  const intersects = (a, b) => overlap(a, b) > 0;

  // The cells of a frame drawn into `area` that lie under `rect`, as
  // [Lb, area under the rect] pairs.
  function cellsUnder(frame, area, rect) {
    if (!frame.cols || !(area.width > 0) || !(area.height > 0)) return [];
    const cellWidth = area.width / frame.cols, cellHeight = area.height / frame.rows;
    const i0 = Math.max(0, Math.floor((rect.left - area.left) / cellWidth));
    const i1 = Math.min(frame.cols, Math.ceil((rect.left + rect.width - area.left) / cellWidth));
    const j0 = Math.max(0, Math.floor((rect.top - area.top) / cellHeight));
    const j1 = Math.min(frame.rows, Math.ceil((rect.top + rect.height - area.top) / cellHeight));
    const pairs = [];
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const cell = { left: area.left + i * cellWidth, top: area.top + j * cellHeight, width: cellWidth, height: cellHeight };
        pairs.push([frame.cells[j * frame.cols + i], overlap(cell, rect)]);
      }
    }
    return pairs;
  }

  // The video under a surface as [Lb, area] pairs: the cells of the
  // last frame, or one assumed value over the whole overlap. A frame that
  // reads as all zero while the media plays is unknown (DRM, not decoded).
  function videoParts(frame, area, rect, covered, playing) {
    if (frame.unknown && playing) return [[LB.unknownFrame, covered]];
    const cells = cellsUnder(frame, area, rect);
    return cells.length ? cells : [[LB.unsampled, covered]];
  }

  // Where a picture of width × height lies in an element's rect under its
  // object-fit, centred: fill stretches it, contain and scale-down fit it
  // inside, cover fills the rect, none keeps its own size.
  function fitBox(rect, width, height, fit = 'fill') {
    if (!(width > 0) || !(height > 0) || !['contain', 'cover', 'scale-down', 'none'].includes(fit)) {
      return box(rect.left, rect.top, rect.width, rect.height);
    }
    const inner = Math.min(rect.width / width, rect.height / height);
    const scale = fit === 'cover' ? Math.max(rect.width / width, rect.height / height)
      : fit === 'none' ? 1 : fit === 'scale-down' ? Math.min(1, inner) : inner;
    const fitted = [width * scale, height * scale];
    return box(rect.left + (rect.width - fitted[0]) / 2, rect.top + (rect.height - fitted[1]) / 2, fitted[0], fitted[1]);
  }
  // The picture inside a video element (object-fit: contain).
  const contentBox = (rect, videoWidth, videoHeight) => fitBox(rect, videoWidth, videoHeight, 'contain');

  // The part of two rects they share, or null.
  function within(a, b) {
    const left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);
    const right = Math.min(a.left + a.width, b.left + b.width), bottom = Math.min(a.top + a.height, b.top + b.height);
    return right > left && bottom > top ? box(left, top, right - left, bottom - top) : null;
  }

  // Where the cover light lies in the viewport: the image scaled to cover
  // it, centred.
  function coverBox(viewWidth, viewHeight, aspect) {
    const width = Math.max(viewWidth, viewHeight * aspect), height = width / aspect;
    return box((viewWidth - width) / 2, (viewHeight - height) / 2, width, height);
  }

  // The strips of a rect outside a hole, each classified on its own.
  function outside(rect, hole) {
    const whole = box(rect.left, rect.top, rect.width, rect.height);
    if (!hole || !intersects(whole, hole)) return [whole];
    const left = Math.max(whole.left, hole.left), right = Math.min(whole.right, hole.left + hole.width);
    const top = Math.max(whole.top, hole.top), bottom = Math.min(whole.bottom, hole.top + hole.height);
    return [
      box(whole.left, whole.top, whole.width, top - whole.top),
      box(whole.left, bottom, whole.width, whole.bottom - bottom),
      box(whole.left, top, left - whole.left, bottom - top),
      box(right, top, whole.right - right, bottom - top),
    ].filter(strip => strip.width >= MIN_STRIP && strip.height >= MIN_STRIP);
  }

  function parseColour(css) {
    const match = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(css || '');
    if (!match) return null;
    const alpha = match[4] === undefined ? 1 : Number(match[4]) / (match[5] ? 100 : 1);
    return { rgb: match.slice(1, 4).map(v => Math.min(255, Math.round(Number(v)))), alpha };
  }

  // A sample takes at most 10 ms of the main thread, else the interval
  // doubles, up to 4 s; it halves back after a sample within budget.
  function nextInterval(interval, spentMs) {
    return spentMs > SAMPLER.budgetMs ? Math.min(SAMPLER.maxIntervalMs, interval * 2) : Math.max(SAMPLER.intervalMs, interval / 2);
  }

  // One step of a scrim towards its target. The target is the least
  // alpha that keeps the lines readable, so a rise is written at once,
  // however small, and the 300 ms transition of glass.css draws it. A fall
  // waits 2 s, ignores less than 0.04, then moves every 250 ms at the rate
  // of a full change in 1500 ms. wait: when to step again, or null.
  function scrimTick(state, target, now) {
    const { holdMs, deadBand } = Look.SCRIM_DYNAMICS;
    if (state.value === null || target >= state.value) return { value: target, target, below: null, at: now, wait: null };
    const below = state.below ?? now;
    const held = now - below;
    const value = Look.scrimStep(state.value, target, Math.min(now - state.at, Math.max(0, held - holdMs)), held);
    const open = value - target >= deadBand;
    return { value, target, below: open ? below : null, at: now, wait: open ? (held < holdMs ? holdMs - held : FALL_TICK_MS) : null };
  }

  // A finished 10 s window of rules 5 and 6. Clean windows without a
  // lens over the video set the baseline; two failed lens windows in a row
  // step the glass down.
  function judgeWindow(state, window) {
    const kept = { baseline: state.baseline, failures: state.failures, step: false };
    if (!window.clean || !(window.frames >= FRAMES.minFrames)) return kept;
    const rate = 100 * window.dropped / window.frames;
    if (!window.glass) return { ...kept, baseline: rate };
    const failed = rate > (state.baseline ?? 0) + FRAMES.margin || window.longFrames > FRAMES.longMax;
    const failures = failed ? state.failures + 1 : 0;
    return failures >= FRAMES.failures ? { ...kept, failures: 0, step: true } : { ...kept, failures };
  }

  // A window as judgeWindow reads it. It is clean when nothing marked it
  // dirty (a seek, a change of rate, visibility or song), the video is the
  // same and what lies over it did not change: 'none', 'lens' (level 2) or
  // 'deep' (Kaca 3D).
  function windowOf(from, to, dirty, longFrames) {
    return { frames: to.frames - from.frames, dropped: to.dropped - from.dropped, longFrames, mode: from.mode,
      clean: !dirty && to.video === from.video && to.mode === from.mode };
  }

  // Rule 5 twice over: the lens is judged against windows with nothing over
  // the video, Kaca 3D against windows with WebGL paused (level 2 showing),
  // which are its baseline. calibrated: Kaca 3D has just got its baseline.
  function judge(state, window) {
    const lens = window.mode === 'deep' ? state.lens : judgeWindow(state.lens, { ...window, glass: window.mode === 'lens' });
    const deep = judgeWindow(state.deep, { ...window, glass: window.mode === 'deep' });
    return { lens: { baseline: lens.baseline, failures: lens.failures }, deep: { baseline: deep.baseline, failures: deep.failures },
      step: !!lens.step || deep.step, calibrated: state.deep.baseline === null && deep.baseline !== null };
  }

  // The level a surface shows: the material chosen, Kaca 3D
  // where it can draw, and the automatic ladder 3 → 2 without frost → 0.
  // rung 0 is the top, 1 drops Kaca 3D and the frost, 2 is Pekat; blocked
  // lens maps leave Buram.
  function levelFor({ chosen, rung, blocked, deep }) {
    if (chosen < 2) return chosen;
    if (rung >= 2) return 0;
    if (deep && rung === 0) return DEEP;
    return blocked ? 1 : 2;
  }

  /* ---------------------------------------------------------------- state */

  const entries = new Map();
  const tileSets = new Map();
  const defs = new WeakMap();
  const media = { ad: false, frame: null };
  const sampler = { timer: 0, interval: SAMPLER.intervalMs, busy: false, canvas: null, lastMs: 0, maxMs: 0, samples: 0 };
  const cover = { track: null, light: null, loading: '', failed: '' };
  const monitor = { timer: 0, observer: null, from: null, clean: true, longFrames: 0,
    lens: { baseline: null, failures: 0 }, deep: { baseline: null, failures: 0 } };
  const pictures = new Map();
  let look = null;
  let blocked = false;
  let rung = 0;
  let mapsAllowed = null;
  let started = false;
  let serial = 0;
  let memoryToken = '';
  let scrollTimer = 0;
  let resizeTimer = 0;
  let pageTimer = 0;
  let pictureTimer = 0;
  let lightFrame = 0;

  const all = () => [...entries.values()];
  const site = () => Inori.sites?.current() ?? null;
  // Alpha is drawn in 8 bits: a target rounded up to a whole step never
  // composites under the contrast it was computed for.
  const alphaStep = value => Math.ceil(value * 255 - 1e-6) / 255;
  const cssNumber = value => String(Math.round(value * 1e4) / 1e4);
  const idle = () => new Promise(resolve => requestIdleCallback(() => resolve(), { timeout: 500 }));
  const primary = () => look.classes.find(name => name.startsWith('primary-'))?.slice(8) ?? 'original';
  const ownSurface = () => !!look.theme.surface;
  // A caption bends the video only in the Kaca style; the floating window
  // is itself the surface, with nothing behind it to bend.
  const lensed = entry => !NO_LENS.has(entry.surface) && (entry.surface !== 'caption' || look.subs.style === 'glass');

  function currentLevel() {
    return look ? levelFor({ chosen: LEVELS[look.glass.level] ?? 0, rung, blocked, deep: false }) : 0;
  }

  // Kaca 3D where it is correct: a surface lit by the cover,
  // or one wholly inside the playing video once rule 5 has its baseline,
  // never over an ad or a frame that cannot be read.
  function deepScene(entry) {
    if (!look.glass.webgl || rung || ownSurface() || !Inori.glass3d?.available()) return null;
    if (wantsCover(entry)) return coverLight()?.bitmap ? 'cover' : null;
    return lensed(entry) && entry.inside && monitor.deep.baseline !== null && !media.ad && !media.frame?.unknown ? 'video' : null;
  }

  function levelOf(entry) {
    if (!look) return 0;
    return levelFor({ chosen: LEVELS[look.glass.level] ?? 0, rung, blocked, deep: !!deepScene(entry) });
  }

  function videoElement() {
    const adapter = site();
    const node = adapter?.capabilities.video ? adapter.findMedia() : null;
    return node?.tagName === 'VIDEO' ? node : null;
  }

  // Rule 3: a surface wholly inside the picture of the video, where the
  // WebGL scene matches what is really behind it.
  function insideVideo(entry) {
    const video = videoElement();
    if (!Inori.glass3d || !video || video.ownerDocument !== entry.el.ownerDocument) return false;
    return Inori.glass3d.math.inside(entry.el.getBoundingClientRect(),
      contentBox(video.getBoundingClientRect(), video.videoWidth, video.videoHeight));
  }

  // What lights a surface, 'cover' or 'page': the backdrop it was registered
  // with, else its own. knob is "Di balik panel", whose Otomatis is the
  // page on a site with a video and the cover elsewhere; a surface registered
  // with backdrop 'knob' follows it as the panel does.
  function backdropFor({ surface, backdrop, knob, video }) {
    if (backdrop === 'page' || backdrop === 'cover') return backdrop;
    if (COVER_LIT.has(surface)) return 'cover';
    if (backdrop !== 'knob' && !KNOB.has(surface)) return 'page';
    if (knob === 'auto') return video ? 'page' : 'cover';
    return knob === 'cover' ? 'cover' : 'page';
  }

  function wantsCover(entry) {
    return backdropFor({ surface: entry.surface, backdrop: entry.backdrop, knob: look?.glass.backdrop,
      video: !!site()?.capabilities.video }) === 'cover';
  }

  // Surfaces whose scrim follows the backdrop. Klasik draws its own fill;
  // a caption is glass only in the Kaca style.
  function scrimmed(entry) {
    return entry.level > 0 && !ownSurface() && (entry.surface !== 'caption' || look.subs.style === 'glass');
  }
  const boxed = entry => entry.surface === 'caption' && look.subs.style === 'box';

  /* ------------------------------------------------------------ rendering */

  function setAttributes(node, attributes) {
    for (const [name, value] of Object.entries(attributes)) {
      const text = String(value);
      if (node.getAttribute(name) !== text) node.setAttribute(name, text);
    }
    return node;
  }

  function defsFor(entry) {
    const root = entry.el.getRootNode();
    let svg = defs.get(root);
    if (!svg?.isConnected) {
      const doc = entry.el.ownerDocument;
      svg = setAttributes(doc.createElementNS(SVG_NS, 'svg'), { width: 0, height: 0, 'aria-hidden': 'true' });
      svg.style.position = 'absolute';
      (root.nodeType === 9 ? root.body : root).append(svg);
      defs.set(root, svg);
    }
    return svg;
  }

  // lens map → frost → displacement → tint. The structure never
  // changes; strength, frost and tint only rewrite attributes.
  function createLens(entry) {
    const doc = entry.el.ownerDocument;
    const add = (parent, tag, attributes) => parent.appendChild(setAttributes(doc.createElementNS(SVG_NS, tag), attributes));
    const id = `inori-lens-${entry.surface}-${++serial}`;
    const node = add(defsFor(entry), 'filter', { id, x: 0, y: 0, filterUnits: 'userSpaceOnUse',
      primitiveUnits: 'userSpaceOnUse', 'color-interpolation-filters': 'sRGB' });
    add(node, 'feFlood', { 'flood-color': NO_SHIFT, result: 'level' });
    const images = Object.fromEntries(PARTS.map(part => [part, add(node, 'feImage', { result: part, preserveAspectRatio: 'none' })]));
    const merge = add(node, 'feMerge', { result: 'map' });
    for (const part of ['level', ...PARTS]) add(merge, 'feMergeNode', { in: part });
    const blur = add(node, 'feGaussianBlur', { in: 'SourceGraphic', stdDeviation: 0, result: 'frosted' });
    const shift = add(node, 'feDisplacementMap', { in: 'frosted', in2: 'map', xChannelSelector: 'R', yChannelSelector: 'G', result: 'bent' });
    const tint = add(node, 'feColorMatrix', { in: 'bent', type: 'matrix', 'color-interpolation-filters': 'linearRGB' });
    return { id, node, images, blur, shift, tint, key: '' };
  }

  function dropLens(entry) {
    entry.lens?.node.remove();
    entry.lens = null;
    entry.el.style.removeProperty('--lens');
  }

  function shapeLens(entry) {
    const width = entry.el.offsetWidth, height = entry.el.offsetHeight;
    if (!width || !height) return;
    const dpr = Math.round((entry.el.ownerDocument.defaultView?.devicePixelRatio || 1) * 100) / 100;
    const geometry = lensGeometry(width, height, entry.radius, look.glass.strength, look.glass.frost, dpr);
    if (!geometry) return dropLens(entry);
    const { spec } = geometry;
    const lens = entry.lens ||= createLens(entry);
    setAttributes(lens.node, { width, height });
    for (const [part, [x, y, w, h]] of Object.entries(lensLayout(width, height, spec))) {
      setAttributes(lens.images[part], { x, y, width: w, height: h });
    }
    setAttributes(lens.blur, { stdDeviation: rung >= 1 ? 0 : geometry.blur });
    setAttributes(lens.shift, { scale: geometry.scale });
    setAttributes(lens.tint, { values: Look.tintMatrix(look.glass.tint.hex, look.glass.tint.amount).values.join(' ') });
    const key = `${spec.radius}:${spec.bevel}:${dpr}`;
    if (lens.key === key) return;
    lens.key = key;
    tilesFor(spec, key).then(set => {
      if (!set || entry.lens !== lens || lens.key !== key) return;
      for (const part of PARTS) lens.images[part].setAttribute('href', set[part]);
      entry.el.style.setProperty('--lens', `url("#${lens.id}")`);
    });
  }

  function tilesFor(spec, key) {
    if (!tileSets.has(key)) tileSets.set(key, idle().then(() => encodeTiles(spec)).then(allowed).catch(() => null));
    return tileSets.get(key);
  }

  async function encodeTiles(spec) {
    const images = tileImages(spec);
    const urls = await Promise.all(PARTS.map(part => encodePng(images[part])));
    return Object.fromEntries(PARTS.map((part, index) => [part, urls[index]]));
  }

  async function encodePng({ width, height, data }) {
    const canvas = new OffscreenCanvas(width, height);
    canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return dataUrl(await canvas.convertToBlob({ type: 'image/png' }));
  }

  const dataUrl = blob => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

  // The blocked-map detector: the first map is decoded once before
  // any filter uses it; a site whose policy refuses data: images keeps
  // Buram for the session.
  function allowed(set) {
    mapsAllowed ||= new Promise(resolve => {
      const image = new Image();
      image.src = set.tl;
      image.decode().then(() => resolve(true), () => resolve(false));
    });
    return mapsAllowed.then(ok => {
      if (!ok) block();
      return ok ? set : null;
    });
  }

  function block() {
    if (blocked) return;
    blocked = true;
    Inori.send({ type: 'INORI_SESSION_SET', key: blockKey(), value: true });
    renderAll();
  }

  function onViolation(event) {
    if (/^data/.test(event.blockedURI) && /^(?:img|default)-src/.test(event.effectiveDirective)) block();
  }

  function render(entry) {
    if (!look) return;
    entry.inside = look.glass.webgl && insideVideo(entry);
    let level = levelOf(entry);
    const lit = level > 0 && wantsCover(entry);
    if (lit) ensureCover();
    entry.shows = lit && coverLight() ? 'cover' : 'page';
    // A surface Kaca 3D cannot draw yet (no frame, an unreadable source)
    // shows level 2 until the next look.
    if (level === DEEP && !Inori.glass3d.attach(entry.el, sceneOf(entry))) level = currentLevel();
    if (level !== DEEP) Inori.glass3d?.detach(entry.el);
    entry.level = level;
    setAttributes(entry.el, { 'data-level': level, 'data-backdrop': entry.shows });
    entry.el.style.setProperty('--glass-frost', `${Look.glassParams(look.glass.strength, look.glass.frost).frost.blur}px`);
    if (level === 2 && lensed(entry)) shapeLens(entry);
    else dropLens(entry);
    if (entry.shows === 'cover') showLight(entry);
    else dropLight(entry);
  }

  // What Kaca 3D draws behind a surface (see glass3d.js): the cover light
  // where the surface is cover-lit, else the frames of the video it lies in.
  function sceneOf(entry) {
    const view = entry.el.ownerDocument.defaultView;
    // Corners as lensGeometry takes them.
    const params = () => {
      const width = entry.el.offsetWidth, height = entry.el.offsetHeight;
      return { radius: Math.min(entry.radius ?? height / 2, width / 2, height / 2), strength: look.glass.strength,
        frost: look.glass.frost, tint: look.glass.tint };
    };
    if (entry.shows === 'cover') {
      return { video: null, params, backdrop: () => {
        const light = coverLight();
        return light && { image: light.bitmap, box: coverBox(view.innerWidth, view.innerHeight, light.aspect) };
      } };
    }
    const video = videoElement();
    return { video, params, backdrop: () => video?.isConnected
      ? { image: video, box: contentBox(video.getBoundingClientRect(), video.videoWidth, video.videoHeight) } : null };
  }

  /* ---------------------------------------------------------- cover light */

  const coverLight = () => cover.light && cover.light.key === cover.track?.key ? cover.light : null;

  function coverUrlOf(track) {
    const adapter = site();
    return track?.key && adapter ? adapter.coverUrl({ ...track.meta, key: track.key }) || '' : '';
  }

  function ensureCover() {
    if (!cover.track || cover.loading || coverLight()) return;
    const { key } = cover.track;
    const url = coverUrlOf(cover.track);
    if (!url || cover.failed === url) return;
    cover.loading = url;
    paintCover(url)
      .then(light => {
        if (cover.track?.key !== key) return light.bitmap.close();
        cover.light?.bitmap.close();
        cover.light = { ...light, key };
      }, () => { cover.failed = url; })
      .finally(() => {
        cover.loading = '';
        renderAll();
      });
  }

  // The artwork blurred, saturated and dimmed once per song, read for its
  // luminance, and kept as a data: image for the cover light and a bitmap
  // for Kaca 3D. A cover served without CORS cannot be read: those surfaces
  // show the page instead.
  async function paintCover(url) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    await image.decode();
    await idle();
    const width = COVER.width, height = Math.max(1, Math.round(width * image.naturalHeight / image.naturalWidth));
    const canvas = new OffscreenCanvas(width, height);
    const g = canvas.getContext('2d');
    g.filter = `blur(${COVER.blur}px) saturate(1.35) brightness(.5)`;
    // Drawn past the edges, so the blur does not fade them.
    const bleed = 3 * COVER.blur;
    g.drawImage(image, -bleed, -bleed, width + 2 * bleed, height + 2 * bleed);
    const cols = SAMPLER.width, rows = Math.max(1, Math.round(cols * height / width));
    const grid = new OffscreenCanvas(cols, rows).getContext('2d', { willReadFrequently: true });
    grid.drawImage(canvas, 0, 0, cols, rows);
    const frame = frameOf(grid.getImageData(0, 0, cols, rows).data, cols, rows);
    const data = await dataUrl(await canvas.convertToBlob({ type: 'image/jpeg', quality: COVER.quality }));
    return { image: `url("${data}")`, aspect: width / height, frame, bitmap: await createImageBitmap(canvas) };
  }

  function showLight(entry) {
    if (!entry.light) {
      entry.light = entry.el.ownerDocument.createElement('div');
      entry.light.className = 'cover-light';
      entry.light.setAttribute('aria-hidden', 'true');
      if (entry.scrim) entry.scrim.after(entry.light);
      else entry.el.prepend(entry.light);
    }
    entry.light.style.setProperty('--cover-image', coverLight().image);
    placeLight(entry);
  }

  function dropLight(entry) {
    entry.light?.remove();
    entry.light = null;
  }

  // Anchored in viewport coordinates: the picture stays still and
  // the surface moves over it.
  function placeLight(entry) {
    const light = coverLight();
    if (!entry.light || !light) return;
    const view = entry.el.ownerDocument.defaultView;
    const rect = entry.light.getBoundingClientRect();
    const area = coverBox(view.innerWidth, view.innerHeight, light.aspect);
    entry.light.style.setProperty('--cover-size', `${Math.round(area.width)}px ${Math.round(area.height)}px`);
    entry.light.style.setProperty('--cover-at', `${Math.round(area.left - rect.left)}px ${Math.round(area.top - rect.top)}px`);
  }

  // The cover light and the Kaca 3D picture follow a surface that moves or
  // a page that scrolls, once per frame.
  function placeBackdrops() {
    if (lightFrame) return;
    lightFrame = requestAnimationFrame(() => {
      lightFrame = 0;
      for (const entry of all()) {
        placeLight(entry);
        if (entry.level === DEEP) Inori.glass3d.redraw(entry.el);
      }
    });
  }

  /* ---------------------------------------------------------------- scrim */

  function visibleRect(entry) {
    const rect = entry.el.getBoundingClientRect();
    const view = entry.el.ownerDocument.defaultView;
    const left = Math.max(0, rect.left), top = Math.max(0, rect.top);
    const right = Math.min(view.innerWidth, rect.right), bottom = Math.min(view.innerHeight, rect.bottom);
    return right - left > 0 && bottom - top > 0 ? box(left, top, right - left, bottom - top) : null;
  }

  // Pages without a site adapter (the settings and welcome previews, the
  // floating window): what is painted under the middle of the rect. A
  // canvas of our own is read; other pictures count as imagery.
  function localBackdrop(entry, rect) {
    const doc = entry.el.ownerDocument;
    const stack = doc.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      .filter(node => !node.closest(OWN));
    for (const node of stack) {
      if (node.tagName === 'CANVAS') {
        const lb = canvasLb(node, rect);
        return lb === null ? { kind: 'imagery' } : { kind: 'measured', lb };
      }
      const style = getComputedStyle(node);
      if (/^(?:IMG|PICTURE|VIDEO)$/.test(node.tagName) || /url\(/.test(style.backgroundImage)) return { kind: 'imagery' };
      if (parseColour(style.backgroundColor)?.alpha === 1) return { kind: 'flat', color: style.backgroundColor };
    }
    return { kind: 'flat', color: 'Canvas' };
  }

  function canvasLb(canvas, rect) {
    const area = canvas.getBoundingClientRect();
    if (!canvas.width || !canvas.height || !area.width || !area.height) return null;
    const sx = canvas.width / area.width, sy = canvas.height / area.height;
    const cols = 16, rows = 8;
    try {
      const g = new OffscreenCanvas(cols, rows).getContext('2d', { willReadFrequently: true });
      g.drawImage(canvas, (rect.left - area.left) * sx, (rect.top - area.top) * sy, rect.width * sx, rect.height * sy, 0, 0, cols, rows);
      return percentile(Array.from(frameOf(g.getImageData(0, 0, cols, rows).data, cols, rows).cells, value => [value, 1]), LEGIBILITY.tail);
    } catch {
      return null;
    }
  }

  // The browser's own background when a page paints none.
  function canvasLuminance(doc) {
    const scheme = getComputedStyle(doc.documentElement).colorScheme;
    const dark = /dark/.test(scheme) && (!/light/.test(scheme) || doc.defaultView.matchMedia('(prefers-color-scheme: dark)').matches);
    return dark ? luminanceOf(18, 18, 18) : 1;
  }

  // A painted colour as luminance. A translucent one (a modal's dimmer)
  // lies over an unknown page: assume white beneath, the worst case.
  function fillLb(colour) {
    return luminanceOf(...colour.rgb.map(v => Math.round(colour.alpha * v + (1 - colour.alpha) * 255)));
  }

  function localLb(entry, rect) {
    const found = localBackdrop(entry, rect);
    if (found.kind === 'imagery') return LB.imagery;
    if (found.kind === 'measured') return found.lb;
    if (found.color === 'Canvas') return canvasLuminance(entry.el.ownerDocument);
    const colour = parseColour(found.color);
    return colour ? fillLb(colour) : LB.imagery;
  }

  const IMAGERY = Object.freeze({ lb: LB.imagery, bright: LB.imagery, dark: LB.imagery });
  const flat = lb => ({ lb, bright: lb, dark: lb });
  const ownText = node => [...node.childNodes].some(child => child.nodeType === Node.TEXT_NODE && child.data.trim());

  // The page behind part of a surface on a site, read in cells: in each,
  // what is painted at its middle under our own hosts. A picture in the
  // page is read through CORS for its mean, brightest and darkest there
  // (imagery while it cannot be); text covers LEGIBILITY.ink of its cell
  // with its colour over its background; else the colour painted there.
  function pageSamples(entry, part) {
    const adapter = site();
    if (!adapter || entry.el.ownerDocument !== document) {
      const lb = localLb(entry, part);
      return [{ ...flat(lb), weight: part.width * part.height }];
    }
    const root = adapter.pageSurface();
    const step = Math.max(GRID.minStep, Math.sqrt(entry.rect.width * entry.rect.height / GRID.cells));
    const cols = Math.max(1, Math.round(part.width / step)), rows = Math.max(1, Math.round(part.height / step));
    const width = part.width / cols, height = part.height / rows;
    const samples = [];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const cell = box(part.left + col * width, part.top + row * height, width, height);
        samples.push({ ...cellSample(root, cell), weight: width * height });
      }
    }
    return samples;
  }

  function cellSample(root, cell) {
    const stack = document.elementsFromPoint(cell.left + cell.width / 2, cell.top + cell.height / 2).filter(node => !node.closest(OWN));
    let text = null;
    for (const node of stack) {
      const style = getComputedStyle(node);
      const inPage = root.contains(node);
      if (inPage && node.tagName === 'IMG') return pictureSample(node, style, cell);
      if (inPage && (/^(?:PICTURE|VIDEO|CANVAS)$/.test(node.tagName) || /url\(/.test(style.backgroundImage))) return IMAGERY;
      if (!text && style.visibility === 'visible' && ownText(node)) text = parseColour(style.color);
      const fill = parseColour(style.backgroundColor);
      if (fill?.alpha > 0) return textOver(text, fillLb(fill));
    }
    return textOver(text, canvasLuminance(document));
  }

  function textOver(text, under) {
    if (!text?.alpha) return flat(under);
    const ink = text.alpha * luminanceOf(...text.rgb) + (1 - text.alpha) * under;
    return { lb: LEGIBILITY.ink * ink + (1 - LEGIBILITY.ink) * under, bright: Math.max(ink, under), dark: Math.min(ink, under) };
  }

  function pictureSample(image, style, cell) {
    const read = pictureOf(image.currentSrc || image.src);
    if (!read) return IMAGERY;
    const rect = image.getBoundingClientRect();
    const seen = within(cell, rect);
    const cells = seen ? cellsUnder(read.frame, fitBox(rect, read.width, read.height, style.objectFit), seen) : [];
    const weight = cells.reduce((sum, [, area]) => sum + area, 0);
    if (!(weight > 0)) return IMAGERY;
    return { lb: cells.reduce((sum, [lb, area]) => sum + lb * area, 0) / weight,
      bright: Math.max(...cells.map(([lb]) => lb)), dark: Math.min(...cells.map(([lb]) => lb)) };
  }

  // A picture in the page, read once at PICTURE.width: null until it is
  // (the surfaces are classified again then), false when it cannot be.
  function pictureOf(url) {
    if (!/^(?:https?|data):/.test(url)) return null;
    if (pictures.has(url)) {
      const known = pictures.get(url);
      pictures.delete(url);
      pictures.set(url, known);
      return known || null;
    }
    pictures.set(url, null);
    if (pictures.size > PICTURE.keep) pictures.delete(pictures.keys().next().value);
    readPicture(url).then(read => {
      if (!pictures.has(url)) return;
      pictures.set(url, read);
      clearTimeout(pictureTimer);
      pictureTimer = setTimeout(reclassify, SETTLE_MS.move);
    }, () => { if (pictures.has(url)) pictures.set(url, false); });
    return null;
  }

  async function readPicture(url) {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = url;
    await image.decode();
    await idle();
    const cols = PICTURE.width, rows = Math.max(1, Math.round(cols * image.naturalHeight / image.naturalWidth));
    const g = new OffscreenCanvas(cols, rows).getContext('2d', { willReadFrequently: true });
    g.drawImage(image, 0, 0, cols, rows);
    return { width: image.naturalWidth, height: image.naturalHeight, frame: frameOf(g.getImageData(0, 0, cols, rows).data, cols, rows) };
  }

  // What lies behind a surface, on move, resize and settled scroll: the
  // page outside the video now, as samples; the video at every sample. A
  // surface that entered or left its video changes level first (rule 3).
  function classify(entry) {
    if (look && !!(look.glass.webgl && insideVideo(entry)) !== !!entry.inside) render(entry);
    entry.rect = visibleRect(entry);
    if (!entry.rect) return;
    const video = videoElement();
    const videoRect = video && video.ownerDocument === entry.el.ownerDocument ? video.getBoundingClientRect() : null;
    entry.videoRect = videoRect && intersects(entry.rect, videoRect) ? videoRect : null;
    entry.pageParts = null;
    if (look && entry.shows === 'page' && (boxed(entry) || scrimmed(entry))) {
      entry.pageParts = outside(entry.rect, entry.videoRect).flatMap(part => pageSamples(entry, part));
    }
    measure(entry);
  }

  // null while the frame under the surface is still being read.
  function videoPartsOf(entry) {
    const covered = overlap(entry.rect, entry.videoRect);
    if (look.glass.saver || media.ad) return [[LB.unsampled, covered]];
    if (!media.frame) return null;
    const video = videoElement();
    if (!video) return [[LB.unsampled, covered]];
    return videoParts(media.frame, contentBox(entry.videoRect, video.videoWidth, video.videoHeight), entry.rect, covered, !video.paused);
  }

  // What lies behind a surface as samples: the page and the video, or the
  // cover light. null while the frame is still being read.
  function backdropOf(entry) {
    if (entry.shows === 'cover') {
      const light = coverLight();
      const view = entry.el.ownerDocument.defaultView;
      const cells = cellsUnder(light.frame, coverBox(view.innerWidth, view.innerHeight, light.aspect), entry.rect);
      return cells.length ? uniform(cells) : [{ ...IMAGERY, weight: 1 }];
    }
    const page = entry.pageParts ?? [];
    if (!entry.videoRect) return page.length ? page : [{ ...flat(0), weight: 1 }];
    const video = videoPartsOf(entry);
    return video && [...page, ...uniform(video)];
  }

  function measure(entry) {
    if (!look || !entry.rect) return;
    const inBox = boxed(entry);
    if (!inBox && !scrimmed(entry)) return;
    if (inBox !== entry.boxed) {
      clearTimeout(entry.smoother.timer);
      entry.smoother = { value: null, timer: 0 };
      (entry.boxed ? entry.el : entry.scrim)?.style.removeProperty(entry.boxed ? '--sub-box-alpha' : '--scrim');
      entry.boxed = inBox;
    }
    const samples = backdropOf(entry);
    if (samples === null) {
      sample();
      return;
    }
    const { lb, busy } = legibility(samples, Look.parseHex(look.palette.base));
    const alpha = inBox ? Math.max(Look.boxAlpha(look.subs.boxFloor * 100, lb, look.palette, primary()), Math.min(Look.SCRIM_CAP, busy))
      : Look.scrimAlpha(lb, { cap: CONTROLS.has(entry.surface) ? Look.SCRIM_CAP : Look.clarityCap(look.glass.clarity), busy,
        userFloor: look.glass.dimFloor,
        surfaceFloor: Look.SURFACE_FLOORS[FLOOR_KIND[entry.surface] ?? 'lyrics'], primary: primary(), palette: look.palette });
    entry.lb = lb;
    entry.busy = busy;
    smooth(entry, alphaStep(alpha));
  }

  // Only --scrim on the scrim (or --sub-box-alpha under a Kotak caption)
  // changes, and only when its value does; glass.css transitions it.
  function smooth(entry, target) {
    const state = entry.smoother;
    clearTimeout(state.timer);
    Object.assign(state, scrimTick(state, target, performance.now()));
    const [node, name] = entry.boxed ? [entry.el, '--sub-box-alpha'] : [entry.scrim, '--scrim'];
    const value = cssNumber(state.value);
    if (node && node.style.getPropertyValue(name) !== value) node.style.setProperty(name, value);
    state.timer = state.wait === null ? 0 : setTimeout(() => smooth(entry, state.target), state.wait);
  }

  /* -------------------------------------------------------------- sampler */

  function wantsSampling() {
    const video = videoElement();
    return !!look && !look.glass.saver && !media.ad && !document.hidden && !!video && !video.paused
      && all().some(entry => entry.videoRect && (boxed(entry) || scrimmed(entry)));
  }

  // Its own 1 Hz timer while the media plays and the tab is visible.
  // A sample already planned keeps its time: the page is classified again
  // every 2 s, and a slower interval restarted each time would never come.
  function plan() {
    if (!wantsSampling()) {
      clearTimeout(sampler.timer);
      sampler.timer = 0;
    } else if (!sampler.timer) {
      sampler.timer = setTimeout(() => {
        sampler.timer = 0;
        sample().then(plan);
      }, sampler.interval);
    }
  }

  async function sample() {
    if (sampler.busy || !look || look.glass.saver || media.ad || document.hidden) return;
    const video = videoElement();
    if (!video) return;
    sampler.busy = true;
    try {
      let spent = 0;
      if (video.readyState >= 2 && video.videoWidth) {
        const begun = performance.now();
        const pending = createImageBitmap(video, { resizeWidth: SAMPLER.width, resizeQuality: 'low' });
        spent += performance.now() - begun;
        const bitmap = await pending;
        const resumed = performance.now();
        media.frame = readFrame(bitmap);
        bitmap.close();
        for (const entry of all()) if (entry.videoRect) measure(entry);
        spent += performance.now() - resumed;
        sampler.lastMs = spent;
        sampler.maxMs = Math.max(sampler.maxMs, spent);
        sampler.samples++;
        sampler.interval = nextInterval(sampler.interval, spent);
      } else {
        media.frame = EMPTY_FRAME;
        for (const entry of all()) if (entry.videoRect) measure(entry);
      }
    } catch {
      // A protected or cross-origin video cannot be read: unknown.
      media.frame = { ...EMPTY_FRAME, unknown: true };
      for (const entry of all()) if (entry.videoRect) measure(entry);
    } finally {
      sampler.busy = false;
    }
  }

  function readFrame(bitmap) {
    const { width, height } = bitmap;
    if (sampler.canvas?.width !== width || sampler.canvas.height !== height) sampler.canvas = new OffscreenCanvas(width, height);
    const g = sampler.canvas.getContext('2d', { willReadFrequently: true });
    g.drawImage(bitmap, 0, 0);
    return frameOf(g.getImageData(0, 0, width, height).data, width, height);
  }

  /* ------------------------------------------------------------ step-down */

  function tabToken() {
    try {
      let token = sessionStorage.getItem(TAB_KEY);
      if (!token) {
        token = crypto.randomUUID();
        sessionStorage.setItem(TAB_KEY, token);
      }
      return token;
    } catch {
      return memoryToken ||= crypto.randomUUID();
    }
  }
  const stepKey = () => `glass:stepdown:${tabToken()}`;
  const blockKey = () => `glass:blocked:${location.hostname}`;

  // What lies over the video, for rule 5: Kaca 3D fed by its frames, else
  // a lens, else nothing of ours that costs frames.
  function windowMode() {
    if (all().some(entry => entry.level === DEEP && entry.shows === 'page')) return 'deep';
    return all().some(entry => entry.level === 2 && entry.lens && entry.videoRect) ? 'lens' : 'none';
  }
  const ours = script => String(script.sourceURL || '').startsWith(chrome.runtime.getURL(''));

  function watchFrames() {
    const video = videoElement();
    const active = !!look && LEVELS[look.glass.level] === 2 && rung < 2 && (!blocked || look.glass.webgl) && !!video && !video.paused
      && !document.hidden && !media.ad && entries.size > 0;
    if (active === !!monitor.timer) return;
    if (!active) {
      clearInterval(monitor.timer);
      monitor.observer?.disconnect();
      Object.assign(monitor, { timer: 0, observer: null, from: null });
      return;
    }
    openWindow(video);
    monitor.timer = setInterval(closeWindow, FRAMES.windowMs);
    if (PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
      monitor.observer = new PerformanceObserver(list => {
        for (const frame of list.getEntries()) if (frame.duration > FRAMES.longMs && frame.scripts?.some(ours)) monitor.longFrames++;
      });
      monitor.observer.observe({ type: 'long-animation-frame' });
    }
  }

  function pointOf(video) {
    const quality = video.getVideoPlaybackQuality();
    return { video, frames: quality.totalVideoFrames, dropped: quality.droppedVideoFrames, mode: windowMode() };
  }

  function openWindow(video) {
    monitor.from = pointOf(video);
    monitor.clean = true;
    monitor.longFrames = 0;
  }

  function closeWindow() {
    const video = videoElement();
    if (!video || !monitor.from) return;
    const verdict = judge(monitor, windowOf(monitor.from, pointOf(video), !monitor.clean, monitor.longFrames));
    monitor.lens = verdict.lens;
    monitor.deep = verdict.deep;
    openWindow(video);
    if (verdict.step) stepDown();
    else if (verdict.calibrated) renderAll();
  }

  const dirty = () => { monitor.clean = false; };

  // The step-down ladder: Kaca 3D or Bening, then Bening without frost, then
  // Pekat. Level 1 is never chosen automatically.
  function setRung(next) {
    rung = next;
    Inori.send({ type: 'INORI_SESSION_SET', key: stepKey(), value: next || null });
    renderAll();
  }

  // The panel tells the first step only.
  function stepDown() {
    const first = !rung;
    Inori.glass3d?.resetTiming();
    setRung(Math.min(2, rung + 1));
    if (first) Inori.bus.emit('glass-notice', { kind: 'stepdown', text: I18n.t('glass.simplified'), action: I18n.t('glass.retry') });
  }

  // "Coba lagi": the ladder starts from the top again, and a device that
  // failed the WebGL probe is asked once more.
  function retry() {
    monitor.lens.failures = 0;
    monitor.deep.failures = 0;
    Inori.glass3d?.resetTiming();
    const unavailable = !!look?.glass.webgl && Inori.glass3d?.stats().verdict?.ok === false;
    if (unavailable) deepen({ again: true, asked: true });
    if (!rung) return;
    setRung(0);
    if (!unavailable) Inori.bus.emit('glass-notice', { kind: 'clear' });
  }

  // Rule 1: the probe runs when Kaca 3D is switched on, or a page opens
  // with it on. A device without WebGL on its graphics card says so once
  // per browser session, and again whenever the user asks for Kaca 3D
  // (asked: switched on here, or "Coba lagi").
  async function deepen({ again = false, asked = false } = {}) {
    const verdict = await Inori.glass3d.probe({ again });
    if (!look?.glass.webgl) {
      Inori.glass3d.release();
      return;
    }
    if (verdict.ok) {
      if (again) Inori.bus.emit('glass-notice', { kind: 'clear' });
      renderAll();
    } else if (verdict.fresh || asked) {
      Inori.bus.emit('glass-notice', { kind: 'stepdown', text: I18n.t('glass.unavailable'), action: I18n.t('glass.retry') });
    }
  }

  async function restore() {
    const [step, map] = await Promise.all([
      Inori.send({ type: 'INORI_SESSION_GET', key: stepKey() }),
      Inori.send({ type: 'INORI_SESSION_GET', key: blockKey() }),
    ]);
    const storedRung = step?.ok && Number.isInteger(step.value) ? Math.min(2, step.value) : 0;
    const storedBlock = map?.ok && map.value === true;
    if (storedRung <= rung && (!storedBlock || blocked)) return;
    rung = Math.max(rung, storedRung);
    blocked ||= storedBlock;
    renderAll();
  }

  /* ------------------------------------------------------------- watchers */

  function renderAll() {
    for (const entry of all()) {
      const shown = entry.shows;
      render(entry);
      if (shown !== entry.shows || !entry.rect || (entry.shows === 'page' && entry.pageParts === null)) classify(entry);
      else measure(entry);
    }
    plan();
    watchFrames();
  }

  function refresh() {
    for (const entry of all()) {
      render(entry);
      classify(entry);
    }
    plan();
    watchFrames();
  }

  function reclassify() {
    for (const entry of all()) classify(entry);
    plan();
    watchFrames();
  }

  // The page under a still surface changes too: YouTube's related column
  // fills in after the panel is up, the player goes to theatre mode. While
  // the tab is visible, the surfaces are classified again every 2 s, in
  // idle time.
  function watchPage() {
    clearTimeout(pageTimer);
    if (!entries.size || document.hidden) {
      pageTimer = 0;
      return;
    }
    pageTimer = setTimeout(() => requestIdleCallback(() => {
      reclassify();
      watchPage();
    }, { timeout: SETTLE_MS.page }), SETTLE_MS.page);
  }

  function changed(entry, resized) {
    if (resized) render(entry);
    else if (entry.light || entry.level === DEEP) placeBackdrops();
    clearTimeout(entry.settle);
    entry.settle = setTimeout(() => {
      classify(entry);
      plan();
      watchFrames();
    }, SETTLE_MS.move);
  }

  function onScroll() {
    placeBackdrops();
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(reclassify, SETTLE_MS.scroll);
  }

  function onResize() {
    placeBackdrops();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      refresh();
      sample();
    }, SETTLE_MS.move);
  }

  function onVisibility() {
    dirty();
    if (!document.hidden) sample();
    plan();
    watchFrames();
    watchPage();
  }

  function playback() {
    dirty();
    plan();
    watchFrames();
  }

  function start() {
    if (started) return;
    started = true;
    const { bus } = Inori;
    bus.on('play', playback);
    bus.on('pause', () => { sample(); playback(); });
    bus.on('seek', () => { dirty(); sample(); });
    bus.on('ad', ({ on } = {}) => {
      media.ad = !!on;
      for (const entry of all()) if (entry.videoRect) measure(entry);
      if (!on) sample();
      playback();
    });
    bus.on('track', ({ key = '', meta = null } = {}) => {
      dirty();
      media.frame = null;
      cover.track = key ? { key, meta } : null;
      renderAll();
    });
    bus.on('display', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    document.addEventListener('securitypolicyviolation', onViolation);
    document.addEventListener('scroll', onScroll, { capture: true, passive: true });
    document.addEventListener('ratechange', dirty, true);
    addEventListener('resize', onResize, { passive: true });
    const deep = Inori.glass3d;
    if (deep) {
      // Rules 2 and 4: a lost context sends its surfaces to level 2 until it
      // is restored; frames that take too long step the glass down.
      deep.on('lost', renderAll);
      deep.on('restored', renderAll);
      deep.on('slow', stepDown);
      deep.on('undrawn', el => {
        const entry = entries.get(el);
        if (!entry) return;
        render(entry);
        classify(entry);
        plan();
        watchFrames();
      });
    }
    if (Inori.appearance) {
      Inori.appearance.onChange(setLook);
      if (!look) setLook(Inori.appearance.current());
    }
    restore();
  }

  /* ------------------------------------------------------------------ API */

  function register(el, { surface, radius, backdrop = 'auto' } = {}) {
    if (!el || entries.has(el)) return;
    start();
    const scrim = el.querySelector(':scope > .scrim');
    const entry = {
      el, surface: String(surface || el.dataset.surface || 'panel'), scrim,
      radius: Number.isFinite(radius) ? radius : undefined,
      backdrop: ['page', 'cover', 'knob'].includes(backdrop) ? backdrop : 'auto',
      level: 0, shows: 'page', inside: false, lens: null, light: null, rect: null, videoRect: null, pageParts: null, lb: null, busy: null,
      boxed: false, smoother: { value: null, timer: 0 }, settle: 0,
    };
    entry.resize = new ResizeObserver(() => changed(entry, true));
    entry.resize.observe(el);
    const host = el.getRootNode().host;
    if (host) {
      entry.moves = new MutationObserver(() => changed(entry, false));
      entry.moves.observe(host, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
    }
    entries.set(el, entry);
    render(entry);
    classify(entry);
    plan();
    watchFrames();
    watchPage();
  }

  function unregister(el) {
    const entry = entries.get(el);
    if (!entry) return;
    entries.delete(el);
    entry.resize.disconnect();
    entry.moves?.disconnect();
    clearTimeout(entry.settle);
    clearTimeout(entry.smoother.timer);
    dropLens(entry);
    dropLight(entry);
    Inori.glass3d?.detach(el);
    for (const name of ['--glass-frost', '--sub-box-alpha']) el.style.removeProperty(name);
    entry.scrim?.style.removeProperty('--scrim');
    el.removeAttribute('data-level');
    el.removeAttribute('data-backdrop');
    plan();
    watchFrames();
    watchPage();
  }

  function setLook(resolved) {
    if (!resolved?.glass || resolved === look) return;
    const was = look?.glass.webgl;
    look = resolved;
    // Only a site has a video or a song's cover for Kaca 3D to bend.
    if (Inori.glass3d && site() && look.glass.webgl !== !!was) {
      if (look.glass.webgl) deepen({ asked: was === false });
      else Inori.glass3d.release();
    }
    renderAll();
  }

  Inori.glass = Object.freeze({
    register, unregister, refresh, setLook, retry,
    level: () => currentLevel(),
    // A lens on a host inside #movie_player
    // bends the playing video as one attached to the document does.
    captionPlacement: () => 'player',
    // Diagnostics: what the sampler and the step-down did.
    stats: () => ({ intervalMs: sampler.interval, lastMs: sampler.lastMs, maxMs: sampler.maxMs, samples: sampler.samples,
      rung, blocked, baseline: monitor.lens.baseline, deepBaseline: monitor.deep.baseline, deep: Inori.glass3d?.stats() ?? null,
      surfaces: all().map(entry => ({ surface: entry.surface, shown: !!entry.rect, level: entry.level, backdrop: entry.shows,
        lens: !!entry.el.style.getPropertyValue('--lens'), inside: !!entry.inside, lb: entry.lb, busy: entry.busy,
        scrim: entry.smoother.value, target: entry.smoother.target ?? null })) }),
    math: Object.freeze({
      LB, SAMPLER, FRAMES, LEGIBILITY, tileSpec, lensGeometry, cornerField, tileImages, lensLayout, frameOf, percentile,
      legibility, busyAlpha, cellsUnder, videoParts, contentBox, fitBox, coverBox, outside, parseColour, nextInterval, scrimTick,
      judgeWindow, windowOf, judge, levelFor, backdropFor,
    }),
  });
})();
