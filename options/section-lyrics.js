/* Settings, Lirik dan terjemahan: the translation language and service,
   which lines show, whether the AI reads and recognises titles, the DeepL
   connection, the re-check of saved songs and the health of every source.
   DeepL is offered only where the worker reports the local bridge
   configured, so copies shared with friends never show it, unless it is the
   saved choice: then it stays visible so the viewer sees what is chosen. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.lyrics.' + key, vars);
  const PROVIDERS = Object.freeze(['deepl', 'google', 'ai', 'off']);
  const SOURCES = Object.freeze(['lrclib', 'apple', 'paxsenix', 'unison', 'lyricsplus', 'genius', 'google', 'deepl', 'ai']);
  const SOURCE_NAMES = Object.freeze({ lrclib: 'LRCLIB', apple: 'Apple Music', paxsenix: 'Paxsenix', unison: 'Unison',
    lyricsplus: 'LyricsPlus', genius: 'Genius', deepl: 'DeepL' });
  const FAILURES = Object.freeze(['timeout', 'http', 'network', 'format']);
  const RECHECK_POLL_MS = 2000;

  InoriI18n.define('options', {
    id: {
      lyrics: {
        title: 'Lirik dan terjemahan',
        language: {
          title: 'Bahasa terjemahan',
          label: 'Bahasa',
          deeplMissing: 'DeepL belum mendukung bahasa ini. Terjemahan pakai AI kalau sudah diatur, atau Google Translate.',
        },
        provider: {
          title: 'Layanan terjemahan',
          deepl: { name: 'DeepL', hint: 'Pakai koneksi DeepL Inori di komputer ini.',
            unpaired: 'Belum dipasangkan di browser ini. Pilih layanan lain, atau jalankan penyiapan lokal.' },
          google: { name: 'Google Translate' },
          ai: { name: 'AI · {provider}', nameModel: 'AI · {provider} ({model})',
            hint: 'Membaca seluruh lagu dulu supaya artinya pas. Diatur di bagian AI.' },
          off: { name: 'Tanpa terjemahan' },
        },
        linesTitle: 'Baris yang tampil',
        romanization: { label: 'Cara baca', hint: 'Romaji, pinyin, dan tulisan Latin lain.' },
        translation: 'Terjemahan',
        llm: {
          label: 'AI untuk cara baca dan judul lagu',
          hint: 'Kalau dimatikan, cara baca memakai Google Latin dan judul tidak dikenali otomatis.',
        },
        deepl: {
          title: 'Koneksi DeepL',
          checking: 'Memeriksa koneksi…',
          readyChip: 'Siap',
          waiting: 'Layanan DeepL Inori di komputer ini belum aktif.',
          waitingChip: 'Belum aktif',
          check: 'Periksa lagi',
        },
        recheck: {
          title: 'Lagu tersimpan',
          intro: 'Diperiksa ulang otomatis setiap ekstensi diperbarui, dan memakai versi per kata kalau ada.',
          button: 'Periksa ulang',
          starting: 'Memeriksa ulang…',
          running: 'Memeriksa ulang… {checked} dari {total} lagu.',
          last: 'Terakhir diperiksa {when}: {total} lagu.',
          lastOne: 'Terakhir diperiksa {when}: 1 lagu.',
          upgraded: '{count} lagu sekarang memakai versi yang lebih baik (per kata atau Apple Music).',
          upgradedOne: '1 lagu sekarang memakai versi yang lebih baik (per kata atau Apple Music).',
          none: 'Belum ada versi yang lebih baik.',
          unreachable: '{count} lagu belum bisa diperiksa karena sumbernya sedang tidak bisa dihubungi.',
          unreachableOne: '1 lagu belum bisa diperiksa karena sumbernya sedang tidak bisa dihubungi.',
        },
        sources: {
          title: 'Sumber dan layanan',
          check: 'Periksa sumber',
          checking: 'Memeriksa sumber…',
          ok: 'Lancar',
          failing: 'Bermasalah',
          unknown: 'Belum dicek',
          google: 'Google Translate',
          ai: 'AI',
          lastOk: 'Terakhir berhasil {when}.',
          never: 'Belum dipakai sejak browser dibuka.',
          failed: 'Gagal {count} kali berturut-turut, terakhir {when}: {reason}.',
          failedOne: 'Gagal sekali, {when}: {reason}.',
          reason: {
            timeout: 'tidak menjawab tepat waktu',
            http: 'menjawab dengan error HTTP {status}',
            network: 'tidak bisa dihubungi',
            format: 'jawabannya tidak bisa dibaca',
          },
        },
      },
    },
    en: {
      lyrics: {
        title: 'Lyrics and translation',
        language: {
          title: 'Translation language',
          label: 'Language',
          deeplMissing: 'DeepL doesn’t support this language yet. Translations use the AI if it’s set up, otherwise Google Translate.',
        },
        provider: {
          title: 'Translation service',
          deepl: { name: 'DeepL', hint: 'Uses the Inori DeepL connection on this computer.',
            unpaired: 'Not paired in this browser. Choose another service, or run the local setup.' },
          google: { name: 'Google Translate' },
          ai: { name: 'AI · {provider}', nameModel: 'AI · {provider} ({model})',
            hint: 'Reads the whole song first so the meaning fits. Set up in the AI section.' },
          off: { name: 'No translation' },
        },
        linesTitle: 'Lines shown',
        romanization: { label: 'Reading', hint: 'Romaji, pinyin and other Latin-letter versions.' },
        translation: 'Translation',
        llm: {
          label: 'AI for readings and song titles',
          hint: 'When off, readings come from Google Latin and titles aren’t recognised automatically.',
        },
        deepl: {
          title: 'DeepL connection',
          checking: 'Checking the connection…',
          readyChip: 'Ready',
          waiting: 'The Inori DeepL service on this computer isn’t running.',
          waitingChip: 'Not running',
          check: 'Check again',
        },
        recheck: {
          title: 'Saved songs',
          intro: 'Checked again automatically after each update, in case a word-timed version is now available.',
          button: 'Check again',
          starting: 'Checking again…',
          running: 'Checking again… song {checked} of {total}.',
          last: 'Last checked {when}: {total} songs.',
          lastOne: 'Last checked {when}: 1 song.',
          upgraded: '{count} songs now use a better version (word-timed or Apple Music).',
          upgradedOne: '1 song now uses a better version (word-timed or Apple Music).',
          none: 'No better versions yet.',
          unreachable: '{count} songs weren’t checked because their source can’t be reached right now.',
          unreachableOne: '1 song wasn’t checked because its source can’t be reached right now.',
        },
        sources: {
          title: 'Sources and services',
          check: 'Check sources',
          checking: 'Checking the sources…',
          ok: 'Working',
          failing: 'Failing',
          unknown: 'Not checked',
          google: 'Google Translate',
          ai: 'AI',
          lastOk: 'Last worked {when}.',
          never: 'Not used since the browser started.',
          failed: 'Failed {count} times in a row. Last {when}: {reason}.',
          failedOne: 'Failed once, {when}: {reason}.',
          reason: {
            timeout: 'did not answer in time',
            http: 'answered with HTTP error {status}',
            network: 'could not be reached',
            format: 'its answer could not be read',
          },
        },
      },
    },
  });

  const locale = () => InoriI18n.lang() === 'id' ? 'id-ID' : 'en';
  const when = at => new Date(at).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });

  // A language in the interface language, with its own name beside it.
  function languageLabel(code) {
    const named = (lang, of) => {
      try { return new Intl.DisplayNames([lang], { type: 'language' }).of(of) || ''; } catch { return ''; }
    };
    const capital = (text, lang) => text ? text[0].toLocaleUpperCase(lang) + text.slice(1) : '';
    const local = capital(named(InoriI18n.lang(), code), InoriI18n.lang()) || InoriAI.LANGUAGES[code].name;
    const own = capital(named(code, code), code);
    return own && own !== local ? `${local} · ${own}` : local;
  }

  function languageCard(ctx) {
    const { el } = ctx.ui;
    const slot = ctx.ui.feedback();
    const select = el('select', { className: 'field', id: 'lyrics-language' },
      InoriSettings.TARGET_LANGS.map(code => el('option', { value: code, text: languageLabel(code) })));
    const note = el('p', { className: 'row-hint', text: k('language.deeplMissing') });
    select.addEventListener('change', () => ctx.save({ targetLang: select.value }, slot));
    const sync = settings => {
      select.value = settings.targetLang;
      note.hidden = settings.provider !== 'deepl' || !!InoriAI.LANGUAGES[settings.targetLang]?.deepl;
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    return ctx.ui.card({ title: k('language.title'), aside: slot },
      el('div', { className: 'stack' }, el('label', { className: 'row-label', for: 'lyrics-language', text: k('language.label') }), select, note));
  }

  // Translation service as radio rows. DeepL shows once the bridge answers,
  // or while it is the saved choice. Only DeepL and the AI carry a hint.
  const HINTED = new Set(['deepl', 'ai']);
  function providerCard(ctx) {
    const { el } = ctx.ui;
    const slot = ctx.ui.feedback();
    let paired = false;
    const items = new Map(PROVIDERS.map(value => {
      const input = el('input', { type: 'radio', name: 'provider', value });
      input.addEventListener('change', () => { if (input.checked) ctx.save({ provider: value }, slot); });
      const name = el('span', { className: 'provider-name', text: k(`provider.${value}.name`) });
      const hint = HINTED.has(value) ? el('span', { className: 'provider-hint', text: k(`provider.${value}.hint`) }) : null;
      const item = el('label', { className: 'list-item' }, input, el('span', {}, name, hint));
      return [value, { item, input, name, hint }];
    }));
    const sync = settings => {
      for (const [value, { input }] of items) input.checked = value === settings.provider;
      const deepl = items.get('deepl');
      deepl.item.hidden = !paired && settings.provider !== 'deepl';
      deepl.hint.textContent = k(paired ? 'provider.deepl.hint' : 'provider.deepl.unpaired');
      const { model } = InoriAI.connection(settings.ai);
      items.get('ai').name.textContent = k(model ? 'provider.ai.nameModel' : 'provider.ai.name',
        { provider: InoriAI.displayName(settings.ai), model });
    };
    sync(ctx.settings);
    ctx.onSettings(sync);
    const node = ctx.ui.card({ title: k('provider.title'), aside: slot },
      el('div', { className: 'list stack', role: 'radiogroup', 'aria-label': k('provider.title') },
        [...items.values()].map(({ item }) => item)));
    return { node, showDeepl: shown => { paired = shown; sync(ctx.settings); } };
  }

  function linesCard(ctx) {
    const { ui } = ctx;
    return ui.card({ title: k('linesTitle') },
      ui.switchRow({ label: k('romanization.label'), hint: k('romanization.hint'),
        get: settings => settings.romanization !== false, patch: romanization => ({ romanization }) }),
      ui.switchRow({ label: k('translation'),
        get: settings => settings.translation !== false, patch: translation => ({ translation }) }),
      ui.switchRow({ label: k('llm.label'), hint: k('llm.hint'),
        get: settings => settings.llm !== false, patch: llm => ({ llm }) }));
  }

  // The card appears only once the worker says the bridge is configured.
  function deeplCard(ctx, onConfigured) {
    const { el } = ctx.ui;
    const chip = el('span', { className: 'chip', hidden: true });
    const text = el('p', { className: 'status-line', role: 'status' });
    const button = el('button', { type: 'button', className: 'btn', text: k('deepl.check') });
    const node = ctx.ui.card({ title: k('deepl.title'), aside: chip }, text, el('div', { className: 'actions' }, button));
    node.hidden = true;
    async function check() {
      button.disabled = true;
      chip.hidden = true;
      text.hidden = false;
      text.textContent = k('deepl.checking');
      const status = await ctx.send({ type: 'INORI_GET_STATUS' });
      button.disabled = false;
      const configured = status?.ok === true && status.configured === true;
      node.hidden = !configured;
      onConfigured(configured);
      if (!configured) return;
      const ready = status.ready === true;
      chip.className = 'chip ' + (ready ? 'chip-ok' : 'chip-note');
      chip.textContent = k(ready ? 'deepl.readyChip' : 'deepl.waitingChip');
      chip.hidden = false;
      // Ready, the chip says it all.
      text.hidden = ready;
      text.textContent = ready ? '' : k('deepl.waiting');
    }
    button.addEventListener('click', check);
    return { node, check };
  }

  // The key of a count's sentence: its own wording for exactly one.
  const counted = (key, count) => count === 1 ? key + 'One' : key;

  function describeRecheck(status, running) {
    if (!status) return null;
    const total = status.total || 0;
    if (running) return k('recheck.running', { checked: status.checked || 0, total });
    if (!Number.isFinite(status.at)) return null;
    return [
      k(counted('recheck.last', total), { when: when(status.at), total }),
      status.upgraded ? k(counted('recheck.upgraded', status.upgraded), { count: status.upgraded }) : k('recheck.none'),
      status.unreachable ? k(counted('recheck.unreachable', status.unreachable), { count: status.unreachable }) : '',
    ].filter(Boolean).join(' ');
  }

  function recheckCard(ctx) {
    const { el } = ctx.ui;
    const text = el('p', { className: 'status-line', role: 'status', text: k('recheck.intro') });
    const button = el('button', { type: 'button', className: 'btn', text: k('recheck.button') });
    let timer = 0;
    // Polls while a run is going; stops once the page has been rebuilt.
    async function show() {
      const reply = await ctx.send({ type: 'INORI_GET_RECHECK' });
      if (!text.isConnected) return;
      const running = reply?.running === true || reply?.status?.running === true;
      const described = describeRecheck(reply?.status, running);
      if (described) text.textContent = described;
      text.className = 'status-line';
      button.disabled = running;
      clearTimeout(timer);
      if (running) timer = setTimeout(show, RECHECK_POLL_MS);
    }
    button.addEventListener('click', async () => {
      button.disabled = true;
      text.textContent = k('recheck.starting');
      const reply = await ctx.send({ type: 'INORI_RECHECK_SAVED' });
      if (reply?.ok === true) { show(); return; }
      button.disabled = false;
      text.className = 'error';
      text.textContent = InoriOptions.errorText(reply?.error);
    });
    show();
    return ctx.ui.card({ title: k('recheck.title') }, text, el('div', { className: 'actions' }, button));
  }

  // One row per source: its name, what last happened, and a chip.
  function sourceRow(ctx, id, health) {
    const { el } = ctx.ui;
    const name = SOURCE_NAMES[id] || k('sources.' + id);
    const state = health?.ok === true ? 'ok' : health?.ok === false ? 'failing' : 'unknown';
    const error = health?.lastError;
    const detail = state === 'failing' && error
      ? k(counted('sources.failed', health.failures || 1), { count: health.failures || 1, when: when(error.at),
        reason: k('sources.reason.' + (FAILURES.includes(error.code) ? error.code : 'network'), { status: error.status }) })
      : health?.lastOk ? k('sources.lastOk', { when: when(health.lastOk) }) : k('sources.never');
    return el('div', { className: 'row' },
      el('div', {}, el('span', { className: 'row-label', text: name }), el('p', { className: 'row-hint', text: detail })),
      el('span', { className: 'chip' + (state === 'ok' ? ' chip-ok' : state === 'failing' ? ' chip-warn' : ''), text: k('sources.' + state) }));
  }

  function sourcesCard(ctx) {
    const { el } = ctx.ui;
    const button = el('button', { type: 'button', className: 'btn', text: k('sources.check') });
    const status = el('p', { className: 'status-line', role: 'status' });
    const heading = el('h3', { className: 'card-title', text: k('sources.title') });
    const actions = el('div', { className: 'actions' }, button);
    const node = el('section', { className: 'card' }, heading, actions, status);
    // Rows sit directly in the card, where the card's row rules apply.
    const fill = sources => node.replaceChildren(heading,
      ...SOURCES.map(id => sourceRow(ctx, id, sources?.[id])), actions, status);
    async function load(type) {
      const reply = await ctx.send({ type });
      if (!node.isConnected) return;
      if (reply?.ok === true) { fill(reply.sources); status.textContent = ''; status.className = 'status-line'; }
      else { status.textContent = InoriOptions.errorText(reply?.error); status.className = 'error'; }
    }
    button.addEventListener('click', async () => {
      button.disabled = true;
      status.textContent = k('sources.checking');
      status.className = 'status-line';
      await load('INORI_CHECK_SOURCES');
      button.disabled = false;
    });
    fill(null);
    load('INORI_GET_SOURCES');
    return node;
  }

  InoriOptions.section({
    id: 'lirik', order: 20, title: 'options.lyrics.title',
    render(container, ctx) {
      const providers = providerCard(ctx);
      const deepl = deeplCard(ctx, providers.showDeepl);
      container.append(languageCard(ctx), providers.node, linesCard(ctx), deepl.node, recheckCard(ctx), sourcesCard(ctx));
      deepl.check();
    },
  });
})();
