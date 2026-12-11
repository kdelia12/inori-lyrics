(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriYouTubeCore = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const MAX_LINES = 600;
  const MAX_TEXT = 1000;
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  // A song on any site, exactly as InoriSites.SONG_KEY: a YouTube video id,
  // 'spm:' and 16 hex digits (Spotify) or 'sc:<user>:<slug>' (SoundCloud).
  const SONG_KEY = /^(?:[A-Za-z0-9_-]{11}|spm:[0-9a-f]{16}|sc:[a-z0-9_-]{1,64}:[a-z0-9_-]{1,128})$/;
  const isSongKey = value => typeof value === 'string' && SONG_KEY.test(value);
  const REQUEST_ID = /^[A-Za-z0-9_.:-]{1,96}$/;
  // Timing offsets baked into the shared build (per video id). Recipients
  // start with these corrections; their own adjustments are saved on top.
  const SHARED_OFFSETS = Object.freeze({
    '-9DxpPiE458': -0.5, '-HTnszsqDQk': 0.5, '0Uhh62MUEic': -4.5, '9qU-JVtvXKw': -7.5,
    'GzCutojKxZE': -6.5, 'M80XXxMKFWw': -5.5, 'Mmw-PpWhKFg': -10.5, 'Ps_6IcvAEm8': -3,
    'T7SvN0dkQps': -18.5, 'fZ7JyZyBjjY': -6, 'h6EqqOiTiwk': -6.5, 'mldcDidGJCg': 0,
    'rUhhPZtYl7Y': -12.5, 'tuyZ9f6mHZk': -5,
  });
  const DEFAULT_SETTINGS = Object.freeze({ provider: 'deepseek', romanization: true,
    translation: true, panelOpen: true, display: 'panel', hideCc: true, llm: true, floatScale: 1,
    view: 'scroll', primary: 'original', subsStyle: 'box', subsLift: 0, dock: false, font: 'default',
    research: false, offset: 0, offsets: SHARED_OFFSETS });
  const bounded = (value, low, high) => Math.min(high, Math.max(low, value));
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const cleanText = (value, limit = MAX_TEXT) => typeof value === 'string'
    ? value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, limit) : '';
  const normalize = value => cleanText(value).normalize('NFKD').toLowerCase()
    .replace(/\p{Mark}/gu, '').replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim();
  // One shared source: full ornament labels (tested whole) and trailing
  // leftovers such as "MV", "Official MV" or "Official Music Video".
  const ORNAMENT = '(?:(?:official\\s*)?(?:music\\s*)?(?:video|audio|mv|m\\/v|pv|performance(?:\\s*video)?|lyric(?:s)?(?:\\s*video)?|visuali[sz]er)|hd|hq|[48]k|\\d{3,4}p)(?:\\s*(?:hd|hq|[48]k|\\d{3,4}p))*';
  const ornament = new RegExp('^(?:' + ORNAMENT + ')$', 'i');
  const trailingOrnament = new RegExp('(?<![\\p{Letter}\\p{Number}])\\s*(?:' + ORNAMENT + ')\\s*$', 'iu');
  const NATIVE = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;
  const LATIN = /\p{Script=Latin}/u;

  function cleanTitle(value) {
    // "(ft. X)", "[feat. Y]" are credits, not part of the song name. Nested
    // parentheses (e.g. "(ft. A, (G)I-DLE)") must be removed as one group.
    const credited = cleanText(value, 300)
      .replace(/\s*[([]\s*(?:ft\.?|feat\.?|featuring)\b(?:[^()[\]]|\([^()]*\)|\[[^[\]]*\])*[)\]]/gi, '');
    const unadorned = credited
      .replace(/\[([^\]]*)\]|\(([^)]*)\)|【([^】]*)】|（([^）]*)）|［([^］]*)］/g, (whole, ...groups) =>
        ornament.test((groups.slice(0, 5).find(value => value !== undefined) || '').trim()) ? '' : whole)
      // Everything after a bar is the channel's addition ("Song | Official
      // Video", "アイドル｜YOASOBI"); Japanese titles use the full-width bar.
      .replace(/\s*[|｜].*$/u, '');
    const trimmed = unadorned
      .replace(/\s*[|｜–—-]\s*(?:official\s+(?:music\s+)?(?:video|audio|lyric(?:s)?(?:\s*video)?)|lyrics?\s+video)\s*$/i, '')
      .replace(trailingOrnament, '')
      .replace(/[\s|｜–—\-]+$/u, '');
    const finish = text => text.replace(/^(['"“”‘’「」『』])(.*)(['"“”‘’「」『』])$/u, (whole, _open, middle, _close) =>
      middle.trim() ? middle : whole).replace(/\s+/g, ' ').trim();
    // A song that is called "Video" or "Audio" keeps its name.
    return finish(trimmed) || finish(unadorned) || finish(credited);
  }

  function cleanArtist(value) {
    return cleanText(value, 200).replace(/\s*-\s*Topic\s*$/i, '')
      .replace(/(?:\s+Official|VEVO)\s*$/i, '').trim();
  }

  // Complete per-script aliases of a bilingual label. Using a whole script
  // run avoids turning "Jay Chou Fan Channel" into the real artist.
  function scriptAliases(value) {
    const latin = normalize(value.replace(/[^\p{Script=Latin}\p{Number}\s]/gu, ''));
    const native = normalize(value.replace(/[\p{Script=Latin}\p{Number}\s]/gu, ''));
    return [...new Set([latin, native].filter(alias => /\p{Letter}/u.test(alias)))];
  }

  // When a label carries both scripts, prefer the Latin form for the search
  // key: "봉봉쇼콜라 (Bon Bon Chocolat)" → "Bon Bon Chocolat", "EVERGLOW
  // (에버글로우)" → "EVERGLOW". Inline bilingual names such as "揽佬SKAI
  // ISYOURGOD" are one name and stay whole. Keep the native form when the
  // Latin part is really the artist ("YOASOBI「アイドル」").
  function preferLatin(value, artist = '') {
    const latin = value.replace(/[^\p{Script=Latin}\p{Number}\s\-–—'’]/gu, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!LATIN.test(latin)) return value;
    const native = value.replace(/[\p{Script=Latin}\p{Number}\s\-–—'’()\[\]【】「」『』]/gu, '')
      .replace(/\s+/g, ' ').trim();
    if (!NATIVE.test(native)) return value;
    if (!/[()\[\]【】「」『』]/u.test(value)) return value;
    if (artist && similarity(latin, artist) >= 0.85) return native;
    return latin;
  }

  // "MOMOLAND (모모랜드) BAAM": drop a leading artist annotation that repeats
  // the channel artist so the title keeps only the song name.
  function stripLeadingArtist(title, artist) {
    const clean = cleanArtist(artist);
    if (!title || !clean) return title;
    const words = title.split(/\s+/);
    for (let count = Math.min(3, words.length - 1); count >= 1; count--) {
      const prefix = words.slice(0, count).join(' ')
        .replace(/\s*[()\[\]【】][^()\[\]【】]*[()\[\]【】]$/u, '').trim();
      const rest = words.slice(count).join(' ');
      if (!rest.trim()) continue;
      if (similarity(cleanArtist(prefix), clean) < 0.85) continue;
      // A trailing function word such as "I" must not be absorbed into the
      // artist prefix ("Gloria Gaynor I Will Survive").
      const lastWord = cleanArtist(prefix).split(/\s+/).at(-1) || '';
      if (lastWord.length < 2) continue;
      return rest;
    }
    return title;
  }

  // A quoted song name ("ILLIT (아일릿) 'Lucky Girl Syndrome'") can follow a
  // short artist annotation instead of a dash. Require a name-like prefix so
  // phrases such as "How to 'bake bread'" do not become an artist.
  function artistLikePrefix(prefix, channel) {
    const clean = cleanArtist(prefix);
    if (!clean) return false;
    if (NATIVE.test(clean) || /[()\[\]【】]/.test(clean)) return true;
    const channelClean = cleanArtist(channel);
    if (channelClean && scriptAliases(channelClean).some(alias => similarity(clean, alias) >= 0.85)) return true;
    if (clean.length > 24) return false;
    const words = clean.split(/\s+/);
    if (!words.length || words.length > 3) return false;
    return words.every(word => word === word.toUpperCase() || /^[\p{Number}\p{Lu}]/u.test(word));
  }

  // Feature credits ("ft. X", "feat. X") are not part of the song name and
  // make structured LRCLIB searches miss the real record.
  function stripFeatureCredit(value) {
    const stripped = value.replace(/\s+(?:ft\.?|feat\.?|featuring)\s+.*$/i, '').trim();
    return stripped.length >= 2 ? stripped : value;
  }

  // Catalogue titles (Spotify) name the song cleanly, but a version hangs off
  // a spaced dash ("Bohemian Rhapsody - Remastered 2011", "Let It Go - From
  // "Frozen"/Soundtrack Version", "Blinding Lights - Radio Edit") and guests
  // sit in brackets ("Monody (feat. Laura Brehm)"). Versions go, guests join
  // the artist list, and a hyphen inside a word ("Anti-Hero") stays. Remixes
  // and acoustic takes keep their tag: their lyrics or timing differ.
  const CATALOGUE_VERSION = /\s+[-–—]\s+(?:[^-–—]*\bremaster(?:ed)?\b[^-–—]*|live(?:\s+(?:at|from|in|on)\s.*|\s*\/.*|\s+\d{4})?|from\s.+|[^-–—]*\b(?:edit|version))\s*$/iu;
  const CATALOGUE_GUEST = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+((?:[^()[\]]|\([^()]*\))+)[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/giu;
  const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
  function cleanCatalogue(title, artist) {
    let name = cleanText(title, 300);
    for (let previous = ''; previous !== name;) {
      previous = name;
      const stripped = name.replace(CATALOGUE_VERSION, '');
      if (stripped.trim()) name = stripped;
    }
    let guests = [];
    const credited = name.replace(CATALOGUE_GUEST, (_whole, bracketed, trailing) => {
      guests.push(...(bracketed || trailing).split(/\s*[,&]\s*/));
      return '';
    }).replace(/\s+/g, ' ').trim();
    // A title that is nothing but a credit stays as it is.
    if (credited) name = credited; else guests = [];
    const artists = cleanText(artist, 200).split(/\s*,\s*/).filter(Boolean);
    for (const guest of guests.map(value => value.trim()).filter(Boolean)) {
      if (!artists.some(known => normalize(known) === normalize(guest))) artists.push(guest);
    }
    return { title: name, artist: artists.join(', ').slice(0, 200) };
  }

  // SoundCloud uploads: the uploader stands in for the artist and
  // is often decorated ('☆LiL PEEP☆', '"Chance The Rapper"'); titles carry
  // "Artist - Title" and upload tags such as "[Free Download]", "(Official
  // Audio)", "(Original Mix)" or "(prod. kryptik)". Runs before the shared
  // upload clean-up, which then finds nothing left to split.
  const UPLOAD_TAG = /\s*[([]\s*(?:free\s*(?:download|dl)|official\s+(?:music\s+)?(?:audio|video)|original\s+mix|prod(?:\.|uced)?(?:\s+by)?\s+[^()[\]]+)\s*[)\]]/giu;
  const undecorated = value => cleanText(value, 300).replace(/[☆★]/gu, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/gu, '').replace(/\s+/g, ' ').trim();
  function cleanSoundcloudUpload(title, uploader) {
    const raw = cleanText(title, 300);
    let name = raw.replace(UPLOAD_TAG, '').replace(/\s+/g, ' ').trim();
    let artist = undecorated(uploader);
    // Accounts without a display name are called "user-123456789".
    if (/^user-\d+$/i.test(artist)) artist = '';
    const split = name.match(/^(.{1,150}?)\s+[–—-]\s+(.+)$/u);
    if (split) {
      const before = undecorated(split[1]);
      // Further dashes are the version ("Song - Remix"): kept, in brackets,
      // so the upload clean-up does not split the song name again.
      const after = split[2].trim().replace(/\s+[–—-]\s+(.+?)\s*$/u, ' ($1)');
      // "Title - Uploader" is the rarer order; only the uploader's own name
      // after the dash says so.
      if (artist && artistSimilarity(artist, after) >= 0.8 && artistSimilarity(artist, before) < 0.8) name = before;
      else if (before) { artist = before; name = after; }
    }
    return { title: name || raw, artist };
  }

  // `videoId` is the song key. Uploads ('upload') get the clean-up below;
  // catalogue metadata ('catalogue') only loses its version tags and moves
  // guests to the artists, and may carry the Spotify track id.
  function normalizeMetadata(input, kind = 'upload') {
    if (!plainObject(input) || !isSongKey(input.videoId)) throw new Error('INVALID_METADATA');
    const duration = Number(input.duration);
    const seconds = Number.isFinite(duration) && duration > 0 && duration <= 86400 ? duration : 0;
    if (kind === 'catalogue') {
      const { title, artist } = cleanCatalogue(input.title, input.artist);
      if (!title) throw new Error('INVALID_METADATA');
      return { videoId: input.videoId, title, artist, duration: seconds,
        ...(SPOTIFY_ID.test(input.spotifyId || '') ? { spotifyId: input.spotifyId } : {}) };
    }
    let title = cleanTitle(input.title);
    let artist = cleanArtist(input.artist);
    if (!title) throw new Error('INVALID_METADATA');
    const split = title.match(/^(.{1,150}?)\s+[–—_-]\s+(.+)$/u);
    if (split) {
      const prefix = cleanArtist(split[1]);
      const suffix = cleanTitle(split[2]);
      // Uploads sometimes put the song first ("Song - Artist"). Only treat the
      // part after the dash as the artist when it matches the channel name or
      // is a short native-script name; otherwise the title itself is the song.
      const words = value => value.split(/\s+/).filter(Boolean).length;
      // When the part before the dash is the channel's own name, the title
      // is artist-first whatever the other part looks like ("Mrs. GREEN
      // APPLE - インフェルノ" on the band's channel).
      const prefixIsArtist = !!artist && artistSimilarity(artist, prefix) >= 0.8;
      const reversed = !prefixIsArtist && ((!!artist && artistSimilarity(artist, suffix) >= 0.8)
        || (NATIVE.test(suffix) && words(prefix) >= 3 && words(suffix) <= 2 && !versions(suffix).length));
      if (prefix && suffix) {
        if (reversed && artist) title = prefix;
        else { artist = prefix; title = suffix; }
      }
    } else {
      const quoted = title.match(/^(.{1,80}?)\s*['"“”‘’「」『』【]([^'"“”‘’「」『』【】]{1,150})['"“”‘’「」『』】]\s*([^'"“”‘’「」『』【】]{0,60})$/u);
      if (quoted && /\p{Letter}/u.test(quoted[2]) && !quoted[3].trim()
        && artistLikePrefix(quoted[1], artist)) {
        artist = cleanArtist(quoted[1]); title = cleanTitle(quoted[2]);
      } else {
        title = cleanTitle(stripLeadingArtist(title, artist));
      }
    }
    title = stripFeatureCredit(title);
    artist = preferLatin(artist);
    title = preferLatin(title, artist);
    // A player that repeats the song in the artist slot must not turn the
    // title into an artist; the channel name is the fallback artist.
    if (artist && normalize(artist) === normalize(title)) artist = '';
    return { videoId: input.videoId, title, artist, duration: seconds };
  }

  function parseStamp(value) {
    const parts = value.split(':');
    const hasHours = parts.length === 3;
    if (parts.length < 2 || parts.length > 3 || !parts.every(part => /^\d+(?:\.\d{1,3})?$/.test(part))) return null;
    const seconds = Number(parts.pop());
    const minutes = Number(parts.pop());
    const hours = parts.length ? Number(parts[0]) : 0;
    if (seconds >= 60 || (hasHours && minutes >= 60) || !Number.isInteger(minutes)
      || !Number.isInteger(hours)) return null;
    const time = hours * 3600 + minutes * 60 + seconds;
    return Number.isFinite(time) && time <= 86400 ? time : null;
  }

  function parseLrc(value, duration = 0) {
    if (typeof value !== 'string' || value.length > 512 * 1024) return [];
    // Blanks within one line only: "\s" would run across line breaks and make
    // this search slow down with the square of a blank-heavy text.
    const offsetMatch = value.match(/^[ \t]*\[offset:[ \t]*([+-]?\d+)[ \t]*\][ \t]*$/im);
    // As the LRC format defines it, a positive offset shows the lines sooner.
    const offset = offsetMatch ? -bounded(Number(offsetMatch[1]), -3600000, 3600000) / 1000 : 0;
    const lines = [];
    for (const raw of value.replace(/\r\n?/g, '\n').split('\n')) {
      const stamps = [];
      let tail = raw.trim();
      let match;
      while ((match = tail.match(/^\[(\d+(?::\d+){1,2}(?:\.\d{1,3})?)\]/))) {
        const stamp = parseStamp(match[1]);
        if (stamp !== null) stamps.push(stamp);
        tail = tail.slice(match[0].length).trimStart();
      }
      const text = cleanText(tail.replace(/<\d+(?::\d+){1,2}(?:\.\d{1,3})?>/g, ''));
      for (const stamp of stamps) {
        const time = Math.max(0, Math.round((stamp + offset) * 1000) / 1000);
        if (time > 86400 || (duration > 0 && time > duration + 30)) continue;
        // Keep an empty timed line: it marks an instrumental gap instead of
        // incorrectly holding the preceding vocal until the next verse.
        lines.push({ time, text });
      }
      if (lines.length >= MAX_LINES * 2) break;
    }
    const seen = new Set();
    return lines.sort((a, b) => a.time - b.time).filter(line => {
      const key = JSON.stringify([line.time, line.text]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, MAX_LINES);
  }

  function lyricLines(record) {
    const duration = Number(record?.duration) || 0;
    const synced = parseLrc(record?.syncedLyrics, duration);
    if (synced.some(line => line.text)) return synced;
    if (typeof record?.plainLyrics !== 'string') return [];
    return record.plainLyrics.replace(/\r\n?/g, '\n').split('\n')
      .map(text => ({ time: null, text: cleanText(text) })).filter(line => line.text).slice(0, MAX_LINES);
  }

  function similarity(left, right) {
    const a = normalize(left), b = normalize(right);
    if (!a || !b) return 0;
    if (a === b) return 1;
    const grams = text => {
      const chars = Array.from(text.replace(/\s+/g, ''));
      const result = new Map();
      for (let index = 0; index < chars.length - 1; index++) {
        const gram = chars[index] + chars[index + 1];
        result.set(gram, (result.get(gram) || 0) + 1);
      }
      return { result, size: Math.max(0, chars.length - 1) };
    };
    const one = grams(a), two = grams(b);
    if (!one.size || !two.size) return 0;
    let common = 0;
    for (const [gram, count] of one.result) common += Math.min(count, two.result.get(gram) || 0);
    return 2 * common / (one.size + two.size);
  }

  function versions(value) {
    const text = normalize(value);
    return ['live', 'remix', 'cover', 'acoustic', 'instrumental', 'karaoke', 'slowed', 'sped up', 'nightcore']
      .filter(marker => new RegExp('(?:^| )' + marker + '(?: |$)').test(text));
  }

  function artistSimilarity(left, right) {
    const input = normalize(cleanArtist(left));
    const candidate = normalize(cleanArtist(right));
    const bilingual = value => NATIVE.test(value) && LATIN.test(value);
    if (bilingual(input) && !bilingual(candidate)) {
      return scriptAliases(input).includes(candidate) ? 1 : 0;
    }
    if (bilingual(candidate) && !bilingual(input)) {
      return scriptAliases(candidate).includes(input) ? 1 : 0;
    }
    return similarity(input, candidate);
  }

  function titleSimilarity(left, right) {
    const one = cleanTitle(left), two = cleanTitle(right);
    let best = similarity(one, two);
    if (best >= 1) return best;
    for (const leftAlias of scriptAliases(one)) {
      for (const rightAlias of scriptAliases(two)) {
        const score = similarity(leftAlias, rightAlias);
        if (score > best) best = score;
      }
    }
    return best;
  }

  function candidate(record) {
    const id = Number(record?.id);
    if (!Number.isSafeInteger(id) || id <= 0 || id > 1e12) return null;
    const title = cleanText(record.trackName || record.name, 300);
    const artist = cleanText(record.artistName, 200).replace(/\s*-\s*Topic\s*$/i, '').trim();
    if (!title) return null;
    return { id, title, artist, duration: bounded(Number(record.duration) || 0, 0, 86400),
      synced: typeof record.syncedLyrics === 'string' && !!record.syncedLyrics.trim(),
      instrumental: record.instrumental === true };
  }

  function rankCandidates(records, metadata) {
    if (!Array.isArray(records)) return [];
    const seen = new Set();
    return records.slice(0, 200).flatMap(record => {
      const item = candidate(record);
      if (!item || seen.has(item.id)) return [];
      seen.add(item.id);
      const titleScore = titleSimilarity(item.title, metadata.title);
      const artistScore = metadata.artist ? artistSimilarity(metadata.artist, item.artist) : 0;
      const durationDiff = metadata.duration > 0 && item.duration > 0 ? Math.abs(metadata.duration - item.duration) : Infinity;
      const versionMatch = JSON.stringify(versions(metadata.title)) === JSON.stringify(versions(item.title));
      const durationScore = Number.isFinite(durationDiff) ? Math.max(0, 1 - durationDiff / 12) : 0;
      const score = titleScore * 0.52 + artistScore * 0.28 + durationScore * 0.20 - (versionMatch ? 0 : 0.25);
      const confident = versionMatch && titleScore >= 0.86 && (
        metadata.artist ? artistScore >= 0.72 && (durationDiff <= 6 || (!metadata.duration && titleScore === 1 && artistScore === 1))
          : titleScore === 1 && durationDiff <= 2);
      return [{ ...item, score, confident, durationDiff, titleScore, artistScore }];
    }).sort((a, b) => b.score - a.score || a.durationDiff - b.durationDiff || Number(b.synced) - Number(a.synced));
  }

  function chooseCandidate(ranked) {
    const first = ranked?.[0];
    if (!first?.confident) return null;
    const second = ranked[1];
    // Duplicate catalog records of the same recording are harmless; equally
    // plausible different artists/versions require a manual choice.
    if (second?.confident && first.score - second.score < 0.06
      && (titleSimilarity(first.title, second.title) !== 1 || artistSimilarity(first.artist, second.artist) !== 1)) return null;
    return first;
  }

  // Same recording under another upload (YouTube Music song/video toggle):
  // titles may differ by ornaments, so compare with the cleaned similarity.
  function sameRecording(left, right) {
    if (!left || !right) return false;
    const artist = !left.artist && !right.artist ? 1 : artistSimilarity(left.artist, right.artist);
    return titleSimilarity(left.title, right.title) >= 0.9 && artist >= 0.9;
  }

  // Strict confidence failed, but the catalog still has a clearly similar
  // entry: auto-pick the best one instead of asking for a manual choice.
  // A candidate whose duration matches the video is the same cut, so it wins
  // even when its title differs by ornaments; synced lyrics break ties.
  function relaxedCandidate(ranked, metadata) {
    if (!Array.isArray(ranked) || !ranked.length) return null;
    // The same length alone proves nothing: plenty of unrelated songs run
    // within three seconds of each other. The title has to resemble too,
    // otherwise a synced record of another song would win on length.
    const exact = metadata.duration > 0
      ? ranked.filter(item => Number.isFinite(item.durationDiff) && item.durationDiff <= 3 && item.titleScore >= 0.55)
      : [];
    const pool = exact.length ? exact : ranked;
    const best = [...pool].sort((a, b) => (Number(b.synced) - Number(a.synced))
      || (b.titleScore - a.titleScore) || (a.durationDiff - b.durationDiff))[0];
    if (!best) return null;
    if (exact.length) return best;
    if (best.titleScore < 0.8) return null;
    const artistMatches = !metadata.artist || best.artistScore >= 0.6;
    const sameCut = best.titleScore >= 0.9 && Number.isFinite(best.durationDiff) && best.durationDiff <= 3;
    if (!artistMatches && !sameCut) return null;
    return best;
  }

  function publicCandidate(value) {
    return { id: value.id, title: value.title, artist: value.artist, duration: value.duration,
      synced: value.synced === true, instrumental: value.instrumental === true };
  }

  function sanitizeSettings(patch, current = DEFAULT_SETTINGS) {
    // Shared offsets merge in on every load so a new build's timing defaults
    // reach existing installs; values the user already saved always win.
    const output = { ...DEFAULT_SETTINGS, ...current, offsets: { ...SHARED_OFFSETS, ...(current.offsets || {}) } };
    if (!plainObject(patch)) return output;
    if (['deepl', 'google', 'deepseek', 'off'].includes(patch.provider)) output.provider = patch.provider;
    for (const key of ['romanization', 'translation', 'panelOpen', 'hideCc', 'llm', 'dock', 'research']) {
      if (typeof patch[key] === 'boolean') output[key] = patch[key];
    }
    if (['panel', 'subs'].includes(patch.display)) output.display = patch.display;
    if (['scroll', 'single'].includes(patch.view)) output.view = patch.view;
    if (['original', 'romanization', 'translation'].includes(patch.primary)) output.primary = patch.primary;
    if (['box', 'outline', 'neon'].includes(patch.subsStyle)) output.subsStyle = patch.subsStyle;
    if (['default', 'marker'].includes(patch.font)) output.font = patch.font;
    if (Number.isFinite(patch.subsLift)) output.subsLift = Math.round(bounded(patch.subsLift, -600, 600));
    if (Number.isFinite(patch.offset)) output.offset = bounded(patch.offset, -30, 30);
    if (Number.isFinite(patch.floatScale)) output.floatScale = bounded(patch.floatScale, 0.5, 2.5);
    if (patch.position === null) delete output.position;
    else if (plainObject(patch.position) && Number.isFinite(patch.position.x) && Number.isFinite(patch.position.y)) {
      output.position = { x: bounded(patch.position.x, -10000, 10000), y: bounded(patch.position.y, -10000, 10000) };
    }
    if (patch.size === null) delete output.size;
    else if (plainObject(patch.size) && Number.isFinite(patch.size.width) && Number.isFinite(patch.size.height)) {
      output.size = { width: bounded(patch.size.width, 240, 1200), height: bounded(patch.size.height, 180, 1200) };
    }
    // Where the annotations panel stands, how big it is, and whether it is
    // folded. Replaced as a whole; null returns it to the right column.
    if (patch.researchLayout === null) delete output.researchLayout;
    else if (plainObject(patch.researchLayout)) {
      const value = patch.researchLayout;
      const layout = {};
      if (Number.isFinite(value.width)) layout.width = Math.round(bounded(value.width, 240, 1200));
      if (Number.isFinite(value.dockHeight)) layout.dockHeight = Math.round(bounded(value.dockHeight, 180, 1600));
      if (value.collapsed === true) layout.collapsed = true;
      const place = value.place;
      if (plainObject(place) && Number.isFinite(place.right) && Number.isFinite(place.top) && Number.isFinite(place.height)) {
        layout.place = { right: Math.round(bounded(place.right, 0, 10000)), top: Math.round(bounded(place.top, 0, 10000)),
          height: Math.round(bounded(place.height, 120, 3000)) };
      }
      output.researchLayout = layout;
    }
    if (plainObject(patch.offsets)) {
      for (const [id, offset] of Object.entries(patch.offsets).slice(-100)) {
        if (!VIDEO_ID.test(id)) continue;
        if (offset === null) { delete output.offsets[id]; continue; }
        if (!Number.isFinite(offset)) continue;
        delete output.offsets[id];
        output.offsets[id] = bounded(offset, -30, 30);
      }
    }
    output.offsets = Object.fromEntries(Object.entries(output.offsets).filter(([id, value]) =>
      VIDEO_ID.test(id) && Number.isFinite(value)).slice(-100));
    return output;
  }

  function findActiveLine(lines, position, offset = 0) {
    if (!Array.isArray(lines) || !Number.isFinite(position)) return -1;
    const time = position + (Number.isFinite(offset) ? offset : 0);
    let found = -1;
    for (let index = 0; index < lines.length; index++) {
      if (Number.isFinite(lines[index]?.time) && lines[index].time <= time) found = index;
    }
    return found;
  }

  function createJobRegistry() {
    const jobs = new Map();
    let sequence = 0;
    return {
      begin(tabId, requestId, videoId) {
        const previous = jobs.get(tabId);
        if (previous) previous.cancelled = true;
        const job = { tabId, requestId, videoId, sequence: ++sequence, cancelled: false };
        jobs.set(tabId, job);
        return job;
      },
      isCurrent(job) { return !!job && !job.cancelled && jobs.get(job.tabId) === job; },
      current(tabId) { const job = jobs.get(tabId); return job && !job.cancelled ? job : null; },
      cancel(tabId) { const job = jobs.get(tabId); if (job) job.cancelled = true; jobs.delete(tabId); }
    };
  }

  function languageHint(lines) {
    const text = (lines || []).map(line => line.text || '').join('\n');
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return 'ja';
    if (/\p{Script=Han}/u.test(text) && !/\p{Script=Hangul}/u.test(text)) return 'zh-CN';
    return 'auto';
  }

  // The video a page URL points at: /watch?v=ID, or the /live/ID form used
  // for premieres and live performances. Anything else is not a watch page.
  function routeVideoId(value) {
    let url;
    try { url = new URL(value); } catch { return ''; }
    const query = url.searchParams.get('v') || '';
    if (VIDEO_ID.test(query)) return query;
    const live = url.pathname.match(/^\/live\/([A-Za-z0-9_-]{11})(?:\/|$)/);
    return live ? live[1] : '';
  }

  // Search spellings of one title. "若月亮没来 (若是月亮还没来)" is catalogued
  // under the name before the bracket; the alias in brackets only hides it
  // from the search. Version markers stay: "Song (Live)" is another recording.
  function titleVariants(value) {
    const title = cleanText(value, 300);
    const variants = [title];
    const add = candidate => {
      const clean = cleanTitle(candidate);
      if (clean && /[\p{Letter}\p{Number}]/u.test(clean) && !variants.includes(clean)) variants.push(clean);
    };
    // "廻廻奇譚 / Kaikai Kitan", "Flamingo / Kenshi Yonezu": the song name is
    // the part before the slash; the rest is a reading or the artist again.
    const segment = title.split(/\s+[\/／|]\s+|\s*｜\s*/u)[0];
    if (segment !== title) add(segment);
    const bracket = /\s*(?:\(([^()]*)\)|（([^（）]*)）|\[([^[\]]*)\]|【([^【】]*)】)/gu;
    const inner = [];
    const base = title.replace(bracket, (group, ...parts) => {
      if (versions(group).length) return group;
      inner.push(parts.slice(0, 4).find(part => part !== undefined) || '');
      return '';
    }).replace(/\s+/g, ' ').trim();
    if (base !== title) add(base);
    // "稻香 Rice Field": the catalog usually files it under one script only.
    if (NATIVE.test(title) && LATIN.test(title)) {
      add((base || title).replace(/[\p{Script=Latin}\p{Number}'’.\-–—\/]/gu, ' ').replace(/\s+/g, ' ').trim());
    }
    // A reading or translation in the brackets ("インフェルノ（Inferno）") is a
    // spelling the catalog may use instead; an alias in the same script is not.
    for (const part of inner) {
      if (base && NATIVE.test(base) !== NATIVE.test(part)) add(part);
    }
    return variants.filter(Boolean).slice(0, 4);
  }

  // A line worth sending to a translator: it has letters and is not a bare
  // section tag such as "[Chorus]".
  function translatable(value) {
    return typeof value === 'string' && /\p{Letter}/u.test(value) && !/^\s*\[[^\]\r\n]+\]\s*$/.test(value);
  }

  // A model reply for a batch of lyric lines. Only a reply with exactly one
  // entry per input line is usable: a longer or shorter list means the model
  // split or merged lines, and accepting it would shift every later line.
  function parseModelLines(content, count) {
    if (typeof content !== 'string' || !Number.isInteger(count) || count < 1) return null;
    const text = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    let list = null;
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) list = parsed;
      else if (Array.isArray(parsed?.lines)) list = parsed.lines;
      else if (Array.isArray(parsed?.translations)) list = parsed.translations;
    } catch { /* A plain numbered list is handled below. */ }
    if (!list) list = text.split(/\r?\n/).map(line => line.replace(/^\s*\d+[.)\-–—]\s*/, '').trim()).filter(Boolean);
    if (list.length !== count) return null;
    return list.map(item => cleanText(item, 2000));
  }

  // Word timing (karaoke). A source line is { time, words: [[start, end, text]] }
  // in seconds. Only the lead voice is kept; background voices are dropped.
  const MAX_WORDS = 200;
  const roundTime = value => Math.round(value * 1000) / 1000;
  function wordEntry(start, end, text) {
    const value = String(text ?? '').replace(/[\r\n\t\f\v]+/g, ' ');
    if (!value.trim() || !Number.isFinite(start) || start < 0 || start > 86400) return null;
    const stop = Number.isFinite(end) && end > start ? Math.min(end, start + 30) : start + 0.3;
    return [roundTime(start), roundTime(stop), value.slice(0, 200)];
  }
  function finishWordLines(lines) {
    return lines.filter(line => line && line.words.length && line.words.length <= MAX_WORDS)
      .map(line => {
        const words = line.words.sort((left, right) => left[0] - right[0]);
        // The text with the background voice too, as some lyric sites print
        // it in brackets inside the line; used only to find the match.
        return { time: words[0][0], words, full: String(line.full || '') };
      })
      .sort((left, right) => left.time - right.time).slice(0, MAX_LINES);
  }
  // LyricsPlus v2 JSON: milliseconds, syllables in `syllabus`.
  function parseLyricsPlus(payload) {
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.lyrics)) return [];
    if (String(payload.type || '').toLowerCase() !== 'word') return [];
    return finishWordLines(payload.lyrics.slice(0, MAX_LINES * 2).map(line => ({
      full: (Array.isArray(line?.syllabus) ? line.syllabus : []).map(item => String(item?.text ?? '')).join('').slice(0, MAX_TEXT),
      words: (Array.isArray(line?.syllabus) ? line.syllabus.slice(0, MAX_WORDS + 1) : [])
        .filter(item => item && item.isBackground !== true)
        .map(item => wordEntry(Number(item.time) / 1000, (Number(item.time) + Number(item.duration)) / 1000, item.text))
        .filter(Boolean),
    })));
  }
  // Paxsenix Apple Music JSON: milliseconds; with syncType "Syllable" every
  // line lists its syllables, `part` marking one that runs on into the next.
  function parsePaxsenix(payload) {
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.lyrics)) return [];
    if (String(payload.syncType || '').toLowerCase() !== 'syllable') return [];
    return finishWordLines(payload.lyrics.slice(0, MAX_LINES * 2).map(line => {
      const parts = Array.isArray(line?.text) ? line.text.slice(0, MAX_WORDS + 1) : [];
      const words = parts.map(part => wordEntry(Number(part?.timestamp) / 1000, Number(part?.endtime) / 1000,
        String(part?.text ?? '') + (part?.part ? '' : ' '))).filter(Boolean);
      const background = Array.isArray(line?.backgroundText) ? line.backgroundText.map(part => String(part?.text ?? '')).join(' ') : '';
      return { words, full: (parts.map(part => String(part?.text ?? '') + (part?.part ? '' : ' ')).join('') + background).slice(0, MAX_TEXT) };
    }));
  }
  // Paxsenix Apple Music with syncType "Line": [{ time, end, text }] in seconds.
  function paxsenixLineTimed(payload) {
    if (!Array.isArray(payload?.lyrics) || String(payload.syncType || '').toLowerCase() !== 'line') return [];
    return payload.lyrics.slice(0, MAX_LINES).map(line => ({
      time: Number(line?.timestamp) / 1000, end: Number(line?.endtime) / 1000,
      text: cleanText((Array.isArray(line?.text) ? line.text : []).map(part => String(part?.text ?? '')).join(' ')),
    })).filter(line => Number.isFinite(line.time) && line.time >= 0 && line.text).sort((a, b) => a.time - b.time);
  }
  // Line-timed lyrics from another source in place of `lines`, under the same
  // same-song check as word timing, moved to the provider's timing.
  function lineLyrics(lines, sourceLines) {
    const shift = wordShift(lines, sourceLines);
    if (shift === null) return null;
    const result = [];
    sourceLines.forEach((source, index) => {
      result.push({ time: Math.max(0, roundTime(source.time + shift)), text: source.text });
      const next = sourceLines[index + 1];
      if (next && Number.isFinite(source.end) && next.time - source.end > 6) result.push({ time: Math.max(0, roundTime(source.end + shift + 0.6)), text: '' });
    });
    return result.length ? result.slice(0, MAX_LINES) : null;
  }
  // Lyrics a whole provider entry gives on its own, for a song LRCLIB lacks or
  // that the viewer picked from another provider: lines in seconds, with
  // words when the entry is word-timed. Returns [] for anything unusable.
  function providerLines(provider, payload) {
    if (provider === 'apple') {
      const words = parsePaxsenix(payload);
      if (words.length) return buildWordLines(words) || [];
      return paxsenixLineTimed(payload).map(({ time, text }) => ({ time, text }));
    }
    if (provider === 'unison') {
      const format = String(payload?.format || '').toLowerCase();
      const text = typeof payload?.lyrics === 'string' ? payload.lyrics : '';
      if (format === 'lrc') return parseLrc(text);
      if (format === 'plain') return lyricLines({ plainLyrics: text });
      if (format !== 'ttml') return [];
      const words = parseWordTtml(text);
      if (words.length) return buildWordLines(words) || [];
      const lines = [];
      for (const { attributes, parts } of ttmlParagraphs(text.slice(0, 3 * 1024 * 1024))) {
        const time = ttmlSeconds(/\bbegin\s*=\s*["']([^"']*)["']/.exec(attributes)?.[1]);
        const line = cleanText(decodeEntities(parts.map(part => part.text ?? (part.tag === 'br' ? ' ' : '')).join('')));
        if (Number.isFinite(time) && line) lines.push({ time, text: line });
        if (lines.length >= MAX_LINES) break;
      }
      return lines.sort((a, b) => a.time - b.time);
    }
    return [];
  }
  // Lyrics picked from another provider travel as "unison:123" or "apple:123".
  function providerId(value) {
    const match = /^(unison|apple):(\d{1,15})$/.exec(String(value ?? ''));
    return match ? { provider: match[1], id: match[2] } : null;
  }
  // TTML clock values: "9.751", "3:50.824", "1:02:03.5" or "12.5s".
  function ttmlSeconds(value) {
    const match = String(value ?? '').trim().match(/^(?:(\d+):)?(?:(\d+):)?(\d+(?:\.\d+)?)s?$/);
    if (!match) return NaN;
    return [match[1], match[2], match[3]].filter(part => part !== undefined).map(Number)
      .reduce((total, part) => total * 60 + part, 0);
  }
  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const decodeEntities = text => text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, name) => {
    if (name[0] !== '#') return ENTITIES[name.toLowerCase()] ?? all;
    const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
  // Markup as tags and text, in one pass over it: lyrics that come back broken
  // or hostile cannot stall the worker the way backtracking patterns could.
  // As in XML, a "<" that does not start a tag ending at the next ">" (with
  // no other "<" before it) is text. Tags are { tag, attributes }, where the
  // tag name of a closing tag starts with "/".
  function* markup(text) {
    let at = 0;
    let open = text.indexOf('<');
    let close = -1;
    while (open !== -1) {
      const next = text.indexOf('<', open + 1);
      if (close < open) {
        close = text.indexOf('>', open + 1);
        if (close === -1) break;
      }
      if ((next === -1 || next > close) && /[A-Za-z/!?]/.test(text[open + 1] ?? '')) {
        if (open > at) yield { text: text.slice(at, open) };
        const inside = text.slice(open + 1, close);
        const tag = /^\/?[^\s/]*/.exec(inside)[0];
        yield { tag, attributes: inside.slice(tag.length) };
        at = close + 1;
      }
      open = next;
    }
    if (at < text.length) yield { text: text.slice(at) };
  }
  const selfClosing = part => /\/\s*$/.test(part.attributes);
  // The <p> elements of TTML in order, each with its attributes and the
  // tags and text inside it. A <p> left open at the end is dropped.
  function* ttmlParagraphs(xml) {
    let current = null;
    for (const part of markup(xml)) {
      if (!current) {
        if (part.tag === 'p' && !selfClosing(part)) current = { attributes: part.attributes, parts: [] };
      } else if (part.tag === '/p') {
        yield current;
        current = null;
      } else current.parts.push(part);
    }
  }
  // Word-timed TTML (the Apple Music layout): one <p> per line, one timed
  // <span> per word, spaces between spans, background voice in x-bg spans.
  function parseWordTtml(xml) {
    if (typeof xml !== 'string' || xml.length > 3 * 1024 * 1024) return [];
    if (!/itunes:timing\s*=\s*["']word["']/i.test(xml)) return [];
    const lines = [];
    for (const { parts } of ttmlParagraphs(xml)) {
      if (lines.length >= MAX_LINES * 2) break;
      const words = [];
      // How deep inside a background-voice span the walk is: its words are
      // not the lead vocal's.
      let background = 0;
      for (let index = 0; index < parts.length; index++) {
        const part = parts[index];
        if (part.tag === 'span' && selfClosing(part)) continue;
        if (background) {
          if (part.tag === 'span') background++;
          else if (part.tag === '/span') background--;
          continue;
        }
        if (part.tag === 'span') {
          if (/ttm:role\s*=\s*["']x-bg["']/.test(part.attributes)) { background = 1; continue; }
          // A word is a span that holds text only.
          const inner = parts[index + 1]?.text;
          const after = parts[index + (inner === undefined ? 1 : 2)];
          if (after?.tag !== '/span') continue;
          const begin = ttmlSeconds(/\bbegin\s*=\s*["']([^"']*)["']/.exec(part.attributes)?.[1]);
          const end = ttmlSeconds(/\bend\s*=\s*["']([^"']*)["']/.exec(part.attributes)?.[1]);
          const entry = wordEntry(begin, end, decodeEntities(inner ?? ''));
          if (entry) words.push(entry);
          index += inner === undefined ? 1 : 2;
        } else if (part.text !== undefined && /\s/.test(part.text) && words.length && !/\s$/.test(words[words.length - 1][2])) {
          words[words.length - 1][2] += ' ';
        }
      }
      const full = decodeEntities(parts.map(part => part.text ?? '').join('')).slice(0, MAX_TEXT);
      lines.push({ words: words.slice(0, MAX_WORDS + 1), full });
    }
    return finishWordLines(lines);
  }
  const lineKey = text => String(text ?? '').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
  // Lyrics with word timing, built from a word-synced source once it is shown
  // to be the same song and recording as the synced `lines`: most of their
  // lines must appear in it, in order, at one consistent time shift. Its lines
  // then replace `lines`, moved by that shift so the song keeps the timing
  // (and the per-video correction) of the lyric provider. Each line carries
  // its words as [start, end, text], in seconds from the line's start.
  // Returns null when the source cannot be trusted.
  function wordLyrics(lines, wordLines) {
    const shift = wordShift(lines, wordLines);
    return shift === null ? null : buildWordLines(wordLines, shift);
  }
  function buildWordLines(wordLines, shift = 0) {
    const result = [];
    wordLines.forEach((source, index) => {
      const text = cleanText(source.words.map(word => word[2]).join(''));
      if (!text) return;
      const time = Math.max(0, roundTime(source.time + shift));
      result.push({ time, text, words: source.words.map(([start, end, value]) => [roundTime(start - source.time), roundTime(end - source.time), value]) });
      // A long silence before the next line becomes an empty line, so the
      // last sung line does not stay lit through an instrumental break.
      const last = source.words[source.words.length - 1][1];
      const next = wordLines[index + 1];
      if (next && next.time - last > 6) result.push({ time: Math.max(0, roundTime(last + shift + 0.6)), text: '' });
    });
    return result.length ? result.slice(0, MAX_LINES) : null;
  }
  function wordShift(lines, wordLines) {
    const byText = textShift(lines, wordLines);
    return byText !== null ? byText : timeShift(lines, wordLines);
  }
  // The same recording, recognised by its rhythm instead of its text (the
  // sources may write it in Traditional and Simplified Chinese, or split
  // lines differently): after one shift, nearly every timed lyric line starts
  // within a third of a second of a line of the source. Strict, because the
  // text is not compared at all; only sources found by the same title get here.
  function timeShift(lines, sourceLines) {
    if (!Array.isArray(lines) || !Array.isArray(sourceLines) || sourceLines.length < 6) return null;
    const own = lines.filter(line => line?.text && Number.isFinite(line.time)).map(line => line.time);
    const theirs = sourceLines.map(line => line.time).filter(Number.isFinite).sort((a, b) => a - b);
    if (own.length < 6 || theirs.length < 6) return null;
    const near = (time, shift) => {
      let low = 0, high = theirs.length - 1;
      while (low < high) { const mid = (low + high) >> 1; if (theirs[mid] + shift < time) low = mid + 1; else high = mid; }
      const candidates = [theirs[low], theirs[low - 1]].filter(Number.isFinite);
      return Math.min(...candidates.map(value => Math.abs(value + shift - time)));
    };
    const tried = new Set();
    let best = null;
    for (const time of own.slice(0, 12)) {
      for (const source of theirs) {
        const shift = Math.round((time - source) * 10) / 10;
        if (Math.abs(shift) > 30 || tried.has(shift)) continue;
        tried.add(shift);
        const matched = own.filter(value => near(value, shift) <= 0.35).length;
        if (!best || matched > best.matched) best = { shift, matched };
      }
    }
    if (!best || best.matched < 6 || best.matched < own.length * 0.8) return null;
    // Settle on the middle of the matched differences.
    const differences = own.map(value => {
      const index = theirs.reduce((closest, source, position) =>
        Math.abs(source + best.shift - value) < Math.abs(theirs[closest] + best.shift - value) ? position : closest, 0);
      return value - theirs[index];
    }).filter(difference => Math.abs(difference - best.shift) <= 0.35).sort((a, b) => a - b);
    return roundTime(differences[differences.length >> 1]);
  }
  function textShift(lines, wordLines) {
    if (!Array.isArray(lines) || !Array.isArray(wordLines) || !wordLines.length) return null;
    const keys = wordLines.map(line => lineKey(Array.isArray(line.words) ? line.words.map(word => word[2]).join('') : line.text));
    const fullKeys = wordLines.map(line => lineKey(line.full));
    const pairs = [];
    let total = 0;
    let next = 0;
    lines.forEach((line, index) => {
      const key = Number.isFinite(line?.time) ? lineKey(line.text) : '';
      if (!key) return;
      total++;
      for (let candidate = next; candidate < Math.min(keys.length, next + 8); candidate++) {
        if (keys[candidate] !== key && fullKeys[candidate] !== key) continue;
        pairs.push([index, candidate]); next = candidate + 1; return;
      }
    });
    if (pairs.length < 4 || pairs.length < total * 0.5) return null;
    const shifts = pairs.map(([index, candidate]) => lines[index].time - wordLines[candidate].time).sort((a, b) => a - b);
    const median = shifts[shifts.length >> 1];
    const kept = shifts.filter(shift => Math.abs(shift - median) <= 1.5).length;
    return kept >= 4 && kept >= total * 0.5 && Math.abs(median) <= 30 ? roundTime(median) : null;
  }
  // Word timing as it may travel to the page: relative seconds, short text.
  function safeWords(value) {
    if (!Array.isArray(value) || !value.length || value.length > MAX_WORDS) return null;
    const words = [];
    for (const item of value) {
      if (!Array.isArray(item) || item.length !== 3) return null;
      const [start, end, text] = item;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < -1 || end < start || end > 600
        || typeof text !== 'string' || !text || text.length > 200) return null;
      words.push([start, end, text]);
    }
    return words;
  }
  // Roughly how many syllables a stretch of lyric takes to sing: a letter
  // each in the dense scripts (small kana and っ go with the letter before),
  // a vowel group each in a word of the alphabets. A "y" before a vowel is a
  // consonant ("yaoyao" is two, "bunmyeong" two, "my" one).
  const SMALL_LETTER = /^[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]$/u;
  const alphabetSyllables = word => Math.max(1, (word.normalize('NFD').replace(/\p{M}/gu, '')
    .match(/[aeiouаеёиоуыэюяіїєαεηιουω]+y?|y(?![aeiou])/giu) || []).length);
  function syllables(text) {
    let count = 0;
    for (const [run] of String(text ?? '').normalize('NFKC').matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
      if (!DENSE.test(run)) { count += alphabetSyllables(run); continue; }
      for (const [piece] of run.matchAll(DENSE_PIECES)) {
        count += !DENSE.test(piece) ? alphabetSyllables(piece) : SMALL_LETTER.test(piece) ? 0 : 1;
      }
    }
    return count;
  }
  // Karaoke for the romanization, whose words seldom match the sung pieces
  // one for one: a piece can hold two words ("내 게" → "nae ge"), romaji
  // splits and joins kana, pinyin follows each character. Every romanized
  // word gets a stretch of the sung time of its own, in order, so exactly
  // one word fills at a time. Returns [start, end, word] like the pieces.
  function romanTiming(text, words) {
    const tokens = String(text ?? '').match(/\S+\s*/g) || [];
    if (!tokens.length || !Array.isArray(words) || !words.length) return null;
    // Romanizers keep the spaces of the lyric, so when the counts agree each
    // romanized word stands for one spaced word of the sung text, timed from
    // its first letter to its last. A piece's time is shared among its
    // letters, so a piece holding two words is split between them and a word
    // sung in several pieces (어|둠) spans them all.
    const spaced = [];
    let open = null;
    for (const [start, end, piece] of words) {
      const letters = Array.from(piece);
      const count = letters.filter(letter => /\S/u.test(letter)).length;
      let done = 0;
      for (const letter of letters) {
        if (/\s/u.test(letter)) { open = null; continue; }
        const from = start + (end - start) * done / count;
        done += 1;
        const to = start + (end - start) * done / count;
        if (open) open[1] = to; else spaced.push(open = [from, to]);
      }
    }
    if (spaced.length === tokens.length) return tokens.map((token, index) => [spaced[index][0], spaced[index][1], token]);
    if (tokens.length === words.length) return tokens.map((token, index) => [words[index][0], words[index][1], token]);
    // Otherwise both sides are measured in syllables and each romanized word
    // takes the same share of the sung ones as it has of its own.
    const sum = list => list.reduce((total, value) => total + value, 0);
    let sung = words.map(([, , piece]) => syllables(piece));
    let own = tokens.map(syllables);
    if (!sum(sung) || !sum(own)) { sung = words.map(() => 1); own = tokens.map(() => 1); }
    const edges = [0];
    for (const weight of sung) edges.push(edges[edges.length - 1] + weight);
    const total = edges[edges.length - 1];
    const ownTotal = sum(own);
    // The time a share of the sung syllables is reached. On the edge of two
    // pieces a word that starts there waits for the later one and a word that
    // ends there stops with the earlier, so a pause between them stays.
    const timeAt = (position, starting) => {
      let index = 0;
      for (let at = 0; at < words.length; at++) {
        if (!sung[at]) continue;
        index = at;
        if (starting ? position < edges[at + 1] : position <= edges[at + 1]) break;
      }
      const [start, end] = words[index];
      return start + (end - start) * Math.min(1, Math.max(0, (position - edges[index]) / sung[index]));
    };
    let before = 0;
    return tokens.map((token, index) => {
      const from = before * total / ownTotal;
      before += own[index];
      const start = timeAt(from, true);
      return [start, Math.max(start, timeAt(before * total / ownTotal, false)), token];
    });
  }
  // Sung pieces as they fill on screen, one after another. Sources now and
  // then let a piece run on past the start of the next ("」" held over the
  // following syllable); it stops where the next one starts.
  function inTurn(pieces) {
    return pieces.map(([start, end, text], index) => {
      const next = pieces[index + 1]?.[0];
      return [start, next >= start && next < end ? next : end, text];
    });
  }

  // Whether a failed request is worth repeating: the network dropped, timed
  // out, or the server was busy. A rejected request stays rejected.
  function transientFailure(error) {
    if (!error) return false;
    const status = Number(error.status);
    if (Number.isFinite(status) && status > 0) return status === 408 || status === 429 || status >= 500;
    const message = String(error.message || '');
    if (/^(?:INVALID_|RESPONSE_TOO_LARGE|DEEPSEEK_NOT_CONFIGURED)/.test(message)) return false;
    return error.name === 'AbortError' || error.name === 'TypeError' || /fetch|network|timeout/i.test(message);
  }

  // Genius pages that are not the song itself: its translations and
  // romanizations (filed under "Genius …" accounts), covers and remixes.
  // Whole words only, also next to letters outside ASCII ("\b" knows ASCII
  // letters alone, so "(Перевод …)" would slip through).
  const GENIUS_OTHER = /(?<![\p{L}\p{N}])(?:romanized|romanization|translation|terjemahan|traducci[oó]n|traduction|traduzione|übersetzung|перевод|çeviri|tłumaczenie|cover|remix|instrumental|karaoke|sped up|slowed|nightcore)(?![\p{L}\p{N}])/giu;
  const bracketed = /\s*[([（【][^)\]）】]*[)\]）】]\s*/g;
  // How surely a Genius search result is the song on screen: the best title
  // and artist match over every name the song goes by (the page's own,
  // LRCLIB's, a Latin form). 0 when it is another page about the song.
  function geniusScore(result, titles, artists) {
    if (!result || typeof result.title !== 'string') return 0;
    const artist = typeof result.artist === 'string' ? result.artist : '';
    if (/^genius\b/i.test(artist)) return 0;
    // A translation, cover or remix page, unless the song on screen carries
    // the same word in its own name ("Under Cover of Darkness", "Karaoke").
    const own = titles.filter(Boolean).join(' ').toLowerCase();
    for (const match of result.title.matchAll(GENIUS_OTHER)) if (!own.includes(match[0].toLowerCase())) return 0;
    const parts = [result.title, result.title.replace(bracketed, ' ').trim(),
      ...Array.from(result.title.matchAll(/[([（【]([^)\]）】]+)[)\]）】]/g), match => match[1])].filter(Boolean);
    let title = 0; let singer = 0;
    for (const wanted of titles.filter(Boolean)) {
      for (const part of parts) title = Math.max(title, titleSimilarity(part, wanted));
      // A live video or an edit can still have only the studio page; that
      // page counts, a little below an exact match.
      const bare = wanted.replace(bracketed, ' ').trim();
      if (bare && bare !== wanted) for (const part of parts) title = Math.max(title, titleSimilarity(part, bare) * 0.95);
    }
    for (const wanted of artists.filter(Boolean)) singer = Math.max(singer, artistSimilarity(artist, wanted),
      ...(Array.isArray(result.artists) ? result.artists : []).map(name => artistSimilarity(name, wanted)));
    if (title < 0.72) return 0;
    // A live take, an edit or another version only when the song on screen
    // says so too; otherwise the studio page ranks first.
    const variant = /\b(?:live|version|ver\.?|edit|acoustic|remaster(?:ed)?|tv size|short)\b/i;
    if (variant.test(result.title) && !titles.some(wanted => variant.test(wanted || ''))) title *= 0.9;
    if (singer < 0.45 && !(title >= 0.98 && singer >= 0.25)) return 0;
    return Math.round((title * 0.6 + singer * 0.4) * 1000) / 1000;
  }
  // Small kana are written either way ("あぁ" / "ああ", "三ヶ月" / "三ケ月"),
  // so they count as their full-size letter.
  const SMALL_KANA = { ヵ: 'カ', ヶ: 'ケ', ゕ: 'か', ゖ: 'け' };
  const foldKana = text => text.replace(/[ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ]/gu, letter => String.fromCharCode(letter.charCodeAt(0) + 1))
    .replace(/[ヵヶゕゖ]/gu, letter => SMALL_KANA[letter]);
  const unbracketed = text => String(text).replace(/[([（【][^)\]）】]*[)\]）】]/g, ' ');
  // Scripts written without spaces between words: lined up letter by letter.
  const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
  const DENSE_PIECES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]+/gu;
  // Lyric text as tokens: words, or single letters in dense scripts. Case,
  // punctuation, apostrophes ("hopin'", "don’t") and kana size do not count.
  function lyricTokens(text) {
    const tokens = [];
    const clean = foldKana(String(text ?? '').normalize('NFKC').toLowerCase()).replace(/['’‘`´]/g, '');
    for (const [run] of clean.matchAll(/[\p{L}\p{N}\p{M}]+/gu)) {
      if (!DENSE.test(run)) tokens.push(run);
      else for (const [piece] of run.matchAll(DENSE_PIECES)) tokens.push(piece);
    }
    return tokens;
  }
  // How far apart two words are, in letters changed, added or removed.
  function editDistance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, index) => index);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      row = next;
    }
    return row[b.length];
  }
  // The cost of one token of a quote against one of the lyrics: nothing when
  // they are the same, half when it is the same word spelled another way
  // ("hoping" / "hopin", "whoa" / "woah"), else a whole change.
  function tokenCost(a, b) {
    if (a === b) return 0;
    if (a.length < 3 || b.length < 3 || a.length > 24 || b.length > 24 || DENSE.test(a) || DENSE.test(b)) return 1;
    const distance = editDistance(a, b);
    return distance <= 1 || (distance === 2 && a[0] === b[0] && Math.min(a.length, b.length) >= 4) ? 0.5 : 1;
  }
  // The lyrics as one run of tokens, each knowing its line. Kept per lyrics,
  // since every note of a song is looked up in the same lines.
  const lyricStreams = new WeakMap();
  function lyricStream(lines) {
    const signature = lines.map(line => line?.text || '').join('\n');
    const cached = lyricStreams.get(lines);
    if (cached?.signature === signature) return cached;
    const build = bare => {
      const tokens = []; const lineOf = []; const counts = [];
      lines.forEach((line, index) => {
        const own = lyricTokens(bare ? unbracketed(line?.text || '') : line?.text || '');
        for (const token of own) { tokens.push(token); lineOf.push(index); }
        counts[index] = own.length;
      });
      return { tokens, lineOf, counts };
    };
    const stream = { signature, bare: build(true), full: build(false), costs: new Map() };
    lyricStreams.set(lines, stream);
    return stream;
  }
  // Where a quote turns up in a run of lyric tokens, a quarter of its tokens
  // allowed to differ (a word changed, added or left out), so a quote cut
  // across lines differently, or with a word sung another way, is still found.
  // Every place is returned (a chorus repeats), best first and not
  // overlapping, as { first, last, cost } over the tokens.
  function findQuote(quote, run, cost) {
    const m = quote.length; const n = run.length;
    if (!m || !n) return [];
    const allowed = m >= 4 ? Math.floor(m / 4) : 0;
    let above = new Float64Array(n + 1); let aboveStart = Int32Array.from({ length: n + 1 }, (_, j) => j);
    let row = new Float64Array(n + 1); let rowStart = new Int32Array(n + 1);
    // Of two equally good ways, the one that starts later: a mismatch at the
    // edge is a token the quote does not have, not one more to claim.
    const better = (value, start, best, bestStart) => value < best - 1e-9 || (value <= best + 1e-9 && start > bestStart);
    for (let i = 1; i <= m; i++) {
      row[0] = i; rowStart[0] = 0;
      let least = i;
      for (let j = 1; j <= n; j++) {
        let best = above[j - 1] + cost(quote[i - 1], run[j - 1]); let start = aboveStart[j - 1];
        if (better(above[j] + 1, aboveStart[j], best, start)) { best = above[j] + 1; start = aboveStart[j]; }
        if (better(row[j - 1] + 1, rowStart[j - 1], best, start)) { best = row[j - 1] + 1; start = rowStart[j - 1]; }
        row[j] = best; rowStart[j] = start;
        if (best < least) least = best;
      }
      // Costs only grow from one quote token to the next.
      if (least > allowed) return [];
      [above, row] = [row, above]; [aboveStart, rowStart] = [rowStart, aboveStart];
    }
    const found = [];
    for (let j = 1; j <= n; j++) if (above[j] <= allowed && aboveStart[j] <= j - 1) found.push({ cost: above[j] / m, first: aboveStart[j], last: j - 1 });
    found.sort((a, b) => a.cost - b.cost || (a.last - a.first) - (b.last - b.first) || a.first - b.first);
    const spans = [];
    for (const spot of found) if (!spans.some(span => spot.first <= span.last && spot.last >= span.first)) spans.push(spot);
    return spans;
  }
  // A quote that is only a section heading ("[Verse 1]", "[Chorus]").
  const sectionHeading = text => /^\s*\[[^\]\n]{1,80}\]\s*$/.test(String(text ?? ''));
  // Where a Genius note's quote is in the lyrics, as { first, last, cost }
  // over lines; cost is 0 for the exact words and grows to 1. A note on a
  // section heading goes on the first line of that section, found from
  // `section`: { text, at, repeats } (see geniusSections) or the text alone.
  function quotePlaces(lines, fragment, section) {
    if (!Array.isArray(lines) || typeof fragment !== 'string' || !lines.length) return [];
    const stream = lyricStream(lines);
    const cost = (a, b) => {
      const key = a + '\u0000' + b;
      let value = stream.costs.get(key);
      if (value === undefined) { value = tokenCost(a, b); stream.costs.set(key, value); }
      return value;
    };
    const search = text => {
      // Ad-libs in brackets are left out on both sides, unless the quote is
      // nothing but one.
      const bare = lyricTokens(unbracketed(text));
      const [quote, side] = bare.length ? [bare, stream.bare] : [lyricTokens(text), stream.full];
      // A short quote must be most of the lines it is found in, or a word
      // like "yeah" would land everywhere it is sung.
      const weight = quote.reduce((sum, token) => sum + (DENSE.test(token) ? 0.5 : 1), 0);
      const places = [];
      for (const span of findQuote(quote, side.tokens, cost)) {
        const first = side.lineOf[span.first]; const last = side.lineOf[span.last];
        if (weight < 4) {
          let total = 0;
          for (let index = first; index <= last; index++) total += side.counts[index];
          if ((span.last - span.first + 1) / total < 0.5) continue;
        }
        places.push({ first, last, cost: span.cost });
      }
      return places;
    };
    const tidy = places => {
      const unique = new Map();
      for (const place of places) {
        const key = place.first + ':' + place.last;
        if (!unique.has(key) || unique.get(key).cost > place.cost) unique.set(key, place);
      }
      return [...unique.values()].sort((a, b) => a.first - b.first || a.last - b.last);
    };
    if (sectionHeading(fragment)) {
      const info = typeof section === 'string' ? { text: section } : section;
      if (typeof info?.text !== 'string' || !info.text.trim()) return [];
      // Section notes yield to notes on the lines themselves.
      let places = search(info.text).map(place => ({ first: place.first, last: place.first, cost: 1 }));
      // A section sung once (a verse, the outro) is the place nearest to
      // where it is on Genius; one that comes back (a chorus) is every place.
      if (places.length > 1 && !info.repeats && Number.isFinite(info.at)) {
        const away = place => Math.abs(place.first / Math.max(1, lines.length - 1) - info.at);
        places = [places.reduce((best, place) => away(place) < away(best) ? place : best)];
      }
      return tidy(places);
    }
    const found = search(fragment);
    // Line by line, most of the quote is enough: a chorus that comes back
    // with one line changed still gets the note there.
    const more = lineRanges(lines, fragment).filter(([first, last]) => !found.some(place => first <= place.last && last >= place.first))
      .map(([first, last]) => ({ first, last, cost: 0.6 }));
    return tidy([...found, ...more]);
  }
  // Which lyric lines a Genius annotation is about, as [first, last] pairs.
  function annotationRanges(lines, fragment, section) {
    return quotePlaces(lines, fragment, section).map(place => [place.first, place.last]);
  }
  // Every note of a song placed at once: each note's ranges, the line its
  // quote matches best (where the panel jumps to it), and for each line the
  // note it belongs to. Where notes overlap, the closest quote wins (two
  // lines that differ by a few words each keep their own note), then the
  // one listed first.
  function annotationMarks(lines, notes) {
    const owner = new Map();
    const targets = [];
    const ranges = (Array.isArray(notes) ? notes : []).map(note => {
      const places = quotePlaces(lines, note?.fragment, note?.section);
      for (const place of places) for (let index = place.first; index <= place.last; index++) {
        const held = owner.get(index);
        if (!held || place.cost < held.cost - 1e-9) owner.set(index, { id: note.id, cost: place.cost });
      }
      targets.push(places.length ? places.reduce((best, place) => place.cost < best.cost - 1e-9 ? place : best).first : null);
      return places.map(place => [place.first, place.last]);
    });
    return { ranges, targets, marks: new Map([...owner].map(([index, held]) => [index, held.id])) };
  }
  // The line-by-line way of placing a quote, for what the run above misses:
  // every place where most lines of the quote follow one another in the
  // lyrics, each a little ahead of the last.
  function lineRanges(lines, fragment) {
    // Ad-libs in brackets do not count, unless a line is nothing else: with
    // them, "Come to my party (Party on you)" would match every "Party on you".
    const variants = text => {
      const bare = foldKana(lineKey(unbracketed(text)));
      const key = bare.length >= 2 ? bare : foldKana(lineKey(text));
      return key.length >= 2 ? [key] : [];
    };
    // A line that is only an ad-lib in brackets ("(Ooh, yeah)") is often left
    // out of synced lyrics; it neither starts a range nor counts against one.
    const parts = fragment.split(/\r?\n/).map(text => ({ keys: variants(text), adlib: lineKey(unbracketed(text)).length < 2 }))
      .filter(part => part.keys.length);
    const sung = parts.filter(part => !part.adlib);
    const wanted = (sung.length ? sung : parts).map(part => part.keys);
    if (!wanted.length) return [];
    const keys = lines.map(line => variants(line?.text || ''));
    const same = (a, b) => a.some(x => b.some(y => x === y
      || (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x)) && Math.min(x.length, y.length) / Math.max(x.length, y.length) >= 0.5)));
    const needed = Math.max(1, Math.ceil(wanted.length * 0.6));
    // The run that starts exactly at `start`, anchored on fragment line
    // `first`: each next line is looked for a little ahead of the previous
    // one, so ad-libs or a split line in either version do not break it.
    const run = (start, first) => {
      let at = start; let hits = 0; let last = -1;
      for (let part = first; part < wanted.length; part++) {
        const end = Math.min(keys.length, part === first ? start + 1 : at + 3);
        for (let index = at; index < end; index++) {
          if (keys[index].length && same(wanted[part], keys[index])) { hits++; last = index; at = index + 1; break; }
        }
        if (last < start) return null;
      }
      return hits >= needed ? last : null;
    };
    const ranges = [];
    for (let start = 0; start < keys.length; start++) {
      if (!keys[start].length || ranges.some(([, last]) => start <= last)) continue;
      // Anchored on the first fragment line, or on the second when the first
      // is half of a line the lyrics on screen keep whole.
      const last = run(start, 0) ?? (wanted.length > 2 ? run(start, 1) : null);
      if (last !== null) ranges.push([start, last]);
    }
    return ranges;
  }
  // From a Genius song page: for each note on a section heading ("[Verse 1]"),
  // the first lines of that section, so the note can be placed where the
  // section starts in the lyrics on screen. The lyrics on the page are in
  // containers marked data-lyrics-container; each note is a link to
  // "/<note id>/..." around the words it is about. Returns { id: text }.
  const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  function geniusSections(html) {
    if (typeof html !== 'string' || html.length > 8 * 1024 * 1024) return {};
    const lines = [];
    let line = null;
    const newLine = () => { line = { text: '', ids: new Set() }; lines.push(line); };
    let depth = 0; // inside a lyrics container, how deep
    let skip = 0; // the depth of a part left out of the lyrics (the page's own header)
    const links = []; // open note links: { depth, id }
    for (const part of markup(html)) {
      if (part.text !== undefined) {
        if (depth && !skip) { line.text += part.text; for (const link of links) line.ids.add(link.id); }
        continue;
      }
      if (/^[!?]/.test(part.tag)) continue; // comments and declarations
      const closing = part.tag[0] === '/';
      const tag = (closing ? part.tag.slice(1) : part.tag).toLowerCase();
      if (!depth) {
        if (!closing && tag === 'div' && /\bdata-lyrics-container\s*=\s*["']true["']/.test(part.attributes)) { depth = 1; newLine(); }
        continue;
      }
      if (tag === 'br') { if (!skip) newLine(); continue; }
      if (VOID_TAGS.has(tag) || selfClosing(part)) continue;
      if (closing) {
        if (links.length && links[links.length - 1].depth === depth) links.pop();
        if (skip === depth) skip = 0;
        depth--;
      } else {
        depth++;
        if (!skip && /\bdata-exclude-from-selection\s*=\s*["']true["']/.test(part.attributes)) skip = depth;
        const id = tag === 'a' ? /\bhref\s*=\s*["']\/(\d{1,12})\//.exec(part.attributes)?.[1] : null;
        if (id) links.push({ depth, id: Number(id) });
      }
      if (lines.length > 4000) break;
    }
    const texts = lines.map(item => ({ text: cleanText(decodeEntities(item.text).replace(/\s+/g, ' ')), ids: item.ids })).filter(item => item.text);
    // "[Chorus: Artist]" and "[Chorus]" are the same section.
    const name = heading => heading.replace(/^\s*\[|\]\s*$/g, '').split(':')[0].trim().toLowerCase();
    const headings = texts.filter(item => sectionHeading(item.text)).map(item => name(item.text));
    const sung = texts.length - headings.length;
    const sections = {};
    let before = 0; // sung lines before this one
    texts.forEach((item, index) => {
      if (!sectionHeading(item.text)) { before++; return; }
      if (!item.ids.size) return;
      const following = [];
      for (let next = index + 1; next < texts.length && following.length < 4 && !sectionHeading(texts[next].text); next++) following.push(texts[next].text);
      if (!following.length) return;
      // Where the section starts, from 0 to 1 through the sung lines, and
      // whether a section of that name comes back.
      const section = { text: following.join('\n').slice(0, 600), at: Math.round(before / Math.max(1, sung - 1) * 1000) / 1000,
        repeats: headings.filter(other => other === name(item.text)).length > 1 };
      for (const id of item.ids) sections[id] = section;
    });
    return sections;
  }

  return { MAX_LINES, MAX_TEXT, VIDEO_ID, SONG_KEY, isSongKey, REQUEST_ID, DEFAULT_SETTINGS, SHARED_OFFSETS, cleanText, normalize,
    cleanTitle, cleanArtist, preferLatin, scriptAliases, cleanSoundcloudUpload, normalizeMetadata, parseStamp, parseLrc, lyricLines,
    similarity, titleSimilarity, artistSimilarity, sameRecording, candidate, rankCandidates, chooseCandidate,
    relaxedCandidate, publicCandidate, sanitizeSettings, findActiveLine, createJobRegistry, languageHint,
    routeVideoId, titleVariants, translatable, parseModelLines, transientFailure,
    parseLyricsPlus, parseWordTtml, parsePaxsenix, paxsenixLineTimed, wordLyrics, lineLyrics, safeWords, romanTiming, inTurn, providerLines, providerId,
    geniusScore, annotationRanges, annotationMarks, sectionHeading, geniusSections };
});
