/* Settings: "Buat tema sendiri", the custom theme editor. It fills
   the options mount 'theme-editor': section-look.js opens it with the event
   'inori-theme-edit' on the slot, detail { id } (a custom theme, or null for
   a new theme from the current one), and the editor closes itself with a
   bubbling 'inori-theme-done'.

   A new theme is a draft until "Simpan sebagai tema"; a saved theme changes
   in place, each colour saved when it is chosen. Every colour passes
   InoriLook.guardColor: a swatch or the strip cannot give a failing colour,
   and a typed code that fails is kept as typed, with a warning and the
   adjusted colour one click away. InoriColourEditor holds these
   rules apart from the page, for the tests. */
(function (root) {
  'use strict';
  const Look = root.InoriLook;
  const I18n = root.InoriI18n;
  const { t } = I18n;
  const e = (key, vars) => t('editor.' + key, vars);

  I18n.define('editor', {
    id: {
      titleNew: 'Buat tema sendiri',
      titleEdit: 'Ubah tema {name}',
      role: {
        accent: 'Warna utama', ink: 'Warna lirik', reading: 'Warna cara baca', tint: 'Warna kaca', subs: 'Subtitle',
        subFill: 'Isi', subEdge: 'Garis', subGlow: 'Cahaya', translation: 'Terjemahan', baseHue: 'Dasar kaca',
      },
      hint: {
        accent: 'Dipakai untuk baris yang sedang dinyanyikan dan untuk pilihan.',
        tint: 'Banyaknya warna kaca diatur di bagian Kaca.',
        baseHue: 'Rona gelap di balik panel dan kotak subtitle.',
      },
      linked: 'Sama dengan warna utama',
      more: 'Warna lainnya',
      none: 'Tanpa warna',
      swatches: 'Pilihan warna',
      swatch: 'Warna {code}',
      hueSwatch: 'Rona {degrees}°',
      other: 'Warna lain',
      hue: 'Rona',
      vivid: 'Kekuatan warna',
      code: 'Kode warna',
      codeInvalid: 'Kode warna ini belum benar. Tulis # lalu enam angka atau huruf A sampai F.',
      hard: 'Warna ini sulit dibaca di atas video. Pakai versi yang disesuaikan?',
      useAdjusted: 'Pakai {code}',
      resetRole: 'Kembalikan {role}',
      resetAll: 'Kembalikan semua ke {name}',
      done: 'Selesai',
      defaultName: 'Tema saya {n}',
      saveAs: 'Simpan sebagai tema',
      full: 'Sudah ada 12 tema. Hapus satu dulu untuk membuat yang baru.',
      sample: 'Bernyanyi bersama',
    },
    en: {
      titleNew: 'Make your own theme',
      titleEdit: 'Edit the theme {name}',
      role: {
        accent: 'Main colour', ink: 'Lyric colour', reading: 'Reading colour', tint: 'Glass colour', subs: 'Subtitles',
        subFill: 'Fill', subEdge: 'Edge', subGlow: 'Glow', translation: 'Translation', baseHue: 'Glass base',
      },
      hint: {
        accent: 'Used for the line being sung and for selections.',
        tint: 'How much of it shows is set in the Glass part.',
        baseHue: 'The dark hue behind the panel and the subtitle box.',
      },
      linked: 'Same as the main colour',
      more: 'More colours',
      none: 'No colour',
      swatches: 'Colour choices',
      swatch: 'Colour {code}',
      hueSwatch: 'Hue {degrees}°',
      other: 'Another colour',
      hue: 'Hue',
      vivid: 'Colour strength',
      code: 'Colour code',
      codeInvalid: 'That is not a colour code. Type # and then six digits or letters A to F.',
      hard: 'This colour is hard to read over video. Use the adjusted version?',
      useAdjusted: 'Use {code}',
      resetRole: 'Reset {role}',
      resetAll: 'Reset all to {name}',
      done: 'Done',
      defaultName: 'My theme {n}',
      saveAs: 'Save as theme',
      full: 'There are already 12 themes. Delete one to make a new one.',
      sample: 'Let’s sing together',
    },
  });

  const MAX_THEMES = 12;
  const NAME_LIMIT = 24;
  const SWATCHES = 12;
  // Far beyond any screen's colours: lchToHex brings it to the gamut's edge.
  const GAMUT_PROBE = 150;
  // The L* each role is drawn at from the strip and the made swatches, and
  // the vividness of those swatches. The glass base is a
  // hue at the lightness and chroma look.js gives a custom base.
  const ROLES = Object.freeze({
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
  const REQUIRED = Object.freeze(['accent', 'ink', 'reading', 'subFill', 'subEdge']);
  // The glass base is too dark to tell hues apart, so its swatches and strip
  // show each hue as a main colour would have it.
  const HUE_DISPLAY = ROLES.accent;
  const HINTS = Object.freeze({ accent: 'hint.accent', tint: 'hint.tint', baseHue: 'hint.baseHue' });
  const CODE = /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
  // The id a draft is drawn under while all twelve places are taken.
  const DRAFT_ID = 'draft';

  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const parentOf = base => Object.hasOwn(Look.THEMES, base) ? Look.THEMES[base] : Look.THEMES.inori;
  const pick = (palette, roles) => Object.fromEntries(roles.map(role => [role, palette[role]]));
  const themeName = theme => theme.name[I18n.lang()] ?? theme.name.id;

  // A role's colour in a theme; null for "none".
  function themeColour(theme, role) {
    if (role === 'tint') return theme.tint.color;
    if (role === 'subGlow') return theme.palette.subGlow ? theme.palette.subGlow.color : null;
    return theme.palette[role] ?? null;
  }

  /* ----------------------------------------------------------- the rules */

  // A colour from a swatch or the strip: a failing one becomes the nearest passing one.
  const passing = (role, hex) => Look.guardColor(role, hex).adjusted;
  const hues = count => Array.from({ length: count }, (_, index) => index * 360 / count);
  const maxChroma = (tone, hue) => Look.hexToLch(Look.lchToHex(tone, GAMUT_PROBE, hue)).c;

  const hueColour = hue => Look.lchToHex(HUE_DISPLAY.tone, HUE_DISPLAY.chroma, hue);
  // Twelve choices per role: the built-in themes' own, then hues around the
  // circle at the role's lightness. { value, hex }: value is what is stored
  // (a code, or a hue for the glass base), hex what the swatch shows.
  function swatches(role) {
    const spec = ROLES[role];
    if (spec.hueOnly) return hues(SWATCHES).map(hue => ({ value: hue, hex: hueColour(hue) }));
    const own = [...new Set(Object.values(Look.THEMES).map(theme => themeColour(theme, role)).filter(Boolean)
      .map(hex => passing(role, hex)))];
    const made = hues(SWATCHES - own.length).map(hue => passing(role, Look.lchToHex(spec.tone, spec.chroma, hue)));
    return [...new Set([...own, ...made])].slice(0, SWATCHES).map(hex => ({ value: hex, hex }));
  }

  // The strip: a hue, and a vividness from grey (0) to the most
  // the screen shows at the role's lightness (100).
  function fromStrip(role, hue, vivid) {
    const spec = ROLES[role];
    if (spec.hueOnly) return Math.round(hue);
    return passing(role, Look.lchToHex(spec.tone, maxChroma(spec.tone, hue) * clamp(vivid, 0, 100) / 100, hue));
  }
  // Where a colour sits on the strip.
  function stripOf(role, hex) {
    const { c, h } = Look.hexToLch(hex);
    const most = maxChroma(ROLES[role].tone, h);
    return { hue: Math.round(h) % 360, vivid: most > 0 ? Math.round(clamp(c / most * 100, 0, 100)) : 0 };
  }

  // A typed code: kept as typed. One that fails the guard comes
  // with the adjusted colour to offer.
  function typed(role, text) {
    const value = String(text ?? '').trim();
    if (!CODE.test(value)) return { valid: false };
    const hex = Look.normalizeHex(value);
    const { ok, adjusted } = Look.guardColor(role, hex);
    return { valid: true, hex, ok, adjusted: ok ? null : adjusted };
  }

  function freeId(custom) {
    for (let n = 1; n <= MAX_THEMES; n++) if (!custom.some(entry => entry.id === 'c' + n)) return 'c' + n;
    return null;
  }
  function defaultName(custom) {
    for (let n = 1; ; n++) {
      const name = e('defaultName', { n });
      if (!custom.some(entry => entry.name === name)) return name;
    }
  }
  const cleanName = text => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_LIMIT);

  // What the editor holds: the base theme, the chosen colours, and whether
  // the reading colour still follows the main one. id null: a new theme
  // with no place left.
  function draftFrom(look, id) {
    const custom = look.custom;
    const editing = id ? custom.find(entry => entry.id === id) ?? null : null;
    const source = editing ?? custom.find(entry => entry.id === look.theme) ?? null;
    const base = source ? source.base : Object.hasOwn(Look.THEMES, look.theme) ? look.theme : 'inori';
    const colors = source ? { ...source.colors } : pick(parentOf(base).palette, REQUIRED);
    return { id: editing ? editing.id : freeId(custom), name: editing ? editing.name : defaultName(custom), base, colors,
      linked: colors.reading === colors.accent, saved: !!editing };
  }

  function setColour(draft, role, value) {
    const colors = { ...draft.colors, [role]: value };
    if (role === 'accent' && draft.linked) colors.reading = value;
    return { ...draft, colors, linked: role === 'reading' ? false : draft.linked };
  }
  // Back to the base theme's colour; the reading colour follows the main one again.
  function resetColour(draft, role) {
    const colors = { ...draft.colors };
    if (REQUIRED.includes(role)) colors[role] = parentOf(draft.base).palette[role];
    else delete colors[role];
    const linked = role === 'reading' || draft.linked;
    if (linked) colors.reading = colors.accent;
    return { ...draft, colors, linked };
  }
  function resetAll(draft) {
    const colors = pick(parentOf(draft.base).palette, REQUIRED);
    return { ...draft, colors, linked: colors.reading === colors.accent };
  }
  function changed(draft, role) {
    if (role === 'reading') return !draft.linked;
    if (!Object.hasOwn(draft.colors, role)) return false;
    return role === 'baseHue' || draft.colors[role] !== themeColour(parentOf(draft.base), role);
  }

  const entryOf = draft => ({ id: draft.id ?? DRAFT_ID, name: draft.name, base: draft.base, colors: { ...draft.colors } });
  // The theme as the draft makes it, and each role's colour in it (null: none).
  function shown(draft) {
    const entry = entryOf(draft);
    const theme = Look.themeFor({ theme: entry.id, custom: [entry] });
    const palette = Look.derive({ ...theme.palette, tint: theme.tint.color });
    const colours = Object.fromEntries(Object.keys(ROLES).map(role => [role, role === 'subGlow'
      ? palette.subGlow?.color ?? null : role === 'baseHue' ? palette.base : palette[role] ?? null]));
    return { theme, colours };
  }

  // The settings patch that keeps the draft: in place, or added and chosen.
  function savePatch(look, draft) {
    const entry = entryOf(draft);
    const custom = draft.saved ? look.custom.map(item => item.id === entry.id ? entry : item) : [...look.custom, entry];
    return { look: draft.saved ? { custom } : { custom, theme: entry.id } };
  }

  /* ------------------------------------------------------------ the page */

  let lastId = 0;
  const nextId = () => `editor-${++lastId}`;
  const codeText = hex => hex ? hex.toUpperCase() : e('none');
  const codeValue = hex => hex ? hex.toUpperCase() : '';
  const CONTROLS = Object.freeze([['accent'], ['ink'], ['reading'], ['tint'], ['subFill', 'subEdge', 'subGlow']]);
  const MORE = Object.freeze([['translation'], ['baseHue']]);
  const controlKey = roles => roles.length > 1 ? 'subs' : roles[0];

  function render(slot, ctx) {
    const { el } = ctx.ui;
    let draft = null;
    let picking = null;
    const feedback = ctx.ui.feedback();
    const titleId = nextId();
    const title = el('h4', { className: 'editor-title', id: titleId });
    const closeButton = el('button', { type: 'button', className: 'btn btn-quiet', text: t('common.close'), onclick: close });
    const rows = [];

    // part: one of the subtitle's three colours, named on the button.
    function colourButton(role, part) {
      const dot = el('span', { className: 'editor-dot', 'aria-hidden': 'true' });
      const code = el('span', { className: 'editor-code' });
      const button = el('button', { type: 'button', className: 'editor-colour', 'data-role': role, 'aria-haspopup': 'dialog',
        'aria-expanded': 'false', onclick: () => togglePicker(role, button) },
      dot, part ? el('span', { className: 'editor-part', text: e('role.' + role) }) : null, code);
      const label = part ? `${e('role.subs')}, ${e('role.' + role)}` : e('role.' + role);
      return { role, button, dot, code, label };
    }
    function controlRow(roles) {
      const key = controlKey(roles);
      const labelId = nextId();
      const hint = el('p', { className: 'row-hint' });
      const buttons = roles.map(role => colourButton(role, roles.length > 1));
      const reset = el('button', { type: 'button', className: 'btn btn-quiet', text: t('common.reset'),
        'aria-label': e('resetRole', { role: e('role.' + key) }),
        onclick: () => choose(roles.reduce(resetColour, draft), true) });
      const node = el('div', { className: 'editor-row', 'data-control': key },
        el('div', { className: 'editor-label' }, el('span', { className: 'row-label', id: labelId, text: e('role.' + key) }), hint),
        el('div', { className: 'editor-colours', role: 'group', 'aria-labelledby': labelId }, buttons.map(item => item.button)),
        reset);
      const row = { key, roles, node, hint, buttons, reset };
      rows.push(row);
      return node;
    }

    /* The picker: swatches, the strip, the code field. One at a time, under
       the control it belongs to. */
    const swatchGroup = el('div', { className: 'picker-swatches', role: 'group', 'aria-label': e('swatches') });
    const noneButton = el('button', { type: 'button', className: 'btn btn-quiet picker-none', 'aria-pressed': 'false', text: e('none'),
      onclick: () => choose(setColour(draft, picking.role, null), true) });
    // A range over a band of the colours it runs through; its thumb is the colour chosen.
    function strip(label, max) {
      const id = nextId();
      const band = el('span', { className: 'picker-band', 'aria-hidden': 'true' });
      const input = el('input', { type: 'range', className: 'slider', id, min: 0, max, step: 1 });
      const node = el('div', { className: 'picker-slider' }, el('label', { for: id, text: label }),
        el('span', { className: 'picker-range' }, band, input));
      return { node, band, input };
    }
    const hueStrip = strip(e('hue'), 359);
    const vividStrip = strip(e('vivid'), 100);
    const hueInput = hueStrip.input, vividInput = vividStrip.input;
    const codeId = nextId();
    const codeInput = el('input', { type: 'text', className: 'field', id: codeId, maxlength: 7, spellcheck: 'false', autocomplete: 'off' });
    const codeProblem = el('p', { className: 'error picker-problem', role: 'alert', hidden: true, text: e('codeInvalid') });
    const fixDot = el('span', { className: 'editor-dot', 'aria-hidden': 'true' });
    const fixText = el('span');
    const fixButton = el('button', { type: 'button', className: 'btn picker-fix',
      onclick: () => choose(setColour(draft, picking.role, fixButton.dataset.value), true) }, fixDot, fixText);
    const warning = el('div', { className: 'picker-warning', role: 'status', hidden: true }, el('span', { text: e('hard') }), fixButton);
    const codeRow = el('div', { className: 'picker-code' }, el('label', { for: codeId, text: e('code') }), codeInput, codeProblem, warning);
    const picker = el('div', { className: 'popover colour-picker', role: 'dialog' },
      swatchGroup, noneButton,
      el('div', { className: 'picker-strip' },
        el('span', { className: 'row-label', text: e('other') }),
        hueStrip.node, vividStrip.node),
      codeRow,
      el('div', { className: 'actions' },
        el('button', { type: 'button', className: 'btn', text: e('done'), onclick: () => closePicker(true) })));
    picker.addEventListener('keydown', event => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closePicker(true);
    });

    function stripValue() {
      return fromStrip(picking.role, Number(hueInput.value), Number(vividInput.value));
    }
    hueInput.addEventListener('input', () => choose(setColour(draft, picking.role, stripValue()), false));
    vividInput.addEventListener('input', () => choose(setColour(draft, picking.role, stripValue()), false));
    for (const input of [hueInput, vividInput]) input.addEventListener('change', () => commit());
    codeInput.addEventListener('input', () => {
      codeProblem.hidden = true;
      const result = typed(picking.role, codeInput.value);
      if (result.valid) choose(setColour(draft, picking.role, result.hex), false);
    });
    codeInput.addEventListener('change', () => {
      const result = typed(picking.role, codeInput.value);
      codeProblem.hidden = result.valid || !codeInput.value.trim();
      if (result.valid) commit();
    });

    function togglePicker(role, opener) {
      if (picking?.role === role) { closePicker(true); return; }
      closePicker(false);
      picking = { role, opener };
      opener.setAttribute('aria-expanded', 'true');
      const spec = ROLES[role];
      picker.setAttribute('aria-label', e('role.' + role));
      const current = shown(draft).colours[role];
      swatchGroup.replaceChildren(...swatches(role).map(({ value, hex }) => {
        const name = spec.hueOnly ? e('hueSwatch', { degrees: value }) : e('swatch', { code: hex.toUpperCase() });
        const swatch = el('button', { type: 'button', className: 'swatch', 'data-value': value, 'aria-pressed': 'false',
          'aria-label': name, title: name, onclick: () => choose(setColour(draft, role, value), true) });
        swatch.style.setProperty('--swatch', hex);
        return swatch;
      }));
      noneButton.hidden = !spec.none;
      vividStrip.node.hidden = !!spec.hueOnly;
      codeRow.hidden = !!spec.hueOnly;
      codeProblem.hidden = true;
      codeInput.value = codeValue(current);
      if (spec.hueOnly) hueInput.value = String(Math.round(draft.colors.baseHue ?? stripOf(role, current).hue));
      else if (current) {
        const place = stripOf(role, current);
        hueInput.value = String(place.hue);
        vividInput.value = String(place.vivid);
      }
      opener.closest('.editor-row').after(picker);
      picker.hidden = false;
      paintPicker();
      (swatchGroup.querySelector('[aria-pressed="true"]') ?? swatchGroup.firstElementChild).focus();
    }
    function closePicker(refocus) {
      if (!picking) return;
      const { opener } = picking;
      picking = null;
      opener.setAttribute('aria-expanded', 'false');
      picker.hidden = true;
      if (refocus) opener.focus();
    }

    // The strip's colours and the state of the open picker.
    function paintPicker() {
      if (!picking) return;
      const { role } = picking;
      const spec = ROLES[role];
      const current = shown(draft).colours[role];
      const stored = spec.hueOnly ? draft.colors.baseHue : current;
      for (const swatch of swatchGroup.children) {
        swatch.setAttribute('aria-pressed', String(spec.hueOnly ? Number(swatch.dataset.value) === stored : swatch.dataset.value === stored));
      }
      noneButton.setAttribute('aria-pressed', String(!current));
      const vivid = Number(vividInput.value), hue = Number(hueInput.value);
      // The hue strip at full strength, so it never runs grey.
      const stops = hues(SWATCHES).concat(360).map(step => spec.hueOnly ? hueColour(step) : fromStrip(role, step, 100));
      hueStrip.band.style.backgroundImage = `linear-gradient(to right, ${stops.join(', ')})`;
      hueInput.style.setProperty('--swatch', spec.hueOnly ? hueColour(hue) : fromStrip(role, hue, vivid));
      if (!spec.hueOnly) {
        vividStrip.band.style.backgroundImage = `linear-gradient(to right, ${fromStrip(role, hue, 0)}, ${fromStrip(role, hue, 100)})`;
        vividInput.style.setProperty('--swatch', fromStrip(role, hue, vivid));
      }
      if (document.activeElement !== codeInput) codeInput.value = codeValue(current);
      const check = current && !spec.hueOnly ? Look.guardColor(role, current) : { ok: true };
      warning.hidden = check.ok;
      if (!check.ok) {
        fixButton.dataset.value = check.adjusted;
        fixDot.style.setProperty('--swatch', check.adjusted);
        fixText.textContent = e('useAdjusted', { code: check.adjusted.toUpperCase() });
      }
    }

    /* The samples: lyric lines and a neon subtitle, in the draft's colours. */
    const sung = text => el('span', { className: 'editor-sung', text });
    const unsung = text => el('span', { className: 'editor-unsung', text });
    const subsSample = el('span', { className: 'style-sample' },
      el('span', { className: 'style-line' },
        el('span', { className: 'style-sung', text: t('options.look.subs.sung') }), ' ',
        el('span', { className: 'style-unsung', text: t('options.look.subs.unsung') })));
    const sample = el('div', { className: 'editor-sample', 'aria-hidden': 'true' },
      el('div', { className: 'editor-lyrics' },
        el('p', { className: 'editor-line editor-past', lang: 'ja', text: '君の声が聞こえる' }),
        el('div', { className: 'editor-active' },
          el('p', { className: 'editor-line editor-original', lang: 'ja' }, sung('一緒に'), unsung('歌おう')),
          el('p', { className: 'editor-line editor-reading' }, sung('issho ni '), unsung('utaou')),
          el('p', { className: 'editor-line editor-translation', text: e('sample') })),
        el('p', { className: 'editor-line editor-next', lang: 'ja', text: '月がきれいだね' })),
      subsSample);
    function paintSample() {
      const look = ctx.settings.look;
      const entry = entryOf(draft);
      const custom = [...look.custom.filter(item => item.id !== entry.id), entry];
      const resolved = Look.resolveLook({ ...look, theme: entry.id, custom, color: 'theme', glass: { ...look.glass, tintColor: 'theme' },
        subs: { ...look.subs, style: 'neon' } }, { primary: 'original' });
      for (const [name, value] of Object.entries(resolved.tokens)) sample.style.setProperty(name, value);
      subsSample.className = `style-sample subs-${resolved.subs.style}`;
    }

    /* Name and keeping. */
    const nameId = nextId();
    const nameInput = el('input', { type: 'text', className: 'field', id: nameId, maxlength: NAME_LIMIT, autocomplete: 'off' });
    const nameProblem = el('p', { className: 'error', role: 'alert', hidden: true });
    const nameRow = el('div', { className: 'editor-name' },
      el('label', { className: 'row-label', for: nameId, text: t('options.look.theme.nameLabel') }), nameInput, nameProblem);
    const fullNote = el('p', { className: 'row-hint', hidden: true, text: e('full') });
    const saveButton = el('button', { type: 'button', className: 'btn btn-primary', text: e('saveAs'), onclick: saveNew });
    const resetAllButton = el('button', { type: 'button', className: 'btn btn-quiet', onclick: () => choose(resetAll(draft), true) });

    async function saveNew() {
      const name = cleanName(nameInput.value);
      if (!name) {
        nameProblem.textContent = t('options.look.theme.nameEmpty');
        nameProblem.hidden = false;
        nameInput.focus();
        return;
      }
      nameProblem.hidden = true;
      const next = { ...draft, name };
      const result = await ctx.save(savePatch(ctx.settings.look, next), feedback);
      if (!result.ok) return;
      draft = { ...next, saved: true };
      paint();
    }
    // A saved theme keeps each change at once; a new one waits for its name.
    function commit() {
      if (draft.saved) ctx.save(savePatch(ctx.settings.look, draft), feedback);
    }
    // A colour chosen; keep: save it now (a slider saves when let go).
    function choose(next, keep) {
      draft = next;
      paint();
      if (keep) commit();
    }

    function paint() {
      const { colours } = shown(draft);
      title.textContent = draft.saved ? e('titleEdit', { name: draft.name }) : e('titleNew');
      for (const row of rows) {
        for (const { role, button, dot, code, label } of row.buttons) {
          const hex = colours[role];
          dot.classList.toggle('none', !hex);
          if (hex) dot.style.setProperty('--swatch', hex);
          code.textContent = codeText(hex);
          button.setAttribute('aria-label', `${label}: ${codeText(hex)}`);
        }
        row.reset.hidden = !row.roles.some(role => changed(draft, role));
        row.hint.textContent = row.key === 'reading' && draft.linked ? e('linked') : Object.hasOwn(HINTS, row.key) ? e(HINTS[row.key]) : '';
        row.hint.hidden = !row.hint.textContent;
      }
      resetAllButton.textContent = e('resetAll', { name: themeName(parentOf(draft.base)) });
      resetAllButton.disabled = !Object.keys(ROLES).some(role => changed(draft, role));
      nameRow.hidden = draft.saved;
      const full = !draft.saved && !draft.id;
      fullNote.hidden = !full;
      saveButton.hidden = draft.saved;
      saveButton.disabled = full;
      paintSample();
      paintPicker();
    }

    const more = el('details', { className: 'fold editor-more' },
      el('summary', { text: e('more') }), MORE.map(controlRow));
    const editor = el('section', { className: 'colour-editor', 'aria-labelledby': titleId },
      el('div', { className: 'editor-head' }, title, closeButton),
      el('div', { className: 'editor-body' },
        el('div', { className: 'editor-controls' }, CONTROLS.map(controlRow), more),
        sample),
      nameRow, fullNote,
      el('div', { className: 'actions editor-foot' }, saveButton, resetAllButton, feedback));
    picker.hidden = true;

    function open(id) {
      closePicker(false);
      draft = draftFrom(ctx.settings.look, id);
      nameInput.value = draft.name;
      nameProblem.hidden = true;
      feedback.textContent = '';
      paint();
      rows[0].buttons[0].button.focus({ preventScroll: true });
    }
    function close() {
      closePicker(false);
      editor.dispatchEvent(new CustomEvent('inori-theme-done', { bubbles: true }));
    }

    slot.append(editor);
    slot.addEventListener('inori-theme-edit', event => open(event.detail?.id ?? null));
    // A theme deleted elsewhere closes its editor; a new name shows in the title.
    ctx.onSettings(settings => {
      if (!draft?.saved || slot.hidden) return;
      const entry = settings.look.custom.find(item => item.id === draft.id);
      if (!entry) { close(); return; }
      if (entry.name !== draft.name) { draft = { ...draft, name: entry.name }; paint(); }
    });
  }

  root.InoriColourEditor = Object.freeze({
    ROLES, swatches, fromStrip, stripOf, typed, draftFrom, setColour, resetColour, resetAll, changed, shown, savePatch,
    freeId, defaultName, cleanName,
  });
  root.InoriOptions?.mount('theme-editor', render);
})(globalThis);
