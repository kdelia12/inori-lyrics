/* Settings, Tampilan: every look option in one section, beside
   the live preview (options/preview.js). Each control saves on its own and
   shows "Tersimpan" or the error next to itself. A slider shows its value in
   the preview while it moves and saves 250 ms after it settles.

   The mounts 'theme-editor' and 'fonts' belong to the theme editor and the
   font picker. Their buttons appear once a mount has filled its slot; until
   then Huruf offers Sistem and Spidol. The theme editor is opened with the
   event 'inori-theme-edit' on its slot, detail { id }: a custom theme's id,
   or null for a new theme from the current one. It closes itself with a
   bubbling 'inori-theme-done'. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.look.' + key, vars);
  // The panel's A− and A+ steps.
  const SCALE = Object.freeze({ min: 0.5, max: 2.5, step: 0.1 });
  const SAVE_AFTER_MS = 250;
  const STYLES = Object.freeze(['theme', 'box', 'outline', 'neon', 'neon-classic', 'glass']);
  // Ketebalan garis applies to these; Kepekatan kotak to Kotak alone.
  const STROKED = new Set(['outline', 'neon']);
  // Warna kaca swatches: hues at the tone a song's tint gets.
  const TINT_TONE = Object.freeze({ l: 70, c: 40 });
  const TINT_HUES = Object.freeze([['red', 30], ['orange', 60], ['yellow', 95], ['green', 140], ['teal', 195],
    ['blue', 265], ['purple', 305], ['pink', 350]]);
  // A colour picked while the amount still follows a theme that suggests no
  // tint starts at the gentle amount of Warna ikut lagu, so the
  // choice shows.
  const FIRST_TINT = 12;
  const NAME_LIMIT = 24;
  // The style cards size the Kotak box for a mid-grey video, as a caption
  // does before its first frame is measured.
  const CAPTION_BACKDROP = 0.45;

  InoriI18n.define('options', {
    id: {
      look: {
        title: 'Tampilan',
        byTheme: 'Diatur oleh tema {theme}.',
        theme: {
          title: 'Tema',
          label: 'Pilih tema',
          mine: 'Tema saya',
          edit: 'Ubah',
          editNamed: 'Ubah tema {name}',
          rename: 'Ganti nama',
          renameNamed: 'Ganti nama tema {name}',
          deleteNamed: 'Hapus tema {name}',
          nameLabel: 'Nama tema',
          nameEmpty: 'Nama tema belum diisi.',
          deleteAsk: 'Hapus tema “{name}”?',
          create: '+ Buat tema sendiri',
        },
        auto: {
          label: 'Warna ikut lagu',
          hint: 'Warna aksen dan kaca diambil dari sampul lagu.',
          strength: { label: 'Kekuatan warna', soft: 'Lembut', vivid: 'Hidup' },
          roles: 'Yang ikut lagu',
          accent: 'Aksen dan cara baca',
          glass: 'Warna kaca',
          subs: { label: 'Subtitle neon', hint: 'Neon klasik tidak pernah ikut lagu.' },
        },
        glass: {
          title: 'Kaca',
          level: { label: 'Gaya kaca', clear: 'Bening', frost: 'Buram', solid: 'Pekat' },
          strength: { label: 'Kekuatan kaca', flat: 'Datar', curved: 'Melengkung' },
          clarity: { label: 'Kebeningan kaca', dark: 'Gelap', clear: 'Bening' },
          tint: {
            label: 'Warna kaca',
            theme: 'Ikut tema', song: 'Ikut lagu', mine: 'Warna pilihanmu', amount: 'Jumlah warna kaca',
            red: 'Merah', orange: 'Jingga', yellow: 'Kuning', green: 'Hijau', teal: 'Toska', blue: 'Biru', purple: 'Ungu', pink: 'Merah muda',
          },
          advanced: 'Lanjutan',
          frost: { label: 'Tingkat buram', hint: 'Sedikit buram di balik kaca Bening.' },
          dim: { label: 'Kaca lebih gelap', hint: 'Tambahan di luar gelap otomatis saat latarnya terang.' },
          backdrop: {
            label: 'Di balik panel', auto: 'Otomatis', page: 'Halaman', cover: 'Sampul lagu',
            hint: 'Otomatis memakai halaman di YouTube, dan sampul lagu di Spotify dan SoundCloud.',
          },
          webgl: { label: 'Kaca 3D', hint: 'Kaca yang lebih nyata di atas video dan sampul.' },
          saver: { label: 'Hemat baterai', hint: 'Tanpa Kaca 3D, tanpa membaca warna video, dan tanpa buram. Subtitle Kaca tampil sebagai Kotak.' },
        },
        font: {
          title: 'Huruf',
          lyric: { label: 'Huruf lirik', theme: 'Ikut tema', system: 'Sistem', spidol: 'Spidol' },
          translationSystem: 'Terjemahan pakai huruf sistem',
        },
        subs: {
          title: 'Subtitle',
          style: {
            label: 'Gaya subtitle', theme: 'Ikut tema', themeNamed: 'Ikut tema: {style}',
            box: 'Kotak', outline: 'Garis tepi', neon: 'Neon', 'neon-classic': 'Neon klasik', glass: 'Kaca',
          },
          sung: 'Nyanyi', unsung: 'bersama',
          classicNeon: 'Neon tampil sebagai Neon klasik.',
          stroke: { label: 'Ketebalan garis', theme: 'Ikut tema', thin: 'Tipis', medium: 'Sedang', thick: 'Tebal' },
          box: 'Kepekatan kotak',
          hideCc: {
            label: 'Sembunyikan CC saat mode subtitle',
            hint: 'Caption YouTube disembunyikan selama lirik tampil sebagai subtitle. Pengaturan CC-nya tidak diubah.',
          },
        },
        panel: {
          title: 'Panel',
          primary: {
            label: 'Baris utama', original: 'Asli', romanization: 'Cara baca', translation: 'Terjemahan',
            hint: 'Lagu tanpa cara baca atau terjemahan memakai lirik aslinya.',
          },
          romanization: 'Tampilkan cara baca',
          translation: 'Tampilkan terjemahan',
          view: { label: 'Mode lirik', scroll: 'Bergulir', single: 'Satu baris' },
          size: { label: 'Ukuran lirik', smaller: 'Perkecil teks lirik', larger: 'Perbesar teks lirik' },
        },
      },
    },
    en: {
      look: {
        title: 'Appearance',
        byTheme: 'Set by the {theme} theme.',
        theme: {
          title: 'Theme',
          label: 'Choose a theme',
          mine: 'My themes',
          edit: 'Edit',
          editNamed: 'Edit the theme {name}',
          rename: 'Rename',
          renameNamed: 'Rename the theme {name}',
          deleteNamed: 'Delete the theme {name}',
          nameLabel: 'Theme name',
          nameEmpty: 'The theme needs a name.',
          deleteAsk: 'Delete the theme “{name}”?',
          create: '+ Make your own theme',
        },
        auto: {
          label: 'Colours follow the song',
          hint: 'The accent and glass colours come from the song’s cover.',
          strength: { label: 'Colour strength', soft: 'Soft', vivid: 'Vivid' },
          roles: 'What follows the song',
          accent: 'Accent and reading',
          glass: 'Glass colour',
          subs: { label: 'Neon subtitles', hint: 'Classic neon never follows the song.' },
        },
        glass: {
          title: 'Glass',
          level: { label: 'Glass style', clear: 'Clear', frost: 'Frosted', solid: 'Solid' },
          strength: { label: 'Glass strength', flat: 'Flat', curved: 'Curved' },
          clarity: { label: 'Glass clarity', dark: 'Dark', clear: 'Clear' },
          tint: {
            label: 'Glass colour',
            theme: 'Theme', song: 'Song', mine: 'Your colour', amount: 'Glass colour amount',
            red: 'Red', orange: 'Orange', yellow: 'Yellow', green: 'Green', teal: 'Teal', blue: 'Blue', purple: 'Purple', pink: 'Pink',
          },
          advanced: 'Advanced',
          frost: { label: 'Frost amount', hint: 'A little blur behind Clear glass.' },
          dim: { label: 'Darker glass', hint: 'Added on top of the automatic darkening over bright backdrops.' },
          backdrop: {
            label: 'Behind the panel', auto: 'Automatic', page: 'Page', cover: 'Song cover',
            hint: 'Automatic uses the page on YouTube, and the song cover on Spotify and SoundCloud.',
          },
          webgl: { label: '3D glass', hint: 'More realistic glass over the video and the cover.' },
          saver: { label: 'Battery saver', hint: 'No 3D glass, no reading of the video’s colours, and no frost. Glass subtitles show as Box.' },
        },
        font: {
          title: 'Font',
          lyric: { label: 'Lyric font', theme: 'Theme', system: 'System', spidol: 'Marker' },
          translationSystem: 'System font for translations',
        },
        subs: {
          title: 'Subtitles',
          style: {
            label: 'Subtitle style', theme: 'Theme', themeNamed: 'Theme: {style}',
            box: 'Box', outline: 'Outline', neon: 'Neon', 'neon-classic': 'Classic neon', glass: 'Glass',
          },
          sung: 'Sing', unsung: 'along',
          classicNeon: 'Neon shows as Classic neon.',
          stroke: { label: 'Outline width', theme: 'Theme', thin: 'Thin', medium: 'Medium', thick: 'Thick' },
          box: 'Box opacity',
          hideCc: {
            label: 'Hide CC in subtitle mode',
            hint: 'YouTube’s captions are hidden while the lyrics show as subtitles. Its CC setting is not changed.',
          },
        },
        panel: {
          title: 'Panel',
          primary: {
            label: 'Main line', original: 'Original', romanization: 'Reading', translation: 'Translation',
            hint: 'Songs without a reading or a translation use the original lyrics.',
          },
          romanization: 'Show the reading',
          translation: 'Show the translation',
          view: { label: 'Lyrics view', scroll: 'Scrolling', single: 'One line' },
          size: { label: 'Lyric size', smaller: 'Smaller lyrics', larger: 'Larger lyrics' },
        },
      },
    },
  });

  let lastId = 0;
  const nextId = () => `look-${++lastId}`;
  const choices = (key, values) => values.map(value => [value, k(`${key}.${value}`)]);
  const resolve = (settings, look = settings.look) => InoriLook.resolveLook(look, { primary: settings.primary });
  const themeName = theme => theme.name[InoriI18n.lang()] ?? theme.name.id;
  const stepScale = (value, delta) =>
    Math.round(Math.min(SCALE.max, Math.max(SCALE.min, (Number.isFinite(value) ? value : 1) + delta)) * 10) / 10;
  const glassPatch = glass => ({ look: { glass } });

  // Runs fn once the mount has put something into its slot, now or later.
  function whenFilled(slot, fn) {
    if (slot.childElementCount) { fn(); return; }
    const watch = new MutationObserver(() => {
      if (!slot.childElementCount) return;
      watch.disconnect();
      fn();
    });
    watch.observe(slot, { childList: true });
  }

  // A range with its value. It previews on input and saves SAVE_AFTER_MS
  // after the last change; while a value is on its way, later settings do
  // not move the thumb back.
  function sliderRow(ctx, preview, { label, hint, min, max, ends, unit = '', get, patch }) {
    const { el } = ctx.ui;
    const id = nextId();
    const input = el('input', { type: 'range', className: 'slider', id, min, max, step: 1 });
    const output = el('output', { className: 'slider-value', for: id });
    const control = el('div', { className: 'slider-field' },
      ends ? el('span', { className: 'slider-end', 'aria-hidden': 'true', text: ends[0] }) : null,
      input,
      ends ? el('span', { className: 'slider-end', 'aria-hidden': 'true', text: ends[1] }) : null,
      output);
    const built = ctx.ui.row({ label, hint, control, labelFor: id });
    if (built.hintId) input.setAttribute('aria-describedby', built.hintId);
    let timer = 0;
    let moving = false;
    const show = value => {
      input.value = String(value);
      output.value = `${value}${unit}`;
      input.style.setProperty('--fill', `${((value - min) / (max - min)) * 100}%`);
    };
    input.addEventListener('input', () => {
      moving = true;
      show(Number(input.value));
      preview.draft(id, patch(Number(input.value)));
    });
    input.addEventListener('change', () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        await ctx.save(patch(Number(input.value)), built.slot);
        moving = false;
        preview.draft(id, null);
        show(get(ctx.settings));
      }, SAVE_AFTER_MS);
    });
    const sync = settings => { if (!moving) show(get(settings)); };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return built.node;
  }

  /* ------------------------------------------------------------------ Tema */

  // The built-in themes in row order, then the custom ones, each with its
  // whole palette.
  function themeList(look) {
    return [...InoriSettings.THEME_IDS, ...look.custom.map(entry => entry.id)]
      .map(id => ({ id, ...InoriLook.resolveLook({ theme: id, custom: look.custom }) }));
  }

  function themeGrid(ctx, slot) {
    const { el } = ctx.ui;
    const grid = el('div', { className: 'theme-grid', role: 'group', 'aria-label': k('theme.label') });
    let shown = '';
    function build(look) {
      grid.replaceChildren(...themeList(look).map(({ id, theme, palette }) => {
        const sample = el('span', { className: 'theme-sample', 'aria-hidden': 'true' }, el('span'));
        for (const role of ['base', 'accent', 'ink']) sample.style.setProperty('--' + role, palette[role]);
        return el('button', {
          type: 'button', className: 'theme-option', 'data-theme': id, 'aria-pressed': 'false',
          onclick: event => {
            if (event.currentTarget.getAttribute('aria-pressed') === 'true') return;
            ctx.save({ look: { theme: id } }, slot);
          },
        }, sample, el('span', { className: 'theme-name', text: themeName(theme) }));
      }));
    }
    const sync = settings => {
      const signature = JSON.stringify([InoriI18n.lang(), settings.look.custom]);
      if (signature !== shown) { shown = signature; build(settings.look); }
      for (const button of grid.children) button.setAttribute('aria-pressed', String(button.dataset.theme === settings.look.theme));
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return grid;
  }

  // One custom theme: its name and actions, or the rename form, or the
  // question before deleting.
  function customRow(ctx, entry, { slot, canEdit, onEdit }) {
    const { el } = ctx.ui;
    const row = el('li', { className: 'theme-mine-row' });
    const custom = () => ctx.settings.look.custom;
    function idle() {
      row.replaceChildren(
        el('span', { className: 'theme-mine-name', text: entry.name }),
        el('span', { className: 'actions' },
          el('button', { type: 'button', className: 'btn btn-quiet', text: k('theme.edit'), 'data-edit': true,
            'aria-label': k('theme.editNamed', { name: entry.name }), hidden: !canEdit(), onclick: () => onEdit(entry.id) }),
          el('button', { type: 'button', className: 'btn btn-quiet', text: k('theme.rename'),
            'aria-label': k('theme.renameNamed', { name: entry.name }), onclick: renaming }),
          el('button', { type: 'button', className: 'btn btn-quiet', text: t('common.delete'),
            'aria-label': k('theme.deleteNamed', { name: entry.name }), onclick: asking })));
    }
    function renaming() {
      const id = nextId();
      const field = el('input', { type: 'text', className: 'field', id, maxlength: NAME_LIMIT, value: entry.name, autocomplete: 'off' });
      const problem = el('p', { className: 'error', role: 'alert', hidden: true });
      const form = el('form', { className: 'theme-rename' },
        el('label', { className: 'row-label', for: id, text: k('theme.nameLabel') }),
        el('div', { className: 'actions' }, field,
          el('button', { type: 'submit', className: 'btn btn-primary', text: t('common.save') }),
          el('button', { type: 'button', className: 'btn', text: t('common.cancel'), onclick: idle })),
        problem);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        const name = field.value.replace(/\s+/g, ' ').trim();
        if (!name) { problem.textContent = k('theme.nameEmpty'); problem.hidden = false; field.focus(); return; }
        const result = await ctx.save({ look: { custom: custom().map(item => item.id === entry.id ? { ...item, name } : item) } }, slot);
        if (result.ok && row.isConnected) idle();
      });
      form.addEventListener('keydown', event => { if (event.key === 'Escape') idle(); });
      row.replaceChildren(form);
      field.select();
    }
    function asking() {
      const remove = el('button', { type: 'button', className: 'btn btn-primary', text: t('common.delete'), onclick: async () => {
        const patch = { custom: custom().filter(item => item.id !== entry.id) };
        if (ctx.settings.look.theme === entry.id) patch.theme = 'inori';
        await ctx.save({ look: patch }, slot);
      } });
      row.replaceChildren(
        el('span', { className: 'theme-mine-name', text: k('theme.deleteAsk', { name: entry.name }) }),
        el('span', { className: 'actions' }, remove,
          el('button', { type: 'button', className: 'btn', text: t('common.cancel'), onclick: idle })));
      remove.focus();
    }
    idle();
    return row;
  }

  function themeCard(ctx) {
    const { ui } = ctx;
    const { el } = ui;
    const slot = ui.feedback();
    const editor = el('div', { className: 'theme-editor', 'data-mount': 'theme-editor', hidden: true });
    const create = el('button', { type: 'button', className: 'btn', text: k('theme.create'), hidden: true,
      onclick: () => openEditor(null) });
    const list = el('ul', { className: 'list theme-mine-list' });
    const mine = el('div', { className: 'theme-mine' }, el('h4', { className: 'row-label', text: k('theme.mine') }), list);
    let editable = false;
    function openEditor(id) {
      editor.hidden = false;
      editor.dispatchEvent(new CustomEvent('inori-theme-edit', { detail: { id } }));
      editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    editor.addEventListener('inori-theme-done', () => { editor.hidden = true; create.focus(); });
    whenFilled(editor, () => {
      editable = true;
      create.hidden = false;
      for (const button of list.querySelectorAll('[data-edit]')) button.hidden = false;
    });
    let shown = '';
    const sync = settings => {
      const custom = settings.look.custom;
      mine.hidden = !custom.length;
      const signature = JSON.stringify([InoriI18n.lang(), custom]);
      if (signature === shown) return;
      shown = signature;
      list.replaceChildren(...custom.map(entry => customRow(ctx, entry, { slot, canEdit: () => editable, onEdit: openEditor })));
    };
    sync(ctx.settings);
    ctx.onSettings(sync);

    const autoOn = settings => settings.look.color === 'auto';
    const roles = el('div', { className: 'look-group' },
      ui.segRow({ label: k('auto.strength.label'), options: choices('auto.strength', ['soft', 'vivid']),
        get: settings => settings.look.auto.strength, patch: strength => ({ look: { auto: { strength } } }) }),
      el('h4', { className: 'row-label look-group-title', text: k('auto.roles') }),
      ui.switchRow({ label: k('auto.accent'), get: settings => settings.look.auto.accent,
        patch: accent => ({ look: { auto: { accent } } }) }),
      ui.switchRow({ label: k('auto.glass'), get: settings => settings.look.auto.glass,
        patch: glass => ({ look: { auto: { glass } } }) }),
      ui.switchRow({ label: k('auto.subs.label'), hint: k('auto.subs.hint'), get: settings => settings.look.auto.subs,
        patch: subs => ({ look: { auto: { subs } } }) }));
    const showRoles = settings => { roles.hidden = !autoOn(settings); };
    showRoles(ctx.settings);
    ctx.onSettings(showRoles);

    return ui.card({ title: k('theme.title'), aside: slot },
      themeGrid(ctx, slot),
      ui.switchRow({ label: k('auto.label'), hint: k('auto.hint'), get: autoOn,
        patch: on => ({ look: { color: on ? 'auto' : 'theme' } }) }),
      roles,
      mine,
      el('div', { className: 'actions' }, create),
      editor);
  }

  /* ------------------------------------------------------------------ Kaca */

  // Gaya kaca. A theme with its own material (Kontras Tinggi, Klasik) decides
  // it while it is chosen.
  function levelRow(ctx) {
    const labelId = nextId();
    const group = ctx.ui.segmented(choices('glass.level', ['clear', 'frost', 'solid']),
      level => ctx.save(glassPatch({ level }), built.slot), { labelledBy: labelId });
    const built = ctx.ui.row({ label: k('glass.level.label'), control: group.node, labelId });
    // Says which theme decides the style, only while one does.
    const decided = ctx.ui.el('p', { className: 'row-hint', hidden: true });
    built.node.firstElementChild.append(decided);
    const sync = settings => {
      const theme = InoriLook.themeFor(settings.look);
      group.set(theme.material || settings.look.glass.level);
      for (const button of group.node.children) button.disabled = !!theme.material;
      decided.hidden = !theme.material;
      decided.textContent = theme.material ? k('byTheme', { theme: themeName(theme) }) : '';
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return built.node;
  }

  // Warna kaca: the theme's, the song's, or a colour of one's own.
  function tintRow(ctx) {
    const { el } = ctx.ui;
    const labelId = nextId();
    const pick = value => {
      const { look } = ctx.settings;
      const glass = { tintColor: value };
      if (value.startsWith('#') && !look.glass.tintTouched && resolve(ctx.settings).glass.tint.amount === 0) {
        Object.assign(glass, { tint: FIRST_TINT, tintTouched: true });
      }
      ctx.save(glassPatch(glass), built.slot);
    };
    const option = (value, props, ...children) => el('button', {
      type: 'button', 'data-value': value, 'aria-pressed': 'false', ...props,
      onclick: event => { if (event.currentTarget.getAttribute('aria-pressed') !== 'true') pick(value); },
    }, ...children);
    const named = el('div', { className: 'seg' },
      option('theme', { text: k('glass.tint.theme') }), option('song', { text: k('glass.tint.song') }));
    const swatches = TINT_HUES.map(([name, hue]) => {
      const value = InoriLook.lchToHex(TINT_TONE.l, TINT_TONE.c, hue);
      const swatch = option(value, { className: 'swatch', title: k('glass.tint.' + name), 'aria-label': k('glass.tint.' + name) });
      swatch.style.setProperty('--swatch', value);
      return swatch;
    });
    const own = option('', { className: 'swatch', title: k('glass.tint.mine'), 'aria-label': k('glass.tint.mine'), hidden: true });
    const control = el('div', { className: 'tint-choices', role: 'group', 'aria-labelledby': labelId }, named, ...swatches, own);
    const built = ctx.ui.row({ label: k('glass.tint.label'), control, labelId });
    const sync = settings => {
      const value = settings.look.glass.tintColor;
      const listed = value === 'theme' || value === 'song' || swatches.some(swatch => swatch.dataset.value === value);
      own.hidden = listed;
      if (!listed) { own.dataset.value = value; own.style.setProperty('--swatch', value); }
      for (const button of control.querySelectorAll('[data-value]')) button.setAttribute('aria-pressed', String(button.dataset.value === value));
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return built.node;
  }

  function glassCard(ctx, preview) {
    const { ui } = ctx;
    const { el } = ui;
    const glass = settings => settings.look.glass;
    return ui.card({ title: k('glass.title') },
      levelRow(ctx),
      sliderRow(ctx, preview, { label: k('glass.strength.label'), min: 0, max: 100,
        ends: [k('glass.strength.flat'), k('glass.strength.curved')],
        get: settings => glass(settings).strength, patch: strength => glassPatch({ strength }) }),
      sliderRow(ctx, preview, { label: k('glass.clarity.label'), min: 0, max: 100,
        ends: [k('glass.clarity.dark'), k('glass.clarity.clear')],
        get: settings => glass(settings).clarity, patch: clarity => glassPatch({ clarity }) }),
      tintRow(ctx),
      sliderRow(ctx, preview, { label: k('glass.tint.amount'), min: 0, max: 100,
        get: settings => resolve(settings).glass.tint.amount, patch: tint => glassPatch({ tint, tintTouched: true }) }),
      el('details', { className: 'fold' },
        el('summary', { text: k('glass.advanced') }),
        sliderRow(ctx, preview, { label: k('glass.frost.label'), hint: k('glass.frost.hint'), min: 0, max: 100,
          get: settings => glass(settings).frost, patch: frost => glassPatch({ frost }) }),
        sliderRow(ctx, preview, { label: k('glass.dim.label'), hint: k('glass.dim.hint'), min: 0, max: 60, unit: '%',
          get: settings => glass(settings).dimFloor, patch: dimFloor => glassPatch({ dimFloor }) }),
        ui.segRow({ label: k('glass.backdrop.label'), hint: k('glass.backdrop.hint'),
          options: choices('glass.backdrop', ['auto', 'page', 'cover']),
          get: settings => glass(settings).backdrop, patch: backdrop => glassPatch({ backdrop }) }),
        ui.switchRow({ label: k('glass.webgl.label'), hint: k('glass.webgl.hint'),
          get: settings => glass(settings).webgl, patch: webgl => glassPatch({ webgl }) }),
        ui.switchRow({ label: k('glass.saver.label'), hint: k('glass.saver.hint'),
          get: settings => settings.look.saver, patch: saver => ({ look: { saver } }) })));
  }

  /* ----------------------------------------------------------------- Huruf */

  function fontCard(ctx) {
    const { ui } = ctx;
    const { el } = ui;
    const picker = el('div', { className: 'font-mount', 'data-mount': 'fonts' });
    // Sistem and Spidol until the font picker fills its mount.
    const fallback = ui.segRow({ label: k('font.lyric.label'), options: choices('font.lyric', ['theme', 'system', 'spidol']),
      get: settings => settings.look.font.lyric, patch: lyric => ({ look: { font: { lyric } } }) });
    whenFilled(picker, () => { fallback.hidden = true; });
    return ui.card({ title: k('font.title') },
      fallback,
      picker,
      ui.switchRow({ label: k('font.translationSystem'),
        get: settings => settings.look.font.translationSystem, patch: translationSystem => ({ look: { font: { translationSystem } } }) }));
  }

  /* -------------------------------------------------------------- Subtitle */

  // A style card's sample: two words, one sung and one not, drawn with the
  // subtitle tokens of that style over a half-bright, half-dark frame.
  function styleCard(ctx, style, slot) {
    const { el } = ctx.ui;
    const line = el('span', { className: 'style-line' },
      el('span', { className: 'style-sung', text: k('subs.sung') }), ' ', el('span', { className: 'style-unsung', text: k('subs.unsung') }));
    const sample = el('span', { className: 'style-sample', 'aria-hidden': 'true' }, line);
    const name = el('span', { className: 'style-name' });
    const card = el('button', {
      type: 'button', className: 'style-card', 'data-style': style, 'aria-pressed': 'false',
      onclick: event => {
        if (event.currentTarget.getAttribute('aria-pressed') !== 'true') ctx.save({ look: { subs: { style } } }, slot);
      },
    }, sample, name);
    function sync(settings) {
      const look = style === 'theme' ? settings.look : { ...settings.look, subs: { ...settings.look.subs, style } };
      const resolved = resolve(settings, look);
      for (const [token, value] of Object.entries(resolved.tokens)) sample.style.setProperty(token, value);
      const box = InoriLook.boxAlpha(resolved.subs.boxFloor * 100, CAPTION_BACKDROP, resolved.palette, settings.primary);
      sample.style.setProperty('--sub-box-alpha', String(Math.round(box * 1000) / 1000));
      sample.className = `style-sample subs-${resolved.subs.style}`;
      name.textContent = style === 'theme' ? k('subs.style.themeNamed', { style: k('subs.style.' + resolved.subs.style) })
        : k('subs.style.' + style);
      card.setAttribute('aria-pressed', String(settings.look.subs.style === style));
    }
    sync(ctx.settings);
    ctx.onSettings(sync);
    return card;
  }

  function subsCard(ctx, preview) {
    const { ui } = ctx;
    const { el } = ui;
    const slot = ui.feedback();
    const labelId = nextId();
    const stroke = ui.segRow({ label: k('subs.stroke.label'), options: choices('subs.stroke', ['theme', 'thin', 'medium', 'thick']),
      get: settings => settings.look.subs.stroke, patch: value => ({ look: { subs: { stroke: value } } }) });
    const box = sliderRow(ctx, preview, { label: k('subs.box'), min: 55, max: 90, unit: '%',
      get: settings => settings.look.subs.box, patch: value => ({ look: { subs: { box: value } } }) });
    // Klasik draws every Neon as its own Neon klasik.
    const overridden = el('p', { className: 'row-hint' });
    const sync = settings => {
      const resolved = resolve(settings);
      const style = resolved.subs.style;
      stroke.hidden = !STROKED.has(style);
      box.hidden = style !== 'box';
      overridden.hidden = !(resolved.theme.classicNeon && settings.look.subs.style === 'neon');
      overridden.textContent = `${k('byTheme', { theme: themeName(resolved.theme) })} ${k('subs.classicNeon')}`;
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return ui.card({ title: k('subs.title'), aside: slot },
      el('span', { className: 'row-label', id: labelId, text: k('subs.style.label') }),
      el('div', { className: 'style-grid', role: 'group', 'aria-labelledby': labelId }, STYLES.map(style => styleCard(ctx, style, slot))),
      overridden,
      stroke,
      box,
      ui.switchRow({ label: k('subs.hideCc.label'), hint: k('subs.hideCc.hint'),
        get: settings => settings.hideCc !== false, patch: hideCc => ({ hideCc }) }));
  }

  /* ----------------------------------------------------------------- Panel */

  // A− 100% A+. Steps taken before the worker answers build on each other.
  function sizeRow(ctx) {
    const { el } = ctx.ui;
    const value = el('output', { 'aria-live': 'polite' });
    const smaller = el('button', { type: 'button', className: 'btn', 'aria-label': k('panel.size.smaller'), text: 'A−' });
    const larger = el('button', { type: 'button', className: 'btn', 'aria-label': k('panel.size.larger'), text: 'A+' });
    const { node, slot } = ctx.ui.row({ label: k('panel.size.label'), control: el('div', { className: 'stepper' }, smaller, value, larger) });
    let pending = 0;
    let local = null;
    const show = scale => {
      value.textContent = `${Math.round(scale * 100)}%`;
      smaller.disabled = scale <= SCALE.min;
      larger.disabled = scale >= SCALE.max;
    };
    async function step(delta) {
      local = stepScale(local ?? ctx.settings.floatScale, delta);
      show(local);
      pending++;
      await ctx.save({ floatScale: local }, slot);
      if (--pending) return;
      local = null;
      show(ctx.settings.floatScale);
    }
    smaller.addEventListener('click', () => step(-SCALE.step));
    larger.addEventListener('click', () => step(SCALE.step));
    show(ctx.settings.floatScale);
    ctx.onSettings(settings => { if (!pending) show(settings.floatScale); });
    return node;
  }

  function panelCard(ctx) {
    const { ui } = ctx;
    return ui.card({ title: k('panel.title') },
      ui.segRow({ label: k('panel.primary.label'), hint: k('panel.primary.hint'),
        options: choices('panel.primary', ['original', 'romanization', 'translation']),
        get: settings => settings.primary, patch: primary => ({ primary }) }),
      ui.switchRow({ label: k('panel.romanization'), get: settings => settings.romanization !== false,
        patch: romanization => ({ romanization }) }),
      ui.switchRow({ label: k('panel.translation'), get: settings => settings.translation !== false,
        patch: translation => ({ translation }) }),
      ui.segRow({ label: k('panel.view.label'), options: choices('panel.view', ['scroll', 'single']),
        get: settings => settings.view, patch: view => ({ view }) }),
      sizeRow(ctx));
  }

  InoriOptions.section({
    id: 'tampilan', order: 10, title: 'options.look.title',
    render(container, ctx) {
      const preview = InoriPreview.create(ctx);
      container.append(ctx.ui.el('div', { className: 'look-layout' },
        ctx.ui.el('div', { className: 'look-controls' },
          themeCard(ctx), glassCard(ctx, preview), fontCard(ctx), subsCard(ctx, preview), panelCard(ctx)),
        preview.node));
    },
  });
})();
