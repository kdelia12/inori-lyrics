/* Research mode: song facts and line annotations from Genius' public web
   API (the one genius.com itself uses; no account or key). Only a title and
   an artist are sent. Pages are kept two weeks, matches and picks as long as
   the songs they belong to; notes can be translated into Indonesian once. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const { DAY, fresh, boundedString, geniusText, geniusChoices, parseJsonObject } = W.util;
  const GENIUS = 'https://genius.com/api';
  // What a saved Genius page holds; 2 adds the place of section notes.
  const GENIUS_FORMAT = 2;
  // Song notes and annotations in Indonesian. Quoted lyrics stay in their
  // own script.
  const SYSTEM_NOTES = [
    'You translate notes about a song (its background and annotations on its lyrics) into natural, everyday Indonesian.',
    'The user message is a JSON object {"song": string, "texts": [string, ...]}. Translate every entry of "texts".',
    'Keep quoted lyrics in Japanese, Chinese, Korean or another non-Latin script exactly as they are; translate their English glosses.',
    'Keep names of people, groups, works and places. Keep paragraph breaks as \\n. Do not add, drop, merge or explain entries.',
    'Reply with ONLY a JSON object {"lines": [string, ...]} with exactly one translation per entry of "texts", in the same order.',
  ].join(' ');

  W.net.source('genius', { hosts: ['genius.com'] });

  const geniusUrl = (value, host = 'genius.com') => {
    try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === host ? url.href : ''; }
    catch { return ''; }
  };
  async function geniusJson(path) {
    const data = await W.net.fetchJson(GENIUS + path, { headers: { Accept: 'application/json' } }, 12000, 4 * 1024 * 1024);
    if (!data?.response || typeof data.response !== 'object') throw new Error('INVALID_GENIUS_RESPONSE');
    return data.response;
  }
  function geniusHit(result) {
    const id = Number(result?.id);
    if (!Number.isSafeInteger(id) || id <= 0) return null;
    return { id, title: geniusText(result.title, 300), artist: geniusText(result.primary_artist?.name || result.artist_names, 200),
      artists: (Array.isArray(result.primary_artists) ? result.primary_artists : []).map(artist => geniusText(artist?.name, 200)).filter(Boolean).slice(0, 4),
      url: geniusUrl(result.url), art: geniusUrl(result.song_art_image_thumbnail_url, 'images.genius.com'),
      notes: Number.isSafeInteger(result.annotation_count) ? result.annotation_count : 0 };
  }
  async function geniusSearch(query) {
    const response = await geniusJson('/search/song?per_page=10&q=' + encodeURIComponent(query.slice(0, 200)));
    const hits = response.sections?.[0]?.hits || response.hits || [];
    return hits.map(hit => geniusHit(hit?.result)).filter(Boolean);
  }
  // What the research panel shows, cut down to plain text and safe links.
  async function geniusPage(id) {
    const song = (await geniusJson(`/songs/${id}?text_format=plain`)).song;
    if (!song) throw new Error('INVALID_GENIUS_RESPONSE');
    const names = list => (Array.isArray(list) ? list : []).map(artist => geniusText(artist?.name, 200)).filter(Boolean).slice(0, 8);
    const relations = [];
    for (const relation of Array.isArray(song.song_relationships) ? song.song_relationships : []) {
      if (!['samples', 'interpolates', 'cover_of', 'remix_of', 'live_version_of'].includes(relation?.relationship_type)) continue;
      const songs = (relation.songs || []).map(item => ({ title: geniusText(item?.full_title, 300), url: geniusUrl(item?.url) })).filter(item => item.title).slice(0, 6);
      if (songs.length) relations.push({ type: relation.relationship_type, songs });
    }
    const indonesian = (song.song_relationships || []).find(relation => relation?.relationship_type === 'translations')
      ?.songs?.find(item => item?.language === 'id' || /terjemahan indonesia/i.test(item?.full_title || ''));
    const referents = [];
    // At most four pages, each one further on than the last.
    for (let page = 1, count = 0; page && count < 4; count++) {
      const response = await geniusJson(`/referents?song_id=${id}&text_format=plain&per_page=50&page=${page}`);
      for (const referent of response.referents || []) {
        const note = referent?.annotations?.[0];
        const body = geniusText(note?.body?.plain, 4000);
        const fragment = geniusText(referent?.fragment, 600);
        if (!body || !fragment || !Number.isSafeInteger(referent.id)) continue;
        referents.push({ id: referent.id, fragment, body, state: geniusText(referent.classification, 20),
          verified: note.verified === true, votes: Number.isFinite(note.votes_total) ? note.votes_total : 0,
          url: geniusUrl(referent.url) || geniusUrl('https://genius.com/' + referent.id) });
      }
      page = Number.isSafeInteger(response.next_page) && response.next_page > page ? response.next_page : 0;
    }
    // A note on a section heading ("[Verse 1]") quotes only the heading. The
    // song's page has the lyrics around it, so the panel can place the note
    // where that section starts. Without the page, those notes stay unplaced.
    if (referents.some(referent => Core.sectionHeading(referent.fragment)) && geniusUrl(song.url)) {
      try {
        const sections = Core.geniusSections(await W.net.fetchText(geniusUrl(song.url), { headers: { Accept: 'text/html' } }, 15000, 6 * 1024 * 1024));
        for (const referent of referents) if (sections[referent.id]) referent.section = sections[referent.id];
      } catch { /* the notes stay unplaced */ }
    }
    return { format: GENIUS_FORMAT, id, title: geniusText(song.title, 300), artist: geniusText(song.primary_artist?.name || song.artist_names, 200),
      url: geniusUrl(song.url), art: geniusUrl(song.song_art_image_thumbnail_url, 'images.genius.com'),
      description: geniusText(song.description?.plain, 6000), release: geniusText(song.release_date_for_display, 60),
      album: geniusText(song.album?.name, 200), producers: names(song.producer_artists), writers: names(song.writer_artists),
      relations, indonesian: geniusUrl(indonesian?.url), referents: referents.slice(0, 120) };
  }

  // { data, translated } for a Genius song id.
  async function geniusSong(id) {
    const cached = await W.cache.getGenius('song:' + id);
    // Pages saved before section headings were placed are read again once.
    const usable = fresh(cached, 14 * DAY);
    if (usable && cached.value.data.format === GENIUS_FORMAT) return cached.value;
    return W.inFlight('genius:' + id, async () => {
      let data;
      try { data = await geniusPage(id); }
      catch (error) { if (usable) return cached.value; throw error; }
      // Notes already translated stay translated.
      const value = { data, translated: usable ? cached.value.translated : null };
      void W.cache.putGenius('song:' + id, value);
      return value;
    });
  }

  // The Genius page for the song on screen: a page picked by hand for this
  // song, else the best search result for the names it goes by. A match is
  // remembered, and so is having found none (for three days).
  async function geniusFor(message) {
    const titles = (Array.isArray(message.titles) ? message.titles : []).filter(value => boundedString(value, 300) && value.trim()).slice(0, 3);
    const artists = (Array.isArray(message.artists) ? message.artists : []).filter(value => boundedString(value, 200)).slice(0, 3);
    const songKey = Core.isSongKey(message.videoId) ? message.videoId : '';
    if (!titles.length) throw new Error('INVALID_GENIUS_REQUEST');
    const pick = songKey ? (await W.cache.getSong(songKey))?.geniusPick : null;
    let songId = pick?.songId;
    let candidates = [];
    const match = 'match:' + JSON.stringify([titles[0], artists[0] || '']);
    if (!songId) {
      const known = await W.cache.getGenius(match);
      if (known && fresh(known, known.value.songId ? 365 * DAY : 3 * DAY)) {
        songId = known.value.songId;
        if (!songId) candidates = known.value.candidates || [];
      } else {
        const queries = [...new Set(titles.map((title, index) => `${Core.cleanTitle(title)} ${Core.cleanArtist(artists[index] || artists[0] || '')}`.trim()))].slice(0, 2);
        let best = null;
        for (const query of queries) {
          const hits = await geniusSearch(query);
          if (!candidates.length) candidates = hits.slice(0, 6);
          for (const hit of hits) {
            const score = Core.geniusScore(hit, titles, artists);
            if (score > (best?.score || 0)) best = { score, id: hit.id };
          }
          if (best?.score >= 0.9) break;
        }
        songId = best?.id || 0;
        candidates = geniusChoices(candidates);
        void W.cache.putGenius(match, songId ? { songId } : { songId: 0, candidates });
      }
    }
    if (!songId) return { ok: true, song: null, candidates };
    const song = await geniusSong(songId);
    return { ok: true, song: song.data, translated: song.translated || null, picked: !!pick };
  }

  function geniusTranslate(id) {
    return W.inFlight('genius-translate:' + id, async () => {
      const cached = await W.cache.getGenius('song:' + id);
      if (!cached) throw new Error('INVALID_GENIUS_REQUEST');
      const { data, translated } = cached.value;
      if (translated) return translated;
      if (!W.ai.enabled()) throw new Error('DEEPSEEK_NOT_CONFIGURED');
      const texts = [data.description, ...data.referents.map(referent => referent.body)];
      const output = new Array(texts.length).fill('');
      // Batches of about 8000 characters keep each reply well inside limits.
      let batch = [];
      let size = 0;
      const flush = async () => {
        const items = batch.filter(index => texts[index]);
        batch = []; size = 0;
        if (!items.length) return;
        const reply = await W.ai.chat({ purpose: 'translate', system: SYSTEM_NOTES, json: true, timeoutMs: 90000,
          user: JSON.stringify({ song: `${data.title} — ${data.artist}`, texts: items.map(index => texts[index]) }) });
        const lines = parseJsonObject(reply.text)?.lines;
        if (!Array.isArray(lines) || lines.length !== items.length) throw new Error('INVALID_DEEPSEEK_RESPONSE');
        items.forEach((index, position) => { output[index] = geniusText(lines[position], 6000); });
      };
      for (let index = 0; index < texts.length; index++) {
        if (size + texts[index].length > 8000 && batch.length) await flush();
        batch.push(index); size += texts[index].length;
      }
      await flush();
      const result = { description: output[0], notes: Object.fromEntries(data.referents.map((referent, index) => [referent.id, output[index + 1]])) };
      void W.cache.putGenius('song:' + id, { data, translated: result });
      return result;
    });
  }

  W.router.on('INORI_GENIUS', geniusFor, { from: 'any' });
  W.router.on('INORI_GENIUS_SEARCH', async message => {
    const query = boundedString(message.query, 200) ? message.query.trim() : '';
    if (!query) throw new Error('INVALID_GENIUS_REQUEST');
    return { ok: true, candidates: (await geniusSearch(query)).slice(0, 8) };
  }, { from: 'any' });
  W.router.on('INORI_GENIUS_PICK', async message => {
    if (!Core.isSongKey(message.videoId)) throw new Error('INVALID_GENIUS_REQUEST');
    const songId = Number(message.songId);
    const saved = await W.cache.patchSong(message.videoId, {
      geniusPick: Number.isSafeInteger(songId) && songId > 0 ? { songId } : null });
    return saved.ok ? { ok: true } : saved;
  }, { from: 'any' });
  W.router.on('INORI_GENIUS_TRANSLATE', async message => {
    const songId = Number(message.songId);
    if (!Number.isSafeInteger(songId) || songId <= 0) throw new Error('INVALID_GENIUS_REQUEST');
    return { ok: true, translated: await geniusTranslate(songId) };
  }, { from: 'any' });
})();
