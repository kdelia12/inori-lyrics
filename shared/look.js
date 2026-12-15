/* InoriLook: turns a look setting and a song into exact colours, glass
   parameters and legibility numbers. Pure: no
   DOM or chrome calls, so node tests and every document share one engine.

   Colour model: sRGB, WCAG 2 relative luminance, CIELAB/LCh with the D65
   white. The matrices are the ones of a reference script that produced every
   tone table, so the tables reproduce. Hex colours come out
   lowercase, as settings store them.

   Lightness comes from us, colour from the theme or the song: every derived
   role keeps the hue and chroma of its source and gets a fixed L* (the tone
   ladder), with chroma reduced only to stay in gamut. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriLook = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const number = (value, fallback) => Number.isFinite(value) ? value : fallback;
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const deepFreeze = value => {
    if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  };

  /* ---------------------------------------------------------------- colour */

  const WHITE = [0.95047, 1, 1.08883];
  const LAB_E = 216 / 24389;
  const LAB_K = 24389 / 27;
  const LUMA = [0.2126, 0.7152, 0.0722];
  const GAMUT_SLACK = 1e-4;

  const toLinear = v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  const fromLinear = v => v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;

  // '#rrggbb' or '#rgb', with or without '#', any case. Channels 0-1, or null.
  function parseHex(value) {
    const match = typeof value === 'string' && /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
    if (!match) return null;
    const digits = match[1].length === 3 ? match[1].replace(/./g, digit => digit + digit) : match[1];
    return [0, 2, 4].map(index => parseInt(digits.slice(index, index + 2), 16) / 255);
  }
  function rgbOf(hex) {
    const rgb = parseHex(hex);
    if (!rgb) throw new TypeError(`Not a colour: ${hex}`);
    return rgb;
  }
  const rgbToHex = rgb => '#' + rgb.map(v => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')).join('');
  const normalizeHex = value => { const rgb = parseHex(value); return rgb && rgbToHex(rgb); };

  const luminanceOf = rgb => rgb.reduce((sum, v, index) => sum + LUMA[index] * toLinear(v), 0);
  const ratioOf = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  const luminance = hex => luminanceOf(rgbOf(hex));
  const contrast = (a, b) => ratioOf(luminance(a), luminance(b));
  const lightnessOf = y => y > LAB_E ? 116 * Math.cbrt(y) - 16 : LAB_K * y;

  function rgbToLab(rgb) {
    const [r, g, b] = rgb.map(toLinear);
    const f = t => t > LAB_E ? Math.cbrt(t) : (LAB_K * t + 16) / 116;
    const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / WHITE[0]);
    const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
    const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / WHITE[2]);
    return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
  }
  function labToRgb(l, a, b) {
    const fy = (l + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
    const inverse = t => t ** 3 > LAB_E ? t ** 3 : (116 * t - 16) / LAB_K;
    const x = inverse(fx) * WHITE[0], y = inverse(fy), z = inverse(fz) * WHITE[2];
    return [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z,
      0.0557 * x - 0.2040 * y + 1.0570 * z].map(fromLinear);
  }
  function lchOfRgb(rgb) {
    const [l, a, b] = rgbToLab(rgb);
    const h = Math.atan2(b, a) * 180 / Math.PI;
    return { l, c: Math.hypot(a, b), h: h < 0 ? h + 360 : h };
  }
  const hexToLab = hex => rgbToLab(rgbOf(hex));
  const hexToLch = hex => lchOfRgb(rgbOf(hex));
  const lchToRgb = (l, c, h) => labToRgb(l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180));
  const inGamut = rgb => rgb.every(v => v >= -GAMUT_SLACK && v <= 1 + GAMUT_SLACK);

  // LCh to hex. Lightness and hue are kept; chroma shrinks only as far as the
  // sRGB gamut requires.
  function lchToHex(l, c, h) {
    const lightness = clamp(number(l, 0), 0, 100);
    const hue = number(h, 0);
    let chroma = Math.max(0, number(c, 0));
    if (!inGamut(lchToRgb(lightness, chroma, hue))) {
      let low = 0, high = chroma;
      for (let step = 0; step < 24; step++) {
        const middle = (low + high) / 2;
        if (inGamut(lchToRgb(lightness, middle, hue))) low = middle; else high = middle;
      }
      chroma = low;
    }
    return rgbToHex(lchToRgb(lightness, chroma, hue));
  }
  // The colour at another lightness, same hue, chroma at most maxChroma.
  function tone(hex, l, maxChroma = Infinity) {
    const { c, h } = hexToLch(hex);
    return lchToHex(l, Math.min(c, maxChroma), h);
  }

  const hueDelta = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  function circularMean(hues, weights) {
    let x = 0, y = 0;
    hues.forEach((hue, index) => {
      const weight = weights ? weights[index] : 1;
      x += weight * Math.cos(hue * Math.PI / 180);
      y += weight * Math.sin(hue * Math.PI / 180);
    });
    const mean = Math.atan2(y, x) * 180 / Math.PI;
    return mean < 0 ? mean + 360 : mean;
  }
  const cssRgb = (hex, alpha) => `rgb(${rgbOf(hex).map(v => Math.round(v * 255)).join(' ')} / ${Math.round(alpha * 100)}%)`;

  /* ---------------------------------------------------------------- themes */

  // 0.6.3's neon, kept exactly. A subtitle style, never
  // tinted by the song: unsung words are the voice colour at 40%.
  const NEON_CLASSIC = deepFreeze({
    fill: '#fff0fb', reading: '#ffd9f3', edge: '#d63cbc', glow: { color: '#ff46d6', alpha: 0.55 },
    unsung: 0.4, stroke: 0.17, rim: 'rgb(0 0 0 / 70%)',
  });

  const INORI_PALETTE = {
    base: '#100e15', ink: '#faf7f9', ink2: '#d3cdd6', ink3: '#a99fb0', accent: '#edb6ce', reading: '#edb6ce',
    translation: '#d3cdd6', subFill: '#fff0fb', subFillUnsung: '#ce8cbc', subReading: '#ffd9f3',
    subReadingUnsung: '#ce83b3', subEdge: '#792b73', subGlow: { color: '#ff46d6', alpha: 0.45 },
  };
  const NO_TINT = { color: null, suggest: 0 };
  // The glow strength of the theme Neons, also used for custom and Auto glows.
  const GLOW_ALPHA = 0.45;
  const theme = (id, name, palette, options) => ({
    id, name, palette, tint: NO_TINT, material: null, font: 'system', subs: 'box', stroke: 'medium',
    surface: null, classicNeon: false, exemptFromFloors: false, ...options,
  });

  // Built-in themes, in the order of the theme row. Klasik is
  // 0.6.3 through the surface tokens: black base, so the Kotak box and the
  // wells stay 0.6.3's black, and its Neon is Neon klasik.
  const THEMES = deepFreeze({
    inori: theme('inori', { id: 'Inori', en: 'Inori' }, INORI_PALETTE),
    'inori-neon': theme('inori-neon', { id: 'Inori Neon', en: 'Inori Neon' }, INORI_PALETTE,
      { font: 'spidol', subs: 'neon', stroke: 'thick' }),
    pita: theme('pita', { id: 'Pita Merah', en: 'Red Ribbon' }, {
      base: '#160b0d', ink: '#faf7f9', ink2: '#d9cccc', ink3: '#b2a2a3', accent: '#fb939b', reading: '#fb939b',
      translation: '#d9cccc', subFill: '#fff4f4', subFillUnsung: '#d68d8f', subReading: '#ffdadb',
      subReadingUnsung: '#d0878c', subEdge: '#850e27', subGlow: { color: '#fd4463', alpha: 0.45 },
    }, { tint: { color: '#c8102e', suggest: 12 }, subs: 'neon' }),
    kristal: theme('kristal', { id: 'Kristal', en: 'Crystal' }, {
      base: '#051014', ink: '#faf7f9', ink2: '#c4d1d3', ink3: '#99a9ab', accent: '#99dde2', reading: '#99dde2',
      translation: '#c4d1d3', subFill: '#edf9fa', subFillUnsung: '#7aafb5', subReading: '#d0eef0',
      subReadingUnsung: '#7aa8ac', subEdge: '#004955', subGlow: { color: '#00d5e1', alpha: 0.4 },
    }, { tint: { color: '#7fd6e0', suggest: 10 }, subs: 'neon' }),
    tinta: theme('tinta', { id: 'Tinta', en: 'Ink' }, {
      base: '#0e0e10', ink: '#f7f7f8', ink2: '#bcbbbf', ink3: '#9b9b9e', accent: '#dddce0', reading: '#dddce0',
      translation: '#bcbbbf', subFill: '#ffffff', subFillUnsung: '#a0a0a0', subReading: '#e6e6e6',
      subReadingUnsung: '#969696', subEdge: '#111111', subGlow: null,
    }, { subs: 'outline' }),
    kontras: theme('kontras', { id: 'Kontras Tinggi', en: 'High Contrast' }, {
      base: '#000000', ink: '#ffffff', ink2: '#e6e6e6', ink3: '#bdbdbd', accent: '#ffe066', reading: '#ffe066',
      translation: '#e6e6e6', subFill: '#ffffff', subFillUnsung: '#ababab', subReading: '#ffe066',
      subReadingUnsung: '#bfab4d', subEdge: '#000000', subGlow: null,
    }, { material: 'solid', subs: 'outline', stroke: 'thick' }),
    klasik: theme('klasik', { id: 'Klasik', en: 'Classic' }, { ...INORI_PALETTE, base: '#000000' }, {
      material: 'frost', classicNeon: true, exemptFromFloors: true,
      surface: {
        fill: 'linear-gradient(150deg, rgb(72 69 76 / 68%), rgb(34 33 39 / 74%))',
        border: '1px solid rgb(255 255 255 / 17%)',
        highlight: 'inset 0 1px 0 rgb(255 255 255 / 13%)',
        shadow: '0 12px 38px rgb(0 0 0 / 24%)',
        dock: 'linear-gradient(150deg, #3d3942, #232127)',
        pip: '#29262d',
      },
    }),
  });

  // A custom theme is a copy of a built-in one with the chosen colours
  //. A role derived from a colour the user changed is derived
  // again; every other role keeps the parent's exact value, so an unchanged
  // copy looks exactly like its parent.
  const CHOSEN_ROLES = ['accent', 'ink', 'reading', 'translation', 'subFill', 'subEdge'];
  const DERIVED_FROM = {
    ink2: ['ink'], ink3: ['ink'], translation: ['ink'], subReading: ['reading'],
    subFillUnsung: ['subEdge'], subReadingUnsung: ['subEdge'],
  };
  const CUSTOM_BASE = { l: 5, c: 6 };
  function customTheme(entry) {
    const parent = Object.hasOwn(THEMES, entry.base) ? THEMES[entry.base] : THEMES.inori;
    const colors = plainObject(entry.colors) ? entry.colors : {};
    const palette = { ...parent.palette };
    const given = new Set(), changed = new Set();
    for (const role of CHOSEN_ROLES) {
      const value = normalizeHex(colors[role]);
      if (!value) continue;
      given.add(role);
      if (value !== palette[role]) { palette[role] = value; changed.add(role); }
    }
    for (const [role, sources] of Object.entries(DERIVED_FROM)) {
      if (!given.has(role) && sources.some(source => changed.has(source))) delete palette[role];
    }
    if (Number.isFinite(colors.baseHue)) palette.base = lchToHex(CUSTOM_BASE.l, CUSTOM_BASE.c, colors.baseHue);
    if (Object.hasOwn(colors, 'subGlow')) {
      const glow = normalizeHex(colors.subGlow);
      palette.subGlow = glow ? { color: glow, alpha: parent.palette.subGlow ? parent.palette.subGlow.alpha : GLOW_ALPHA } : null;
    }
    // A glass colour chosen over a parent that suggests no tint starts at the
    // gentle amount of Warna ikut lagu, so it shows.
    const tintColor = normalizeHex(colors.tint);
    const tint = Object.hasOwn(colors, 'tint')
      ? { color: tintColor, suggest: parent.tint.suggest || (tintColor ? AUTO_STRENGTH.soft.tintAmount : 0) } : parent.tint;
    const name = typeof entry.name === 'string' && entry.name ? entry.name : entry.id;
    return { ...parent, id: entry.id, name: { id: name, en: name }, palette, tint, exemptFromFloors: false };
  }

  // The theme a look names. A custom theme that no longer exists is Inori.
  function themeFor(look) {
    const id = plainObject(look) ? look.theme : undefined;
    if (typeof id === 'string' && Object.hasOwn(THEMES, id)) return THEMES[id];
    const entry = plainObject(look) && Array.isArray(look.custom)
      ? look.custom.find(item => plainObject(item) && item.id === id) : null;
    return entry ? customTheme(entry) : THEMES.inori;
  }

  /* ----------------------------------------------------- palette derivation */

  // L* per role and voice. Rungs keep at least RUNG_GAP between
  // them, and the unsung rung stays 1.5:1 below the sung colour, so the order
  // sung > unsung >= next > waiting > past holds for any guarded colour.
  const LADDER = {
    ink: { unsung: 74, next: 72, wait: 66, past: 50 },
    reading: { unsung: 66, next: 64, wait: 60, past: 50 },
    translation: { next: 76, wait: 68, past: 50 },
  };
  const RUNG_GAP = 2;
  const PANEL_SWEEP_FLOOR = 1.5;
  const NEUTRAL = { ink2: 83, ink3: 68, chroma: 6 };
  const SUB_TONE = { reading: 90, readingChroma: 20, unsung: 66, readingUnsung: 64, unsungChroma: 36 };

  // Warna ikut lagu: L* per role and chroma caps per strength.
  const AUTO_TONE = { base: 5, accent: 80, tint: 70, edge: 32, unsung: 66, readingUnsung: 64, glow: 62 };
  const AUTO_STRENGTH = {
    soft: { base: 6, accent: 28, tint: 40, tintAmount: 12 },
    vivid: { base: 8, accent: 40, tint: 60, tintAmount: 22 },
  };
  const AUTO_SUBS_CHROMA = { edge: 50, unsung: 36, glow: 85 };
  const AUTO_ROLES = { strength: 'soft', accent: true, glass: true, subs: false };

  const STATUS = { ok: '#9fd3ad', note: '#e9c68a', warn: '#ef9c9c' };

  function validSeed(seed) {
    if (!plainObject(seed) || !Number.isFinite(seed.h) || !Number.isFinite(seed.c) || seed.c < 0) return null;
    return { h: (seed.h % 360 + 360) % 360, c: seed.c };
  }
  const autoStrength = roles => AUTO_STRENGTH[roles.strength === 'vivid' ? 'vivid' : 'soft'];
  const songTint = (seed, roles) => lchToHex(AUTO_TONE.tint, Math.min(seed.c, autoStrength(roles).tint), seed.h);

  // The lightness at which a colour sits `ratio` below `hex` in contrast.
  function lightnessBelow(hex, ratio) {
    const y = (luminance(hex) + 0.05) / ratio - 0.05;
    return y > 0 ? lightnessOf(y) : 0;
  }
  function ladder(hex, targets) {
    const { l, c, h } = hexToLch(hex);
    const steps = {};
    let previous = l;
    for (const [role, target] of Object.entries(targets)) {
      const swept = role === 'unsung';
      let lightness = Math.max(0, Math.min(target, previous - RUNG_GAP, swept ? lightnessBelow(hex, PANEL_SWEEP_FLOOR) : 100));
      let value = lchToHex(lightness, c, h);
      // 8-bit rounding can land a hair inside the sweep floor.
      while (swept && lightness > 0 && contrast(hex, value) < PANEL_SWEEP_FLOOR) {
        lightness = Math.max(0, lightness - 0.25);
        value = lchToHex(lightness, c, h);
      }
      steps[role] = value;
      previous = lightness;
    }
    return steps;
  }
  const bestInkOn = (fill, candidates) => candidates.reduce((best, ink) => contrast(fill, ink) > contrast(fill, best) ? ink : best);

  // The full palette from theme colours. `colours`
  // has the palette shape of a theme; base, ink, accent, subFill and subEdge
  // are required, every other role is derived when absent. With a seed and
  // the Auto roles ({ strength, accent, glass, subs }) the song's hue and
  // vividness replace the roles that follow it; lightness never does.
  function derive(colours, { seed = null, auto = null } = {}) {
    const given = role => normalizeHex(colours[role]);
    const required = role => {
      const value = given(role);
      if (!value) throw new TypeError(`derive: ${role} is required`);
      return value;
    };
    const ink = required('ink');
    const accent = required('accent');
    const ink2 = given('ink2') || tone(ink, NEUTRAL.ink2, NEUTRAL.chroma);
    const reading = given('reading') || accent;
    const subEdge = required('subEdge');
    const glow = colours.subGlow && normalizeHex(colours.subGlow.color);
    const palette = {
      base: required('base'), ink, ink2, ink3: given('ink3') || tone(ink, NEUTRAL.ink3, NEUTRAL.chroma),
      accent, reading, translation: given('translation') || ink2,
      subFill: required('subFill'),
      subReading: given('subReading') || tone(reading, SUB_TONE.reading, SUB_TONE.readingChroma),
      subFillUnsung: given('subFillUnsung') || tone(subEdge, SUB_TONE.unsung, SUB_TONE.unsungChroma),
      subReadingUnsung: given('subReadingUnsung') || tone(subEdge, SUB_TONE.readingUnsung, SUB_TONE.unsungChroma),
      subEdge, subGlow: glow ? { color: glow, alpha: clamp(number(colours.subGlow.alpha, GLOW_ALPHA), 0, 1) } : null,
      tint: normalizeHex(colours.tint),
    };

    const song = validSeed(seed);
    const roles = song && plainObject(auto) ? { ...AUTO_ROLES, ...auto } : null;
    if (roles) {
      const caps = autoStrength(roles);
      const songColour = (l, cap) => lchToHex(l, Math.min(song.c, cap), song.h);
      if (roles.accent) palette.accent = palette.reading = songColour(AUTO_TONE.accent, caps.accent);
      if (roles.glass) {
        palette.base = songColour(AUTO_TONE.base, caps.base);
        palette.tint = songTint(song, roles);
      }
      if (roles.subs) {
        palette.subEdge = songColour(AUTO_TONE.edge, AUTO_SUBS_CHROMA.edge);
        palette.subFillUnsung = songColour(AUTO_TONE.unsung, AUTO_SUBS_CHROMA.unsung);
        palette.subReadingUnsung = songColour(AUTO_TONE.readingUnsung, AUTO_SUBS_CHROMA.unsung);
        palette.subGlow = { color: songColour(AUTO_TONE.glow, AUTO_SUBS_CHROMA.glow), alpha: GLOW_ALPHA };
      }
    }

    const inkSteps = ladder(palette.ink, LADDER.ink);
    const readingSteps = ladder(palette.reading, LADDER.reading);
    const translationSteps = ladder(palette.translation, LADDER.translation);
    return Object.freeze({
      ...palette,
      accentInk: bestInkOn(palette.accent, [palette.base, palette.ink]),
      subTranslation: palette.subFill,
      inkUnsung: inkSteps.unsung, inkNext: inkSteps.next, inkWait: inkSteps.wait, inkPast: inkSteps.past,
      readingUnsung: readingSteps.unsung, readingNext: readingSteps.next, readingWait: readingSteps.wait,
      readingPast: readingSteps.past,
      translationNext: translationSteps.next, translationWait: translationSteps.wait, translationPast: translationSteps.past,
    });
  }

  /* ------------------------------------------------------------------ guard */

  // Floors for a chosen colour. An edge must also hold 3:1
  // against the unsung fills derived from it, which is stricter than
  // "unsung - 30" alone. Tint and glow are free: the tint cap
  // protects contrast whatever the colour.
  const lightnessAtLeast = floor => hex => hexToLch(hex).l >= floor;
  const GUARDS = {
    accent: { test: lightnessAtLeast(70), up: true },
    reading: { test: lightnessAtLeast(70), up: true },
    ink: { test: lightnessAtLeast(90), up: true },
    subFill: { test: lightnessAtLeast(90), up: true },
    translation: { test: lightnessAtLeast(75), up: true },
    subEdge: {
      test: hex => hexToLch(hex).l <= Math.min(40, SUB_TONE.unsung - 30)
        && [SUB_TONE.unsung, SUB_TONE.readingUnsung].every(l => contrast(hex, tone(hex, l, SUB_TONE.unsungChroma)) >= 3),
      up: false,
    },
    tint: { test: () => true },
    subGlow: { test: () => true },
  };
  // A colour typed for a role: ok, and the colour itself or the
  // nearest passing lightness with the same hue and chroma.
  function guardColor(role, hex) {
    const guard = GUARDS[role];
    if (!guard) throw new TypeError(`guardColor: unknown role ${role}`);
    const value = normalizeHex(hex);
    if (!value) return { ok: false, adjusted: null };
    if (guard.test(value)) return { ok: true, adjusted: value };
    const { l, c, h } = hexToLch(value);
    let pass = guard.up ? 100 : 0, fail = l;
    for (let step = 0; step < 24; step++) {
      const middle = (pass + fail) / 2;
      if (guard.test(lchToHex(middle, c, h))) pass = middle; else fail = middle;
    }
    return { ok: false, adjusted: lchToHex(pass, c, h) };
  }

  /* ------------------------------------------------------------- song seed */

  const SEED = { letterbox: 8, minL: 12, maxL: 92, minChroma: 12, buckets: 24, skinHue: [30, 70], skinChroma: [15, 40],
    skinWeight: 0.6, minShare: 0.04, greyChroma: 14 };
  const round1 = value => Math.round(value * 10) / 10;
  const median = values => {
    const sorted = values.slice().sort((a, b) => a - b), middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };

  // The colour of a cover drawn at 64x36 or 48x48: { h, c }, or
  // null for a grey cover, which then keeps the theme accent.
  function seedFromPixels(rgba, width, height) {
    const w = Math.floor(number(width, 0)), h = Math.floor(number(height, 0));
    if (!(w > 0 && h > 0) || !rgba || !(rgba.length >= w * h * 4)) return null;
    const count = w * h;
    const lightness = new Float32Array(count), chroma = new Float32Array(count), hue = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      const [l, a, b] = rgbToLab([rgba[index * 4] / 255, rgba[index * 4 + 1] / 255, rgba[index * 4 + 2] / 255]);
      const angle = Math.atan2(b, a) * 180 / Math.PI;
      lightness[index] = l; chroma[index] = Math.hypot(a, b); hue[index] = angle < 0 ? angle + 360 : angle;
    }

    // Letterbox and pillarbox bars: edge rows and columns with mean L* < 8.
    let top = 0, bottom = h - 1, left = 0, right = w - 1;
    const rowMean = y => { let sum = 0; for (let x = left; x <= right; x++) sum += lightness[y * w + x]; return sum / (right - left + 1); };
    const columnMean = x => { let sum = 0; for (let y = top; y <= bottom; y++) sum += lightness[y * w + x]; return sum / (bottom - top + 1); };
    for (let trimmed = true; trimmed && top <= bottom && left <= right;) {
      trimmed = false;
      if (rowMean(top) < SEED.letterbox) { top++; trimmed = true; }
      if (top <= bottom && rowMean(bottom) < SEED.letterbox) { bottom--; trimmed = true; }
      if (top > bottom) break;
      if (columnMean(left) < SEED.letterbox) { left++; trimmed = true; }
      if (left <= right && columnMean(right) < SEED.letterbox) { right--; trimmed = true; }
    }
    if (top > bottom || left > right) return null;

    // Hue histogram weighted by chroma; skin tones count less, so faces in
    // thumbnails do not always win.
    const weights = new Float64Array(SEED.buckets);
    const members = Array.from({ length: SEED.buckets }, () => []);
    let survivors = 0;
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const index = y * w + x, l = lightness[index], c = chroma[index], angle = hue[index];
        if (l < SEED.minL || l > SEED.maxL || c < SEED.minChroma) continue;
        const skin = angle >= SEED.skinHue[0] && angle <= SEED.skinHue[1] && c >= SEED.skinChroma[0] && c <= SEED.skinChroma[1];
        const weight = c * (skin ? SEED.skinWeight : 1);
        const bucket = Math.floor(angle / (360 / SEED.buckets)) % SEED.buckets;
        weights[bucket] += weight;
        members[bucket].push(index);
        survivors++;
      }
    }
    const area = (bottom - top + 1) * (right - left + 1);
    if (survivors < SEED.minShare * area) return null;
    let winner = 0;
    for (let bucket = 1; bucket < SEED.buckets; bucket++) if (weights[bucket] > weights[winner]) winner = bucket;
    const chosen = members[winner];
    const c = median(chosen.map(index => chroma[index]));
    if (c < SEED.greyChroma) return null;
    return { h: round1(circularMean(chosen.map(index => hue[index]), chosen.map(index => chroma[index]))) % 360, c: round1(c) };
  }

  // Hysteresis: a new seed replaces the old one only when the
  // hue moved at least 12° or the chroma at least 6.
  function seedChanged(previous, next) {
    const a = validSeed(previous), b = validSeed(next);
    if (!a || !b) return !a !== !b;
    return hueDelta(a.h, b.h) >= 12 || Math.abs(a.c - b.c) >= 6;
  }

  /* ----------------------------------------------------------------- glass */

  const BEVEL_STEPS = [16, 26, 36, 48];
  const WEBGL_FIXED = {
    distortion: 0, saturation: 0.12, opacity: 1, bevelMode: 0, edgeHighlight: 0, specular: 0, fresnel: 0,
    shadowOpacity: 0.12, shadowSpread: 12, shadowOffsetY: 4,
  };
  const MAX_CHROMATIC_ABERRATION = 0.1;

  // Strength and frost to the lens of each level. size is
  // { width, height } in CSS px; the bevel never exceeds a quarter of the
  // shorter side. webgl uses the GlassRenderer config names.
  function glassParams(strength, frost, dpr, radius, size) {
    const s = clamp(number(strength, 60), 0, 100), f = clamp(number(frost, 15), 0, 100);
    const ratio = number(dpr, 1) > 0 ? dpr : 1;
    const r = Math.max(0, number(radius, 28));
    const room = plainObject(size) && Number.isFinite(size.width) && Number.isFinite(size.height)
      ? 0.25 * Math.max(0, Math.min(size.width, size.height)) : Infinity;
    const step = BEVEL_STEPS[Math.min(BEVEL_STEPS.length - 1, Math.floor(s / 25))];
    const fitting = BEVEL_STEPS.filter(value => value <= step && value <= room);
    return {
      bevel: fitting.length ? fitting[fitting.length - 1] : Math.floor(room),
      svg: { scale: 0.6 * s, blur: 0.08 * f },
      frost: { blur: 8 + 0.24 * f, saturate: 1.15 },
      webgl: {
        refraction: (0.15 + 0.0095 * s) * ratio,
        cornerRadius: r,
        zRadius: Math.min(r, r * (0.4 + 0.006 * s)),
        chromAberration: Math.min(MAX_CHROMATIC_ABERRATION, (0.01 + 0.0006 * s) * ratio),
        blurAmount: 0.008 * f * ratio,
        brightness: -0.04 - 0.002 * f,
        ...WEBGL_FIXED,
      },
    };
  }

  // Displacement magnitude across the bevel b at distance d from the edge,
  // along the inward normal: 1 at the rim, 0 where the flat centre starts.
  function lensProfile(bevel) {
    const b = Math.max(0, number(bevel, 0));
    return distance => {
      if (!(b > 0) || !(distance < b)) return 0;
      const x = 1 - Math.max(0, distance) / b;
      return 1 - Math.sqrt(1 - x * x);
    };
  }

  // The tint strength t for a colour and the 0-100 amount: at most half, and
  // never so strong that a dark saturated tint clips.
  function tintStrength(hex, amount) {
    const rgb = parseHex(hex);
    const y = rgb ? luminanceOf(rgb) : 0;
    if (!(y > 0)) return 0;
    const peak = Math.max(...rgb.map(v => toLinear(v) / y));
    return Math.min(0.005 * clamp(number(amount, 0), 0, 100), 0.5, 1 / peak);
  }
  const IDENTITY_MATRIX = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];
  // feColorMatrix values (linear light, the filter default):
  // out = (1 - t)·in + t·tint·luma(in)/luma(tint). Luminance is unchanged,
  // so a tint never costs text contrast and adds no white.
  function tintMatrix(hex, amount) {
    const t = tintStrength(hex, amount);
    if (!t) return { t: 0, values: IDENTITY_MATRIX.slice() };
    const rgb = rgbOf(hex);
    const y = luminanceOf(rgb);
    const values = [];
    rgb.forEach((v, row) => {
      const k = toLinear(v) / y;
      LUMA.forEach((weight, column) => values.push((row === column ? 1 - t : 0) + t * k * weight));
      values.push(0, 0);
    });
    values.push(0, 0, 0, 1, 0);
    return { t, values };
  }

  /* ------------------------------------------------------------ legibility */

  const SCRIM_CAP = 0.85;
  const SURFACE_FLOORS = Object.freeze({ lyrics: 0, annotations: 0.45, menu: 0.55, solid: 0.9 });
  const SCRIM_DYNAMICS = Object.freeze({ riseMs: 300, fallMs: 1500, holdMs: 2000, deadBand: 0.04 });

  // What must stay readable on the scrim, and at what ratio.
  function scrimTargets(primary) {
    return [['ink', 4.5], ['reading', 4.5], ['translation', 4.5], ['ink2', 4.5],
      ['inkUnsung', primary === 'original' ? 4.5 : 3], ['readingUnsung', primary === 'romanization' ? 4.5 : 3],
      ['inkNext', 3], ['readingNext', 3], ['translationNext', 3], ['inkWait', 3], ['readingWait', 3], ['translationWait', 3]];
  }
  function alphaFor(text, base, grey, target) {
    const textY = luminanceOf(text);
    // Contrast counts only on the base's side of the text. A dim token over a
    // backdrop brighter than itself already "contrasts" at α 0, but the scrim
    // darkens the backdrop through the text's own luminance before the ratio
    // recovers; measuring from the base's side keeps the ratio rising with α.
    const light = luminanceOf(base) < textY;
    const ratioAt = alpha => {
      const y = luminanceOf(base.map(v => alpha * v + (1 - alpha) * grey));
      return (light ? y < textY : y > textY) ? ratioOf(textY, y) : 1;
    };
    if (ratioAt(0) >= target) return 0;
    if (ratioAt(1) < target) return 1;
    let low = 0, high = 1;
    for (let step = 0; step < 30; step++) {
      const middle = (low + high) / 2;
      if (ratioAt(middle) >= target) high = middle; else low = middle;
    }
    return high;
  }
  // The least scrim alpha that keeps every target over a grey backdrop of
  // luminance Lb, compositing --base in sRGB. role and target name the token
  // that binds (null when the backdrop needs none).
  function scrimNeeded(Lb, palette, primary = 'original') {
    const base = rgbOf(palette.base);
    const grey = fromLinear(clamp(number(Lb, 0), 0, 1));
    let needed = { alpha: 0, role: null, target: null };
    for (const [role, target] of scrimTargets(primary)) {
      const alpha = alphaFor(rgbOf(palette[role]), base, grey, target);
      if (alpha > needed.alpha) needed = { alpha, role, target };
    }
    return needed;
  }
  // α = min(top, max(userFloor, surfaceFloor, busy, αneeded)). cap is what
  // Kebeningan allows (clarityCap); the floors still win over it: Kaca lebih
  // gelap up to SCRIM_CAP, and a surface floor (a menu's, or Pekat's fixed 0.9)
  // whole.
  function scrimAlpha(Lb, { cap = SCRIM_CAP, userFloor = 0, surfaceFloor = 0, busy = 0, primary = 'original', palette } = {}) {
    const user = number(userFloor, 0), surface = number(surfaceFloor, 0);
    const top = Math.max(cap, Math.min(SCRIM_CAP, user), surface);
    return Math.min(top, Math.max(user, surface, number(busy, 0), scrimNeeded(Lb, palette, primary).alpha));
  }
  // The most scrim Kebeningan (0 darkest, 100 clear) lets over a bright or
  // busy backdrop: SCRIM_CAP at 0, none at 100.
  const clarityCap = clarity => SCRIM_CAP * (1 - clamp(number(clarity, 50), 0, 100) / 100);
  // One step of the scrim towards its target, at any cadence (dtMs since the
  // last step; heldMs how long the target has stayed below `previous`). It
  // rises at the rate of a full change in 300 ms; it falls at the rate of a
  // full change in 1500 ms, only after 2 s; moves under 0.04 are ignored.
  function scrimStep(previous, target, dtMs, heldMs) {
    const gap = target - previous;
    if (Math.abs(gap) < SCRIM_DYNAMICS.deadBand) return previous;
    if (gap < 0 && !(heldMs >= SCRIM_DYNAMICS.holdMs)) return previous;
    const move = Math.max(0, number(dtMs, 0)) / (gap > 0 ? SCRIM_DYNAMICS.riseMs : SCRIM_DYNAMICS.fallMs);
    const next = gap > 0 ? Math.min(target, previous + move) : Math.max(target, previous - move);
    // A ramp that stopped inside the dead band would never finish.
    return Math.abs(target - next) < SCRIM_DYNAMICS.deadBand ? target : next;
  }
  // The Kotak subtitle box: the "Kepekatan kotak" slider (55-90,
  // percent) or what the backdrop under the caption needs, whichever is more.
  function boxAlpha(slider, Lb, palette, primary = 'original') {
    return Math.max(clamp(number(slider, 64), 55, 90) / 100, scrimNeeded(Lb, palette, primary).alpha);
  }

  /* ----------------------------------------------------------------- fonts */

  const SYSTEM_LATIN = ['"Segoe UI Variable Text"', '"Segoe UI"'];
  const SYSTEM_CJK = { ja: ['"Yu Gothic UI"', '"Meiryo UI"'], ko: ['"Malgun Gothic"'], zh: ['"Microsoft YaHei UI"', '"Microsoft JhengHei UI"'] };
  const UI_FAMILIES = [...SYSTEM_LATIN, '"Yu Gothic UI"', '"Meiryo UI"', '"Microsoft JhengHei UI"', '"Microsoft YaHei UI"',
    '"Malgun Gothic"', 'system-ui', 'sans-serif'];
  const UI_STACK = UI_FAMILIES.join(', ');
  const MARKER_FAMILY = '"Inori Marker"';
  const SLOTS = ['latin', 'ja', 'ko', 'zh'];

  const cleanFamily = value => Array.from(value.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/ {2,}/g, ' ').trim())
    .slice(0, 64).join('').trim();
  // A font value: 'system', 'spidol', 'local:<family>' or 'file:<id>'.
  function fontValue(value, fallback) {
    if (value === 'system' || value === 'spidol') return value;
    if (typeof value !== 'string') return fallback;
    if (value.startsWith('local:')) { const family = cleanFamily(value.slice(6)); return family ? 'local:' + family : fallback; }
    return /^file:f[0-9a-z]{6,12}$/.test(value) ? value : fallback;
  }
  const fontKind = value => value.split(':')[0];
  // Families are quoted; a local name holds only letters, digits, spaces and
  // ". _ -", so it cannot leave its quotes.
  function familiesOf(value) {
    if (value === 'spidol') return [MARKER_FAMILY];
    if (value.startsWith('local:')) return [`"${cleanFamily(value.slice(6))}"`];
    if (value.startsWith('file:')) return [`"Inori Font ${value.slice(5)}"`];
    return SYSTEM_LATIN;
  }
  const stackOf = families => [...new Set([...families, ...UI_FAMILIES])].join(', ');

  // Script slots: each CJK stack starts with the Latin slot's
  // font, so Latin words inside a Korean line keep their lettering. size is
  // the factor of the slot's own font ('auto' slots draw with the Latin font,
  // so they take its factor); imported files apply it through FontFace
  // sizeAdjust, so their --size-* token stays 1.
  function resolveFonts(font, theme) {
    const settings = plainObject(font) ? font : {};
    const sizes = plainObject(settings.size) ? settings.size : {};
    const sizeOf = slot => clamp(number(sizes[slot], 100), 80, 120) / 100;
    // 'theme' and 'auto' are not font values, so they fall back as intended.
    const latin = fontValue(settings.lyric, theme.font);
    const slots = {};
    for (const slot of SLOTS) {
      const own = slot === 'latin' ? latin : fontValue(settings[slot], null);
      const value = own || latin;
      const families = slot === 'latin' ? familiesOf(latin)
        : [...familiesOf(latin), ...(value === latin ? [] : familiesOf(value)), ...SYSTEM_CJK[slot]];
      slots[slot] = { value, stack: stackOf(families), size: sizeOf(own ? slot : 'latin') };
    }
    const translation = settings.translationSystem === true ? 'system' : latin;
    slots.translation = { value: translation, stack: stackOf(familiesOf(translation)) };
    return slots;
  }

  /* --------------------------------------------------------------- resolve */

  const STROKES = { thin: [0.09, 0.07, 0.06], medium: [0.13, 0.10, 0.08], thick: [0.17, 0.13, 0.10] };
  const SUB_STYLES = ['box', 'outline', 'neon', 'neon-classic', 'glass'];
  const MATERIALS = ['clear', 'frost', 'solid'];
  const PRIMARIES = ['original', 'romanization', 'translation'];
  const BACKDROPS = ['auto', 'page', 'cover'];
  const SHADOW = '0 18px 40px -12px rgb(0 0 0 / 35%)';
  const SUB_RIM = 'rgb(0 0 0 / 75%)';
  const em = value => `${value}em`;
  const halo = base => `0 0 .5em ${cssRgb(base, 0.6)}, 0 1px 2px ${cssRgb(base, 0.7)}`;
  const glowOf = glow => glow ? cssRgb(glow.color, glow.alpha) : 'transparent';
  const faded = hex => `color-mix(in srgb, ${hex} ${Math.round(NEON_CLASSIC.unsung * 100)}%, transparent)`;

  function subtitleTokens(style, palette) {
    if (style === 'neon-classic') {
      return {
        '--sub-fill': NEON_CLASSIC.fill, '--sub-fill-unsung': faded(NEON_CLASSIC.fill),
        '--sub-reading': NEON_CLASSIC.reading, '--sub-reading-unsung': faded(NEON_CLASSIC.reading),
        '--sub-translation': NEON_CLASSIC.fill, '--sub-edge': NEON_CLASSIC.edge,
        '--sub-glow': glowOf(NEON_CLASSIC.glow), '--sub-rim': NEON_CLASSIC.rim,
      };
    }
    return {
      '--sub-fill': palette.subFill, '--sub-fill-unsung': palette.subFillUnsung,
      '--sub-reading': palette.subReading, '--sub-reading-unsung': palette.subReadingUnsung,
      '--sub-translation': palette.subTranslation, '--sub-edge': palette.subEdge,
      '--sub-glow': glowOf(palette.subGlow), '--sub-rim': SUB_RIM,
    };
  }

  // The glass tint: a custom colour, the song's, or the theme's;
  // the amount is the theme's (or Auto's) suggestion until the user moves it.
  function resolveTint(glass, theme, palette, seed, roles) {
    const custom = normalizeHex(glass.tintColor);
    const fromSong = !custom && !!seed && (glass.tintColor === 'song' || !!(roles && roles.glass));
    const songRoles = roles || AUTO_ROLES;
    const hex = custom || (fromSong ? songTint(seed, songRoles) : palette.tint);
    const amount = glass.tintTouched === true ? clamp(number(glass.tint, 0), 0, 100)
      : fromSong ? autoStrength(songRoles).tintAmount : theme.tint.suggest;
    return { hex: hex || null, rgb: hex ? rgbOf(hex) : null, amount, t: hex ? tintStrength(hex, amount) : 0 };
  }

  // Everything a document needs to draw a look. look is
  // settings.look; context = { seed, primary, reducedTransparency,
  // forcedColors, … }. Lyric surfaces are always dark, so pageScheme is not
  // read here (see resolvePage).
  function resolveLook(look, context = {}) {
    const settings = plainObject(look) ? look : {};
    const ctx = plainObject(context) ? context : {};
    const glass = plainObject(settings.glass) ? settings.glass : {};
    const subs = plainObject(settings.subs) ? settings.subs : {};
    const theme = themeFor(settings);
    const seed = validSeed(ctx.seed);
    const roles = settings.color === 'auto' ? { ...AUTO_ROLES, ...(plainObject(settings.auto) ? settings.auto : {}) } : null;
    const palette = derive({ ...theme.palette, tint: theme.tint.color }, { seed, auto: roles });
    const saver = settings.saver === true;
    const primary = PRIMARIES.includes(ctx.primary) ? ctx.primary : 'original';

    // Precedence: system settings, then the theme's material.
    const level = ctx.reducedTransparency || ctx.forcedColors ? 'solid'
      : theme.material || (MATERIALS.includes(glass.level) ? glass.level : 'clear');
    const tint = resolveTint(glass, theme, palette, seed, roles);

    let style = SUB_STYLES.includes(subs.style) ? subs.style : theme.subs;
    if (style === 'neon' && theme.classicNeon) style = 'neon-classic';
    if (style === 'glass' && saver) style = 'box';
    const widths = style === 'neon-classic' ? Array(3).fill(NEON_CLASSIC.stroke)
      : STROKES[Object.hasOwn(STROKES, subs.stroke) ? subs.stroke : theme.stroke];
    const stroke = { main: widths[0], reading: widths[1], translation: widths[2] };

    const fonts = resolveFonts(settings.font, theme);
    const surface = theme.surface;
    const tokens = {
      '--base': palette.base, '--ink': palette.ink, '--ink-2': palette.ink2, '--ink-3': palette.ink3,
      '--accent': palette.accent, '--accent-ink': palette.accentInk,
      '--reading': palette.reading, '--translation': palette.translation,
      '--ink-unsung': palette.inkUnsung, '--reading-unsung': palette.readingUnsung,
      '--ink-next': palette.inkNext, '--reading-next': palette.readingNext, '--translation-next': palette.translationNext,
      '--ink-wait': palette.inkWait, '--reading-wait': palette.readingWait, '--translation-wait': palette.translationWait,
      '--past': palette.inkPast, '--reading-past': palette.readingPast, '--translation-past': palette.translationPast,
      ...subtitleTokens(style, palette),
      '--sub-box': palette.base,
      '--sub-stroke-1': em(stroke.main), '--sub-stroke-2': em(stroke.reading), '--sub-stroke-3': em(stroke.translation),
      '--surface-fill': surface ? surface.fill : 'transparent',
      '--surface-border': surface ? surface.border : 'none',
      // A transparent shadow rather than 'none', so it can sit in a box-shadow list.
      '--surface-highlight': surface ? surface.highlight : '0 0 0 0 transparent',
      '--dock-fill': surface ? surface.dock : 'transparent',
      '--pip-fill': surface ? surface.pip : 'transparent',
      '--ok': STATUS.ok, '--note': STATUS.note, '--warn': STATUS.warn,
      '--halo': halo(palette.base), '--shadow': surface ? surface.shadow : SHADOW,
      // Buram mixes the tint into its scrim at the same t.
      '--tint': tint.hex || palette.base, '--tint-mix': `${Math.round(tint.t * 1000) / 10}%`,
      '--font-ui': UI_STACK,
      '--font-lyric-latin': fonts.latin.stack, '--font-lyric-ja': fonts.ja.stack,
      '--font-lyric-ko': fonts.ko.stack, '--font-lyric-zh': fonts.zh.stack,
      '--font-translation': fonts.translation.stack,
    };
    for (const slot of SLOTS) tokens[`--size-${slot}`] = String(fontKind(fonts[slot].value) === 'file' ? 1 : fonts[slot].size);

    return {
      theme, palette, tokens,
      glass: {
        level, strength: clamp(number(glass.strength, 60), 0, 100), clarity: clamp(number(glass.clarity, 50), 0, 100),
        frost: saver ? 0 : clamp(number(glass.frost, 15), 0, 100),
        tint, dimFloor: clamp(number(glass.dimFloor, 0), 0, 60) / 100,
        backdrop: BACKDROPS.includes(glass.backdrop) ? glass.backdrop : 'auto',
        webgl: glass.webgl === true && !saver && level === 'clear',
        saver,
      },
      classes: [`glass-${level}`, `subs-${style}`, `primary-${primary}`, `font-${fontKind(fonts.latin.value)}`,
        ...(saver ? ['saver'] : [])],
      subs: { style, stroke, boxFloor: clamp(number(subs.box, 64), 55, 90) / 100 },
      fonts,
    };
  }

  // Extension pages (options, welcome) may be light. scheme is
  // 'dark' or 'light'; the caller resolves 'system' with matchMedia. The
  // light variant takes one theme hue, midway between ink-2 and the accent,
  // and keeps the dark neutrals' tint (chroma at most 6).
  const LIGHT = { base: 98, ink: 12, ink2: 32, ink3: 48, accent: 45, status: 40, baseChroma: 3, accentChroma: 40 };
  function resolvePage(look, scheme) {
    const theme = themeFor(look);
    const dark = derive(theme.palette);
    let page = { base: dark.base, ink: dark.ink, ink2: dark.ink2, ink3: dark.ink3, accent: dark.accent, ...STATUS };
    if (scheme === 'light') {
      const ink2 = hexToLch(dark.ink2), ink3 = hexToLch(dark.ink3), accent = hexToLch(dark.accent);
      const hue = circularMean([ink2.h, accent.h]);
      const chroma = Math.min(NEUTRAL.chroma, Math.max(ink2.c, ink3.c));
      page = {
        base: lchToHex(LIGHT.base, Math.min(LIGHT.baseChroma, chroma), hue),
        ink: lchToHex(LIGHT.ink, chroma, hue), ink2: lchToHex(LIGHT.ink2, chroma, hue), ink3: lchToHex(LIGHT.ink3, chroma, hue),
        // A pale dark-theme accent would turn dull at L* 45, so its chroma doubles (at most 40).
        accent: lchToHex(LIGHT.accent, Math.min(LIGHT.accentChroma, 2 * accent.c), accent.h),
        ok: tone(STATUS.ok, LIGHT.status), note: tone(STATUS.note, LIGHT.status), warn: tone(STATUS.warn, LIGHT.status),
      };
    }
    return {
      scheme: scheme === 'light' ? 'light' : 'dark',
      tokens: {
        '--base': page.base, '--ink': page.ink, '--ink-2': page.ink2, '--ink-3': page.ink3,
        '--accent': page.accent, '--accent-ink': bestInkOn(page.accent, [page.base, page.ink]),
        '--ok': page.ok, '--note': page.note, '--warn': page.warn,
        '--shadow': theme.surface ? theme.surface.shadow : SHADOW, '--font-ui': UI_STACK,
      },
    };
  }

  /* --------------------------------------------------------- custom themes */

  // The colours of a custom theme ("Buat tema sendiri", and the Warna row of
  // the panel's Tampilan): the L* each is drawn at from a hue, the
  // vividness of its made swatches, and whether it may be none. The glass
  // base is a hue at the lightness and chroma of a custom base.
  const COLOUR_ROLES = Object.freeze({
    accent: Object.freeze({ tone: 80, chroma: 40 }),
    reading: Object.freeze({ tone: 80, chroma: 40 }),
    ink: Object.freeze({ tone: 96, chroma: 8 }),
    translation: Object.freeze({ tone: 83, chroma: 12 }),
    tint: Object.freeze({ tone: 70, chroma: 40, none: true }),
    subFill: Object.freeze({ tone: 96, chroma: 10 }),
    subEdge: Object.freeze({ tone: 30, chroma: 50 }),
    subGlow: Object.freeze({ tone: 62, chroma: 85, none: true }),
    baseHue: Object.freeze({ tone: 5, chroma: 6, hueOnly: true }),
  });
  // The colours settings.look.custom requires; the others fall back to the base theme.
  const CUSTOM_REQUIRED = Object.freeze(['accent', 'ink', 'reading', 'subFill', 'subEdge']);
  const MAX_CUSTOM_THEMES = 12;
  const COLOUR_SWATCHES = 12;
  // The id a draft is drawn under while all twelve places are taken.
  const DRAFT_ID = 'draft';
  const parentTheme = base => Object.hasOwn(THEMES, base) ? THEMES[base] : THEMES.inori;
  const pickColours = (palette, roles) => Object.fromEntries(roles.map(role => [role, palette[role]]));

  // A role's colour in a theme; null for "none".
  function themeColour(theme, role) {
    if (role === 'tint') return theme.tint.color;
    if (role === 'subGlow') return theme.palette.subGlow ? theme.palette.subGlow.color : null;
    return theme.palette[role] ?? null;
  }
  // The glass base is too dark to tell hues apart, so a hue shows as a main
  // colour would have it.
  const hueColour = hue => lchToHex(COLOUR_ROLES.accent.tone, COLOUR_ROLES.accent.chroma, hue);
  // Twelve choices per role: the built-in themes' own, then hues around the
  // circle at the role's lightness, each passing guardColor. { value, hex }:
  // value is what is stored (a code, or a hue for the glass base), hex what
  // the swatch shows.
  function colourSwatches(role) {
    const spec = COLOUR_ROLES[role];
    const hues = count => Array.from({ length: count }, (_, index) => index * 360 / count);
    if (spec.hueOnly) return hues(COLOUR_SWATCHES).map(hue => ({ value: hue, hex: hueColour(hue) }));
    const passing = hex => guardColor(role, hex).adjusted;
    const own = [...new Set(Object.values(THEMES).map(theme => themeColour(theme, role)).filter(Boolean).map(passing))];
    const made = hues(COLOUR_SWATCHES - own.length).map(hue => passing(lchToHex(spec.tone, spec.chroma, hue)));
    return [...new Set([...own, ...made])].slice(0, COLOUR_SWATCHES).map(hex => ({ value: hex, hex }));
  }

  // The first free custom theme id, null when all twelve are taken.
  function freeThemeId(custom) {
    for (let n = 1; n <= MAX_CUSTOM_THEMES; n++) if (!custom.some(entry => entry.id === 'c' + n)) return 'c' + n;
    return null;
  }
  // The first of nameOf(1), nameOf(2), … no custom theme is called.
  function unusedThemeName(custom, nameOf) {
    for (let n = 1; ; n++) {
      const name = nameOf(n);
      if (!custom.some(entry => entry.name === name)) return name;
    }
  }

  // A custom theme being made: the base theme, the chosen colours, and
  // whether the reading colour still follows the main one. id names the
  // custom theme to edit; else a new one starts from the theme in use,
  // under the name given, with id null when there is no place left.
  function themeDraft(look, id, name) {
    const custom = look.custom;
    const editing = id ? custom.find(entry => entry.id === id) ?? null : null;
    const source = editing ?? custom.find(entry => entry.id === look.theme) ?? null;
    const base = source ? source.base : Object.hasOwn(THEMES, look.theme) ? look.theme : 'inori';
    const colors = source ? { ...source.colors } : pickColours(parentTheme(base).palette, CUSTOM_REQUIRED);
    return { id: editing ? editing.id : freeThemeId(custom), name: editing ? editing.name : name, base, colors,
      linked: colors.reading === colors.accent, saved: !!editing };
  }
  function draftColour(draft, role, value) {
    const colors = { ...draft.colors, [role]: value };
    if (role === 'accent' && draft.linked) colors.reading = value;
    return { ...draft, colors, linked: role === 'reading' ? false : draft.linked };
  }
  const draftEntry = draft => ({ id: draft.id ?? DRAFT_ID, name: draft.name, base: draft.base, colors: { ...draft.colors } });
  // The settings patch that keeps the draft: in place, or added and chosen.
  function draftPatch(look, draft) {
    const entry = draftEntry(draft);
    const custom = draft.saved ? look.custom.map(item => item.id === entry.id ? entry : item) : [...look.custom, entry];
    return { look: draft.saved ? { custom } : { custom, theme: entry.id } };
  }

  return Object.freeze({
    THEMES, NEON_CLASSIC, SURFACE_FLOORS, SCRIM_CAP, SCRIM_DYNAMICS,
    parseHex, normalizeHex, rgbToHex, luminance, contrast, hexToLab, hexToLch, lchToHex, tone,
    themeFor, derive, resolveLook, resolvePage, guardColor, seedFromPixels, seedChanged,
    glassParams, lensProfile, tintMatrix, scrimNeeded, scrimAlpha, clarityCap, scrimStep, boxAlpha,
    COLOUR_ROLES, CUSTOM_REQUIRED, themeColour, hueColour, colourSwatches, freeThemeId, unusedThemeName,
    themeDraft, draftColour, draftEntry, draftPatch,
  });
});
