/* Lyrics for the song on screen: LRCLIB first, then Apple Music (through
   Paxsenix) and Unison; word timing from Apple Music, LyricsPlus and Unison;
   the search sheet, picks, offsets, the reset of one song and the check of
   saved songs. Only a song's title, artist, length and a provider's track id
   leave the browser.

   The song library comes first: lyrics picked for a song load from it
   without asking anyone, and when the sources cannot be reached or no
   longer find the song, the lyrics it showed last time are used. A song
   with no pick takes the pick of the same song saved under another key
   when both lengths agree, or is offered it (suggestedPick). */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const { cache } = W;
  const { DAY, fresh, boundedString, safeRecord, hasWords, parseJsonObject } = W.util;
  const t = (key, vars) => InoriI18n.t('worker.lyrics.' + key, vars);
  const LRCLIB = 'https://lrclib.net/api';
  // Community sources of word-timed lyrics (the ones ivLyrics reads).
  const LYRICSPLUS = 'https://lyricsplus.prjktla.my.id/v2/lyrics/get';
  const UNISON = 'https://unison.boidu.dev/lyrics';
  // Apple Music lyrics through Paxsenix, whose owner leaves this endpoint open
  // to everyone; the song is found with Apple's public iTunes Search API.
  const ITUNES = 'https://itunes.apple.com/search';
  const PAXSENIX_APPLE = 'https://lyrics.paxsenix.org/apple-music/lyrics';
  const SYSTEM_EXTRACT = 'Extract the song title and artist from a YouTube or YouTube Music video title. Reply with ONLY a JSON object: {"title": string, "artist": string}. Use the English or romanized song name. Remove feature credits (feat., ft.), version tags (MV, Official Video, Live, Performance), transliteration annotations, and uploader or channel names that are not the performer. If the title already names the song, return it unchanged.';
  // The one song INORI_CHECK_SOURCES asks every lyric source about.
  const PROBE = { title: 'Bohemian Rhapsody', artist: 'Queen', duration: 355 };
  const JSON_HEADERS = { headers: { Accept: 'application/json' } };
  const lrclibRef = id => 'lrclib:' + id;
  // A pick names lyrics this file can load again.
  const loadable = ref => /^lrclib:\d{1,12}$/.test(ref ?? '') || !!Core.providerId(ref);

  InoriI18n.define('worker', {
    id: { lyrics: {
      noneAt: '{provider} tidak punya lirik untuk lagu ini. Pilih hasil lain.',
      choose: 'Pilih lagu yang cocok agar lirik dan waktunya tepat.',
      notFound: 'Lirik belum ditemukan. Coba cari judul dan artis.',
      instrumental: 'Lagu ini ditandai instrumental.',
      noText: 'Belum ada teks lirik untuk lagu ini.',
      untimed: 'Lirik ini tidak punya waktu sinkron.',
      offline: 'Dari pustaka. Sumber lirik sedang tidak bisa dihubungi.',
    } },
    en: { lyrics: {
      noneAt: '{provider} has no lyrics for this song. Choose another result.',
      choose: 'Choose the matching song so the lyrics and their timing are right.',
      notFound: 'No lyrics found yet. Try searching for the title and artist.',
      instrumental: 'This song is marked as instrumental.',
      noText: 'There is no lyric text for this song yet.',
      untimed: 'These lyrics have no timing.',
      offline: 'From your library. The lyric sources can’t be reached right now.',
    } },
  });
  // The song/video toggle on YouTube Music reuses the same recording under a
  // different video id and a messier title. Remember the last matched record
  // per tab so both versions show identical lyrics.
  const tabSongs = new Map();
  // Songs whose title the AI could not read just now: not asked again for a
  // few minutes.
  const extractFailures = new Map();
  let lyricsPlusDownUntil = 0;
  // The run that checks the saved songs again for word timing, if any.
  let recheckRun = null;

  const persistTabSongs = () => W.store.save({ [W.KEYS.tabSongs]: { version: 1, entries: Array.from(tabSongs).slice(-20) } });

  W.onStart('load', () => {
    const saved = W.store.peek(W.KEYS.tabSongs);
    if (saved?.version !== 1 || !Array.isArray(saved.entries)) return;
    for (const [tabId, entry] of saved.entries.filter(Array.isArray).slice(-20)) {
      if (!Number.isInteger(tabId) || !entry || !Core.isSongKey(entry.videoId)) continue;
      if (!boundedString(entry.title, 300) || !boundedString(entry.artist, 200)) continue;
      if (!Number.isSafeInteger(entry.recordId) || entry.recordId <= 0 || entry.recordId > 1e12) continue;
      if (!fresh(entry, 7 * DAY)) continue;
      tabSongs.set(tabId, entry);
    }
  });

  /* --------------------------------------------------------------- LRCLIB */

  async function searchRecords(parameters) {
    const key = new URLSearchParams(parameters).toString();
    const cached = await cache.getSearch(key);
    if (cached) return cached.results;
    return W.inFlight('search:' + key, async () => {
      const data = await W.net.fetchJson(LRCLIB + '/search?' + key);
      if (!Array.isArray(data)) throw new Error('INVALID_RESPONSE');
      const result = data.slice(0, 80).map(safeRecord).filter(Boolean);
      // A temporary empty answer should not become a persistent missing lyric.
      if (result.length) await cache.putSearch(key, result);
      return result;
    });
  }

  async function getRecord(id) {
    const cached = await cache.getRecord(lrclibRef(id));
    if (cached) return cached;
    return W.inFlight('id:' + id, async () => {
      const record = safeRecord(await W.net.fetchJson(LRCLIB + '/get/' + id));
      if (!record || record.id !== id) throw new Error('INVALID_RESPONSE');
      await cache.putRecord(lrclibRef(id), record);
      return record;
    });
  }

  /* -------------------------------------------------- Apple Music, Unison */

  async function itunesSongs(term, limit = 10) {
    const url = new URL(ITUNES);
    url.searchParams.set('term', term); url.searchParams.set('entity', 'song'); url.searchParams.set('limit', String(limit));
    const data = await W.net.fetchJson(url.toString(), {}, 8000, 2 * 1024 * 1024);
    return (Array.isArray(data?.results) ? data.results : []).map(item => ({
      id: Number(item?.trackId), title: Core.cleanText(item?.trackName, 300), artist: Core.cleanText(item?.artistName, 200),
      duration: Math.round(Number(item?.trackTimeMillis) / 1000) || 0,
    })).filter(item => Number.isSafeInteger(item.id) && item.id > 0 && item.title);
  }
  // The Apple Music song for a title: same title; with `exact`, also within
  // three seconds of the length, otherwise the closest length wins.
  function rankSongs(songs, title, artist, duration, exact) {
    return songs.filter(song => Core.titleSimilarity(song.title, title) >= 0.75)
      .filter(song => !exact || !duration || Math.abs(song.duration - duration) <= 3)
      .map(song => ({ song, score: Core.artistSimilarity(song.artist, artist) - (duration ? Math.min(30, Math.abs(song.duration - duration)) / 30 : 0) }))
      .sort((a, b) => b.score - a.score).map(item => item.song);
  }
  const pickSong = (...args) => rankSongs(...args)[0] || null;
  const appleLyrics = id => W.net.fetchJson(`${PAXSENIX_APPLE}?id=${encodeURIComponent(id)}&v=2`, JSON_HEADERS, 10000, 4 * 1024 * 1024);
  const unisonJson = url => W.net.fetchJson(url.toString(), JSON_HEADERS, 8000, 4 * 1024 * 1024).then(data => data?.data);
  async function rememberProvider(key, entry) {
    await cache.putRecord(key, entry);
    return entry;
  }
  // A whole song from another provider, as the panel shows it.
  async function providerEntry(provider, id, fallback = {}) {
    const key = provider + ':' + id;
    const cached = await cache.getRecord(key);
    if (cached) return cached;
    return W.inFlight('provider:' + key, async () => {
      let entry;
      if (provider === 'unison') {
        const data = await unisonJson(`${UNISON}/${encodeURIComponent(id)}`);
        entry = { title: data?.song, artist: data?.artist, duration: Number(data?.duration) || 0, lines: Core.providerLines('unison', data),
          words: data?.syncType === 'richsync' };
      } else {
        const data = await appleLyrics(id);
        const info = data?.trackInfo || {};
        entry = { title: info.name, artist: info.artistName, duration: Math.round(Number(info.durationInMillis || data?.metadata?.duration) / 1000) || 0,
          lines: Core.providerLines('apple', data), words: String(data?.syncType).toLowerCase() === 'syllable' };
      }
      return rememberProvider(key, { key, provider: provider === 'apple' ? 'Apple Music' : 'Unison',
        title: Core.cleanText(entry.title, 300) || fallback.title || '', artist: Core.cleanText(entry.artist, 200) || fallback.artist || '',
        duration: entry.duration || fallback.duration || 0, lines: entry.lines, words: entry.words && entry.lines.some(line => line.words) });
    });
  }
  const timedEntry = entry => !!entry && entry.lines.some(line => line.text && Number.isFinite(line.time));
  // For a song LRCLIB does not have: Apple Music by name, then lyrics
  // submitted to Unison for this very video, then Unison by name. A match by
  // name counts only with the same title and a length within three seconds
  // of the video, since nothing else can confirm it. Only timed lyrics count.
  // A source that answers with anything but "not found" marks reach.failed.
  async function findElsewhere(metadata, target, reach) {
    const missed = error => { if (error?.status !== 404) reach.failed = true; };
    // Apple Music comes first.
    if (target.title) {
      try {
        const song = pickSong(await itunesSongs([target.title, target.artist].filter(Boolean).join(' ')), target.title, target.artist, metadata.duration, true);
        if (song) {
          const entry = await providerEntry('apple', String(song.id), song);
          if (timedEntry(entry)) return { entry, confident: false };
        }
      } catch (error) { missed(error); }
    }
    try {
      const data = await unisonJson(`${UNISON}?v=${encodeURIComponent(metadata.videoId)}`);
      if (Number.isSafeInteger(Number(data?.id)) && data.videoId === metadata.videoId) {
        const lines = Core.providerLines('unison', data);
        const entry = await rememberProvider('unison:' + data.id, { key: 'unison:' + data.id, provider: 'Unison',
          title: Core.cleanText(data.song, 300) || metadata.title, artist: Core.cleanText(data.artist, 200) || metadata.artist,
          duration: Number(data.duration) || 0, lines, words: lines.some(line => line.words) });
        if (timedEntry(entry)) return { entry, confident: true };
      }
    } catch (error) { missed(error); }
    if (!target.title || !target.artist) return null;
    try {
      const url = new URL(UNISON);
      url.searchParams.set('song', target.title); url.searchParams.set('artist', target.artist);
      if (metadata.duration) url.searchParams.set('duration', String(Math.round(metadata.duration)));
      const data = await unisonJson(url);
      if (Number.isSafeInteger(Number(data?.id)) && Core.titleSimilarity(data.song, target.title) >= 0.75
        && (!metadata.duration || Math.abs(Number(data.duration) - metadata.duration) <= 3)) {
        const entry = await providerEntry('unison', String(data.id));
        if (timedEntry(entry)) return { entry, confident: false };
      }
    } catch (error) { missed(error); }
    return null;
  }
  // Search results from the other providers, labelled with their source.
  async function providerSearch(query) {
    const [unison, apple] = await Promise.allSettled([
      unisonJson(`${UNISON}/search?q=${encodeURIComponent(query)}`),
      itunesSongs(query, 5),
    ]);
    const results = [];
    for (const item of (Array.isArray(unison.value) ? unison.value : []).slice(0, 20)) {
      if (!Number.isSafeInteger(Number(item?.id)) || !['richsync', 'linesync'].includes(item.syncType)) continue;
      const title = Core.cleanText(item.song, 300);
      if (!title) continue;
      results.push({ id: 'unison:' + item.id, title, artist: Core.cleanText(item.artist, 200), duration: Number(item.duration) || 0,
        synced: true, instrumental: false, provider: 'Unison', words: item.syncType === 'richsync' });
      if (results.length >= 4) break;
    }
    for (const song of apple.value || []) {
      results.push({ id: 'apple:' + song.id, title: song.title, artist: song.artist, duration: song.duration,
        synced: null, instrumental: false, provider: 'Apple Music' });
    }
    return { results, failed: unison.status === 'rejected' && apple.status === 'rejected' };
  }

  /* ---------------------------------------------------------- word timing */

  // Both sources are asked at once with the LRCLIB record's own title,
  // artist and length; a source only counts when Core.wordLyrics finds it is
  // the same song and recording. Each is asked with the song length first. A
  // music video is often longer than the album version the source knows, so
  // a miss is asked again without it.
  async function wordSource(urls, parse) {
    let failed = false;
    for (const url of urls) {
      try {
        const lines = parse(await W.net.fetchJson(url.toString(), JSON_HEADERS, 8000, 4 * 1024 * 1024)) || [];
        if (lines.length) return { lines };
      } catch (error) {
        if (error?.status !== 404) { failed = true; break; }
      }
    }
    return { lines: [], failed };
  }
  function wordQueries(record, lines) {
    const duration = Math.round(Number(record.duration) || 0);
    const build = (base, titleKey, withDuration) => {
      const url = new URL(base);
      url.searchParams.set(titleKey, record.trackName); url.searchParams.set('artist', record.artistName);
      if (withDuration) url.searchParams.set('duration', String(duration));
      return url;
    };
    const variants = (base, titleKey) => duration ? [build(base, titleKey, true), build(base, titleKey, false)] : [build(base, titleKey, false)];
    return {
      // Apple Music gives word or line timing; the two closest versions by
      // length are tried, and the first that is this recording is kept.
      apple: async () => {
        try {
          const songs = rankSongs(await itunesSongs(`${record.trackName} ${record.artistName}`), record.trackName, record.artistName, duration, false);
          for (const song of songs.slice(0, 2)) {
            const data = await appleLyrics(song.id);
            const words = Core.parsePaxsenix(data);
            const lineTimed = Core.paxsenixLineTimed(data);
            if ((words.length && Core.wordLyrics(lines, words)) || (lineTimed.length && Core.lineLyrics(lines, lineTimed))) return { lines: words, lineTimed };
          }
          return { lines: [] };
        } catch (error) { return { lines: [], failed: error?.status !== 404 }; }
      },
      // While LyricsPlus is down it is skipped for ten minutes, so every
      // song does not wait for it to fail again.
      lyricsPlus: async () => {
        if (Date.now() < lyricsPlusDownUntil) return { lines: [], failed: true };
        const answer = await wordSource(variants(LYRICSPLUS, 'title'), Core.parseLyricsPlus);
        if (answer.failed) lyricsPlusDownUntil = Date.now() + 10 * 60000;
        return answer;
      },
      unison: () => wordSource(variants(UNISON, 'song'), data => data?.data?.format === 'ttml' ? Core.parseWordTtml(data.data.lyrics) : []),
    };
  }
  // { at, ttl, lines, source } for an LRCLIB record, lines null when no
  // source has the song. Timing once found is kept; "none found" is asked
  // again after its ttl. `refresh` asks the sources even when an answer is
  // kept (the check of saved songs).
  async function wordTimedLines(record, lines, { refresh = false } = {}) {
    const ref = lrclibRef(record.id);
    const cached = refresh ? null : await cache.getTiming(ref);
    if (cached && (cached.lines || fresh(cached, cached.ttl))) return cached;
    if (!record.artistName || !lines.some(line => line.text && Number.isFinite(line.time))) return null;
    return W.inFlight('words:' + record.id, async () => {
      const queries = wordQueries(record, lines);
      const [apple, lyricsPlus, unison] = await Promise.all([queries.apple(), queries.lyricsPlus(), queries.unison()]);
      // Apple Music first: its word timing, then word timing from the others,
      // then Apple's line timing; LRCLIB's own lines only when none fits.
      const order = [
        ['Apple Music', apple.lines, Core.wordLyrics],
        ['LyricsPlus', lyricsPlus.lines, Core.wordLyrics],
        ['Unison', unison.lines, Core.wordLyrics],
        ['Apple Music', apple.lineTimed, Core.lineLyrics],
      ];
      let result = null;
      let source = '';
      for (const [name, sourceLines, build] of order) {
        if (!sourceLines?.length) continue;
        result = build(lines, sourceLines);
        if (result) { source = name; break; }
      }
      // Nothing found: ask again in ten minutes when Apple Music or Unison
      // could not answer, in a day when only LyricsPlus was down (it has been
      // down for long stretches), otherwise in three days. An answer of ten
      // minutes is not written to disk.
      const failed = !result && [apple, unison].some(answer => answer.failed);
      const ttl = result ? 30 * DAY : failed ? 10 * 60000 : lyricsPlus.failed ? DAY : 3 * DAY;
      const entry = { at: Date.now(), ttl, lines: result, source };
      void cache.putTiming(ref, entry);
      return entry;
    });
  }
  const withTimeout = (promise, ms) => Promise.race([promise, new Promise(resolve => setTimeout(() => resolve(null), ms))]);

  /* ------------------------------------------------------ AI title reading */

  // Reached when LRCLIB has no usable match for the cleaned metadata. One
  // bounded call per song and title, kept so a reload does not re-bill the
  // quota.
  async function extractMetadata(key, title, artist) {
    if (!W.ai.enabled()) return null;
    const source = JSON.stringify([title, artist]);
    const cached = await cache.getExtract(key);
    // An answer is only reused for the title it was derived from: the page can
    // briefly show another video's title while a new one loads.
    if (cached && cached.source === source && Date.now() - cached.at < 90 * DAY) return cached;
    // A timeout or outage must not block this song for months; it only
    // pauses new attempts for a few minutes.
    const failedAt = extractFailures.get(key);
    if (failedAt && Date.now() - failedAt < 5 * 60000) return null;
    return W.inFlight('extract:' + key + ':' + source, async () => {
      // The lookup waits for this answer, so it gets far less time than a
      // translation does.
      const reply = await W.ai.chat({ purpose: 'extract', system: SYSTEM_EXTRACT, json: true, timeoutMs: 15000,
        user: JSON.stringify({ videoTitle: title, channelName: artist }) });
      const parsed = parseJsonObject(reply.text);
      const result = {
        title: Core.preferLatin(Core.cleanTitle(parsed?.title)),
        artist: Core.preferLatin(Core.cleanArtist(parsed?.artist)),
      };
      if (!result.title) throw new Error('INVALID_LLM_RESPONSE');
      extractFailures.delete(key);
      await cache.putExtract(key, { ...result, source });
      return result;
    }).catch(() => {
      extractFailures.set(key, Date.now());
      while (extractFailures.size > 100) extractFailures.delete(extractFailures.keys().next().value);
      return null;
    });
  }

  /* --------------------------------------------------------------- lookup */

  // The pick of the same song saved under another key, for a song with no
  // pick of its own: carried over from a version whose length is known and
  // agrees within three seconds, otherwise the newest is only offered (a
  // music video and an album track must not share timing unasked).
  async function pickElsewhere(key, metadata) {
    const identity = InoriSites.identity(metadata.artist, metadata.title);
    if (!identity) return null;
    const others = (await cache.findByIdentity(identity))
      .filter(song => song.key !== key && loadable(song.pick?.ref))
      .sort((a, b) => b.pick.at - a.pick.at);
    const same = others.find(song => metadata.duration > 0 && song.duration > 0 && Math.abs(metadata.duration - song.duration) <= 3);
    if (same) return { carried: { ref: same.pick.ref, source: 'carried' } };
    const [newest] = others;
    return newest ? { suggestion: { ref: newest.pick.ref, title: newest.title, artist: newest.artist, site: newest.site } } : null;
  }

  // The lyrics a song showed last time, from the library, as the lookup
  // uses them: { record } or { elsewhere }.
  async function storedLyrics(key) {
    const ref = (await cache.getSong(key))?.ref;
    if (!loadable(ref)) return null;
    const stored = await cache.getRecord(ref);
    if (!stored) return null;
    if (ref.startsWith('lrclib:')) return { record: stored };
    return stored.lines.length ? { elsewhere: { entry: stored, confident: false } } : null;
  }

  async function lookup(message, sender, { after }) {
    if (!Number.isInteger(sender.tab?.id) || sender.frameId !== 0 || !Core.REQUEST_ID.test(message.requestId || '')) throw new Error('INVALID_REQUEST');
    const site = InoriSites.siteForUrl(sender.url);
    const metadata = Core.normalizeMetadata(message.metadata, site?.metadataKind);
    const key = metadata.videoId;
    // The page reports false only when the player itself classifies the video
    // outside the Music category; unknown stays permissive.
    const likelyMusic = message.metadata?.music !== false;
    const job = W.jobs.begin(sender.tab.id, message.requestId, key);
    // The YouTube Music video upload often has no artist link; borrow the
    // artist from the song version that played before it in this tab.
    const remembered = tabSongs.get(sender.tab.id);
    if (!metadata.artist && remembered?.artist
      && Core.titleSimilarity(remembered.title, metadata.title) >= 0.9) {
      metadata.artist = remembered.artist;
    }
    let record;
    let ranked = [];
    // Whether the lyrics certainly belong to this video: a strict catalog
    // match, the viewer's own pick, or a recording reused from such a match.
    let confident = false;
    // Lyrics from Unison or Apple Music instead of an LRCLIB record.
    let elsewhere = null;
    let extracted = null;
    // Set when a source could not be reached while looking for the song.
    const reach = { failed: false };
    // Whether the lyrics shown last time stand in for what the search did not find.
    let fromLibrary = false;
    const savePick = async ref => {
      if (W.jobs.isCurrent(job)) await cache.setPick(key, { ref, source: 'user' });
    };
    const picked = message.selectedId !== undefined ? Core.providerId(message.selectedId) : null;
    // Structured search first, free text second; strict confidence first,
    // the relaxed pick only for something that is plausibly a song.
    const search = async target => {
      let found = await searchRecords(target.artist
        ? { track_name: target.title, artist_name: target.artist } : { track_name: target.title });
      let list = Core.rankCandidates(found, target);
      if (!Core.chooseCandidate(list)) {
        const free = await searchRecords({ q: [target.title, target.artist].filter(Boolean).join(' ') });
        found = [...found, ...free];
        list = Core.rankCandidates(found, target);
      }
      const strict = Core.chooseCandidate(list);
      const chosen = strict || (likelyMusic ? Core.relaxedCandidate(list, target) : null);
      return { list, strict: !!strict, record: chosen ? found.find(item => item.id === chosen.id) : null };
    };
    let suggestedPick = null;
    let carried = null;
    // Without a choice in the message: the saved pick (or one carried over
    // from another key), the record reused in this tab, a search, the AI's
    // reading of the title, then the other providers.
    const find = async () => {
      let saved = await cache.getPick(key);
      if (!saved) {
        const other = await pickElsewhere(key, metadata);
        carried = other?.carried || null;
        suggestedPick = other?.suggestion || null;
        saved = carried;
      }
      const savedElsewhere = saved && Core.providerId(saved.ref);
      if (savedElsewhere) {
        try {
          const entry = await providerEntry(savedElsewhere.provider, savedElsewhere.id, metadata);
          if (entry.lines.length) elsewhere = { entry, confident: true };
        } catch { /* The provider is unreachable now; search as usual. */ }
      } else if (saved) {
        try {
          record = await getRecord(Number(saved.ref.slice('lrclib:'.length)));
          // A stored pick that no longer resembles this video (wrong manual
          // choice from an older session) must not shadow the real song.
          if (Core.titleSimilarity(record.trackName, metadata.title) < 0.35
            && Core.artistSimilarity(record.artistName, metadata.artist) < 0.5) {
            if (!carried) await cache.setPick(key, null);
            record = null;
          }
          confident = !!record;
        } catch (error) {
          if (error.status !== 404) throw error;
          if (!carried) await cache.setPick(key, null);
        }
      }
      // Same recording, other upload (YouTube Music "Video" toggle): reuse the
      // record from the previous lookup in this tab instead of searching anew.
      if (!record && !elsewhere) {
        const previous = tabSongs.get(sender.tab.id);
        // Only reuse the same recording when the duration matches as well: an MV
        // with a different intro has its own timing and needs its own record.
        if (previous && previous.videoId !== key
          && Core.sameRecording(previous, metadata)
          && previous.duration > 0 && metadata.duration > 0
          && Math.abs(previous.duration - metadata.duration) <= 3) {
          try { record = await getRecord(previous.recordId); confident = previous.confident === true; }
          catch { record = null; }
        }
      }
      if (!record && !elsewhere) {
        // The catalog often files a song under a shorter spelling than the
        // video title: without the alias in brackets, without the reading after
        // a slash, or in one script only. Those are tried when the full title
        // finds nothing.
        for (const title of Core.titleVariants(metadata.title).slice(0, 3)) {
          if (!W.jobs.isCurrent(job)) break;
          const result = await search({ ...metadata, title });
          if (result.record) { record = result.record; ranked = result.list; confident = result.strict; break; }
          if (!ranked.length) ranked = result.list;
        }
      }
      // Nothing usable for the cleaned metadata: ask the AI to extract the
      // real artist and song name, then verify its answer against LRCLIB with
      // the same confidence checks as every other candidate. Videos the player
      // marks as non-music never reach this step.
      if (!record && !elsewhere && likelyMusic && W.ai.enabled() && W.jobs.isCurrent(job)) {
        extracted = await extractMetadata(key, metadata.title, metadata.artist);
        if (extracted && W.jobs.isCurrent(job)
          && (extracted.title !== metadata.title || extracted.artist !== metadata.artist)) {
          try {
            const result = await search({ ...metadata, title: extracted.title, artist: extracted.artist });
            if (result.record) { record = result.record; ranked = result.list; confident = result.strict; }
            else if (!ranked.length) ranked = result.list;
          } catch { /* An AI answer only helps when LRCLIB is reachable. */ }
        }
      }
      // LRCLIB has nothing that fits: look for the song at the other providers,
      // by the cleanest title known (the AI's reading when there is one).
      if (!record && !elsewhere && likelyMusic && W.jobs.isCurrent(job)) {
        const target = extracted?.title ? extracted : { title: metadata.title, artist: metadata.artist };
        elsewhere = await withTimeout(findElsewhere(metadata, target, reach).catch(() => null), 7000);
      }
    };

    if (picked) {
      elsewhere = { entry: await providerEntry(picked.provider, picked.id, metadata), confident: true };
      if (!timedEntry(elsewhere.entry) && !elsewhere.entry.lines.length) {
        return { ok: false, requestId: job.requestId, error: t('noneAt', { provider: elsewhere.entry.provider }) };
      }
      await savePick(picked.provider + ':' + picked.id);
    } else if (message.selectedId !== undefined) {
      const id = Number(message.selectedId);
      if (!Number.isSafeInteger(id) || id <= 0 || id > 1e12) throw new Error('INVALID_SELECTION');
      record = await getRecord(id);
      confident = true;
      await savePick(lrclibRef(id));
    } else {
      let failure = null;
      try { await find(); } catch (error) { failure = error; reach.failed = true; }
      // The sources are down or no longer find the song: the lyrics it
      // showed last time stand in.
      if (!record && !elsewhere && W.jobs.isCurrent(job)) {
        const stored = await storedLyrics(key);
        if (stored) {
          ({ record = null, elsewhere = null } = stored);
          confident = false;
          fromLibrary = true;
        } else if (failure) throw failure;
      } else if (failure) throw failure;
    }
    if (!W.jobs.isCurrent(job)) return { ok: false, stale: true, requestId: job.requestId };
    if (record) {
      tabSongs.set(sender.tab.id, { videoId: key, title: metadata.title,
        artist: metadata.artist, duration: metadata.duration, recordId: record.id, confident, at: Date.now() });
      void persistTabSongs();
    }
    const offset = await cache.getOffset(key);
    const extra = suggestedPick ? { suggestedPick } : {};
    if (!record && !elsewhere) {
      return { ok: true, requestId: job.requestId, key, offset, track: null, lines: [],
        candidates: ranked.slice(0, 12).map(Core.publicCandidate),
        status: ranked.length ? t('choose') : t('notFound'), ...extra };
    }
    let lines;
    let track;
    if (elsewhere) {
      const { entry } = elsewhere;
      confident = elsewhere.confident;
      lines = entry.lines.map(line => ({ ...line }));
      track = { id: 0, key: entry.key, title: entry.title, artist: entry.artist, duration: entry.duration,
        synced: lines.some(line => line.time !== null), instrumental: false, provider: entry.provider,
        ...(entry.words ? { wordSource: entry.provider } : {}) };
    } else {
      lines = Core.lyricLines(record);
      track = { ...Core.candidate(record), provider: 'LRCLIB', synced: lines.some(line => line.time !== null) };
    }
    // Word timing, when a source has this exact song. A slow source does not
    // hold the lyrics back: after a few seconds the line-timed lyrics are
    // used, and the answer is kept for the next time the song plays.
    if (record && track.synced && !track.instrumental) {
      const better = await withTimeout(wordTimedLines(record, lines).catch(() => null), 5000);
      if (!W.jobs.isCurrent(job)) return { ok: false, stale: true, requestId: job.requestId };
      if (better?.lines) {
        lines = better.lines;
        track.provider = better.source;
        if (lines.some(line => line.words)) track.wordSource = better.source;
      }
    }
    const status = track.instrumental ? t('instrumental') : !lines.length ? t('noText')
      : fromLibrary && reach.failed ? t('offline') : !track.synced ? t('untimed') : '';
    const wantsEnrichment = !track.instrumental && lines.length > 0;
    const ref = elsewhere ? track.key : lrclibRef(track.id);
    job.lines = lines;
    // What the lookup said, for the enrichment to keep in its own status.
    job.status = status;
    job.track = { id: track.id, key: track.key || String(track.id), ref, title: track.title, artist: track.artist };
    job.preference = { ...W.settings.current() };
    // The song as shown, for the library: what plays, where, and its lyrics.
    void cache.patchSong(key, { site: site?.id, identity: InoriSites.identity(track.artist, track.title),
      title: track.title, artist: track.artist, duration: metadata.duration, ref, playedAt: Date.now(),
      ...(metadata.spotifyId ? { spotifyId: metadata.spotifyId } : {}),
      ...(carried?.ref === ref ? { pick: carried } : {}) });
    // Original lines reach the view before any cache-hit enrichment update.
    if (wantsEnrichment) after(() => W.enrich.start(job));
    return { ok: true, requestId: job.requestId, key, offset, track, lines,
      candidates: ranked.slice(0, 12).map(Core.publicCandidate), status, enrich: wantsEnrichment, confident, ...extra };
  }

  /* -------------------------------------------------------- saved songs */

  // Songs played in this browser: those the caches know, and those open in tabs.
  async function playedRecordIds() {
    const ids = new Set((await cache.playedRefs()).map(ref => Number(ref.slice('lrclib:'.length))));
    for (const entry of tabSongs.values()) ids.add(entry.recordId);
    return [...ids].filter(id => Number.isSafeInteger(id) && id > 0 && id <= 1e12);
  }
  // Looks at every played song again with the current sources and rules, one
  // at a time, and keeps a better answer (Apple Music, word timing) when one
  // exists. Progress is stored, so a run cut short by the browser continues
  // where it stopped. Songs already timed by Apple Music word by word are done.
  function recheckSaved() {
    if (recheckRun) return recheckRun;
    recheckRun = (async () => {
      await W.ready;
      const progress = value => W.store.save({ [W.KEYS.recheck]: value });
      const previous = W.store.peek(W.KEYS.recheck);
      const since = previous?.running && fresh(previous, DAY) ? previous.at : Date.now();
      const ids = await playedRecordIds();
      // What each song had when the run began. Songs checked in this run can
      // push others out of the cache; those must not be fetched again for it.
      const known = new Map();
      for (const id of ids) known.set(id, await cache.getTiming(lrclibRef(id)));
      const tally = { total: ids.length, checked: 0, upgraded: 0, unreachable: 0 };
      await progress({ at: since, running: true, ...tally });
      for (const id of ids) {
        const before = known.get(id);
        if ((before && before.at >= since) || (hasWords(before) && before.source === 'Apple Music')) { tally.checked++; continue; }
        try {
          const record = await getRecord(id);
          const lines = Core.lyricLines(record);
          if (lines.some(line => line.text && Number.isFinite(line.time))) {
            const result = await wordTimedLines(record, lines, { refresh: true });
            // A source that is down, or no longer has the song, must not
            // erase a good answer: it goes back, also on disk.
            if (!result?.lines && before?.lines) await cache.putTiming(lrclibRef(id), before);
            if (!result || result.ttl < DAY) tally.unreachable++;
            if (result?.lines && (hasWords(result) && !hasWords(before) || (!before?.lines && result.lines))) tally.upgraded++;
          }
        } catch { tally.unreachable++; }
        tally.checked++;
        await progress({ at: since, running: true, ...tally });
        await new Promise(resolve => setTimeout(resolve, 1200));
      }
      const result = { at: Date.now(), running: false, ...tally };
      await progress(result);
      return result;
    })().finally(() => { recheckRun = null; });
    return recheckRun;
  }

  /* ------------------------------------------------------------- sources */

  const probeUrl = (base, titleKey) => {
    const url = new URL(base);
    url.searchParams.set(titleKey, PROBE.title); url.searchParams.set('artist', PROBE.artist);
    url.searchParams.set('duration', String(PROBE.duration));
    return url;
  };
  const appleProbe = () => W.inFlight('probe:apple', () => itunesSongs(`${PROBE.title} ${PROBE.artist}`, 1));
  W.net.source('lrclib', { hosts: ['lrclib.net'], check: () => W.net.fetchJson(`${LRCLIB}/get-cached?${new URLSearchParams({
    track_name: PROBE.title, artist_name: PROBE.artist, duration: String(PROBE.duration) })}`) });
  W.net.source('apple', { hosts: ['itunes.apple.com'], check: appleProbe });
  W.net.source('paxsenix', { hosts: ['lyrics.paxsenix.org'], check: async () => {
    const [song] = await appleProbe();
    if (song) await appleLyrics(song.id);
  } });
  W.net.source('unison', { hosts: ['unison.boidu.dev'], check: () => unisonJson(probeUrl(UNISON, 'song')) });
  W.net.source('lyricsplus', { hosts: ['lyricsplus.prjktla.my.id'],
    check: () => W.net.fetchJson(probeUrl(LYRICSPLUS, 'title').toString(), JSON_HEADERS, 8000, 4 * 1024 * 1024) });

  /* ------------------------------------------------------------ messages */

  W.router.on('INORI_LOOKUP', lookup, { from: 'content' });
  W.router.on('INORI_SEARCH', async message => {
    const query = Core.cleanText(message.query, 200);
    if (query.length < 2) throw new Error('INVALID_SEARCH');
    // LRCLIB first; Unison and Apple Music results follow, labelled.
    const [lrclib, others] = await Promise.allSettled([searchRecords({ q: query }), providerSearch(query)]);
    if (lrclib.status === 'rejected' && (others.status === 'rejected' || others.value.failed)) throw lrclib.reason;
    const own = lrclib.status === 'fulfilled' ? lrclib.value.map(Core.candidate).filter(Boolean).slice(0, 8)
      .map(item => ({ ...Core.publicCandidate(item), provider: 'LRCLIB' })) : [];
    return { ok: true, candidates: [...own, ...(others.value?.results || [])] };
  }, { from: 'any' });
  W.router.on('INORI_CANCEL', (message, sender) => {
    if (Number.isInteger(sender.tab?.id)) W.jobs.cancel(sender.tab.id);
    return { ok: true };
  }, { from: 'content' });
  W.router.on('INORI_SET_OFFSET', message => cache.setOffset(message.key ?? message.videoId, message.offset), { from: 'content' });
  W.router.on('INORI_RESET_LOOKUP', async (message, sender) => {
    const key = Core.isSongKey(message.videoId) ? message.videoId : '';
    if (!key) throw new Error('INVALID_RESET');
    // The lyrics shown last go too, so they do not stand in when the sources are down.
    const saves = [await cache.patchSong(key, { pick: null, extract: null, ref: '' })];
    const tabEntry = tabSongs.get(sender.tab?.id);
    const sameTab = tabEntry && tabEntry.videoId === key;
    if (sameTab) { tabSongs.delete(sender.tab.id); void persistTabSongs(); }
    // The page says which song and lines it shows, since the worker may
    // have been asleep and forgotten them; what the worker still knows is
    // added. Everything kept for that song goes: the LRCLIB record and
    // searches, its word or Apple Music timing, lyrics from another
    // provider, and the romanization and translation of its lines.
    const job = W.jobs.current(sender.tab?.id);
    const current = job?.videoId === key ? job : null;
    const validRecord = value => Number.isSafeInteger(value) && value > 0 && value <= 1e12;
    const recordId = validRecord(message.trackId) ? message.trackId
      : validRecord(current?.track?.id) ? current.track.id : sameTab ? tabEntry.recordId : 0;
    const providerKey = Core.providerId(message.trackKey) ? message.trackKey
      : Core.providerId(current?.track?.key) ? current.track.key : '';
    const texts = new Set((Array.isArray(message.texts) ? message.texts.slice(0, Core.MAX_LINES) : [])
      .filter(text => typeof text === 'string' && text && text.length <= Core.MAX_TEXT));
    for (const line of current?.lines || []) if (line.text) texts.add(line.text);
    const refs = [recordId ? lrclibRef(recordId) : '', providerKey].filter(Boolean);
    saves.push(await cache.forget({ refs, texts: [...texts] }));
    return saves.find(result => !result.ok) || { ok: true };
  }, { from: 'any' });
  W.router.on('INORI_RECHECK_SAVED', () => {
    void recheckSaved().catch(() => {});
    return { ok: true, running: true, status: W.store.peek(W.KEYS.recheck) || null };
  }, { from: 'page' });
  W.router.on('INORI_GET_RECHECK', () => ({ ok: true, running: !!recheckRun, status: W.store.peek(W.KEYS.recheck) || null }), { from: 'any' });

  W.on('tab-removed', tabId => {
    if (tabSongs.delete(tabId)) void persistTabSongs();
    W.jobs.cancel(tabId);
  });
  // After an install or update (including Reload of the unpacked folder) the
  // saved songs are checked again with the new rules; a run the browser cut
  // short continues at the next start of the worker.
  W.on('installed', details => {
    if (details && !['install', 'update'].includes(details.reason)) return;
    setTimeout(() => { void recheckSaved().catch(() => {}); }, 5000);
  });
  W.ready.then(() => {
    if (W.store.peek(W.KEYS.recheck)?.running) setTimeout(() => { void recheckSaved().catch(() => {}); }, 8000);
  }).catch(() => {});
})();
