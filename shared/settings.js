/* InoriSettings: the one settings schema, its sanitizer, and the
   migration of 0.6.3 settings. Pure: no DOM or chrome calls.

   Storage keeps every key 0.6.3 reads (legacyView), so an older ZIP still
   finds its provider, display and offsets. In memory the legacy display
   and look keys mirror the new ones: display, subsLift, position and size
   follow perSite.youtube; font and subsStyle follow look. Only provider
   differs: 'ai' in memory, 'deepseek' in storage.

   Patch language (sanitize, merge, diff): look and its sub-objects, sites,
   perSite and its entries, ai and offsets merge key by key; every other
   value is replaced whole; null removes position, size, researchLayout or
   one offset. Tabs apply a broadcast patch with merge(current, patch). */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriSettings = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const COLOUR = /^#[0-9a-f]{6}$/;
  const FILE_FONT_ID = /^f[0-9a-z]{6,12}$/;
  const CUSTOM_THEME_ID = /^c(?:[1-9]|1[0-2])$/;
  const MAX_CUSTOM_THEMES = 12;
  const MAX_OFFSETS = 100;
  const REMOVE = Symbol('remove');

  const SITE_IDS = Object.freeze(['youtube', 'ytmusic', 'spotify', 'soundcloud']);
  const THEME_IDS = Object.freeze(['inori', 'inori-neon', 'pita', 'kristal', 'tinta', 'kontras', 'klasik']);
  const TARGET_LANGS = Object.freeze(['id', 'en', 'ja', 'ko', 'zh-Hans', 'es', 'pt-BR', 'fr', 'de', 'th', 'vi', 'ms']);
  const AI_PRESETS = Object.freeze(['openai', 'deepseek', 'gemini', 'openrouter', 'groq', 'mistral', 'xai',
    'ollama', 'lmstudio', 'claude', 'custom']);
  const LEGACY_KEYS = Object.freeze(['provider', 'romanization', 'translation', 'llm', 'panelOpen', 'hideCc', 'dock',
    'research', 'view', 'primary', 'floatScale', 'researchLayout', 'display', 'subsLift', 'position', 'size',
    'font', 'subsStyle', 'offsets']);
  const PER_SITE_KEYS = Object.freeze(['display', 'subsLift', 'position', 'size']);
  // Saved, but never broadcast: every tab keeps its own.
  const TAB_LOCAL = Object.freeze(['panelOpen', 'perSite.*.position', 'perSite.*.size', 'perSite.*.subsLift']);
  // Top-level keys that only mirror new keys; diff leaves them out.
  const DERIVED = new Set([...PER_SITE_KEYS, 'font', 'subsStyle']);
  const MERGED = new Set(['look', 'look.auto', 'look.glass', 'look.font', 'look.font.size', 'look.subs',
    'sites', 'perSite', 'perSite.*', 'ai', 'offsets']);
  // Timing offsets baked into the shared build (per video id), as in core.js.
  const SHARED_OFFSETS = Object.freeze({
    '-9DxpPiE458': -0.5, '-HTnszsqDQk': 0.5, '0Uhh62MUEic': -4.5, '9qU-JVtvXKw': -7.5,
    'GzCutojKxZE': -6.5, 'M80XXxMKFWw': -5.5, 'Mmw-PpWhKFg': -10.5, 'Ps_6IcvAEm8': -3,
    'T7SvN0dkQps': -18.5, 'fZ7JyZyBjjY': -6, 'h6EqqOiTiwk': -6.5, 'mldcDidGJCg': 0,
    'rUhhPZtYl7Y': -12.5, 'tuyZ9f6mHZk': -5,
  });

  // 0.6.3 values in new terms: a patch from the old controls means them
  // literally; a migrated default means "follow the theme".
  const LOOK_FONT = new Map([['default', 'system'], ['marker', 'spidol']]);
  const LOOK_SUBS_STYLE = new Map([['box', 'box'], ['outline', 'outline'], ['neon', 'neon-classic']]);
  const MIGRATED_SUBS_STYLE = new Map([['box', 'theme'], ['outline', 'outline'], ['neon', 'neon-classic']]);
  const LEGACY_SUBS_STYLE = new Map([['outline', 'outline'], ['neon', 'neon'], ['neon-classic', 'neon']]);

  const deepFreeze = value => {
    if (value && typeof value === 'object') Object.values(value).forEach(deepFreeze);
    return Object.freeze(value);
  };

  const DEFAULTS = deepFreeze({
    provider: 'ai', romanization: true, translation: true, llm: true, panelOpen: true, hideCc: true, dock: false,
    research: false, view: 'scroll', primary: 'original', floatScale: 1,
    display: 'panel', subsLift: 0, font: 'default', subsStyle: 'box', offsets: SHARED_OFFSETS,
    uiLang: 'auto', targetLang: 'id', pageScheme: 'system',
    sites: { youtube: true, ytmusic: true, spotify: false, soundcloud: true },
    perSite: Object.fromEntries(SITE_IDS.map(id => [id, { display: 'panel', subsLift: 0 }])),
    ai: { kind: 'openai', preset: 'deepseek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' },
    look: {
      v: 1, theme: 'inori', color: 'theme',
      auto: { strength: 'soft', accent: true, glass: true, subs: false },
      glass: { level: 'clear', strength: 60, clarity: 50, frost: 15, tint: 0, tintTouched: false, tintColor: 'theme',
        dimFloor: 0, backdrop: 'auto', webgl: false },
      saver: false,
      font: { lyric: 'theme', ja: 'auto', ko: 'auto', zh: 'auto',
        size: { latin: 100, ja: 100, ko: 100, zh: 100 }, translationSystem: false },
      subs: { style: 'theme', stroke: 'theme', box: 64 },
      custom: [],
    },
  });

  const bounded = (value, low, high) => Math.min(high, Math.max(low, value));
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const clone = value => value && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
  const oneOf = (...values) => value => values.includes(value) ? value : undefined;
  const flag = value => typeof value === 'boolean' ? value : undefined;
  const whole = (low, high) => value => Number.isFinite(value) ? Math.round(bounded(value, low, high)) : undefined;
  const ranged = (low, high) => value => Number.isFinite(value) ? bounded(value, low, high) : undefined;
  const colour = value => typeof value === 'string' && COLOUR.test(value.toLowerCase()) ? value.toLowerCase() : undefined;
  const cleanText = (value, limit) => typeof value === 'string'
    ? Array.from(value.replace(/[\u0000-\u001F\u007F\s]+/g, ' ').trim()).slice(0, limit).join('').trim() : '';

  // 0.6.3 called the AI provider 'deepseek'.
  const provider = value => value === 'deepseek' ? 'ai' : ['deepl', 'google', 'ai', 'off'].includes(value) ? value : undefined;
  const position = value => value === null ? REMOVE
    : plainObject(value) && Number.isFinite(value.x) && Number.isFinite(value.y)
      ? { x: bounded(value.x, -10000, 10000), y: bounded(value.y, -10000, 10000) } : undefined;
  const size = value => value === null ? REMOVE
    : plainObject(value) && Number.isFinite(value.width) && Number.isFinite(value.height)
      ? { width: bounded(value.width, 240, 1200), height: bounded(value.height, 180, 1200) } : undefined;

  // Where the annotations panel stands, how big it is, and whether it is
  // folded. Replaced as a whole; null returns it to the right column.
  function researchLayout(value) {
    if (value === null) return REMOVE;
    if (!plainObject(value)) return undefined;
    const layout = {};
    if (Number.isFinite(value.width)) layout.width = Math.round(bounded(value.width, 240, 1200));
    if (Number.isFinite(value.dockHeight)) layout.dockHeight = Math.round(bounded(value.dockHeight, 180, 1600));
    if (value.collapsed === true) layout.collapsed = true;
    const place = value.place;
    if (plainObject(place) && Number.isFinite(place.right) && Number.isFinite(place.top) && Number.isFinite(place.height)) {
      layout.place = { right: Math.round(bounded(place.right, 0, 10000)), top: Math.round(bounded(place.top, 0, 10000)),
        height: Math.round(bounded(place.height, 120, 3000)) };
    }
    return layout;
  }

  // An installed font is stored by name. Only letters, digits, spaces and
  // ". _ -" survive, so the name cannot break out of a quoted font-family.
  function fontChoice(value) {
    if (['theme', 'system', 'spidol'].includes(value)) return value;
    if (typeof value !== 'string') return undefined;
    if (value.startsWith('local:')) {
      const family = Array.from(value.slice(6).replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/ {2,}/g, ' ').trim())
        .slice(0, 64).join('').trim();
      return family ? 'local:' + family : undefined;
    }
    return value.startsWith('file:') && FILE_FONT_ID.test(value.slice(5)) ? value : undefined;
  }
  const slotChoice = value => value === 'auto' ? value : fontChoice(value);
  const themeId = value => THEME_IDS.includes(value) || (typeof value === 'string' && CUSTOM_THEME_ID.test(value))
    ? value : undefined;

  // An AI endpoint: https anywhere, plain http only on this computer; no
  // credentials, no fragment. Trailing slashes go, so paths can be appended.
  function cleanBaseUrl(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim().replace(/\/+$/, '');
    if (!text || text.length > 200 || /[\s\u0000-\u001F\u007F#]/.test(text)) return '';
    let url;
    try { url = new URL(text); } catch { return ''; }
    if (url.username || url.password) return '';
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
    return url.protocol === 'https:' || local ? text : '';
  }

  // Custom themes: invalid entries are dropped, ids are unique, at most 12.
  // Tint and glow may be null ("none", as in the built-in palettes); left
  // out, they come from the base theme, like translation and baseHue.
  function customTheme(value) {
    if (!plainObject(value) || typeof value.id !== 'string' || !CUSTOM_THEME_ID.test(value.id)
      || !plainObject(value.colors)) return null;
    const name = cleanText(value.name, 24);
    if (!name) return null;
    const colors = {};
    for (const role of ['accent', 'ink', 'reading', 'subFill', 'subEdge']) {
      colors[role] = colour(value.colors[role]);
      if (!colors[role]) return null;
    }
    for (const role of ['tint', 'subGlow']) {
      if (value.colors[role] === null) colors[role] = null;
      else if (colour(value.colors[role])) colors[role] = colour(value.colors[role]);
    }
    if (colour(value.colors.translation)) colors.translation = colour(value.colors.translation);
    if (Number.isFinite(value.colors.baseHue)) colors.baseHue = (Math.round(value.colors.baseHue) % 360 + 360) % 360;
    return { id: value.id, name, base: THEME_IDS.includes(value.base) ? value.base : 'inori', colors };
  }
  function customThemes(value) {
    if (!Array.isArray(value)) return undefined;
    const themes = [];
    for (const item of value) {
      const theme = customTheme(item);
      if (theme && !themes.some(other => other.id === theme.id)) themes.push(theme);
      if (themes.length === MAX_CUSTOM_THEMES) break;
    }
    return themes;
  }

  const SITE_SHAPE = { display: oneOf('panel', 'subs'), subsLift: whole(-600, 600), position, size };
  const FONT_SIZE = whole(80, 120);
  const SHAPE = {
    provider, romanization: flag, translation: flag, llm: flag, panelOpen: flag, hideCc: flag, dock: flag, research: flag,
    view: oneOf('scroll', 'single'), primary: oneOf('original', 'romanization', 'translation'),
    floatScale: ranged(0.5, 2.5), researchLayout, ...SITE_SHAPE,
    font: oneOf('default', 'marker'), subsStyle: oneOf('box', 'outline', 'neon'),
    uiLang: oneOf('auto', 'id', 'en'), targetLang: oneOf(...TARGET_LANGS), pageScheme: oneOf('dark', 'light', 'system'),
    sites: Object.fromEntries(SITE_IDS.map(id => [id, flag])),
    perSite: Object.fromEntries(SITE_IDS.map(id => [id, SITE_SHAPE])),
    ai: {
      kind: oneOf('openai', 'claude'), preset: oneOf(...AI_PRESETS),
      baseUrl: value => cleanBaseUrl(value) || undefined,
      model: value => typeof value === 'string' ? cleanText(value, 128) : undefined,
    },
    look: {
      theme: themeId, color: oneOf('theme', 'auto'),
      auto: { strength: oneOf('soft', 'vivid'), accent: flag, glass: flag, subs: flag },
      glass: {
        level: oneOf('clear', 'frost', 'solid'), strength: whole(0, 100), clarity: whole(0, 100), frost: whole(0, 100), tint: whole(0, 100),
        tintTouched: flag, tintColor: value => value === 'theme' || value === 'song' ? value : colour(value),
        dimFloor: whole(0, 60), backdrop: oneOf('auto', 'page', 'cover'), webgl: flag,
      },
      saver: flag,
      font: {
        lyric: fontChoice, ja: slotChoice, ko: slotChoice, zh: slotChoice,
        size: { latin: FONT_SIZE, ja: FONT_SIZE, ko: FONT_SIZE, zh: FONT_SIZE }, translationSystem: flag,
      },
      subs: {
        style: oneOf('theme', 'box', 'outline', 'neon', 'neon-classic', 'glass'),
        stroke: oneOf('theme', 'thin', 'medium', 'thick'), box: whole(55, 90),
      },
      custom: customThemes,
    },
  };

  // Copies every valid value of `patch` that `shape` knows onto `target`.
  function apply(target, patch, shape) {
    for (const [key, rule] of Object.entries(shape)) {
      if (!Object.hasOwn(patch, key)) continue;
      if (typeof rule !== 'function') {
        if (plainObject(patch[key])) apply(target[key], patch[key], rule);
        continue;
      }
      const value = rule(patch[key]);
      if (value === REMOVE) delete target[key];
      else if (value !== undefined) target[key] = value;
    }
    return target;
  }

  // Exactly core.js: shared offsets under the saved ones; a patched entry
  // moves to the end (null removes it); the newest 100 valid entries stay.
  function offsets(saved, patch) {
    const output = { ...SHARED_OFFSETS, ...(plainObject(saved) ? saved : {}) };
    if (plainObject(patch)) {
      for (const [id, offset] of Object.entries(patch).slice(-MAX_OFFSETS)) {
        if (!VIDEO_ID.test(id)) continue;
        if (offset === null) { delete output[id]; continue; }
        if (!Number.isFinite(offset)) continue;
        delete output[id];
        output[id] = bounded(offset, -30, 30);
      }
    }
    return Object.fromEntries(Object.entries(output).filter(([id, value]) =>
      VIDEO_ID.test(id) && Number.isFinite(value)).slice(-MAX_OFFSETS));
  }

  // The saved settings with a patch applied, every value checked. Legacy keys behave exactly as Core.sanitizeSettings, except that
  // 'deepseek' is read as 'ai'. Unknown keys are dropped.
  function sanitize(input, current = DEFAULTS) {
    const saved = plainObject(current) ? current : DEFAULTS;
    const patch = plainObject(input) ? input : {};
    const output = apply(apply(clone(DEFAULTS), saved, SHAPE), patch, SHAPE);
    output.offsets = offsets(saved.offsets, patch.offsets);
    const look = output.look;
    if (!THEME_IDS.includes(look.theme) && !look.custom.some(theme => theme.id === look.theme)) look.theme = 'inori';
    return output;
  }

  function mirror(settings) {
    const youtube = settings.perSite.youtube;
    for (const key of PER_SITE_KEYS) {
      if (Object.hasOwn(youtube, key)) settings[key] = clone(youtube[key]);
      else delete settings[key];
    }
    settings.font = settings.look.font.lyric === 'spidol' ? 'marker' : 'default';
    settings.subsStyle = LEGACY_SUBS_STYLE.get(settings.look.subs.style) || 'box';
    return settings;
  }

  // A patch in 0.6.3 terms also sets the new keys, unless it sets them itself.
  // Display keys go to the site named by `patch.site`, else to both YouTubes.
  function routeLegacy(patch) {
    const look = plainObject(patch.look) ? { ...patch.look } : {};
    const perSite = plainObject(patch.perSite) ? { ...patch.perSite } : {};
    const font = plainObject(look.font) ? look.font : {};
    if (LOOK_FONT.has(patch.font) && !Object.hasOwn(font, 'lyric')) look.font = { ...font, lyric: LOOK_FONT.get(patch.font) };
    const subs = plainObject(look.subs) ? look.subs : {};
    if (LOOK_SUBS_STYLE.has(patch.subsStyle) && !Object.hasOwn(subs, 'style')) {
      look.subs = { ...subs, style: LOOK_SUBS_STYLE.get(patch.subsStyle) };
    }
    const sites = SITE_IDS.includes(patch.site) ? [patch.site] : ['youtube', 'ytmusic'];
    for (const key of PER_SITE_KEYS) {
      if (!Object.hasOwn(patch, key)) continue;
      for (const id of sites) {
        const site = plainObject(perSite[id]) ? perSite[id] : {};
        if (!Object.hasOwn(site, key)) perSite[id] = { ...site, [key]: patch[key] };
      }
    }
    return { ...patch, look, perSite };
  }

  function fillMissing(target, defaults) {
    const output = { ...target };
    for (const [key, value] of Object.entries(defaults)) {
      if (!Object.hasOwn(output, key)) output[key] = value;
      else if (plainObject(output[key]) && plainObject(value)) output[key] = fillMissing(output[key], value);
    }
    return output;
  }

  // A new install's settings: the interface follows the browser, and so
  // does the translation language (Indonesian browsers get Indonesian).
  function fresh(navigatorLanguage) {
    const settings = clone(DEFAULTS);
    settings.targetLang = /^id(?:[-_]|$)/i.test(String(navigatorLanguage ?? '')) ? 'id' : 'en';
    return settings;
  }

  // The settings a stored object stands for. Without `look` it is a 0.6.3
  // install: the migration table applies to every new key it lacks.
  // Stored data is read as a patch over the defaults, as 0.6.3 reads it, so
  // offsets keep their stored order under the 100-entry cap.
  function normalize(stored, navigatorLanguage) {
    if (!plainObject(stored)) return fresh(navigatorLanguage);
    if (plainObject(stored.look)) return mirror(sanitize(stored));
    const legacy = sanitize(stored);
    const display = {};
    for (const key of PER_SITE_KEYS) if (Object.hasOwn(legacy, key)) display[key] = legacy[key];
    return mirror(sanitize(fillMissing(stored, {
      uiLang: 'id', targetLang: 'id', pageScheme: 'dark',
      perSite: { youtube: display, ytmusic: display },
      look: {
        theme: 'inori',
        font: { lyric: legacy.font === 'marker' ? 'spidol' : 'theme' },
        subs: { style: MIGRATED_SUBS_STYLE.get(legacy.subsStyle) },
      },
    })));
  }

  function storable(settings) {
    const view = clone(settings);
    if (view.provider === 'ai') view.provider = 'deepseek';
    return view;
  }

  // { settings, changed }: changed is true when the stored object differs
  // from what saving these settings would write (always for 0.6.3 data).
  // `navigatorLanguage` only matters when nothing is stored yet.
  function migrate(stored, navigatorLanguage) {
    const settings = normalize(stored, navigatorLanguage);
    return { settings, changed: !same(storable(settings), stored) };
  }

  // The object to store: the settings with every legacy key written back.
  function legacyView(settings) {
    return storable(normalize(settings));
  }

  // The saved settings with a patch applied; legacy keys in the patch also
  // update look and perSite.
  function merge(current, patch) {
    const base = normalize(current);
    return plainObject(patch) ? mirror(sanitize(routeLegacy(patch), base)) : base;
  }

  // Settings as one site sees them: its own display, lift, place and size.
  function forSite(settings, siteId) {
    const view = { ...settings };
    const site = SITE_IDS.includes(siteId) && plainObject(settings?.perSite) ? settings.perSite[siteId] : null;
    if (!plainObject(site)) return view;
    for (const key of PER_SITE_KEYS) {
      if (Object.hasOwn(site, key)) view[key] = site[key];
      else delete view[key];
    }
    return view;
  }

  function same(a, b) {
    if (a === b) return true;
    if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((item, index) => same(item, b[index]));
    if (!plainObject(a) || !plainObject(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && same(a[key], b[key]));
  }

  function changes(prev, next, path) {
    const patch = {};
    for (const key of new Set([...Object.keys(prev), ...Object.keys(next)])) {
      if (!path && DERIVED.has(key)) continue;
      if (!Object.hasOwn(next, key)) { patch[key] = null; continue; }
      if (Object.hasOwn(prev, key) && same(prev[key], next[key])) continue;
      const at = path ? path + '.' + key : key;
      patch[key] = plainObject(prev[key]) && plainObject(next[key]) && MERGED.has(at.replace(/^perSite\.[^.]+$/, 'perSite.*'))
        ? changes(prev[key], next[key], at) : clone(next[key]);
    }
    return patch;
  }

  function omit(target, path) {
    const [head, ...rest] = path;
    for (const key of head === '*' ? Object.keys(target) : [head]) {
      if (!Object.hasOwn(target, key)) continue;
      if (!rest.length) delete target[key];
      else if (plainObject(target[key])) {
        omit(target[key], rest);
        if (!Object.keys(target[key]).length) delete target[key];
      }
    }
  }

  // What changed between two in-memory settings objects (from merge or
  // migrate), compared deeply. `changed` lists every top-level key that
  // changed, tab-local ones included; `patch` turns prev into next through
  // merge; `broadcastPatch` is the patch without the tab-local keys, so a
  // broadcast sends it with Object.keys(broadcastPatch), and none at all
  // when it is empty.
  function diff(prev, next) {
    const patch = changes(plainObject(prev) ? prev : {}, plainObject(next) ? next : {}, '');
    const broadcastPatch = clone(patch);
    for (const path of TAB_LOCAL) omit(broadcastPatch, path.split('.'));
    return { changed: Object.keys(patch), patch, broadcastPatch };
  }

  return { DEFAULTS, LEGACY_KEYS, TAB_LOCAL, SITE_IDS, THEME_IDS, TARGET_LANGS, AI_PRESETS,
    fresh, sanitize, merge, migrate, legacyView, diff, forSite, cleanBaseUrl };
});
