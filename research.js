/* Inori Lyrics: annotations. A panel with what Genius knows about the song on
   screen: its background, credits, and the annotations on its lines. The note
   for the line being sung is highlighted as the song plays.

   The panel stands on the right of the window by default, below the site's
   bars, as tall as what it shows and never past the bars at the bottom. It
   can be moved by its header, made wider from its left edge or wider and
   taller from its bottom-left corner (that height is then the most it
   takes), and folded to its header; a double click on the header returns it
   to the right. When the lyrics are docked in YouTube's side column it
   follows them there. It is a glass surface, lit by the cover
   while docked. content.js owns the song and the clock; this file asks the
   worker for the Genius page and draws it.

   create() also takes, all optional:
     insets       { top, bottom, right } in px: the site's bars to keep clear
                  of, or a function returning them at each placement. Without
                  it, YouTube's and YouTube Music's bars are measured.
     onHost(host) called once the host exists, to attach the look. */
(() => {
  'use strict';
  if (globalThis.InoriResearch) return;
  const Inori = globalThis.Inori;
  const I18n = globalThis.InoriI18n;
  const t = (key, vars) => I18n.t('research.' + key, vars);
  I18n.define('research', {
    id: {
      label: 'Anotasi lagu', title: 'Anotasi', fromGenius: 'Dari Genius',
      fold: 'Kecilkan anotasi', unfold: 'Buka anotasi', close: 'Tutup anotasi',
      more: 'Selengkapnya', less: 'Ringkas', about: 'Tentang lagu',
      notes: 'Anotasi per baris', notesCount: 'Anotasi per baris ({count})',
      notesEmpty: 'Belum ada anotasi per baris untuk lagu ini di Genius.',
      searchPlaceholder: 'Judul lagu di Genius', searchLabel: 'Cari judul lagu di Genius', search: 'Cari',
      langGroup: 'Bahasa anotasi', langTranslated: 'Indonesia', langOriginal: 'Asli',
      translating: 'Menerjemahkan…', translate: 'Terjemahkan', translateFailed: 'Terjemahan belum berhasil. Coba lagi.',
      wrongSong: 'Bukan lagu ini?',
      lineHasNote: 'Baris ini punya anotasi', count: '{artist} · {count} anotasi', countOne: '{artist} · 1 anotasi',
      fact: { release: 'Rilis', album: 'Album', producers: 'Produser', writers: 'Penulis', translation: 'Terjemahan',
        translationLink: 'Terjemahan Indonesia di Genius' },
      relation: { samples: 'Mengambil sampel', interpolates: 'Interpolasi', cover_of: 'Cover dari',
        remix_of: 'Remix dari', live_version_of: 'Versi live dari' },
      tag: { verified: 'Dari artis', unreviewed: 'Belum ditinjau', unplaced: 'Tidak ada di lirik ini' },
      openOnGenius: 'Buka di Genius', jump: 'Lompat ke baris ini',
      idle: 'Putar lagu untuk melihat anotasinya.', looking: 'Mencari lagu ini di Genius…',
      unreachable: 'Genius belum bisa dihubungi. Coba lagi sebentar.',
      missing: 'Lagu ini belum ditemukan di Genius. Cari dengan judul lain di bawah.',
      noResults: 'Tidak ada hasil.', searching: 'Mencari…',
      searchFailed: 'Pencarian belum berhasil. Coba lagi sebentar.', pickFailed: 'Pilihan belum tersimpan. Coba lagi.',
      headFolded: 'Klik untuk membuka, geser untuk memindahkan',
      headMove: 'Geser untuk memindahkan. Klik dua kali untuk mengembalikan ke kanan.',
    },
    en: {
      label: 'Song annotations', title: 'Annotations', fromGenius: 'From Genius',
      fold: 'Collapse annotations', unfold: 'Open annotations', close: 'Close annotations',
      more: 'Show more', less: 'Show less', about: 'About the song',
      notes: 'Line annotations', notesCount: 'Line annotations ({count})',
      notesEmpty: 'Genius has no line annotations for this song yet.',
      searchPlaceholder: 'Song title on Genius', searchLabel: 'Search Genius for a song title', search: 'Search',
      langGroup: 'Annotation language', langTranslated: 'Indonesian', langOriginal: 'Original',
      translating: 'Translating…', translate: 'Translate', translateFailed: 'The translation failed. Try again.',
      wrongSong: 'Not this song?',
      lineHasNote: 'This line has an annotation', count: '{artist} · {count} annotations', countOne: '{artist} · 1 annotation',
      fact: { release: 'Released', album: 'Album', producers: 'Producers', writers: 'Writers', translation: 'Translation',
        translationLink: 'Indonesian translation on Genius' },
      relation: { samples: 'Samples', interpolates: 'Interpolates', cover_of: 'Cover of',
        remix_of: 'Remix of', live_version_of: 'Live version of' },
      tag: { verified: 'From the artist', unreviewed: 'Not reviewed', unplaced: 'Not found in these lyrics' },
      openOnGenius: 'Open on Genius', jump: 'Jump to this line',
      idle: 'Play a song to see its annotations.', looking: 'Looking for this song on Genius…',
      unreachable: 'Can’t reach Genius right now. Try again in a moment.',
      missing: 'Couldn’t find this song on Genius. Search with another title below.',
      noResults: 'No results.', searching: 'Searching…',
      searchFailed: 'The search failed. Try again in a moment.', pickFailed: 'Couldn’t save your choice. Try again.',
      headFolded: 'Click to open, drag to move',
      headMove: 'Drag to move. Double-click to put it back on the right.',
    },
  });
  // An artist with the number of annotations, one or many.
  const counted = (artist, count) => count === 1 ? t('countOne', { artist }) : t('count', { artist, count });
  const RELATIONS = new Set(['samples', 'interpolates', 'cover_of', 'remix_of', 'live_version_of']);
  // The gap kept from the window edges and from a site's bars, and the sizes
  // the panel may take.
  const EDGE = 16;
  const BAR_GAP = 12;
  const WIDTH = { min: 300, normal: 380, max: 720 };
  // The lens map's corner radius.
  const RADIUS = 28;
  const MIN_HEIGHT = 220;
  const DOCK_HEIGHT = { min: 220, max: 1400 };
  const clamp = (value, low, high) => Math.min(Math.max(value, low), Math.max(low, high));
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  // An https address on exactly this Genius host, as the worker keeps them.
  function geniusAddress(value, host) {
    try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === host; }
    catch { return false; }
  }

  // The saved layout, reduced to known fields. The worker checks it again.
  function cleanLayout(value) {
    const layout = {};
    if (!value || typeof value !== 'object') return layout;
    if (finite(value.width)) layout.width = Math.round(value.width);
    if (finite(value.dockHeight)) layout.dockHeight = Math.round(value.dockHeight);
    if (value.collapsed === true) layout.collapsed = true;
    const place = value.place;
    if (place && finite(place.right) && finite(place.top) && finite(place.height)) {
      layout.place = { right: Math.round(place.right), top: Math.round(place.top), height: Math.round(place.height) };
    }
    return layout;
  }

  // The bars on YouTube and YouTube Music: the masthead, YouTube Music's
  // player bar, and the player's controls in fullscreen.
  function youtubeBars() {
    if (document.fullscreenElement) return { top: 0, bottom: 72, right: 0 };
    const music = location.hostname === 'music.youtube.com';
    const bar = music ? document.querySelector('ytmusic-player-bar')?.getBoundingClientRect() : null;
    const barTop = bar && bar.height > 0 && bar.top < window.innerHeight ? bar.top : null;
    return { top: music ? 64 : 56, bottom: barTop === null ? 0 : window.innerHeight - barTop, right: 0 };
  }

  function create({ send, icon, Core, song, lines, seek, close, marksChanged, layoutChanged, saveLayout,
    insets = youtubeBars, onHost }) {
    const el = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    };
    const textButton = (className, text, action) => {
      const node = el('button', className, text);
      node.type = 'button';
      node.addEventListener('click', action);
      return node;
    };
    const iconButton = (name, action) => {
      const node = textButton('icon-button', undefined, action);
      node.append(icon(name));
      return node;
    };
    // Links lead to genius.com only; any other address stays plain text.
    const link = (className, text, href) => {
      if (!geniusAddress(href, 'genius.com')) return el('span', className, text);
      const node = el('a', className, text);
      node.href = href; node.target = '_blank'; node.rel = 'noopener noreferrer'; node.referrerPolicy = 'no-referrer';
      return node;
    };
    // Plain text with blank lines between paragraphs, as Genius gives it.
    const paragraphs = text => {
      const fragment = document.createDocumentFragment();
      for (const part of String(text || '').split(/\n{2,}/)) if (part.trim()) fragment.append(el('p', '', part.trim()));
      return fragment;
    };
    const linesKey = current => current.length + ':' + (current[0]?.text || '') + ':' + (current.at(-1)?.text || '');

    const host = el('div');
    host.id = 'inori-research';
    host.hidden = true;
    const shadow = host.attachShadow({ mode: 'open' });
    // Until the stylesheets apply, the host is a hidden block at the end of
    // the page; its box means nothing to the lyrics panel yet.
    let styled = false;
    Inori.appearance.style(shadow, 'research').then(() => { styled = true; applyLayout(); layoutChanged(); });
    // A glass surface: the class, its kind, and a scrim as its first child.
    const panel = el('aside', 'panel glass');
    panel.dataset.surface = 'annotations';
    const scrim = el('div', 'scrim');
    scrim.setAttribute('aria-hidden', 'true');

    const head = el('header', 'head');
    const art = el('img', 'art'); art.alt = ''; art.referrerPolicy = 'no-referrer'; art.hidden = true;
    art.addEventListener('error', () => { art.hidden = true; });
    const identity = el('div', 'identity');
    const title = el('div', 'title');
    const subtitle = el('div', 'subtitle');
    identity.append(title, subtitle);
    const foldButton = textButton('icon-button', undefined, () => setCollapsed(!layout.collapsed));
    const closeButton = iconButton('close', () => close());
    head.append(art, identity, foldButton, closeButton);

    const body = el('div', 'body');
    const message = el('div', 'message');
    const messageText = el('p', '', '');
    const retry = textButton('pill', undefined, () => load(true));
    message.append(messageText, retry);
    const about = el('section', 'about');
    const aboutText = el('div', 'prose clamp');
    const more = textButton('more', undefined, () => { more.textContent = t(aboutText.classList.toggle('clamp') ? 'more' : 'less'); });
    const aboutTitle = el('h2');
    about.append(aboutTitle, aboutText, more);
    const facts = el('dl', 'facts');
    const notesSection = el('section', 'notes');
    const notesTitle = el('h2');
    const notesList = el('div', 'list');
    const notesEmpty = el('p', 'quiet');
    notesSection.append(notesTitle, notesList, notesEmpty);
    body.append(message, about, facts, notesSection);

    const search = el('form', 'search'); search.hidden = true;
    const searchInput = el('input'); searchInput.type = 'search'; searchInput.maxLength = 200;
    const searchSubmit = el('button', 'pill'); searchSubmit.type = 'submit';
    const results = el('div', 'results');
    const searchRow = el('div', 'search-row');
    searchRow.append(searchInput, searchSubmit);
    search.append(searchRow, results);
    search.addEventListener('submit', event => { event.preventDefault(); runSearch(); });

    const foot = el('footer', 'foot');
    const langGroup = el('div', 'segmented');
    langGroup.setAttribute('role', 'group');
    const langTranslated = textButton('', undefined, () => setLang('id'));
    const langOriginal = textButton('', undefined, () => setLang('original'));
    langGroup.append(langTranslated, langOriginal);
    const busy = el('span', 'busy');
    const translateAgain = textButton('link', undefined, () => translate());
    const source = el('span', 'source');
    const wrong = textButton('link push', undefined, () => toggleSearch());
    foot.append(langGroup, busy, translateAgain, source, wrong);

    // Edges to resize by: the left side for the width, the bottom corner for
    // width and height (only the height while docked in the column).
    const sideGrip = el('div', 'grip side'); sideGrip.setAttribute('aria-hidden', 'true');
    const cornerGrip = el('div', 'grip corner'); cornerGrip.setAttribute('aria-hidden', 'true');

    panel.append(scrim, head, body, search, foot, sideGrip, cornerGrip);
    shadow.append(panel);

    // The fixed words, in the interface language of the moment; every draw
    // sets them again, so a language change shows at the next one.
    const setLabel = (node, text) => { node.title = text; node.setAttribute('aria-label', text); };
    function label() {
      panel.setAttribute('aria-label', t('label'));
      setLabel(closeButton, t('close'));
      retry.textContent = I18n.t('common.retry');
      more.textContent = t(aboutText.classList.contains('clamp') ? 'more' : 'less');
      aboutTitle.textContent = t('about');
      notesEmpty.textContent = t('notesEmpty');
      searchInput.placeholder = t('searchPlaceholder');
      searchInput.setAttribute('aria-label', t('searchLabel'));
      searchSubmit.textContent = t('search');
      langGroup.setAttribute('aria-label', t('langGroup'));
      langTranslated.textContent = t('langTranslated');
      langOriginal.textContent = t('langOriginal');
      translateAgain.textContent = t('translate');
      translateAgain.title = t('translateFailed');
      wrong.textContent = t('wrongSong');
    }
    label();
    // Keys typed here must not reach YouTube's shortcuts (k, j, l, f, …).
    for (const name of ['click', 'dblclick', 'keydown', 'keyup', 'keypress', 'pointerdown', 'wheel']) panel.addEventListener(name, event => event.stopPropagation());
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !search.hidden) { search.hidden = true; event.preventDefault(); }
    });

    const state = { open: false, key: '', data: null, translated: null, lang: 'id', status: 'idle', notes: [],
      marks: new Map(), active: null, line: -1, request: 0, quietUntil: 0, translating: false, translateFailed: false,
      linesKey: '', retried: false, searchRequest: 0 };
    let layout = {};
    // Reading or scrolling the notes holds the automatic scroll for a while.
    for (const name of ['wheel', 'pointerdown', 'keydown', 'touchstart']) body.addEventListener(name, () => { state.quietUntil = Date.now() + 6000; }, { passive: true });

    function setMessage(text, canRetry = false) {
      messageText.textContent = text;
      message.hidden = !text;
      retry.hidden = !canRetry;
    }
    function setLang(lang) {
      state.lang = lang;
      draw();
    }
    const translatedText = (kind, id) => {
      if (state.lang !== 'id' || !state.translated) return '';
      return kind === 'about' ? state.translated.description || '' : state.translated.notes?.[id] || '';
    };

    // Ranges of lyric lines each note is about, and the reverse map that
    // content.js uses to mark annotated lines.
    function mapNotes() {
      const current = lines();
      state.linesKey = linesKey(current);
      const referents = state.data?.referents || [];
      const placed = Core.annotationMarks(current, referents);
      state.notes = referents.map((referent, index) => ({ ...referent, ranges: placed.ranges[index], target: placed.targets[index] }));
      state.notes.sort((a, b) => (a.target ?? 1e9) - (b.target ?? 1e9));
      state.marks = placed.marks;
      marksChanged();
    }

    // Folded to its header, the panel still says when the sung line has a note.
    function drawSubtitle() {
      const data = state.data;
      const here = !!data && layout.collapsed === true && state.marks.has(state.line);
      subtitle.classList.toggle('live', here);
      const count = state.notes.length;
      subtitle.textContent = here ? t('lineHasNote')
        : !data ? t('fromGenius')
        : layout.collapsed && count ? counted(data.artist, count)
        : data.artist || t('fromGenius');
    }
    // "Selengkapnya" only when the text is longer than the clamped box.
    function measureAbout() {
      if (about.hidden || layout.collapsed) return;
      requestAnimationFrame(() => {
        more.hidden = aboutText.classList.contains('clamp') && aboutText.scrollHeight <= aboutText.clientHeight + 2;
      });
    }

    function draw() {
      const data = state.data;
      label();
      panel.dataset.status = state.status;
      const cover = geniusAddress(data?.art, 'images.genius.com') ? data.art : '';
      art.hidden = !cover;
      if (cover && art.getAttribute('src') !== cover) art.src = cover;
      title.textContent = data?.title || t('title');
      drawSubtitle();
      about.hidden = !data?.description;
      aboutText.replaceChildren(paragraphs(translatedText('about') || data?.description || ''));
      facts.replaceChildren();
      const fact = (label, value) => {
        if (!value || (Array.isArray(value) && !value.length)) return;
        const row = el('div', 'fact');
        const detail = el('dd');
        if (Array.isArray(value)) value.forEach((item, index) => {
          if (index) detail.append(', ');
          detail.append(item.url ? link('', item.title, item.url) : item.title);
        });
        else detail.textContent = value;
        row.append(el('dt', '', label), detail);
        facts.append(row);
      };
      if (data) {
        fact(t('fact.release'), data.release);
        fact(t('fact.album'), data.album);
        fact(t('fact.producers'), data.producers.join(', '));
        fact(t('fact.writers'), data.writers.join(', '));
        for (const relation of data.relations) {
          fact(RELATIONS.has(relation.type) ? t('relation.' + relation.type) : relation.type, relation.songs);
        }
        if (data.indonesian) fact(t('fact.translation'), [{ title: t('fact.translationLink'), url: data.indonesian }]);
      }
      facts.hidden = !facts.children.length;
      notesSection.hidden = !data;
      notesTitle.textContent = state.notes.length ? t('notesCount', { count: state.notes.length }) : t('notes');
      notesEmpty.hidden = state.notes.length > 0;
      notesList.replaceChildren(...state.notes.map(note => {
        const card = el('article', 'note');
        card.dataset.id = String(note.id);
        card.classList.toggle('active', state.active === note.id);
        card.classList.toggle('unplaced', !note.ranges.length);
        const quote = el('blockquote', '', note.fragment);
        const text = el('div', 'prose');
        text.append(paragraphs(translatedText('note', note.id) || note.body));
        const meta = el('div', 'meta');
        if (note.verified) meta.append(el('span', 'tag verified', t('tag.verified')));
        else if (note.state === 'unreviewed') meta.append(el('span', 'tag', t('tag.unreviewed')));
        if (!note.ranges.length) meta.append(el('span', 'tag', t('tag.unplaced')));
        if (note.url) meta.append(link('open', t('openOnGenius'), note.url));
        card.append(quote, text, meta);
        if (note.ranges.length) {
          card.tabIndex = 0;
          card.title = t('jump');
          const jump = event => {
            if (event.target instanceof Element && event.target.closest('a')) return;
            if (event.type === 'keydown' && event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            seek(note.target);
          };
          card.addEventListener('click', jump);
          card.addEventListener('keydown', jump);
        }
        return card;
      }));
      const hasTranslation = !!state.translated && (!!state.translated.description || Object.values(state.translated.notes || {}).some(Boolean));
      langGroup.hidden = !hasTranslation;
      langTranslated.setAttribute('aria-pressed', String(state.lang === 'id'));
      langOriginal.setAttribute('aria-pressed', String(state.lang !== 'id'));
      busy.textContent = state.translating ? t('translating') : '';
      translateAgain.hidden = !state.translateFailed || state.translating || hasTranslation;
      source.replaceChildren(...(data?.url && !state.translating ? [link('', 'Genius', data.url)] : []));
      wrong.hidden = state.status === 'idle' || state.status === 'loading';
      measureAbout();
    }

    async function translate() {
      const id = state.data?.id;
      if (!id || state.translated || state.translating) return;
      if (!state.data.description && !state.data.referents.length) return;
      state.translating = true; state.translateFailed = false; draw();
      const response = await send({ type: 'INORI_GENIUS_TRANSLATE', songId: id });
      if (state.data?.id !== id || !state.translating) return;
      state.translating = false;
      if (response?.ok && response.translated) state.translated = response.translated;
      else state.translateFailed = true;
      draw();
    }

    async function load(force = false) {
      if (!state.open) return;
      const wanted = song();
      if (!wanted) {
        state.request++;
        state.key = ''; state.data = null; state.translated = null; state.translating = false; state.status = 'idle';
        state.notes = []; state.marks = new Map(); state.active = null; search.hidden = true;
        setMessage(t('idle')); marksChanged(); draw();
        return;
      }
      const key = wanted.videoId + '|' + wanted.titles[0] + '|' + (wanted.artists[0] || '');
      if (!force && key === state.key) {
        // Same song, other lyrics (another version picked): map again.
        if (state.data && linesKey(lines()) !== state.linesKey) { mapNotes(); draw(); setLine(state.line, true); }
        return;
      }
      const request = ++state.request;
      if (key !== state.key) {
        state.retried = false;
        searchInput.value = ''; results.replaceChildren();
        aboutText.classList.add('clamp'); more.textContent = t('more');
      }
      state.key = key; state.data = null; state.translated = null; state.translating = false; state.translateFailed = false;
      state.active = null; state.notes = []; state.marks = new Map(); state.status = 'loading';
      search.hidden = true; marksChanged();
      setMessage(t('looking')); draw();
      const response = await send({ type: 'INORI_GENIUS', ...wanted });
      if (request !== state.request) return;
      if (!response?.ok) {
        if (response?.dead) {
          state.status = 'error'; setMessage(response.error); draw();
          return;
        }
        // One quiet retry: a slow first answer from Genius is common.
        if (!state.retried) {
          state.retried = true;
          setTimeout(() => { if (request === state.request) load(true); }, 2500);
          return;
        }
        state.status = 'error';
        setMessage(t('unreachable'), true); draw();
        return;
      }
      if (!response.song) {
        state.status = 'missing';
        setMessage(t('missing'));
        showCandidates(response.candidates || []);
        searchInput.value = `${wanted.titles[0]} ${wanted.artists[0] || ''}`.trim();
        search.hidden = false; draw();
        return;
      }
      state.status = 'ready'; state.data = response.song; state.translated = response.translated || null;
      setMessage('');
      mapNotes(); draw();
      body.scrollTop = 0;
      setLine(state.line, true);
      if (wanted.translate) translate();
    }

    function showCandidates(candidates) {
      results.replaceChildren(...candidates.map(candidate => {
        const item = textButton('result', '', () => pick(candidate.id));
        item.append(el('span', 'result-title', candidate.title), el('span', 'result-artist',
          candidate.notes ? counted(candidate.artist, candidate.notes) : candidate.artist));
        return item;
      }));
      if (!candidates.length) results.append(el('p', 'quiet', t('noResults')));
    }
    async function runSearch() {
      const query = searchInput.value.trim();
      if (!query) return;
      const request = ++state.searchRequest;
      searchSubmit.disabled = true;
      results.replaceChildren(el('p', 'quiet', t('searching')));
      const response = await send({ type: 'INORI_GENIUS_SEARCH', query });
      if (request !== state.searchRequest) return;
      searchSubmit.disabled = false;
      if (!response?.ok) {
        results.replaceChildren(el('p', 'quiet', response?.dead ? response.error : t('searchFailed')));
        return;
      }
      showCandidates(response.candidates || []);
    }
    async function pick(songId) {
      const wanted = song();
      if (!wanted) return;
      state.searchRequest++;
      const response = await send({ type: 'INORI_GENIUS_PICK', videoId: wanted.videoId, songId });
      if (!response?.ok) {
        results.replaceChildren(el('p', 'quiet', response?.dead ? response.error : t('pickFailed')));
        return;
      }
      search.hidden = true;
      load(true);
    }
    function toggleSearch() {
      search.hidden = !search.hidden;
      if (!search.hidden) {
        const wanted = song();
        if (!searchInput.value && wanted) searchInput.value = `${wanted.titles[0]} ${wanted.artists[0] || ''}`.trim();
        searchInput.focus({ preventScroll: true });
      }
    }

    // The note for the line being sung lights up and scrolls into view,
    // unless the viewer is reading elsewhere in the list.
    function scrollToActive(smooth) {
      const card = state.active !== null ? notesList.querySelector(`[data-id="${state.active}"]`) : null;
      if (!card || layout.collapsed || Date.now() <= state.quietUntil) return;
      const top = body.scrollTop + card.getBoundingClientRect().top - body.getBoundingClientRect().top - 16;
      const motion = smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches;
      body.scrollTo({ top: Math.max(0, top), behavior: motion ? 'smooth' : 'auto' });
    }
    function setLine(index, force = false) {
      const changed = index !== state.line;
      state.line = index;
      if (!state.open || !state.data) return;
      if (changed && layout.collapsed) drawSubtitle();
      const id = state.marks.get(index) ?? null;
      if (id === state.active && !force) return;
      if (id === null && !force) return; // keep the last note lit between notes
      state.active = id;
      for (const card of notesList.children) card.classList.toggle('active', card.dataset.id === String(id));
      scrollToActive(true);
    }

    // Layout. With nothing saved the panel is a column on the right, between
    // the site's top bar and the bottom of the window; a saved place pins its
    // top-right corner and its height instead.
    const viewport = () => ({ width: document.documentElement.clientWidth || window.innerWidth, height: window.innerHeight });
    const docked = () => host.classList.contains('docked');
    const widthBounds = view => ({ low: Math.min(WIDTH.min, view.width - 2 * EDGE), high: Math.min(WIDTH.max, view.width - 2 * EDGE) });
    // The free column between the site's bars: each edge keeps BAR_GAP from
    // its bar and at least EDGE from the window.
    function edges() {
      const bars = (typeof insets === 'function' ? insets() : insets) ?? {};
      const gap = value => Math.max(EDGE, Math.round((Number.isFinite(value) ? Math.max(0, value) : 0) + BAR_GAP));
      return { top: gap(bars.top), bottom: gap(bars.bottom), right: gap(bars.right) };
    }
    let column = edges();
    function applyLayout() {
      const folded = layout.collapsed === true;
      host.classList.toggle('collapsed', folded);
      host.classList.toggle('placed', !docked() && !!layout.place);
      foldButton.replaceChildren(icon(folded ? 'expand' : 'collapse'));
      setLabel(foldButton, t(folded ? 'unfold' : 'fold'));
      foldButton.setAttribute('aria-expanded', String(!folded));
      head.title = docked() ? '' : t(folded ? 'headFolded' : 'headMove');
      const style = host.style;
      for (const name of ['top', 'right', 'bottom', 'width', 'height', 'max-height']) style.removeProperty(name);
      if (docked()) {
        if (!folded && layout.dockHeight) style.maxHeight = `${clamp(layout.dockHeight, DOCK_HEIGHT.min, DOCK_HEIGHT.max)}px`;
      } else {
        const view = viewport();
        const bounds = widthBounds(view);
        const width = clamp(layout.width || WIDTH.normal, bounds.low, bounds.high);
        style.width = `${Math.round(width)}px`;
        if (layout.place) {
          // The top stays where it was put; the panel gets shorter to fit
          // below it rather than jumping up.
          const right = clamp(layout.place.right, EDGE, view.width - width - EDGE);
          const top = clamp(layout.place.top, EDGE, view.height - EDGE - (folded ? head.offsetHeight || 64 : MIN_HEIGHT));
          Object.assign(style, { right: `${Math.round(right)}px`, top: `${Math.round(top)}px`, bottom: 'auto' });
          if (!folded) style.maxHeight = `${Math.round(clamp(layout.place.height, MIN_HEIGHT, view.height - EDGE - top))}px`;
        } else {
          style.right = `${column.right}px`;
        }
      }
      drawSubtitle();
      if (!folded) measureAbout();
    }
    function commit(next) {
      layout = cleanLayout(next);
      applyLayout();
      saveLayout(layout);
      layoutChanged();
    }
    function setCollapsed(folded) {
      commit({ ...layout, collapsed: folded });
      // Opened again: the note for the line being sung is in view.
      if (!folded) requestAnimationFrame(() => scrollToActive(false));
    }

    // Moving by the header. A plain click opens a folded panel.
    let gesture = null;
    let movedAt = 0;
    head.addEventListener('pointerdown', event => {
      if (event.button !== 0 || docked() || event.target.closest('button, a')) return;
      const rect = host.getBoundingClientRect();
      const view = viewport();
      // The most height it may take where it is put: the one chosen with
      // the corner, else the free column.
      const expanded = layout.place?.height ?? view.height - column.top - column.bottom;
      gesture = { kind: 'move', pointer: event.pointerId, x: event.clientX, y: event.clientY,
        startRight: view.width - rect.right, startTop: rect.top, right: view.width - rect.right, top: rect.top,
        width: rect.width, height: rect.height, expanded, moved: false };
      head.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    head.addEventListener('pointermove', event => {
      if (gesture?.kind !== 'move' || event.pointerId !== gesture.pointer) return;
      // The button came up where this panel did not see it (capture lost
      // when the page moved the panel): the move ends here.
      if (!event.buttons) { finishMove(event); return; }
      const dx = event.clientX - gesture.x; const dy = event.clientY - gesture.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
      if (!gesture.moved) { gesture.moved = true; host.classList.add('moving'); }
      // Kept on screen while it moves, not only when it is let go.
      const view = viewport();
      gesture.right = Math.round(clamp(gesture.startRight - dx, EDGE, view.width - gesture.width - EDGE));
      gesture.top = Math.round(clamp(gesture.startTop + dy, EDGE, view.height - gesture.height - EDGE));
      Object.assign(host.style, { right: `${gesture.right}px`, top: `${gesture.top}px`, bottom: 'auto', height: `${gesture.height}px` });
    });
    const finishMove = event => {
      if (gesture?.kind !== 'move' || event.pointerId !== gesture.pointer) return;
      const { moved, right, top, expanded } = gesture;
      gesture = null; host.classList.remove('moving');
      if (!moved) return;
      movedAt = Date.now();
      commit({ ...layout, place: { right, top, height: expanded } });
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) head.addEventListener(name, finishMove);
    let openedAt = 0;
    head.addEventListener('click', event => {
      if (!layout.collapsed || event.target.closest('button, a') || Date.now() - movedAt < 400) return;
      openedAt = Date.now();
      setCollapsed(false);
    });
    // The second click of a double click on a folded panel is not a reset:
    // the first one has just opened it.
    head.addEventListener('dblclick', event => {
      if (docked() || layout.collapsed || !layout.place || event.target.closest('button, a') || Date.now() - openedAt < 600) return;
      const { place, ...rest } = layout;
      commit(rest);
    });

    function startResize(event) {
      if (event.button !== 0 || layout.collapsed) return;
      const rect = host.getBoundingClientRect();
      gesture = { kind: event.currentTarget === sideGrip ? 'side' : 'corner', pointer: event.pointerId,
        x: event.clientX, y: event.clientY, width: rect.width, height: rect.height,
        right: viewport().width - rect.right, top: rect.top, docked: docked(), result: null };
      event.currentTarget.setPointerCapture(event.pointerId);
      host.classList.add('resizing');
      event.preventDefault(); event.stopPropagation();
    }
    function moveResize(event) {
      if (!gesture || gesture.kind === 'move' || event.pointerId !== gesture.pointer) return;
      if (!event.buttons) { finishResize(event); return; }
      const dx = event.clientX - gesture.x; const dy = event.clientY - gesture.y;
      if (gesture.docked) {
        const height = Math.round(clamp(gesture.height + dy, DOCK_HEIGHT.min, DOCK_HEIGHT.max));
        host.style.height = `${height}px`;
        gesture.result = { dockHeight: height };
        return;
      }
      const view = viewport();
      const bounds = widthBounds(view);
      // The right edge stays put; the panel grows to the left.
      const width = Math.round(clamp(gesture.width - dx, bounds.low, Math.min(bounds.high, view.width - gesture.right - EDGE)));
      host.style.width = `${width}px`;
      gesture.result = { width };
      if (gesture.kind === 'corner') {
        const height = Math.round(clamp(gesture.height + dy, MIN_HEIGHT, view.height - EDGE - gesture.top));
        Object.assign(host.style, { right: `${gesture.right}px`, top: `${gesture.top}px`, bottom: 'auto', height: `${height}px` });
        gesture.result.place = { right: gesture.right, top: gesture.top, height };
      }
    }
    function finishResize(event) {
      if (!gesture || gesture.kind === 'move' || event.pointerId !== gesture.pointer) return;
      const result = gesture.result;
      gesture = null; host.classList.remove('resizing');
      if (result) commit({ ...layout, ...result });
    }
    for (const grip of [sideGrip, cornerGrip]) {
      grip.addEventListener('pointerdown', startResize);
      grip.addEventListener('pointermove', moveResize);
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) grip.addEventListener(name, finishResize);
    }
    window.addEventListener('resize', () => { if (state.open && !gesture) applyLayout(); });

    // Docked in the column, the glass follows "Di balik panel" as the lyrics
    // card above it does; floating, it bends the page.
    let backdrop = '';
    function registerGlass() {
      const wanted = docked() ? 'knob' : 'auto';
      if (wanted === backdrop) return;
      if (backdrop) Inori.glass.unregister(panel);
      backdrop = wanted;
      Inori.glass.register(panel, { surface: 'annotations', radius: RADIUS, backdrop });
    }
    // On the page (inside the player while it is fullscreen), or below the
    // lyrics when they are docked in the column. The column clears the
    // site's bars (insets).
    function place(dock) {
      const fullscreen = document.fullscreenElement;
      const root = dock || fullscreen || document.body || document.documentElement;
      if (host.parentElement !== root) root.append(host);
      const wasDocked = docked();
      host.classList.toggle('docked', !!dock);
      registerGlass();
      // Set on the element itself: the site's own rules for the column win
      // over the panel's stylesheet.
      if (dock) host.style.marginTop = '12px'; else host.style.removeProperty('margin-top');
      const right = column.right;
      column = edges();
      host.style.setProperty('--top', `${column.top}px`);
      host.style.setProperty('--bottom', `${column.bottom}px`);
      if (wasDocked !== !!dock || right !== column.right) applyLayout();
    }
    // The box the lyrics panel keeps clear of, while this one floats.
    function avoid() {
      if (!state.open || !styled || docked() || !host.isConnected) return null;
      const rect = host.getBoundingClientRect();
      return rect.width && rect.height ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null;
    }
    function setOpen(open) {
      if (open === state.open) return;
      state.open = open;
      host.hidden = !open;
      if (open) { applyLayout(); load(); }
      else {
        gesture = null; host.classList.remove('moving', 'resizing');
        state.marks = new Map(); state.linesKey = ''; marksChanged();
      }
      layoutChanged();
    }
    function setLayout(value) {
      const next = cleanLayout(value);
      if (gesture || JSON.stringify(next) === JSON.stringify(layout)) return;
      layout = next;
      applyLayout();
    }
    registerGlass();
    onHost?.(host);
    return {
      host, place, avoid, setOpen, setLayout, setLine,
      refresh: () => { if (state.open) load(); },
      marks: () => state.open ? state.marks : new Map(),
      isOpen: () => state.open,
    };
  }
  globalThis.InoriResearch = Object.freeze({ create, cleanLayout });
})();
