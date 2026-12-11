/* Settings, AI: the provider that reads and translates (any OpenAI-
   compatible service or Claude), its address and model, and its API key.
   Keys go to the worker only and are never shown again; the page learns only
   whether a preset has the viewer's own key, the key shipped with this copy,
   or none. Saving asks the browser for permission to reach an address the
   manifest does not cover. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.ai.' + key, vars);
  // The worker's own limit (INORI_AI_SET_KEY).
  const MAX_KEY_LENGTH = 512;
  const RELIST_DELAY_MS = 600;

  InoriI18n.define('options', {
    id: {
      ai: {
        title: 'AI',
        intro: 'Pakai layanan yang kamu punya kuncinya, atau server AI di komputer ini.',
        provider: {
          title: 'Penyedia',
          label: 'Layanan',
          local: '{name} (di komputer ini)',
          custom: 'Alamat lain',
          format: 'Format API',
          formatHint: 'Hampir semua layanan memakai format OpenAI. Pilih Claude kalau kuncimu dari Anthropic.',
          formatOpenai: 'Kompatibel OpenAI',
          formatClaude: 'Claude (Anthropic)',
          address: 'Alamat dasar',
          addressNeeded: 'Isi alamat dasar server ini dulu.',
          addressInvalid: 'Alamat harus diawali https://, atau http:// untuk localhost dan 127.0.0.1.',
          model: 'Model',
          modelPlaceholder: 'Nama model',
          modelsLoading: 'Memuat daftar model…',
          models: '{count} model di daftar.',
          modelsOne: '1 model di daftar.',
          modelsWaiting: 'Daftar model muncul setelah kunci API tersimpan.',
          save: 'Simpan',
          test: 'Tes koneksi',
          testing: 'Menguji koneksi…',
          passed: 'Tersambung. {model} menjawab dalam {seconds} detik.',
          permissionDenied: 'Penyedia belum disimpan karena izin ke {host} ditolak. Tekan Simpan lagi, lalu pilih Izinkan.',
        },
        key: {
          title: 'Kunci API',
          hint: 'Disimpan hanya di browser ini, tidak pernah dikirim ke situs yang kamu buka, dan tidak ditampilkan lagi setelah disimpan.',
          label: 'Kunci API {provider}',
          placeholder: 'Tempel kunci API',
          save: 'Simpan kunci',
          remove: 'Hapus kunci',
          empty: 'Tempel kuncinya dulu.',
          tooLong: 'Kunci ini terlalu panjang. Periksa lagi yang kamu tempel.',
          own: 'Kunci milikmu untuk {provider} tersimpan.',
          embedded: 'Memakai kunci bawaan. Tempel kunci sendiri untuk menggantinya.',
          none: 'Belum ada kunci untuk {provider}.',
          optional: '{provider} di komputer ini tidak perlu kunci, kecuali servernya memintanya.',
          savedNow: 'Kunci tersimpan.',
          removedNow: 'Kunci dihapus.',
        },
        notes: {
          title: 'Privasi',
          lines: 'Penyedia pilihanmu hanya menerima baris lirik (untuk cara baca dan terjemahan) serta judul video dan nama kanal (untuk mengenali lagu). Tidak ada data lain.',
        },
      },
    },
    en: {
      ai: {
        title: 'AI',
        intro: 'Use a service you have a key for, or an AI server on this computer.',
        provider: {
          title: 'Provider',
          label: 'Service',
          local: '{name} (on this computer)',
          custom: 'Another address',
          format: 'API format',
          formatHint: 'Most services use the OpenAI format. Choose Claude if your key is from Anthropic.',
          formatOpenai: 'OpenAI-compatible',
          formatClaude: 'Claude (Anthropic)',
          address: 'Base address',
          addressNeeded: 'Fill in the base address of this server first.',
          addressInvalid: 'The address must start with https://, or http:// for localhost and 127.0.0.1.',
          model: 'Model',
          modelPlaceholder: 'Model name',
          modelsLoading: 'Loading the model list…',
          models: '{count} models in the list.',
          modelsOne: '1 model in the list.',
          modelsWaiting: 'The model list appears once an API key is saved.',
          save: 'Save',
          test: 'Test connection',
          testing: 'Testing the connection…',
          passed: 'Connected. {model} answered in {seconds} seconds.',
          permissionDenied: 'The provider was not saved because access to {host} was denied. Press Save again, then choose Allow.',
        },
        key: {
          title: 'API key',
          hint: 'Stored only in this browser, never sent to the sites you visit, and not shown again once saved.',
          label: '{provider} API key',
          placeholder: 'Paste the API key',
          save: 'Save key',
          remove: 'Remove key',
          empty: 'Paste the key first.',
          tooLong: 'This key is too long. Check what you pasted.',
          own: 'Your own key for {provider} is saved.',
          embedded: 'Using the built-in key. Paste your own to replace it.',
          none: 'There is no key for {provider} yet.',
          optional: '{provider} on this computer needs no key unless the server asks for one.',
          savedNow: 'Key saved.',
          removedNow: 'Key removed.',
        },
        notes: {
          title: 'Privacy',
          lines: 'Your provider only receives the lyric lines (for readings and translation) and the video title and channel name (to recognise a song). Nothing else.',
        },
      },
    },
  });

  const presetLabel = item => item.id === 'custom' ? k('provider.custom') : item.key ? item.name : k('provider.local', { name: item.name });
  const plainAi = ai => ({ kind: ai.kind, preset: ai.preset, baseUrl: ai.baseUrl || '', model: ai.model || '' });

  InoriOptions.section({
    id: 'ai', order: 30, title: 'options.ai.title', intro: 'options.ai.intro',
    render(container, ctx) {
      const { el } = ctx.ui;
      let draft = plainAi(ctx.settings.ai);
      let keySource = 'none';
      let listTicket = 0;
      let relistTimer = 0;
      const ids = { preset: 'ai-preset', address: 'ai-address', model: 'ai-model', models: 'ai-models', key: 'ai-key' };
      const field = (label, control, id) => el('div', { className: 'stack' },
        el('label', { className: 'row-label', for: id, text: label }), control);
      const line = () => el('p', { className: 'status-line', role: 'status' });
      const show = (node, text, failed = false) => {
        node.textContent = text;
        node.className = failed ? 'error' : 'status-line';
      };
      const showList = (text, failed = false) => {
        modelStatus.textContent = text;
        modelStatus.className = failed ? 'error' : 'row-hint';
      };

      /* ----------------------------------------------------------- provider */

      const presetSelect = el('select', { className: 'field', id: ids.preset },
        InoriAI.PRESETS.map(item => el('option', { value: item.id, text: presetLabel(item) })));
      const format = ctx.ui.segmented([['openai', k('provider.formatOpenai')], ['claude', k('provider.formatClaude')]],
        kind => { draft.kind = kind; draftChanged(); }, { label: k('provider.format') });
      const formatBlock = el('div', { className: 'stack' }, el('span', { className: 'row-label', text: k('provider.format') }), format.node,
        el('p', { className: 'row-hint', text: k('provider.formatHint') }));
      const address = el('input', { type: 'url', className: 'field', id: ids.address, spellcheck: 'false', autocomplete: 'off' });
      const model = el('input', { type: 'text', className: 'field', id: ids.model, list: ids.models, spellcheck: 'false',
        autocomplete: 'off', placeholder: k('provider.modelPlaceholder') });
      const modelList = el('datalist', { id: ids.models });
      const modelStatus = el('p', { className: 'row-hint', role: 'status' });
      const saveButton = el('button', { type: 'button', className: 'btn btn-primary', text: k('provider.save') });
      const testButton = el('button', { type: 'button', className: 'btn', text: k('provider.test') });
      const saveSlot = ctx.ui.feedback();
      const result = line();

      /* ---------------------------------------------------------------- key */

      const keyLabel = el('label', { className: 'row-label', for: ids.key });
      const keyInput = el('input', { type: 'password', className: 'field', id: ids.key, autocomplete: 'off', spellcheck: 'false',
        placeholder: k('key.placeholder') });
      const keySave = el('button', { type: 'submit', className: 'btn btn-primary', text: k('key.save') });
      const keyRemove = el('button', { type: 'button', className: 'btn', text: k('key.remove') });
      const keyStatus = line();
      const keyForm = el('form', { className: 'stack' }, keyLabel, keyInput, el('div', { className: 'actions' }, keySave, keyRemove));

      const name = () => InoriAI.displayName(draft);

      function syncForm() {
        const preset = InoriAI.presetOf(draft.preset);
        presetSelect.value = draft.preset;
        formatBlock.hidden = draft.preset !== 'custom';
        format.set(draft.kind);
        // A field being typed in keeps what is typed.
        if (document.activeElement !== address) address.value = draft.baseUrl;
        address.placeholder = preset.baseUrl || 'https://';
        if (document.activeElement !== model) model.value = draft.model;
        keyLabel.textContent = k('key.label', { provider: name() });
      }

      function showKey(source, justNow = '') {
        keySource = source;
        const needed = InoriAI.needsKey(draft);
        keyRemove.disabled = source !== 'own';
        show(keyStatus, justNow || (source === 'own' ? k('key.own', { provider: name() }) : source === 'embedded' ? k('key.embedded')
          : needed ? k('key.none', { provider: name() }) : k('key.optional', { provider: name() })));
      }

      async function refreshKey(justNow) {
        const reply = await ctx.send({ type: 'INORI_GET_AI_STATUS', config: draft });
        if (reply?.ok === true) showKey(reply.keySource, justNow);
        else show(keyStatus, InoriOptions.errorText(reply?.error), true);
      }

      // The automatic model list; only the newest request may fill it.
      async function listModels() {
        const ticket = ++listTicket;
        modelList.replaceChildren();
        const typed = keyInput.value.trim();
        if (InoriAI.needsKey(draft) && keySource === 'none' && !typed) { showList(k('provider.modelsWaiting')); return; }
        showList(k('provider.modelsLoading'));
        const reply = await ctx.send({ type: 'INORI_AI_MODELS', config: draft, ...(typed ? { key: typed } : {}) });
        if (ticket !== listTicket) return;
        if (reply?.ok !== true) { showList(InoriOptions.errorText(reply?.error), true); return; }
        modelList.replaceChildren(...reply.models.map(item => el('option', { value: item.id, label: item.name === item.id ? null : item.name })));
        showList(k(reply.models.length === 1 ? 'provider.modelsOne' : 'provider.models', { count: reply.models.length }));
      }

      async function draftChanged() {
        syncForm();
        show(result, '');
        await refreshKey();
        await listModels();
      }

      presetSelect.addEventListener('change', () => {
        const preset = InoriAI.presetOf(presetSelect.value);
        // Back on the saved preset, its saved address and model return.
        draft = preset.id === ctx.settings.ai.preset ? plainAi(ctx.settings.ai)
          : { kind: preset.id === 'custom' ? 'openai' : preset.kind, preset: preset.id, baseUrl: preset.baseUrl, model: preset.model };
        draftChanged();
      });
      address.addEventListener('input', () => {
        draft.baseUrl = address.value.trim();
        clearTimeout(relistTimer);
        relistTimer = setTimeout(() => { if (address.isConnected) draftChanged(); }, RELIST_DELAY_MS);
      });
      model.addEventListener('input', () => { draft.model = model.value.trim(); });

      // The address to save: the preset's when left empty; null when invalid.
      function addressToSave() {
        const typed = address.value.trim();
        if (!typed) return InoriAI.presetOf(draft.preset).baseUrl || null;
        return InoriSettings.cleanBaseUrl(typed) || null;
      }

      // Asks for the host permission of an address the manifest lacks; it
      // must run within the click that saves.
      async function allowed(baseUrl) {
        const pattern = InoriAI.originPattern(baseUrl);
        if (chrome.runtime.getManifest().host_permissions?.includes(pattern)) return true;
        try {
          if (await chrome.permissions.contains({ origins: [pattern] })) return true;
          return await chrome.permissions.request({ origins: [pattern] });
        } catch { return false; }
      }

      saveButton.addEventListener('click', async () => {
        const baseUrl = addressToSave();
        if (!baseUrl) {
          InoriOptions.showOutcome(saveSlot, { ok: false, text: k(address.value.trim() ? 'provider.addressInvalid' : 'provider.addressNeeded') });
          return;
        }
        saveButton.disabled = true;
        const granted = await allowed(baseUrl);
        if (!granted) {
          saveButton.disabled = false;
          InoriOptions.showOutcome(saveSlot, { ok: false, text: k('provider.permissionDenied', { host: InoriAI.hostOf(baseUrl) }) });
          return;
        }
        draft = { ...draft, baseUrl, model: model.value.trim() };
        await ctx.save({ ai: { ...draft } }, saveSlot);
        saveButton.disabled = false;
      });

      testButton.addEventListener('click', async () => {
        testButton.disabled = true;
        show(result, k('provider.testing'));
        const typed = keyInput.value.trim();
        const config = { ...draft, baseUrl: addressToSave() || draft.baseUrl, model: model.value.trim() };
        const reply = await ctx.send({ type: 'INORI_AI_TEST', config, ...(typed ? { key: typed } : {}) });
        testButton.disabled = false;
        if (reply?.ok === true) {
          const seconds = new Intl.NumberFormat(InoriI18n.lang() === 'id' ? 'id-ID' : 'en', { maximumFractionDigits: 1 }).format(reply.ms / 1000);
          show(result, k('provider.passed', { model: reply.model, seconds }));
        } else show(result, InoriOptions.errorText(reply?.error), true);
      });

      keyForm.addEventListener('submit', async event => {
        event.preventDefault();
        const key = keyInput.value.trim();
        if (!key) { show(keyStatus, k('key.empty'), true); return; }
        if (key.length > MAX_KEY_LENGTH) { show(keyStatus, k('key.tooLong'), true); return; }
        keySave.disabled = true;
        const reply = await ctx.send({ type: 'INORI_AI_SET_KEY', preset: draft.preset, key, config: draft });
        keySave.disabled = false;
        if (reply?.ok !== true) { show(keyStatus, InoriOptions.errorText(reply?.error), true); return; }
        keyInput.value = '';
        showKey(reply.keySource, k('key.savedNow'));
        listModels();
      });
      keyRemove.addEventListener('click', async () => {
        keyRemove.disabled = true;
        const reply = await ctx.send({ type: 'INORI_AI_SET_KEY', preset: draft.preset, key: '', config: draft });
        if (reply?.ok !== true) { keyRemove.disabled = false; show(keyStatus, InoriOptions.errorText(reply?.error), true); return; }
        showKey(reply.keySource, k('key.removedNow'));
        listModels();
      });

      // A change saved elsewhere, or this page's own save, becomes the form.
      ctx.onSettings((next, previous) => {
        const before = previous?.ai;
        if (before && ['kind', 'preset', 'baseUrl', 'model'].every(part => next.ai[part] === before[part])) return;
        draft = plainAi(next.ai);
        draftChanged();
      });

      container.append(
        ctx.ui.card({ title: k('provider.title'), aside: saveSlot },
          field(k('provider.label'), presetSelect, ids.preset),
          formatBlock,
          field(k('provider.address'), address, ids.address),
          field(k('provider.model'), model, ids.model),
          modelList, modelStatus,
          el('div', { className: 'actions' }, saveButton, testButton),
          result),
        ctx.ui.card({ title: k('key.title'), hint: k('key.hint') }, keyForm, keyStatus),
        ctx.ui.card({ title: k('notes.title'), hint: k('notes.lines') }));
      draftChanged();
    },
  });
})();
