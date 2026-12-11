/* Inori Lyrics: the content controller. It finds the adapter of the site it
   runs on, follows the song the site plays, asks the worker for its lyrics
   and keeps the view (content/panel.js), its place on the page
   (content/layout.js) and the annotations in step with the song and the
   settings. A site switched off in the settings leaves it dormant: nothing
   is added to the page until the site is switched on again. */
(() => {
  'use strict';
  if (globalThis.__inoriLyricsContent) return;
  globalThis.__inoriLyricsContent = true;

  const Inori = globalThis.Inori;
  const Core = globalThis.InoriYouTubeCore;
  const Settings = globalThis.InoriSettings;
  const Sites = globalThis.InoriSites;
  const I18n = globalThis.InoriI18n;
  const { send, bus } = Inori;
  const t = (key, vars) => I18n.t(key, vars);

  I18n.define('lyrics', {
    id: {
      searching: 'Mencari lirik…',
      reconnecting: 'Koneksi terputus. Mencoba lagi…',
      loadFailed: 'Lirik belum bisa dimuat. Coba lagi sebentar.',
      failed: 'Lirik belum bisa dimuat.',
      untimed: 'Lirik tanpa waktu, gulir untuk membaca.',
      enrichIncomplete: 'Cara baca atau terjemahan belum lengkap. Coba "Cari lagi".',
      retranslateFailed: 'Terjemahan ulang belum berhasil. Coba lagi sebentar.',
      instrumental: 'Lagu ini instrumental, tidak ada liriknya.',
      preparing: 'Menyiapkan lirik…',
      choose: 'Ada beberapa lagu yang mirip. Pilih yang cocok:',
      notFound: 'Lirik lagu ini belum ditemukan. Cari dengan judul atau nama artis:',
      gapUntimed: 'Lirik lagu ini tanpa waktu. Buka panel untuk membacanya.',
      gapInstrumental: 'Lagu instrumental',
      gapNotFound: 'Lirik lagu ini belum ditemukan.',
    },
    en: {
      searching: 'Looking for lyrics…',
      reconnecting: 'Connection lost. Trying again…',
      loadFailed: 'Couldn’t load the lyrics. Try again in a moment.',
      failed: 'Couldn’t load the lyrics.',
      untimed: 'These lyrics have no timing. Scroll to read them.',
      enrichIncomplete: 'The reading or translation is incomplete. Try "Search again".',
      retranslateFailed: 'The translation failed. Try again in a moment.',
      instrumental: 'This song is instrumental; it has no lyrics.',
      preparing: 'Getting the lyrics ready…',
      choose: 'Several songs look alike. Pick the right one:',
      notFound: 'No lyrics found for this song yet. Search by title or artist:',
      gapUntimed: 'These lyrics have no timing. Open the panel to read them.',
      gapInstrumental: 'Instrumental song',
      gapNotFound: 'No lyrics found for this song yet.',
    },
  });
  // What the site is doing instead of playing a song.
  I18n.define('state', {
    id: {
      ad: 'Iklan sedang diputar. Lirik lanjut setelah iklan.',
      snip: 'Ini cuplikan 30 detik; lirik tidak disinkronkan.',
      auth: 'Situs meminta kamu masuk dulu. Lirik lanjut setelah jendelanya ditutup.',
      broken: '{site} mengubah halamannya, jadi sinkron belum bisa dipakai.',
      remote: 'Lagu diputar di perangkat lain, jadi waktu lirik bisa sedikit meleset.',
    },
    en: {
      ad: 'An ad is playing. The lyrics continue after the ad.',
      snip: 'This is a 30-second preview; the lyrics are not synced.',
      auth: 'The site wants you to sign in. Lyrics continue once you close that window.',
      broken: '{site} changed its page, so syncing is unavailable for now.',
      remote: 'The song is playing on another device, so the lyric timing can be slightly off.',
    },
  });
  // The chips under the lyrics when something is not right.
  I18n.define('chip', {
    id: {
      ad: 'Iklan', auth: 'Perlu masuk', snip: 'Cuplikan', broken: 'Situs berubah', remote: 'Perangkat lain',
      busy: 'Memuat', failed: 'Sumber gagal', untimed: 'Tanpa waktu', words: 'Tanpa waktu per kata', note: 'Catatan',
      save: 'Tidak bisa menyimpan', glass: 'Kaca',
    },
    en: {
      ad: 'Ad', auth: 'Sign-in needed', snip: 'Preview', broken: 'Site changed', remote: 'Other device',
      busy: 'Loading', failed: 'Source failed', untimed: 'No timing', words: 'No word timing', note: 'Note',
      save: 'Could not save', glass: 'Glass',
    },
  });

  const adapter = Inori.sites.current();
  if (!adapter) return;

  // Nothing to follow: the lyric area steps aside until the song is back.
  const PAUSED = new Set(['ad', 'auth']);
  // Syncing cannot work: no lookup until the state ends.
  const BLOCKED = new Set(['snip', 'broken']);
  const RETRY_DELAYS = [1200, 4000, 10000];
  // Settings that decide what the worker sends; changing one reloads the lyrics.
  const RELOADS = ['provider', 'llm', 'targetLang'];
  // A committed look change is saved this long after the last one.
  const LOOK_SAVE_MS = 250;
  // The subtitle styles the capsule offers, the theme's first.
  const SUBS_STYLES = Object.freeze(['theme', 'box', 'outline', 'neon', 'neon-classic', 'glass']);
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  // Patches merged the way InoriSettings.merge reads them: objects key by key.
  const mergePatch = (into, patch) => {
    const out = { ...into };
    for (const [key, value] of Object.entries(patch)) out[key] = plainObject(value) && plainObject(out[key]) ? mergePatch(out[key], value) : value;
    return out;
  };

  const state = {
    settings: null, site: null, running: false,
    metadata: null, media: null, requestId: '', lines: [], track: null, confident: false, status: '',
    offset: 0, song: null, ad: false, hidden: false, idle: false, forcedId: '', lyricsView: false,
    loading: false, enriching: false, retranslating: false, failed: false, searched: false, resetting: false, lookupKey: '',
    candidates: [], suggestedPick: null, attempts: 0, enrichAttempts: 0, selectedId: null, autoSearchedId: '',
    saveError: '', glassNotice: null, lookPatch: null,
    scanTimer: null, retryTimer: null, offsetTimer: null, lookTimer: null, heartbeat: null,
  };
  let view = null;
  let layout = null;
  let research = null;
  let menus = null;

  const timed = () => state.lines.length > 0 && state.lines.every(line => Number.isFinite(line.time));
  const pip = () => !!layout?.pip();
  // "Idle" is the quiet state for a video the player files outside Music
  // and for which no lyrics were found: only the launcher stays. A site
  // showing lyrics of its own also leaves only the launcher.
  const collapsed = () => state.hidden || (state.idle && !pip()) || state.lyricsView;
  const subsMode = () => state.site.display === 'subs' && !pip();
  const paused = () => PAUSED.has(state.song);
  const songText = () => state.song ? t(`state.${state.song}`, { site: adapter.label }) : '';

  // Settings: the in-memory form of InoriSettings, as this site sees it.
  function adopt(settings) {
    state.settings = settings;
    state.site = Settings.forSite(settings, adapter.id);
    const lang = I18n.resolve(settings.uiLang, navigator.language);
    if (lang !== I18n.lang()) {
      I18n.setLang(lang);
      view?.setLanguage();
    }
  }
  // Display keys belong to this site; everything else is shared.
  const SITE_KEYS = new Set(['display', 'subsLift', 'position', 'size']);
  function save(changes) {
    const patch = {};
    const site = {};
    for (const [key, value] of Object.entries(changes)) {
      if (SITE_KEYS.has(key)) site[key] = value; else patch[key] = value;
    }
    if (Object.keys(site).length) patch.perSite = { [adapter.id]: site };
    adopt(Settings.merge(state.settings, patch));
    return send({ type: 'INORI_SET_SETTINGS', patch }).then(reply => {
      // A failed save stays on show until a later one works.
      const error = reply?.ok ? '' : typeof reply?.error === 'string' && reply.error ? reply.error : t('common.saveError.unknown');
      if (error !== state.saveError) { state.saveError = error; updateFooter(); }
      return reply;
    });
  }
  // { settings }: the stored settings, migrated. { refused: true }: the
  // worker turns this page down, as it does on a site switched off. {}: it
  // cannot answer; a worker that is restarting gets two more tries.
  async function fetchSettings() {
    for (let attempt = 0; ; attempt++) {
      const response = await send({ type: 'INORI_GET_SETTINGS' });
      if (response?.ok && plainObject(response.settings)) return { settings: Settings.migrate(response.settings, navigator.language).settings };
      if (response?.dead) return {};
      if (!response?.retry) return { refused: true };
      if (attempt === 2) return {};
      await new Promise(resolve => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  // The worker keeps each song's offset and sends it with every lookup. The
  // settings this page holds may predate it, so a settings change must not
  // undo a newer correction.
  const songOffsets = new Map();
  const offsetFor = key => songOffsets.get(key) ?? (Number(state.settings.offsets?.[key]) || 0);

  function updateStatus(message) {
    state.status = typeof message === 'string' ? message : '';
    updateFooter();
  }
  function statusKind() {
    if (paused()) return 'idle';
    if (BLOCKED.has(state.song)) return 'warn';
    if (state.loading || state.enriching) return 'busy';
    if (state.failed || (state.searched && !state.lines.length && !state.track?.instrumental)) return 'warn';
    if (state.lines.length) return timed() && !state.status && !state.song ? 'ok' : 'note';
    return 'idle';
  }
  function emptyMessage() {
    if (BLOCKED.has(state.song)) return songText();
    if (!state.metadata) return t('panel.idle');
    if (state.failed) return state.status || t('lyrics.failed');
    if (state.track?.instrumental) return t('lyrics.instrumental');
    if (!state.searched) return t('lyrics.preparing');
    if (state.candidates.length) return t('lyrics.choose');
    return t('lyrics.notFound');
  }
  // What is not right, as chips under the lyrics; nothing when all is
  // well. With no lines the lyric area itself explains what happened, so a
  // chip there says only its label instead of repeating it.
  function chips() {
    const list = [];
    const lines = state.lines.length > 0;
    if (state.song) {
      list.push({ tone: paused() || state.song === 'remote' ? 'note' : 'warn', label: t(`chip.${state.song}`),
        text: lines || paused() ? songText() : '' });
    } else if (state.loading || state.enriching) {
      list.push({ tone: 'busy', label: t('chip.busy'), text: state.status });
    } else if (state.failed) {
      list.push({ tone: 'warn', label: t('chip.failed') });
    } else if (lines && !timed()) {
      list.push({ tone: 'note', label: t('chip.untimed'), text: state.status });
    } else if (lines && state.status) {
      list.push({ tone: 'note', label: t('chip.note'), text: state.status });
    } else if (lines && !state.lines.some(line => line.words)) {
      list.push({ tone: 'note', label: t('chip.words') });
    }
    if (state.saveError) list.push({ tone: 'warn', label: t('chip.save'), text: state.saveError });
    if (state.glassNotice) {
      list.push({ tone: 'note', label: t('chip.glass'), text: state.glassNotice.text,
        action: { label: state.glassNotice.action || t('common.retry'), name: 'glass-retry' } });
    }
    return list;
  }
  function updateFooter() {
    view.setStatus({ kind: statusKind(), chips: chips(), loading: state.loading, failed: state.failed, empty: emptyMessage(), paused: paused() });
  }

  function applyLook() {
    const site = state.site;
    const resolved = Inori.appearance.apply(view.el, { settings: site, site: adapter.id, primary: site.primary });
    Inori.glass.setLook(resolved);
    view.applyLook(resolved, site.look);
    view.setVoices({ romanization: site.romanization, translation: site.translation, primary: site.primary, view: site.view,
      targetLang: site.targetLang });
    view.setControls({ display: site.display, research: site.research === true, floatScale: site.floatScale });
    research.setLayout(site.researchLayout);
    syncResearch();
  }
  // Annotations show only where there is a song to annotate.
  const syncResearch = () => research.setOpen(state.running && state.site.research === true && !view.el.hidden);
  function applyChrome() {
    const closed = collapsed();
    const subs = subsMode();
    view.setChrome({ open: !closed, subs, pip: pip(), pillLines: state.confident && !pip(),
      launcher: closed && !pip() && !(state.idle && !state.hidden && (subs || !!document.fullscreenElement)) });
    // The site's own captions are hidden with a style rule while the lyric
    // shows as a caption. The viewer's caption setting itself is never
    // touched, so nothing has to be restored afterwards.
    if (adapter.capabilities.hideCaptions) {
      document.documentElement.toggleAttribute('data-inori-hide-cc', state.running && subs && !closed && state.site.hideCc !== false);
    }
    layout.place();
  }
  function render(force = false) {
    if (!view) return;
    updateFooter();
    if ((document.hidden && !pip()) || paused()) { view.hold(); return; }
    view.render(force);
    maybeAutoSearch();
  }
  function refreshAll() {
    applyLook(); applyChrome(); layout.refresh();
    render(true);
  }

  function setSetting(key, value) {
    save({ [key]: value });
    refreshAll();
  }
  // dock: also dock the panel in the site's column, or float it again.
  function setDisplay(display, dock) {
    const mode = display === 'subs' ? 'subs' : 'panel';
    save({ display: mode, ...(typeof dock === 'boolean' ? { dock } : {}) });
    if (mode === 'subs') view.showSheet('');
    refreshAll();
    announceGap();
    bus.emit('display', { mode });
  }
  function setOpen(open, persist = true) {
    const wasIdle = state.idle;
    state.hidden = !open;
    if (open && persist) {
      // Opening by hand overrides the quiet state for this video.
      state.idle = false; state.forcedId = state.metadata?.videoId || '';
    }
    if (!open) layout.closePip();
    if (persist) save({ panelOpen: open });
    applyChrome(); layout.applySize(); layout.positionSubs();
    render(true);
    if (open && persist) {
      view.focus();
      // The viewer expects a song here, so search again without the
      // non-music restrictions.
      if (wasIdle && state.metadata && !state.lines.length) lookup();
    }
  }
  // A change of the look from the panel (settings.look): shown at once,
  // and saved a moment after the last committed change. A slider that is
  // being dragged only previews.
  function changeLook(patch, commit) {
    adopt(Settings.merge(state.settings, { look: patch }));
    if (!commit) { applyLook(); return; }
    refreshAll();
    state.lookPatch = mergePatch(state.lookPatch, patch);
    clearTimeout(state.lookTimer);
    state.lookTimer = setTimeout(() => {
      const look = state.lookPatch;
      state.lookPatch = null; state.lookTimer = null;
      save({ look });
    }, LOOK_SAVE_MS);
  }
  function changeFontScale(delta) {
    const next = Math.round(Math.max(0.5, Math.min(2.5, (state.site.floatScale || 1) + delta)) * 10) / 10;
    save({ floatScale: next });
    applyLook(); layout.applySize(); render(true);
  }
  // Timing correction per song, saved shortly after the last change.
  function setOffset(value) {
    if (!state.metadata || !timed()) return;
    const key = state.metadata.videoId;
    const offset = Math.max(-30, Math.min(30, Math.round(value * 2) / 2));
    state.offset = offset;
    songOffsets.set(key, offset);
    view.setOffset(offset); render(true);
    clearTimeout(state.offsetTimer);
    state.offsetTimer = setTimeout(() => { state.offsetTimer = null; send({ type: 'INORI_SET_OFFSET', key, offset }); }, 350);
  }
  function seekTo(seconds) {
    if (state.ad || !Number.isFinite(seconds)) return;
    adapter.seek(Math.max(0, seconds));
  }
  async function resetLookup() {
    if (!state.metadata || state.resetting) return;
    state.resetting = true; view.setResetting(true);
    await send({ type: 'INORI_RESET_LOOKUP', videoId: state.metadata.videoId,
      ...(Number.isSafeInteger(state.track?.id) && state.track.id > 0 ? { trackId: state.track.id } : {}),
      ...(typeof state.track?.key === 'string' ? { trackKey: state.track.key } : {}),
      texts: state.lines.map(line => line.text).filter(Boolean).slice(0, 600) });
    state.resetting = false; view.setResetting(false);
    state.selectedId = null;
    view.showSheet('');
    lookup();
  }
  // A song without lyrics opens the search once, prefilled, without taking
  // the keyboard away from the site.
  function maybeAutoSearch() {
    const id = state.metadata?.videoId;
    if (!id || state.autoSearchedId === id || collapsed() || subsMode() || state.loading || state.failed
      || !state.searched || state.lines.length || state.track?.instrumental) return;
    state.autoSearchedId = id;
    view.resetSearch();
    view.showSheet('song', false);
  }
  // In caption mode, say once why no lyric line is on the video.
  function announceGap() {
    if (!subsMode() || collapsed() || state.loading || !state.searched) { view.notice(''); return; }
    if (timed()) view.notice('');
    else if (state.lines.length) view.notice(t('lyrics.gapUntimed'));
    else if (state.failed) view.notice(t('lyrics.failed'));
    else if (state.track?.instrumental) view.notice(t('lyrics.gapInstrumental'));
    else view.notice(t('lyrics.gapNotFound'));
  }

  // Where playback is. The media element is the normal clock. When it is
  // not the one that is audible, or has not caught up, the player's own
  // position is used so the lyric keeps moving instead of freezing.
  function clock() {
    const media = state.media;
    let time = media ? media.currentTime : 0;
    // A stalled video (still loading) counts as stopped.
    let running = !!media && !media.paused && !media.ended && media.readyState >= 3;
    let rate = media ? media.playbackRate : 1;
    const player = state.ad ? null : adapter.readPlayer();
    if (player && player.key === state.metadata?.videoId && (!media || Math.abs(player.currentTime - time) > 2)) {
      time = player.currentTime; running = player.running; rate = player.rate;
    }
    return { time: time + state.offset, running, rate };
  }

  // Who made a voice, as the worker tags it: { provider, model }.
  const cleanVoice = value => plainObject(value) && typeof value.provider === 'string' && value.provider
    ? { provider: value.provider.slice(0, 30), model: typeof value.model === 'string' ? value.model.slice(0, 80) : '' } : null;
  // voices: per line, { romanization?, translation? } (INORI_UPDATE, INORI_ENRICH).
  function normalizeLines(lines, voices) {
    if (!Array.isArray(lines)) return [];
    const tags = Array.isArray(voices) ? voices : [];
    const normalized = lines.slice(0, 1500).map((line, index) => [line, tags[index]])
      .filter(([line]) => line && typeof line.text === 'string').map(([line, voice]) => ({
        time: Number.isFinite(line.time) ? line.time : null, text: line.text.slice(0, 2000),
        romanization: typeof line.romanization === 'string' ? line.romanization.slice(0, 2000) : '',
        translation: typeof line.translation === 'string' ? line.translation.slice(0, 2000) : '',
        words: Number.isFinite(line.time) ? Core.safeWords(line.words) : null,
        voice: { romanization: cleanVoice(voice?.romanization), translation: cleanVoice(voice?.translation) },
      }));
    if (normalized.every(line => Number.isFinite(line.time))) normalized.sort((a, b) => a.time - b.time);
    return normalized;
  }
  // A repeated request for the same song must not blank a romanization or
  // translation that is already on screen while the new one streams in.
  const carryVoices = (lines, before) => lines.map((line, index) => {
    const old = before[index];
    return old && old.text === line.text && old.time === line.time
      ? { ...line, romanization: line.romanization || old.romanization, translation: line.translation || old.translation,
        words: line.words || old.words,
        voice: { romanization: line.romanization ? line.voice.romanization : old.voice.romanization,
          translation: line.translation ? line.voice.translation : old.voice.translation } } : line;
  });
  function setLines(lines) {
    state.lines = lines;
    view.setLines(lines);
    bus.emit('lyrics', { lines });
  }

  // The song the site plays, from its player, with the page as a fallback.
  function readMetadata(route, player) {
    const elementDuration = !state.ad && Number.isFinite(state.media?.duration) ? state.media.duration : 0;
    let raw = null;
    let music = null;
    if (player?.title) {
      // The player must have caught up with the song the site names.
      if (player.key !== adapter.expectedKey(route, player)) return null;
      const page = state.ad ? null : adapter.readPage();
      // The page's artist link reads better than the uploader id, but only
      // while the page describes this same item.
      const samePage = !!page?.title && Core.titleSimilarity(page.title, player.displayTitle || player.title) >= 0.9;
      raw = { videoId: player.key, title: player.title, artist: samePage && page.artist ? page.artist : player.artist,
        duration: player.duration > 0 ? player.duration : elementDuration,
        ...(player.spotifyId ? { spotifyId: player.spotifyId } : {}) };
      music = player.music;
    } else if (!player && !state.ad && route) {
      // No bridge: fall back to what the page shows.
      const page = adapter.readPage();
      if (page.title) raw = { videoId: route, title: page.title, artist: page.artist, duration: elementDuration };
      music = page.music;
    }
    if (!raw) return null;
    // Some video players duplicate the title in the artist slot.
    if (raw.artist && Core.normalize(raw.artist) === Core.normalize(raw.title)) raw.artist = '';
    // Trim bilingual annotations and video ornaments ("EVERGLOW (에버글로우) -
    // 봉봉쇼콜라 (Bon Bon Chocolat) MV") so the panel, search box and lookup
    // all use "Bon Bon Chocolat" / "EVERGLOW". Fall back to the raw values
    // if the title does not survive cleaning.
    let metadata;
    try { metadata = Core.normalizeMetadata(raw, adapter.metadataKind); } catch { metadata = raw; }
    // Only the player's own category can say "not music"; unknown stays open.
    metadata.music = music;
    return metadata;
  }

  function clearTrack() {
    if (state.requestId) send({ type: 'INORI_CANCEL' });
    clearTimeout(state.retryTimer); state.retryTimer = null;
    state.requestId = ''; state.lookupKey = ''; state.metadata = null; state.track = null;
    state.candidates = []; state.suggestedPick = null; state.loading = false; state.enriching = false; state.retranslating = false;
    // The quiet state is decided again by the next lookup; keeping it here
    // avoids the panel flashing open between two non-music videos.
    state.failed = false; state.searched = false; state.confident = false; state.attempts = 0; state.enrichAttempts = 0;
    state.selectedId = null; state.offset = 0;
    setLines([]);
    view.setCandidates([]); view.clear(); view.setOffset(0); view.setRetranslating(false);
    view.el.dataset.videoId = ''; view.el.dataset.requestId = '';
    updateStatus(''); applyChrome(); render(true);
    research.refresh();
    bus.emit('track', { key: '', meta: null });
  }
  // options.soft keeps the lyrics on screen while the same song is asked
  // for again; options.retry marks an automatic repeat, which does not
  // reset the attempt counters.
  async function lookup(selectedId, options = {}) {
    if (!state.metadata) return;
    if (selectedId !== undefined) state.selectedId = selectedId;
    clearTimeout(state.retryTimer); state.retryTimer = null;
    if (!options.retry) { state.attempts = 0; state.enrichAttempts = 0; }
    const metadata = { ...state.metadata };
    // Opening the panel by hand on a video filed outside Music means the
    // viewer expects a song, so the search is not restricted.
    if (state.forcedId === metadata.videoId) metadata.music = true;
    const requestId = crypto.randomUUID();
    const before = options.soft && state.lines.length ? state.lines : null;
    state.requestId = requestId; state.loading = true; state.failed = false; state.enriching = false; state.retranslating = false;
    view.el.dataset.requestId = requestId; view.setRetranslating(false);
    if (!before) { setLines([]); updateStatus(t('lyrics.searching')); }
    render(true);
    const response = await send({ type: 'INORI_LOOKUP', requestId, metadata, ...(state.selectedId !== null ? { selectedId: state.selectedId } : {}) });
    if (state.requestId !== requestId) return;
    if (!response?.ok) {
      // A dropped connection, a restarted worker or a busy lyric service is
      // repeated a few times before the song is given up on.
      if (!response?.dead && (response?.retry || response?.stale) && state.attempts < RETRY_DELAYS.length) {
        const delay = RETRY_DELAYS[state.attempts++];
        if (!before) updateStatus(t('lyrics.reconnecting'));
        state.retryTimer = setTimeout(() => {
          if (state.requestId === requestId) lookup(undefined, { ...options, retry: true });
        }, delay);
        return;
      }
      state.loading = false; state.searched = true; state.failed = !before;
      updateStatus(typeof response?.error === 'string' ? response.error : t('lyrics.loadFailed'));
      render(true); announceGap();
      return;
    }
    state.loading = false; state.searched = true; state.attempts = 0;
    state.track = response.track || null;
    state.confident = response.confident === true;
    const lines = normalizeLines(response.lines);
    setLines(before && options.keepVoices ? carryVoices(lines, before) : lines);
    state.candidates = Array.isArray(response.candidates) ? response.candidates : [];
    state.suggestedPick = plainObject(response.suggestedPick) ? response.suggestedPick : null;
    view.setCandidates(state.candidates, state.suggestedPick);
    view.setTrack({
      title: state.track?.title ? Core.preferLatin(state.track.title, state.track.artist) || state.track.title : undefined,
      artist: state.track?.artist ? Core.preferLatin(state.track.artist) || state.track.artist : undefined,
    });
    view.setSource({
      provider: typeof state.track?.provider === 'string' ? state.track.provider.slice(0, 20) : '',
      wordSource: typeof state.track?.wordSource === 'string' ? state.track.wordSource.slice(0, 20) : '',
      track: state.track ? { id: state.track.id, key: state.track.key } : null,
    });
    // The worker knows the saved correction for this song.
    if (typeof response.offset === 'number' && Number.isFinite(response.offset) && !state.offsetTimer) {
      state.offset = Math.max(-30, Math.min(30, response.offset));
      songOffsets.set(metadata.videoId, state.offset);
      view.setOffset(state.offset);
    }
    if (state.lines.length && state.idle) state.idle = false;
    if (state.lines.length && view.currentSheet() === 'song' && state.autoSearchedId === metadata.videoId) view.showSheet('');
    state.enriching = response.enrich === true;
    applyChrome();
    updateStatus(typeof response.status === 'string' && response.status ? response.status
      : state.lines.length && !state.track?.synced ? t('lyrics.untimed') : '');
    render(true); layout.positionPanel(); announceGap();
    research.refresh();
    if (response.enrich) awaitEnrichment(requestId);
  }
  // Stay connected to the worker while it romanizes and translates. The
  // open request keeps the worker running, and its answer says whether the
  // run finished or was lost. force: translate again with the model set
  // now, after the run in progress.
  async function awaitEnrichment(requestId, force = false) {
    const response = await send({ type: 'INORI_ENRICH', requestId, ...(force ? { force: true } : {}) });
    if (state.requestId !== requestId) return;
    if (force) { state.retranslating = false; view.setRetranslating(false); }
    if (response?.ok) {
      state.enriching = state.retranslating;
      if (Array.isArray(response.lines)) setLines(carryVoices(normalizeLines(response.lines, response.voices), state.lines));
      if (typeof response.status === 'string') updateStatus(response.status);
      render(true); layout.positionPanel();
      return;
    }
    if (response?.dead) { state.enriching = false; updateStatus(response.error); return; }
    if (force) { state.enriching = false; updateStatus(t('lyrics.retranslateFailed')); return; }
    // The worker lost the run. Keep what is on screen and ask again quietly;
    // lines that were already converted come back from its cache.
    if (state.enrichAttempts < 2) {
      const delay = 1500 * ++state.enrichAttempts;
      state.retryTimer = setTimeout(() => {
        if (state.requestId === requestId) lookup(undefined, { soft: true, retry: true, keepVoices: true });
      }, delay);
    } else {
      state.enriching = false;
      updateStatus(t('lyrics.enrichIncomplete'));
    }
  }

  // "Terjemahkan ulang dengan model ini" in the Lagu sheet.
  function retranslate() {
    if (!state.requestId || !state.lines.length || state.retranslating) return;
    state.retranslating = true; state.enriching = true;
    view.setRetranslating(true); updateFooter();
    awaitEnrichment(state.requestId, true);
  }

  function queueScan(delay = 300) {
    clearTimeout(state.scanTimer); state.scanTimer = setTimeout(scan, delay);
  }
  function scan() {
    clearTimeout(state.scanTimer); state.scanTimer = null;
    if (!state.running) return;
    const route = adapter.routeKey(location.href);
    const player = adapter.readPlayer();
    // Which song the lyrics belong to: the address, or the player on sites
    // that keep playing while other pages are browsed.
    const expected = adapter.expectedKey(route, player);
    if (state.metadata && state.metadata.videoId !== expected) clearTrack();
    view.el.hidden = !expected && !pip();
    syncResearch();
    const lyricsView = !!adapter.lyricsViewOpen?.();
    if (lyricsView !== state.lyricsView) { state.lyricsView = lyricsView; applyChrome(); }
    if (!expected) { state.media = null; return; }
    state.media = adapter.findMedia();
    const song = adapter.songState();
    if (song !== state.song) {
      const wasAd = state.ad;
      state.song = song; state.ad = song === 'ad';
      // Without the player bridge the page names the advertiser during an
      // ad, so whatever was looked up is dropped and redone afterwards.
      if (state.ad && !player) {
        if (state.requestId) send({ type: 'INORI_CANCEL' });
        state.requestId = ''; state.lookupKey = '';
      }
      if (state.ad !== wasAd) bus.emit('ad', { on: state.ad });
      render(true);
    }
    // A player that is not ready yet, or a state in which syncing cannot
    // work, starts no lookup.
    const metadata = player?.ready === false || BLOCKED.has(song) ? null : readMetadata(route, player);
    if (metadata) {
      const key = [metadata.videoId, metadata.title, metadata.artist, Math.round(metadata.duration)].join('|');
      const before = state.metadata;
      const sameSong = before?.videoId === metadata.videoId;
      state.metadata = metadata; view.el.dataset.videoId = metadata.videoId;
      view.setQuery([metadata.title, metadata.artist].filter(Boolean).join(' '), metadata.duration);
      if (!sameSong) { state.offset = offsetFor(metadata.videoId); view.setOffset(state.offset); }
      if (key !== state.lookupKey) {
        // The page often refines the artist name or the duration a moment
        // after the song started. Lyrics that are already showing stay.
        const settled = sameSong && !!state.lookupKey && state.lines.length > 0
          && Math.abs((before?.duration || 0) - metadata.duration) <= 3;
        if (!settled) {
          view.setTrack({ title: metadata.title, artist: metadata.artist || adapter.label });
          bus.emit('track', { key: metadata.videoId, meta: metadata });
        }
        if (metadata.duration > 0) {
          state.lookupKey = key;
          if (!settled) {
            if (!sameSong) { view.resetSearch(); view.showSheet(''); }
            state.idle = metadata.music === false && state.forcedId !== metadata.videoId;
            applyChrome();
            lookup();
          }
        }
      }
    }
    // The site re-renders its columns while navigating, and theater mode
    // resizes the player; the docked panel and the caption follow them.
    layout.place();
    layout.positionSubs();
    // The page scrollbar appears after the first layout and shifts the
    // annotations panel; the floating lyrics panel keeps its distance.
    if (research.isOpen()) layout.positionPanel();
    menus?.refresh();
    render();
  }

  // The settings as they apply to the view, the place and the open state.
  function applySettings() {
    applyLook();
    if (state.metadata) { state.offset = offsetFor(state.metadata.videoId); view.setOffset(state.offset); }
    layout.applySize(); layout.positionPanel();
    setOpen(state.site.panelOpen !== false, false);
    layout.positionSubs();
  }
  // New settings from the worker: the site may have been switched on or off.
  function settingsArrived(settings) {
    adopt(settings);
    if (!Sites.isEnabled(settings, adapter.id)) { suspend(); return false; }
    if (!state.running) { wake(); return false; }
    applySettings();
    return true;
  }
  function settingsChanged(settings, changed, patch) {
    const applied = settingsArrived(settings);
    bus.emit('settings', { changed, patch });
    if (!applied) return;
    // Hiding a voice or changing how the panel looks is local. Only another
    // provider or language, or a voice that was switched on and is not
    // loaded yet, needs the worker again; the lyrics stay on screen.
    const reload = RELOADS.some(key => changed.includes(key))
      || (changed.includes('romanization') && state.site.romanization)
      || (changed.includes('translation') && state.site.translation);
    if (reload && state.metadata && state.searched) lookup(undefined, { soft: true });
    render(true); announceGap();
  }

  // The view, its place, the annotations and the page listeners, built the
  // first time the site is switched on.
  function build() {
    view = Inori.panel.createView({ root: document.body || document.documentElement, mode: 'panel',
      label: adapter.label, capabilities: adapter.capabilities });
    view.el.hidden = !adapter.routeKey(location.href);
    view.setClock(clock);
    // Annotations: Genius notes in a panel of their own, on the right unless
    // moved. They follow the song and the line this panel shows.
    research = globalThis.InoriResearch.create({ send, Core, icon: Inori.icon,
      song: () => {
        // Wait for the lookup: its names for the song are cleaner than the page's.
        if (!state.metadata || (state.loading && !state.track)) return null;
        const unique = values => [...new Set(values.map(value => (value || '').trim()).filter(Boolean))];
        const titles = unique([state.track?.title, Core.cleanTitle(state.metadata.title)]);
        if (!titles.length) return null;
        return { videoId: state.metadata.videoId, titles, artists: unique([state.track?.artist, Core.cleanArtist(state.metadata.artist)]),
          translate: state.site.translation !== false && state.site.llm !== false && state.site.provider !== 'off' };
      },
      lines: () => state.lines,
      seek: index => view.jump(index),
      close: () => setSetting('research', false),
      marksChanged: () => { if (research) view.setMarks(research.marks()); },
      // The lyrics panel keeps clear of the annotations wherever they are.
      layoutChanged: () => layout?.positionPanel(),
      saveLayout: researchLayout => save({ researchLayout }),
      insets: () => adapter.barInsets(),
      onHost: host => Inori.appearance.attach(host, 'research'),
    });
    layout = Inori.layout.create({ view, adapter, research, ctx: {
      settings: () => state.site, subs: subsMode, collapsed, save, render, status: updateStatus,
      pipChanged: applyChrome,
    } });

    view.on('menu', opener => Inori.menu.open(opener, menuContext));
    view.on('styles', opener => {
      const chosen = state.site.look?.subs?.style;
      Inori.menu.show(opener, { label: t('panel.subsStyle.label'), pick: style => changeLook({ subs: { style } }, true),
        entries: SUBS_STYLES.map(id => ({ id, label: t(`panel.subsStyle.${id}`), role: 'menuitemradio', checked: id === chosen })) });
    });
    view.on('display', mode => setDisplay(mode));
    view.on('options', hash => send({ type: 'INORI_OPEN_OPTIONS', ...(hash ? { hash } : {}) }));
    view.on('open', open => setOpen(open));
    view.on('retry', () => lookup());
    view.on('offset', setOffset);
    view.on('scale', changeFontScale);
    view.on('setting', ({ key, value }) => setSetting(key, value));
    view.on('look', ({ patch, commit }) => changeLook(patch, commit));
    view.on('research', () => setSetting('research', state.site.research !== true));
    view.on('pick', id => lookup(id));
    view.on('reset', resetLookup);
    view.on('retranslate', retranslate);
    // "Coba lagi" on the glass chip: the glass module tries its lens again.
    view.on('action', name => {
      if (name !== 'glass-retry') return;
      state.glassNotice = null; updateFooter();
      Inori.glass.retry();
    });
    // The glass module stepped down to keep the video smooth, or cleared
    // that; its notice comes in words already.
    bus.on('glass-notice', data => {
      state.glassNotice = data?.kind === 'stepdown' && typeof data.text === 'string'
        ? { text: data.text, action: typeof data.action === 'string' ? data.action : '' } : null;
      updateFooter();
    });
    view.on('seek', time => seekTo(time - state.offset + 0.02));
    view.on('line', index => { research.setLine(index); bus.emit('line', { index }); });
    view.on('boundary', () => render());
    view.on('reflow', () => layout.positionPanel());
    // Until the stylesheets apply, the host is a full-width block, which
    // would freeze the type scale at its maximum.
    view.on('styled', () => { layout.refresh(); render(true); });

    if (adapter.captionCss) {
      const captionStyle = document.createElement('style');
      captionStyle.id = 'inori-lyrics-captions';
      captionStyle.textContent = adapter.captionCss;
      (document.head || document.documentElement).append(captionStyle);
    }

    // What triggers a look at the player: page navigation, the main media
    // loading something new, and a slow heartbeat that catches everything
    // else (ads ending, late page text, a missed event). No page-wide DOM
    // observers.
    for (const name of adapter.navigationEvents) window.addEventListener(name, () => { if (state.running) queueScan(120); });
    const mainMedia = node => !!node && (node === state.media || adapter.isMainMedia(node));
    const onMedia = (names, handle) => {
      for (const name of names) {
        if (adapter.mediaEvents === 'bridge') Inori.mediaBridge.on(name, () => { if (state.running) handle(name); });
        // Media events do not bubble, but they can be captured at the
        // document. That follows whichever element the main player uses,
        // including one that replaces the element seen earlier.
        else document.addEventListener(name, event => { if (state.running && mainMedia(event.target)) handle(name); }, true);
      }
    };
    onMedia(['loadedmetadata', 'durationchange', 'emptied'], () => queueScan(150));
    const PLAYBACK_EVENTS = { play: 'play', pause: 'pause', seeked: 'seek' };
    onMedia(['timeupdate', 'seeked', 'play', 'playing', 'pause', 'ratechange', 'ended', 'waiting'], name => {
      // The word fill runs on its own clock; line it up with the video again.
      if (name !== 'timeupdate') view.retime();
      if (PLAYBACK_EVENTS[name]) bus.emit(PLAYBACK_EVENTS[name]);
      render(name === 'seeked');
    });
    document.addEventListener('visibilitychange', () => {
      if (!state.running) return;
      render(true);
      if (!document.hidden) queueScan(50);
    });
    document.addEventListener('fullscreenchange', () => {
      if (state.running && !pip()) { applyChrome(); layout.refresh(); render(true); }
    });
    // A lookup that gave up while offline starts again when the network is back.
    window.addEventListener('online', () => { if (state.running && state.failed && state.metadata) lookup(); });
    window.addEventListener('pagehide', () => {
      if (!state.running) return;
      send({ type: 'INORI_CANCEL' });
      clearTimeout(state.scanTimer); clearTimeout(state.retryTimer);
      clearInterval(state.heartbeat);
      view.hold();
    });
    window.addEventListener('pageshow', async event => {
      if (!event.persisted) return;
      state.media = null;
      const { settings } = await fetchSettings();
      if (settings && settingsArrived(settings)) { startHeartbeat(); queueScan(50); }
    });
  }

  // The display-mode menu, from the panel's header or the site's own menu.
  const menuContext = {
    capabilities: adapter.capabilities,
    state: () => ({
      mode: pip() ? 'pip' : state.site.display === 'subs' ? 'subs' : adapter.capabilities.dock && state.site.dock === true ? 'dock' : 'panel',
      research: state.site.research === true,
      pipAvailable: 'documentPictureInPicture' in window,
    }),
    choose(id) {
      if (id === 'research') setSetting('research', state.site.research !== true);
      else if (id === 'settings') send({ type: 'INORI_OPEN_OPTIONS' });
      else if (id === 'pip') { setOpen(true); layout.openPip(); }
      else {
        layout.closePip();
        setDisplay(id === 'subs' || id === 'bar' ? 'subs' : 'panel', id === 'dock' || id === 'panel' ? id === 'dock' : undefined);
        setOpen(true);
      }
    },
  };
  function startHeartbeat() {
    clearInterval(state.heartbeat);
    state.heartbeat = setInterval(scan, 1500);
  }
  function wake() {
    if (state.running) return;
    state.running = true;
    if (!view) build();
    adapter.start({ rescan: () => queueScan(120) });
    menus = Inori.menu.install(adapter, menuContext);
    Inori.autoColour.start({ adapter });
    applySettings();
    startHeartbeat();
    scan();
  }
  // Switched off: nothing of Inori shows on the page any more, and nothing
  // runs until the site is switched on again.
  function suspend() {
    if (!state.running) return;
    state.running = false;
    clearInterval(state.heartbeat); clearTimeout(state.scanTimer);
    layout.closePip();
    clearTrack();
    syncResearch();
    view.el.hidden = true;
    document.documentElement.removeAttribute('data-inori-hide-cc');
    Inori.menu.remove();
    menus?.uninstall(); menus = null;
    Inori.autoColour.stop();
    adapter.stop();
  }

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message?.type === 'INORI_SETTINGS_CHANGED') {
      const patch = plainObject(message.patch) ? message.patch : null;
      const changed = Array.isArray(message.changed) ? message.changed : patch ? Object.keys(patch) : ['provider'];
      // A running page applies the patch with merge, which keeps the
      // mirrored display and look keys in step. A dormant page missed the
      // patches sent while its site was off, so it reads the settings whole,
      // as does a page sent no patch.
      const next = state.running && patch ? Promise.resolve({ settings: Settings.merge(state.settings, patch) }) : fetchSettings();
      next.then(({ settings }) => {
        if (settings) settingsChanged(settings, changed, patch);
        respond?.({ ok: true });
      });
      return true;
    }
    if (!state.running) return false;
    if (message?.type === 'INORI_UPDATE' && message.requestId === state.requestId) {
      if (Array.isArray(message.lines)) setLines(carryVoices(normalizeLines(message.lines, message.voices), state.lines));
      if (message.done === true) state.enriching = state.retranslating;
      if (typeof message.status === 'string') updateStatus(message.status);
      render(true); layout.positionPanel(); respond?.({ ok: true });
    } else if (message?.type === 'INORI_TOGGLE') {
      setOpen(collapsed()); respond?.({ ok: true });
    } else if (message?.type === 'INORI_COMMAND') {
      if (message.command === 'toggle-lyrics') setOpen(collapsed());
      else if (message.command === 'lyrics-later') setOffset(state.offset - 0.5);
      else if (message.command === 'lyrics-sooner') setOffset(state.offset + 0.5);
      else if (message.command === 'toggle-research') setSetting('research', state.site.research !== true);
      respond?.({ ok: true });
    }
    return false;
  });

  fetchSettings().then(({ settings, refused }) => {
    // Turned down: the site is switched off, and the page stays dormant
    // until a settings change switches it on.
    if (refused) return;
    // A worker that cannot answer leaves the defaults, as for a new install.
    settingsArrived(settings || Settings.migrate(undefined, navigator.language).settings);
  });
})();
