/* Settings, Data: the song library. What it holds, how much
   space it takes, whether the 0.6.3 data has been moved into it and the
   last failed save; a full export, an export to share, an import, and
   clearing one kind of data. The page opens the library itself (it shares
   the worker's origin); after an import or a clear the worker is told to
   drop what it holds in memory. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.data.' + key, vars);
  const MIGRATED = 'inori:library:migrated:v1';
  const MB = 1024 * 1024;
  // What can be cleared, by the library stores that hold it.
  const KINDS = Object.freeze([
    ['songs', ['songs']], ['lyrics', ['lyrics']], ['timing', ['timing']], ['voices', ['voices']],
    ['fonts', ['fonts']], ['caches', ['searches', 'genius']],
  ]);
  // What an import reports having added, in this order.
  const ADDED = Object.freeze(['songs', 'lyrics', 'timing', 'voices', 'fonts']);

  InoriI18n.define('options', {
    id: {
      data: {
        title: 'Data',
        intro: 'Setiap lagu yang pernah kamu putar disimpan di browser ini, lengkap dengan lirik, terjemahan, dan setelan waktunya.',
        library: 'Pustaka lagu',
        loading: 'Membaca pustaka…',
        unavailable: 'Pustaka lagu tidak bisa dibuka di browser ini.',
        count: {
          songs: 'Lagu', lyrics: 'Lirik', timing: 'Waktu per kata', translations: 'Terjemahan', romanizations: 'Cara baca',
          fonts: 'Huruf impor',
        },
        storage: 'Penyimpanan terpakai',
        storageValue: '{size} MB',
        storageUnknown: 'Browser tidak memberi tahu',
        migration: 'Data versi lama',
        migrated: 'Sudah dipindahkan ke pustaka pada {date}.',
        notMigrated: 'Belum dipindahkan. Otomatis saat lagu pertama diputar.',
        legacy: 'Pustaka tidak bisa dibuka, jadi lagu sementara disimpan dengan cara lama: {message}',
        lastError: 'Terakhir gagal menyimpan',
        noError: 'Tidak ada',
        errorAt: '{message} ({date})',
        export: {
          title: 'Ekspor',
          backup: 'Cadangan lengkap',
          all: 'Ekspor semua',
          allHint: 'Pengaturan, tema buatanmu, dan seluruh pustaka dalam satu file. Kunci AI tidak ikut.',
          fonts: 'Sertakan huruf impor ({size} MB)',
          fontsHint: 'Pastikan lisensinya boleh dibagikan.',
          friend: 'Untuk teman',
          share: 'Ekspor untuk dibagikan',
          shareHint: 'Lagu, lirik, waktu per kata, terjemahan, pilihan lirik, dan setelan waktu. Tanpa pengaturan, huruf, kunci, dan riwayat putar.',
          done: '{file} diekspor.',
          failed: 'Ekspor gagal: {message}',
        },
        import: {
          title: 'Impor',
          hint: 'Gabungkan file ekspor Inori Lyrics atau shared-data.json. Yang sudah ada di sini tidak ditimpa.',
          choose: 'Pilih file…',
          working: 'Menggabungkan…',
          done: 'Ditambahkan: {list}.',
          added: { songs: '{count} lagu', lyrics: '{count} lirik', timing: '{count} waktu per kata', voices: '{count} terjemahan dan cara baca',
            fonts: '{count} huruf' },
          addedOne: { songs: '1 lagu', lyrics: '1 lirik', timing: '1 waktu per kata', voices: '1 terjemahan atau cara baca', fonts: '1 huruf' },
          nothing: 'Tidak ada yang baru. Semuanya sudah ada di pustaka.',
          skipped: '{count} entri dilewati karena rusak.',
          skippedOne: '1 entri dilewati karena rusak.',
          invalid: 'File ini bukan ekspor Inori Lyrics yang bisa dibaca.',
          newer: 'File ini dari Inori Lyrics yang lebih baru. Perbarui ekstensinya dulu.',
          settings: 'Pakai juga pengaturan dari file ini',
        },
        clear: {
          title: 'Hapus data',
          hint: 'Ekspor dulu kalau ingin menyimpan salinan. Data versi lama tidak ikut terhapus.',
          what: {
            songs: 'Lagu: pilihan lirik, setelan waktu, dan warna per lagu',
            lyrics: 'Lirik yang tersimpan',
            timing: 'Waktu per kata',
            voices: 'Terjemahan dan cara baca',
            fonts: 'Huruf impor',
            caches: 'Cache pencarian dan Genius',
          },
          button: 'Hapus',
          confirm: 'Hapus? Tidak bisa dibatalkan.',
          yes: 'Ya, hapus',
          done: 'Dihapus.',
        },
      },
    },
    en: {
      data: {
        title: 'Data',
        intro: 'Every song you play is saved in this browser, with its lyrics, translations and timing.',
        library: 'Song library',
        loading: 'Reading the library…',
        unavailable: 'The song library cannot be opened in this browser.',
        count: {
          songs: 'Songs', lyrics: 'Lyrics', timing: 'Word timing', translations: 'Translations', romanizations: 'Readings',
          fonts: 'Imported fonts',
        },
        storage: 'Storage used',
        storageValue: '{size} MB',
        storageUnknown: 'The browser does not say',
        migration: 'Data from the old version',
        migrated: 'Moved into the library on {date}.',
        notMigrated: 'Not moved yet. It moves when the first song plays.',
        legacy: 'The library cannot be opened, so songs are kept the old way for now: {message}',
        lastError: 'Last failed save',
        noError: 'None',
        errorAt: '{message} ({date})',
        export: {
          title: 'Export',
          backup: 'Full backup',
          all: 'Export everything',
          allHint: 'Settings, your own themes and the whole library in one file. AI keys are not included.',
          fonts: 'Include imported fonts ({size} MB)',
          fontsHint: 'Make sure their licence allows sharing.',
          friend: 'For a friend',
          share: 'Export to share',
          shareHint: 'Songs, lyrics, timing, translations, lyric picks and offsets. No settings, fonts, keys or play history.',
          done: 'Exported {file}.',
          failed: 'Export failed: {message}',
        },
        import: {
          title: 'Import',
          hint: 'Merge an Inori Lyrics export or shared-data.json. Nothing already here is overwritten.',
          choose: 'Choose a file…',
          working: 'Merging…',
          done: 'Added: {list}.',
          added: { songs: '{count} songs', lyrics: '{count} lyrics', timing: '{count} word timings', voices: '{count} translations and readings',
            fonts: '{count} fonts' },
          addedOne: { songs: '1 song', lyrics: '1 lyric', timing: '1 word timing', voices: '1 translation or reading', fonts: '1 font' },
          nothing: 'Nothing new. Everything is already in the library.',
          skipped: '{count} damaged entries were skipped.',
          skippedOne: '1 damaged entry was skipped.',
          invalid: 'This isn’t a readable Inori Lyrics export.',
          newer: 'This file comes from a newer Inori Lyrics. Update the extension first.',
          settings: 'Also use the settings from this file',
        },
        clear: {
          title: 'Clear data',
          hint: 'Export first if you want to keep a copy. Data from the old version is not cleared.',
          what: {
            songs: 'Songs: lyric picks, timing and colours per song',
            lyrics: 'Saved lyrics',
            timing: 'Word timing',
            voices: 'Translations and readings',
            fonts: 'Imported fonts',
            caches: 'Search and Genius cache',
          },
          button: 'Clear',
          confirm: 'Clear? This can’t be undone.',
          yes: 'Yes, clear',
          done: 'Cleared.',
        },
      },
    },
  });

  const locale = () => InoriI18n.lang() === 'id' ? 'id-ID' : 'en';
  const number = value => new Intl.NumberFormat(locale()).format(value);
  const megabytes = bytes => new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 }).format(bytes / MB);
  const when = at => new Date(at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
  const today = () => {
    const now = new Date();
    return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  };

  // A library failure in words: the import's own cases, then the save errors.
  function failureText(error) {
    if (error?.code === 'invalid') return k('import.invalid');
    if (error?.code === 'version') return k('import.newer');
    if (error?.code === 'quota' || error?.code === 'blocked') return InoriOptions.errorText({ code: error.code });
    return k('unavailable');
  }
  const show = (slot, ok, text) => InoriOptions.showOutcome(slot, { ok, text });

  function download(file, data) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function render(container, ctx) {
    const { el, card, row } = ctx.ui;
    const changed = () => ctx.send({ type: 'INORI_LIBRARY_CHANGED' });

    /* ------------------------------------------------------------ status */

    const status = card({ title: k('library') }, el('p', { className: 'status-line', role: 'status', text: k('loading') }));
    const value = text => el('span', { className: 'status-line', text });

    async function readStatus() {
      // The worker opens (and on the first run fills) the library before it
      // answers, so the counts include the moved data.
      const health = await ctx.send({ type: 'INORI_LIBRARY_HEALTH' });
      const [{ [MIGRATED]: marker }, opened] = await Promise.all([
        chrome.storage.local.get(MIGRATED),
        ctx.library().then(api => api, error => ({ error })),
      ]);
      if (opened.error) return { health, marker, error: opened.error };
      const [counts, estimate] = await Promise.all([opened.counts(), opened.estimate().catch(() => null)]);
      return { health, marker, counts, estimate };
    }

    async function refresh() {
      let result;
      try { result = await readStatus(); } catch (error) { result = { error }; }
      const { health, marker, counts, estimate, error } = result;
      const title = status.querySelector('.card-title');
      const rows = [];
      if (error) rows.push(el('p', { className: 'error', role: 'alert', text: failureText(error) }));
      if (counts) {
        for (const name of ['songs', 'lyrics', 'timing', 'translations', 'romanizations', 'fonts']) {
          rows.push(row({ label: k('count.' + name), control: value(number(counts[name] ?? 0)) }).node);
        }
        rows.push(row({ label: k('storage'),
          control: value(estimate ? k('storageValue', { size: megabytes(estimate.usage) }) : k('storageUnknown')) }).node);
      }
      const moved = health?.ok && health.backend === 'legacy' && health.error
        ? k('legacy', { message: health.error.message })
        : marker?.at ? k('migrated', { date: when(marker.at) }) : k('notMigrated');
      rows.push(row({ label: k('migration'), control: value(moved) }).node);
      const failed = health?.ok && health.error ? k('errorAt', { message: health.error.message, date: when(health.error.at) }) : k('noError');
      rows.push(row({ label: k('lastError'), control: value(failed) }).node);
      status.replaceChildren(title, ...rows);
    }

    /* ------------------------------------------------------------ export */

    const exportSlot = ctx.ui.feedback();
    const withFonts = el('input', { type: 'checkbox', role: 'switch', className: 'switch' });
    const exportCard = card({ title: k('export.title') });

    async function exportFile(kind, button) {
      button.disabled = true;
      try {
        const api = await ctx.library();
        const data = kind === 'share' ? await api.exportShare()
          : await api.exportAll({ fonts: withFonts.checked, settings: ctx.settings });
        const file = `inori-${kind === 'share' ? 'share' : 'library'}-${today()}.json`;
        download(file, data);
        show(exportSlot, true, k('export.done', { file }));
      } catch (error) {
        show(exportSlot, false, k('export.failed', { message: failureText(error) }));
      } finally {
        button.disabled = false;
      }
    }

    async function buildExport() {
      const all = el('button', { type: 'button', className: 'btn btn-primary', text: k('export.all') });
      const share = el('button', { type: 'button', className: 'btn', text: k('export.share') });
      all.addEventListener('click', () => exportFile('all', all));
      share.addEventListener('click', () => exportFile('share', share));
      const rows = [row({ label: k('export.backup'), hint: k('export.allHint'), control: all }).node];
      // The font switch is offered only when there are fonts to take along.
      const fonts = await ctx.library().then(api => api.listFonts()).catch(() => []);
      if (fonts.length) {
        const size = fonts.reduce((sum, font) => sum + (font.size || 0), 0);
        const id = 'data-export-fonts';
        withFonts.id = id;
        const built = row({ label: k('export.fonts', { size: megabytes(size) }), hint: k('export.fontsHint'), control: withFonts, labelFor: id });
        if (built.hintId) withFonts.setAttribute('aria-describedby', built.hintId);
        rows.push(built.node);
      }
      rows.push(row({ label: k('export.friend'), hint: k('export.shareHint'), control: share }).node);
      exportCard.replaceChildren(exportCard.querySelector('.card-title'), ...rows, exportSlot);
    }

    /* ------------------------------------------------------------ import */

    const importSlot = ctx.ui.feedback();
    const settingsSlot = ctx.ui.feedback();
    const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true });
    const choose = el('button', { type: 'button', className: 'btn', text: k('import.choose'), onclick: () => picker.click() });
    const useSettings = el('button', { type: 'button', className: 'btn btn-quiet', text: k('import.settings') });
    const settingsRow = el('div', { className: 'actions', hidden: true }, useSettings, settingsSlot);
    let importedSettings = null;
    useSettings.addEventListener('click', async () => {
      const result = await ctx.save(importedSettings, settingsSlot);
      if (result.ok) useSettings.disabled = true;
    });

    picker.addEventListener('change', async () => {
      const file = picker.files?.[0];
      picker.value = '';
      if (!file) return;
      choose.disabled = true;
      settingsRow.hidden = true;
      importSlot.className = 'feedback';
      importSlot.textContent = k('import.working');
      try {
        // importData reads the text too; parsed here for the settings a full export carries.
        let data;
        try { data = JSON.parse(await file.text()); } catch { data = null; }
        const written = await (await ctx.library()).importData(data, { identity: InoriSites.identity });
        await changed();
        // Only what came in, each count in its own wording for exactly one.
        const added = ADDED.filter(name => written[name] > 0)
          .map(name => written[name] === 1 ? k('import.addedOne.' + name) : k('import.added.' + name, { count: number(written[name]) }));
        const parts = [added.length ? k('import.done', { list: added.join(', ') }) : k('import.nothing')];
        if (written.skipped) parts.push(k(written.skipped === 1 ? 'import.skippedOne' : 'import.skipped', { count: number(written.skipped) }));
        show(importSlot, true, parts.join(' '));
        // A new AI address comes only through Save in the AI section, which
        // asks for access to its host; a file never moves where keys go.
        importedSettings = data?.kind === 'full' && data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
          ? Object.fromEntries(Object.entries(data.settings).filter(([key]) => key !== 'ai')) : null;
        useSettings.disabled = false;
        settingsRow.hidden = !importedSettings;
        void refresh();
      } catch (error) {
        show(importSlot, false, failureText(error));
      } finally {
        choose.disabled = false;
      }
    });

    const importCard = card({ title: k('import.title'), hint: k('import.hint') },
      el('div', { className: 'actions' }, choose, picker, importSlot), settingsRow);

    /* ------------------------------------------------------------- clear */

    function clearRow(kind, stores) {
      const start = el('button', { type: 'button', className: 'btn btn-quiet', text: k('clear.button') });
      const yes = el('button', { type: 'button', className: 'btn btn-primary', text: k('clear.yes') });
      const no = el('button', { type: 'button', className: 'btn btn-quiet', text: t('common.cancel') });
      const confirm = el('span', { className: 'actions', hidden: true }, el('span', { className: 'status-line', text: k('clear.confirm') }), yes, no);
      const { node, slot } = row({ label: k('clear.what.' + kind), control: el('span', { className: 'actions' }, start, confirm) });
      const ask = asking => {
        start.hidden = asking;
        confirm.hidden = !asking;
        (asking ? no : start).focus();
      };
      start.addEventListener('click', () => ask(true));
      no.addEventListener('click', () => ask(false));
      yes.addEventListener('click', async () => {
        yes.disabled = true;
        try {
          const api = await ctx.library();
          for (const store of stores) await api.clear(store);
          await changed();
          show(slot, true, k('clear.done'));
          void refresh();
        } catch (error) {
          show(slot, false, failureText(error));
        } finally {
          yes.disabled = false;
          ask(false);
        }
      });
      return node;
    }

    const clearCard = card({ title: k('clear.title'), hint: k('clear.hint') }, KINDS.map(([kind, stores]) => clearRow(kind, stores)));

    container.append(status, exportCard, importCard, clearCard);
    void refresh();
    void buildExport();
  }

  InoriOptions.section({
    id: 'data', order: 50, title: 'options.data.title', intro: 'options.data.intro',
    render(container, ctx) { container.append(ctx.ui.el('div', { 'data-mount': 'data' })); },
  });
  InoriOptions.mount('data', render);
})();
