/* Settings: Huruf, the lyric font picker, filling the mount 'fonts'
   of Tampilan.

   Four slot rows, Latin, Jepang, Korea and Cina. Each chooses Sistem,
   Spidol, a font installed on this computer (typed by name) or an
   imported file, and shows a sample in the lyric font of its slot, the
   scripts the chosen font draws itself, and "Sesuaikan ukuran font ini".
   A Japanese, Korean or Chinese slot can also stay with the Latin font.

   Imported files are checked here before they are kept: the
   browser must load them, the display name comes from the font's own name
   table, and a coverage test finds the scripts it draws. They are kept in
   the song library (store 'fonts'); tabs get them through the worker
   (worker/fonts.js). InoriFontPicker holds the file reading, for the tests. */
(function (root) {
  'use strict';
  const { t } = root.InoriI18n;
  const k = (key, vars) => t('options.fonts.' + key, vars);

  root.InoriI18n.define('options', {
    id: {
      fonts: {
        slot: { latin: 'Latin', ja: 'Jepang', ko: 'Korea', zh: 'Cina' },
        choice: {
          theme: 'Ikut tema: {font}', auto: 'Sama seperti Latin', system: 'Sistem', spidol: 'Spidol',
          local: 'Font di komputer ini…', file: 'Font yang diimpor', missing: 'Font yang sudah dihapus',
        },
        group: { files: 'Font yang diimpor', local: 'Font di komputer ini' },
        covers: 'Huruf yang ada di font ini',
        fallback: '{slot}: huruf sistem.',
        spidolKorea: 'Korea: huruf sistem. Impor font Hangul untuk slot ini.',
        size: 'Sesuaikan ukuran font ini',
        local: {
          label: 'Nama font',
          placeholder: 'Misalnya Comic Sans MS',
          use: 'Pakai',
          found: 'Font \'{name}\' ditemukan.',
          missing: 'Font ini tidak ada di komputer ini.',
          hint: 'Hanya tampil di komputer yang punya font ini.',
        },
        files: {
          title: 'Font yang diimpor',
          count: '{count} dari {max}',
          empty: 'Belum ada font yang diimpor.',
          drop: 'Tarik berkas font ke sini',
          choose: 'Pilih berkas',
          formats: 'TTF, OTF, WOFF, WOFF2 atau TTC, paling besar 20 MB.',
          full: 'Sudah ada 6 font. Hapus satu dulu untuk mengimpor yang lain.',
          reading: 'Membaca {file}…',
          imported: 'Font {name} diimpor.',
          problem: '{file}: {message}',
          invalid: 'Berkas ini bukan font yang bisa dipakai browser (rusak atau formatnya tidak didukung).',
          tooBig: 'Font ini lebih dari 20 MB. Pilih berkas yang lebih kecil atau versi WOFF2-nya.',
          ttc: 'Hanya gaya pertama dari berkas .ttc yang dipakai.',
          deleteNamed: 'Hapus font {name}',
          deleteAsk: 'Hapus font “{name}”?',
          deleteInUse: 'Hapus font “{name}”? Slot yang memakainya kembali ke huruf bawaan.',
          deleted: 'Font {name} dihapus.',
          unavailable: 'Daftar font belum bisa dibuka. Muat ulang halaman ini, lalu coba lagi.',
        },
      },
    },
    en: {
      fonts: {
        slot: { latin: 'Latin', ja: 'Japanese', ko: 'Korean', zh: 'Chinese' },
        choice: {
          theme: 'Theme: {font}', auto: 'Same as Latin', system: 'System', spidol: 'Marker',
          local: 'A font on this computer…', file: 'Imported font', missing: 'Deleted font',
        },
        group: { files: 'Imported fonts', local: 'Fonts on this computer' },
        covers: 'Scripts this font has',
        fallback: '{slot}: system font.',
        spidolKorea: 'Korean: system font. Import a Hangul font for this slot.',
        size: 'Adjust this font’s size',
        local: {
          label: 'Font name',
          placeholder: 'For example Comic Sans MS',
          use: 'Use',
          found: 'Found the font \'{name}\'.',
          missing: 'This font isn’t on this computer.',
          hint: 'It only shows on computers that have this font.',
        },
        files: {
          title: 'Imported fonts',
          count: '{count} of {max}',
          empty: 'No imported fonts yet.',
          drop: 'Drop a font file here',
          choose: 'Choose a file',
          formats: 'TTF, OTF, WOFF, WOFF2 or TTC, up to 20 MB.',
          full: 'You have 6 fonts already. Delete one to import another.',
          reading: 'Reading {file}…',
          imported: 'Imported {name}.',
          problem: '{file}: {message}',
          invalid: 'The browser can’t use this file as a font (it’s damaged or the format isn’t supported).',
          tooBig: 'This font is over 20 MB. Choose a smaller file or its WOFF2 version.',
          ttc: 'Only the first style in a .ttc file is used.',
          deleteNamed: 'Delete the font {name}',
          deleteAsk: 'Delete the font “{name}”?',
          deleteInUse: 'Delete the font “{name}”? Slots that use it go back to the default font.',
          deleted: 'Deleted {name}.',
          unavailable: 'The font list could not be opened. Reload this page, then try again.',
        },
      },
    },
  });

  const SLOTS = Object.freeze(['latin', 'ja', 'ko', 'zh']);
  // The setting each slot is kept in.
  const KEY = Object.freeze({ latin: 'lyric', ja: 'ja', ko: 'ko', zh: 'zh' });
  const LANG = Object.freeze({ latin: null, ja: 'ja', ko: 'ko', zh: 'zh' });
  // The preview's sample lines, one per script.
  const SAMPLES = Object.freeze({ latin: 'Stay with me until the morning', ja: '一緒に歌おう', ko: '너와 나 사이의 거리', zh: '月亮代表我的心' });
  // Coverage samples.
  const PROBES = Object.freeze({ latin: 'Aa', ja: 'あア', ko: '가한', zh: '汉字' });
  const SAMPLE_PX = 20;
  // Yusei Magic draws Latin and Japanese only.
  const SPIDOL = Object.freeze({ latin: true, ja: true, ko: false, zh: false });
  const KINDS = Object.freeze({ ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2', ttc: 'font/collection' });
  const ACCEPT = Object.keys(KINDS).map(kind => '.' + kind).join(',');
  const SIZE = Object.freeze({ min: 80, max: 120 });
  const PICK_LOCAL = 'pick-local';
  const SAVE_AFTER_MS = 250;
  const CHECK_AFTER_MS = 250;

  /* ------------------------------------------------------------ font files */

  const tagAt = (view, offset) => String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + offset, 4));
  const SFNT = new Set(['\0\u0001\0\0', 'OTTO', 'true']);

  // The table records of a TrueType or OpenType font, or of the first font
  // in a collection (.ttc): tag → { offset, length }, offsets from the start
  // of the file. null when the bytes are no such font.
  function sfntTables(view) {
    const start = tagAt(view, 0) === 'ttcf' ? view.getUint32(12) : 0;
    if (!SFNT.has(tagAt(view, start))) return null;
    const tables = new Map();
    const count = view.getUint16(start + 4);
    for (let index = 0; index < count; index++) {
      const record = start + 12 + index * 16;
      tables.set(tagAt(view, record), { offset: view.getUint32(record + 8), length: view.getUint32(record + 12) });
    }
    return tables;
  }

  // The name table of a WOFF file, inflated when it was stored compressed.
  async function woffNameTable(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (tagAt(view, 0) !== 'wOFF') return null;
    const count = view.getUint16(12);
    for (let index = 0; index < count; index++) {
      const entry = 44 + index * 20;
      if (tagAt(view, entry) !== 'name') continue;
      const offset = view.getUint32(entry + 4), stored = view.getUint32(entry + 8), length = view.getUint32(entry + 12);
      const data = bytes.subarray(offset, offset + stored);
      if (stored >= length) return data;
      const inflated = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'));
      return new Uint8Array(await new Response(inflated).arrayBuffer());
    }
    return null;
  }

  const NAME_IDS = Object.freeze({ family: 1, full: 4, typographic: 16 });
  // Which record of a name to read: Windows English first, then any Windows
  // language, then Unicode, then Mac Roman (English first). -1: unreadable.
  function rank(platform, encoding, language) {
    if (platform === 3 && [0, 1, 10].includes(encoding)) return language === 0x409 ? 0 : 1;
    if (platform === 0) return 2;
    if (platform === 1 && encoding === 0) return language === 0 ? 3 : 4;
    return -1;
  }
  const cleanName = text => Array.from(text.replace(/[\u0000-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim())
    .slice(0, 64).join('').trim();

  // { name, family } from a name table: the full name (a style of the
  // family, such as "Segoe UI Semibold") and the family it belongs to.
  function readNameTable(table) {
    const view = new DataView(table.buffer, table.byteOffset, table.byteLength);
    const count = view.getUint16(2), storage = view.getUint16(4);
    const best = new Map();
    const decoders = {};
    for (let index = 0; index < count; index++) {
      const record = 6 + index * 12;
      const [platform, encoding, language, nameId, length, offset] = [0, 2, 4, 6, 8, 10].map(at => view.getUint16(record + at));
      const order = rank(platform, encoding, language);
      if (order < 0 || !Object.values(NAME_IDS).includes(nameId) || (best.get(nameId)?.order ?? Infinity) <= order) continue;
      if (storage + offset + length > table.byteLength) continue;
      const encodingName = platform === 1 ? 'macintosh' : 'utf-16be';
      decoders[encodingName] ??= new TextDecoder(encodingName);
      const text = cleanName(decoders[encodingName].decode(table.subarray(storage + offset, storage + offset + length)));
      if (text) best.set(nameId, { order, text });
    }
    const pick = id => best.get(id)?.text || '';
    const family = pick(NAME_IDS.typographic) || pick(NAME_IDS.family);
    const name = pick(NAME_IDS.full) || family;
    return name ? { name, family: family || name } : null;
  }

  // The display name and family of a font file, from the name
  // table of a .ttf, .otf or .ttc, or of a .woff once inflated. A .woff2 is
  // compressed with Brotli, which DecompressionStream cannot read, so it
  // keeps its file name, as does any file whose names cannot be read: null.
  async function fontNames(buffer, kind) {
    try {
      const bytes = new Uint8Array(buffer);
      let table = null;
      if (kind === 'woff') table = await woffNameTable(bytes);
      else if (kind !== 'woff2') {
        const entry = sfntTables(new DataView(buffer))?.get('name');
        if (entry) table = bytes.subarray(entry.offset, entry.offset + entry.length);
      }
      return table?.length ? readNameTable(table) : null;
    } catch { return null; }
  }

  // 'ttf', 'otf', 'woff', 'woff2' or 'ttc' from a file name, else null.
  function fileKind(fileName) {
    const match = /\.([a-z0-9]+)$/i.exec(String(fileName));
    const kind = match ? match[1].toLowerCase() : '';
    return Object.hasOwn(KINDS, kind) ? kind : null;
  }

  // Why a file cannot be imported, before it is read: 'full', 'invalid'
  // (not a font file) or 'tooBig'; null when it may be.
  function refusal(file, count) {
    if (count >= root.InoriLibrary.FONT_MAX_COUNT) return 'full';
    if (!fileKind(file.name)) return 'invalid';
    if (file.size > root.InoriLibrary.FONT_MAX_BYTES) return 'tooBig';
    return null;
  }

  // A new id for the library.
  function newId(taken) {
    for (;;) {
      const id = 'f' + Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => (byte % 36).toString(36)).join('');
      if (!taken.includes(id)) return id;
    }
  }

  /* --------------------------------------------------------- width tests */

  const GENERICS = Object.freeze(['monospace', 'serif', 'sans-serif']);
  const INSTALLED_SAMPLE = 'AaBbMmWwQq 0123 あア 가한 汉字';
  const PROBE_PX = 48;
  let canvas = null;
  let probes = 0;

  function widthOf(fontList, text) {
    canvas ??= document.createElement('canvas').getContext('2d');
    canvas.font = `${PROBE_PX}px ${fontList}`;
    return canvas.measureText(text).width;
  }

  // An installed font, by name: a sample is measured with the
  // font first in front of monospace, serif and sans-serif. It is missing
  // only if all three widths equal the generic family's own.
  const installed = family => GENERICS.some(generic =>
    Math.abs(widthOf(`"${family}", ${generic}`, INSTALLED_SAMPLE) - widthOf(generic, INSTALLED_SAMPLE)) > 0.01);

  // The scripts a font draws itself: those whose every sample character it
  // has. A twin of it at twice the size (sizeAdjust 200%) measures wider
  // wherever the font has the glyph; where it has none, both fall back to
  // the same system font. A width test against the generic families cannot
  // tell CJK fonts apart: their glyphs are one em wide in nearly every font.
  // null if the twin fails.
  async function coverage(family, source) {
    const twin = new FontFace(`Inori Probe ${++probes}`, source, { sizeAdjust: '200%' });
    try { await twin.load(); } catch { return null; }
    document.fonts.add(twin);
    const drawn = char => widthOf(`"${twin.family}", monospace`, char) - widthOf(`"${family}", monospace`, char) > 1;
    try {
      return Object.fromEntries(SLOTS.map(slot => [slot, [...PROBES[slot]].every(drawn)]));
    } finally { document.fonts.delete(twin); }
  }

  /* ------------------------------------------------------------ page state */

  // Faces of the imported fonts for this page's samples, by id: the font at
  // its own size, apart from the lyric faces content/fonts.js adds.
  const samples = new Map();
  const sampleFamily = id => `Inori Sample ${id}`;
  // Coverage of installed fonts, by font value.
  const covered = new Map();

  function sampleFace(library, id) {
    if (!samples.has(id)) {
      samples.set(id, library.getFont(id).then(async font => {
        if (!font) return null;
        const face = new FontFace(sampleFamily(id), await font.bytes.arrayBuffer());
        await face.load();
        document.fonts.add(face);
        return face;
      }).catch(() => { samples.delete(id); return null; }));
    }
    return samples.get(id);
  }

  async function dropSample(id) {
    const face = await samples.get(id);
    samples.delete(id);
    if (face) document.fonts.delete(face);
  }

  // The scripts a font value draws: known for Spidol, stored for an imported
  // file, measured for an installed font. null: not known, or not worth
  // showing (the system stack draws every script).
  function coverageOf(value, fonts) {
    const font = root.Inori.fonts.parse(value);
    if (font?.kind === 'spidol') return Promise.resolve(SPIDOL);
    if (font?.kind === 'file') return Promise.resolve(fonts.find(item => item.id === font.id)?.coverage ?? null);
    if (font?.kind !== 'local') return Promise.resolve(null);
    if (!covered.has(value)) {
      covered.set(value, installed(font.family) ? coverage(font.family, `local("${font.family}")`) : Promise.resolve(null));
    }
    return covered.get(value);
  }

  // What the look keeps of a typed name: 'local:<family>', or '' when no
  // letter of it may stay.
  function localValue(name) {
    const value = root.InoriLook.resolveLook({ font: { lyric: 'local:' + name } }).fonts.latin.value;
    return value.startsWith('local:') ? value : '';
  }

  const patchFor = (slot, value) => ({ look: { font: { [KEY[slot]]: value } } });
  const slotsUsing = (settings, id) => SLOTS.filter(slot => settings.look.font[KEY[slot]] === 'file:' + id);

  function formatSize(bytes) {
    const megabytes = bytes >= 1024 * 1024;
    return new Intl.NumberFormat(root.InoriI18n.lang() === 'id' ? 'id-ID' : 'en-US',
      { style: 'unit', unit: megabytes ? 'megabyte' : 'kilobyte', maximumFractionDigits: 1 })
      .format(bytes / (megabytes ? 1024 * 1024 : 1024));
  }

  function libraryText(error) {
    const code = error?.code;
    if (code === 'quota' || code === 'blocked') return t('common.saveError.' + code);
    return code === 'unavailable' || code === 'version' ? k('files.unavailable') : t('common.saveError.unknown');
  }

  let lastId = 0;
  const nextId = () => `font-${++lastId}`;

  function coverChips(el, cover) {
    return SLOTS.filter(slot => cover?.[slot]).map(slot => el('span', { className: 'chip chip-ok', role: 'listitem', text: k('slot.' + slot) }));
  }

  /* ------------------------------------------------------------- slot rows */

  // The installed fonts the slots use, so each list offers them all.
  const localsIn = settings => [...new Set(SLOTS.map(slot => settings.look.font[KEY[slot]]))]
    .filter(value => root.Inori.fonts.parse(value)?.kind === 'local');

  function choicesFor(slot, settings, picker) {
    const choices = slot === 'latin'
      ? [['theme', k('choice.theme', { font: k('choice.' + root.InoriLook.themeFor(settings.look).font) })]]
      : [['auto', k('choice.auto')]];
    choices.push(['system', k('choice.system')], ['spidol', k('choice.spidol')]);
    const files = picker.fonts.map(font => ['file:' + font.id, font.name]);
    const current = settings.look.font[KEY[slot]];
    if (root.Inori.fonts.parse(current)?.kind === 'file' && !files.some(([value]) => value === current)) {
      files.push([current, k(picker.ready ? 'choice.missing' : 'choice.file')]);
    }
    const locals = localsIn(settings).map(value => [value, root.Inori.fonts.parse(value).family]);
    return { choices, files, locals };
  }

  function slotRow(ctx, slot, picker) {
    const { el } = ctx.ui;
    // The slot's choice as the list shows it: a Japanese, Korean or Chinese
    // slot without a font of its own is on the Latin font.
    const current = () => {
      const value = ctx.settings.look.font[KEY[slot]];
      return slot === 'latin' || root.Inori.fonts.parse(value) ? value : 'auto';
    };
    const selectId = nextId();
    const select = el('select', { className: 'field font-select', id: selectId });
    const built = ctx.ui.row({ label: k('slot.' + slot), control: select, labelFor: selectId });
    const sample = el('p', { className: 'font-sample', lang: LANG[slot], 'aria-hidden': 'true', text: SAMPLES[slot] });
    const chips = el('span', { className: 'font-cover', role: 'list', 'aria-label': k('covers') });
    const note = el('p', { className: 'row-hint', hidden: true });
    const size = sizeControl(ctx, slot, built.slot, () => showSample());
    const local = localForm(ctx, slot, built.slot, () => { select.value = current(); select.focus(); });
    const node = el('div', { className: 'font-slot', 'data-slot': slot }, built.node,
      el('div', { className: 'font-slot-body' }, sample, el('div', { className: 'font-slot-info' }, chips, note), size.node, local.node));
    // The slot as the lyrics resolve it: { value, stack, size }.
    let resolved = null;
    let listed = '';
    let shownCover = '';

    function option(value, text, family) {
      const node = el('option', { value, text });
      if (family) node.style.fontFamily = `${family}, var(--font-ui)`;
      return node;
    }
    function fillList(settings) {
      const { choices, files, locals } = choicesFor(slot, settings, picker);
      const signature = JSON.stringify([root.InoriI18n.lang(), choices, files, locals]);
      if (signature === listed) return;
      listed = signature;
      select.replaceChildren(
        ...choices.map(([value, text]) => option(value, text, value === 'spidol' ? '"Inori Marker"' : '')),
        ...(files.length ? [el('optgroup', { label: k('group.files') },
          files.map(([value, text]) => option(value, text, `"${sampleFamily(value.slice(5))}"`)))] : []),
        ...(locals.length ? [el('optgroup', { label: k('group.local') }, locals.map(([value, text]) => option(value, text, `"${text}"`)))] : []),
        option(PICK_LOCAL, k('choice.local')));
    }

    // The sample in the slot's lyric font, at the size the lyrics will have.
    // An imported face carries its size itself (sizeAdjust); a size that is
    // still being chosen scales the sample until it is saved.
    function showSample() {
      const file = root.Inori.fonts.parse(resolved.value)?.kind === 'file';
      const draft = size.draft();
      const scale = draft === null ? (file ? 1 : resolved.size) : draft / 100 / (file ? resolved.size : 1);
      sample.style.fontFamily = resolved.stack;
      sample.style.fontSize = `${Math.round(SAMPLE_PX * scale * 10) / 10}px`;
    }

    async function showCover() {
      const { value } = resolved;
      const key = JSON.stringify([root.InoriI18n.lang(), value, picker.fonts.map(font => font.id)]);
      if (key === shownCover) return;
      shownCover = key;
      const cover = await coverageOf(value, picker.fonts);
      if (shownCover !== key) return;
      chips.replaceChildren(...coverChips(el, cover));
      const gap = !!cover && !cover[slot];
      note.hidden = !gap;
      if (gap) note.textContent = slot === 'ko' && value === 'spidol' ? k('spidolKorea') : k('fallback', { slot: k('slot.' + slot) });
    }

    function sync(settings) {
      const fonts = root.InoriLook.resolveLook(settings.look).fonts;
      resolved = fonts[slot];
      fillList(settings);
      select.value = current();
      size.node.hidden = slot !== 'latin' && current() === 'auto';
      size.sync(settings);
      showSample();
      void showCover();
      // This page draws the slot samples with the lyric faces.
      root.Inori.fonts.ensure(fonts.latin.value, document);
    }

    select.addEventListener('change', () => {
      if (select.value === PICK_LOCAL) { select.value = current(); local.open(); return; }
      local.close();
      ctx.save(patchFor(slot, select.value), built.slot);
    });
    sync(ctx.settings);
    ctx.onSettings(sync);
    picker.onChange(() => sync(ctx.settings));
    return node;
  }

  // "Sesuaikan ukuran font ini": shown on the sample while it moves, saved
  // SAVE_AFTER_MS after it settles.
  function sizeControl(ctx, slot, slotFeedback, onDraft) {
    const { el } = ctx.ui;
    const id = nextId();
    const input = el('input', { type: 'range', className: 'slider', id, min: SIZE.min, max: SIZE.max, step: 1 });
    const output = el('output', { className: 'slider-value', for: id });
    const node = el('div', { className: 'font-size' },
      el('label', { className: 'font-size-label', for: id, text: k('size') }),
      el('div', { className: 'slider-field' }, input, output));
    let draft = null;
    let timer = 0;
    const show = value => {
      input.value = String(value);
      output.value = `${value}%`;
      input.style.setProperty('--fill', `${((value - SIZE.min) / (SIZE.max - SIZE.min)) * 100}%`);
    };
    input.addEventListener('input', () => {
      draft = Number(input.value);
      show(draft);
      onDraft();
    });
    input.addEventListener('change', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await ctx.save({ look: { font: { size: { [slot]: Number(input.value) } } } }, slotFeedback);
        draft = null;
        show(ctx.settings.look.font.size[slot]);
        onDraft();
      }, SAVE_AFTER_MS);
    });
    return {
      node,
      draft: () => draft,
      sync: settings => { if (draft === null) show(settings.look.font.size[slot]); },
    };
  }

  // A font installed on this computer, by name: checked while it is typed,
  // saved with "Pakai" once it is found.
  function localForm(ctx, slot, slotFeedback, onClose) {
    const { el } = ctx.ui;
    const id = nextId();
    const field = el('input', { type: 'text', className: 'field', id, maxlength: 64, autocomplete: 'off', spellcheck: 'false',
      placeholder: k('local.placeholder') });
    const use = el('button', { type: 'submit', className: 'btn btn-primary', text: k('local.use'), disabled: true });
    const result = el('p', { className: 'row-hint', role: 'status' });
    const node = el('form', { className: 'font-local', hidden: true },
      el('label', { className: 'row-label', for: id, text: k('local.label') }),
      el('div', { className: 'actions' }, field, use,
        el('button', { type: 'button', className: 'btn', text: t('common.cancel'), onclick: () => { close(); onClose(); } })),
      result,
      el('p', { className: 'row-hint', text: k('local.hint') }));
    let timer = 0;
    let found = '';

    function check() {
      const value = localValue(field.value);
      found = value && installed(root.Inori.fonts.parse(value).family) ? value : '';
      use.disabled = !found;
      result.textContent = !value ? '' : found ? k('local.found', { name: root.Inori.fonts.parse(value).family }) : k('local.missing');
    }
    field.addEventListener('input', () => {
      clearTimeout(timer);
      use.disabled = true;
      timer = setTimeout(check, CHECK_AFTER_MS);
    });
    node.addEventListener('submit', async event => {
      event.preventDefault();
      clearTimeout(timer);
      check();
      if (!found) return;
      const saved = await ctx.save(patchFor(slot, found), slotFeedback);
      if (saved.ok) { close(); onClose(); }
    });
    node.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); onClose(); } });

    function close() {
      clearTimeout(timer);
      node.hidden = true;
    }
    return {
      node,
      close,
      open() {
        node.hidden = false;
        field.value = '';
        found = '';
        use.disabled = true;
        result.textContent = '';
        field.focus();
      },
    };
  }

  /* -------------------------------------------------------- imported files */

  function filesArea(ctx, picker) {
    const { el } = ctx.ui;
    const count = el('span', { className: 'font-count' });
    const list = el('ul', { className: 'list font-files' });
    const empty = el('p', { className: 'row-hint', text: k('files.empty') });
    const input = el('input', { type: 'file', accept: ACCEPT, multiple: true, hidden: true });
    const choose = el('button', { type: 'button', className: 'btn', text: k('files.choose'), onclick: () => input.click() });
    const drop = el('div', { className: 'drop font-drop' },
      el('span', { text: k('files.drop') }), choose, el('span', { className: 'font-formats', text: k('files.formats') }), input);
    const full = el('p', { className: 'row-hint', text: k('files.full'), hidden: true });
    const messages = el('ul', { className: 'font-messages', 'aria-live': 'polite' });
    const node = el('div', { className: 'font-imports' },
      el('h4', { className: 'row-label font-files-title' }, el('span', { text: k('files.title') }), count),
      empty, list, drop, full, messages);
    let busy = false;

    const say = (text, ok) => messages.append(el('li', { className: ok ? 'saved' : 'error', text }));

    function show() {
      const fonts = picker.fonts;
      count.textContent = k('files.count', { count: fonts.length, max: root.InoriLibrary.FONT_MAX_COUNT });
      empty.hidden = !picker.ready || fonts.length > 0;
      const isFull = fonts.length >= root.InoriLibrary.FONT_MAX_COUNT;
      drop.hidden = !picker.ready || isFull;
      full.hidden = !picker.ready || !isFull;
      list.replaceChildren(...fonts.map(font => fileItem(font)));
    }

    // The four coverage samples in the font itself, so a gap shows.
    function fileSample(font) {
      const node = el('span', { className: 'font-file-sample', 'aria-hidden': 'true', text: SLOTS.map(slot => PROBES[slot]).join(' ') });
      node.style.fontFamily = `"${sampleFamily(font.id)}", var(--font-ui)`;
      return node;
    }

    function fileItem(font) {
      const item = el('li', { className: 'font-file' });
      function idle() {
        item.replaceChildren(
          el('div', { className: 'font-file-text' },
            el('span', { className: 'font-file-name', text: font.name }),
            el('span', { className: 'font-file-meta', text: `${font.fileName}, ${formatSize(font.size)}` }),
            fileSample(font),
            el('span', { className: 'font-cover', role: 'list', 'aria-label': k('covers') }, coverChips(el, font.coverage)),
            fileKind(font.fileName) === 'ttc' ? el('span', { className: 'row-hint', text: k('files.ttc') }) : null),
          el('button', { type: 'button', className: 'btn btn-quiet', text: t('common.delete'),
            'aria-label': k('files.deleteNamed', { name: font.name }), onclick: asking }));
      }
      function asking() {
        const inUse = slotsUsing(ctx.settings, font.id).length > 0;
        const remove = el('button', { type: 'button', className: 'btn btn-primary', text: t('common.delete'),
          onclick: () => removeFont(font) });
        item.replaceChildren(
          el('span', { className: 'font-file-ask', text: k(inUse ? 'files.deleteInUse' : 'files.deleteAsk', { name: font.name }) }),
          el('span', { className: 'actions' }, remove,
            el('button', { type: 'button', className: 'btn', text: t('common.cancel'), onclick: idle })));
        remove.focus();
      }
      idle();
      return item;
    }

    // Slots that used the font go back to the theme's font (Latin) or to
    // the Latin font (the others) before the file goes.
    async function removeFont(font) {
      messages.replaceChildren();
      const slots = slotsUsing(ctx.settings, font.id);
      if (slots.length) {
        const reset = Object.fromEntries(slots.map(slot => [KEY[slot], slot === 'latin' ? 'theme' : 'auto']));
        const saved = await ctx.save({ look: { font: reset } });
        if (!saved.ok) { say(root.InoriOptions.errorText(saved.error), false); return; }
      }
      try {
        await (await ctx.library()).deleteFont(font.id);
      } catch (error) {
        say(libraryText(error), false);
        return;
      }
      await dropSample(font.id);
      picker.set(picker.fonts.filter(item => item.id !== font.id));
      say(k('files.deleted', { name: font.name }), true);
    }

    async function importOne(file, library) {
      const problem = message => ({ ok: false, text: k('files.problem', { file: file.name, message }) });
      const refused = refusal(file, picker.fonts.length);
      if (refused === 'full') return { ok: false, stop: true, text: k('files.full') };
      if (refused) return problem(k('files.' + refused));
      const kind = fileKind(file.name);
      const buffer = await file.arrayBuffer();
      const id = newId(picker.fonts.map(font => font.id));
      // The browser has to load it here, so a broken file never reaches a tab.
      const face = new FontFace(sampleFamily(id), buffer);
      try { await face.load(); } catch { return problem(k('files.invalid')); }
      document.fonts.add(face);
      const names = await fontNames(buffer, kind);
      const fallbackName = cleanName(file.name.replace(/\.[^.]+$/, '')) || id;
      const record = {
        id, name: names?.name || fallbackName, family: names?.family || fallbackName, fileName: file.name.slice(-200),
        type: KINDS[kind], bytes: new Blob([buffer], { type: KINDS[kind] }),
        coverage: await coverage(face.family, buffer) ?? { latin: false, ja: false, ko: false, zh: false },
      };
      try {
        const info = await library.putFont(record);
        samples.set(id, Promise.resolve(face));
        picker.set([...picker.fonts, info]);
        return { ok: true, text: k('files.imported', { name: info.name }) };
      } catch (error) {
        document.fonts.delete(face);
        if (error?.code === 'invalid' && picker.fonts.length >= root.InoriLibrary.FONT_MAX_COUNT) {
          return { ok: false, stop: true, text: k('files.full') };
        }
        return problem(libraryText(error));
      }
    }

    async function importFiles(files) {
      if (busy || !files.length) return;
      busy = true;
      messages.replaceChildren();
      try {
        const library = await ctx.library();
        for (const file of files) {
          const reading = el('li', { className: 'row-hint', text: k('files.reading', { file: file.name }) });
          messages.append(reading);
          const result = await importOne(file, library);
          reading.remove();
          say(result.text, result.ok);
          if (result.stop) break;
        }
      } catch (error) {
        say(libraryText(error), false);
      } finally {
        busy = false;
      }
    }

    input.addEventListener('change', () => {
      const files = [...input.files];
      input.value = '';
      void importFiles(files);
    });
    const carriesFiles = event => [...(event.dataTransfer?.types ?? [])].includes('Files');
    drop.addEventListener('dragover', event => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      drop.dataset.over = 'true';
    });
    drop.addEventListener('dragleave', event => { if (!drop.contains(event.relatedTarget)) drop.dataset.over = 'false'; });
    drop.addEventListener('drop', event => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      drop.dataset.over = 'false';
      void importFiles([...event.dataTransfer.files]);
    });

    show();
    picker.onChange(show);
    return {
      node,
      fail: error => { messages.replaceChildren(); say(libraryText(error), false); },
      samples: library => { for (const font of picker.fonts) void sampleFace(library, font.id); },
    };
  }

  /* ------------------------------------------------------------------ mount */

  function render(container, ctx) {
    const listeners = [];
    const picker = {
      fonts: [],
      ready: false,
      onChange: fn => listeners.push(fn),
      set(fonts) {
        picker.fonts = [...fonts].sort((a, b) => a.addedAt - b.addedAt);
        picker.ready = true;
        for (const fn of listeners) fn();
      },
    };
    const rows = SLOTS.map(slot => slotRow(ctx, slot, picker));
    const files = filesArea(ctx, picker);
    container.append(ctx.ui.el('div', { className: 'font-slots' }, rows), files.node);
    ctx.library().then(async library => {
      picker.set(await library.listFonts());
      files.samples(library);
    }).catch(files.fail);
  }

  root.InoriOptions.mount('fonts', render);
  root.InoriFontPicker = Object.freeze({ fontNames, fileKind, refusal, newId });
})(globalThis);
