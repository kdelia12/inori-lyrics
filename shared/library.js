/*
 * Inori Lyrics song library: the permanent store for every song's lyrics,
 * word timing, readings, translations, offset and pick, plus imported fonts.
 * IndexedDB is touched only from open() on, never while the file loads.
 *
 * Database 'inori-library', version 1. Stores (keyPath; indexes):
 *   songs (key; identity, site, playedAt)   lyrics (ref)          timing (key; source)
 *   voices (id; scope)                      fonts (id)            meta (key)
 *   searches (q; at)                        genius (key; at)
 * Song data never expires; only searches and genius are caches (prune).
 *
 * Records. Times are epoch milliseconds; durations and offsets are seconds.
 *   Song    { key, site, identity, title, artist, album, duration, spotifyId?, ref, pick,
 *             offset, look, extract, geniusPick, playedAt }
 *     key         a YouTube video id, 'spm:<16 hex>' (Spotify) or 'sc:<user>:<slug>' (SoundCloud)
 *     site        'youtube' | 'ytmusic' | 'spotify' | 'soundcloud'
 *     identity    normalized artist and title for matching across sites ('' unknown)
 *     duration    the song's length on its site (0 unknown)
 *     ref         the lyrics ref last shown for the song ('' none)
 *     pick        { ref, source, at } | null: lyrics chosen by hand ('user'), received in shared
 *                 data ('shared'), or carried over from the same song on another site ('carried')
 *     offset      timing offset, within ±30 | null when never set
 *     look        { seed: { h, c } | null, source, pinned, at } | null ("Warna ikut lagu")
 *     extract     { title, artist, source, at } | null: the AI's reading of a messy video title;
 *                 source is the JSON [title, artist] it was read from
 *     geniusPick  { songId, at } | null: the Genius page chosen by hand
 *     playedAt    the last play (0 unknown)
 *   Lyrics  { ref, provider, title, artist, duration, instrumental, syncedLyrics, plainLyrics,
 *             lines, fetchedAt, checkedAt }
 *     ref         '<provider>:<id>', for example 'lrclib:123', 'apple:123', 'unison:123'
 *     provider    the display name: 'LRCLIB', 'Apple Music', 'Unison'
 *     syncedLyrics, plainLyrics   LRCLIB's LRC and plain text, as Core.lyricLines reads them | null
 *     lines       Line[] as another provider gave them | null
 *   Line    { time: seconds | null, text, words?: [[start, end, text], …] } (word times relative to the line)
 *   Timing  { key, lines, source, at, ttl }: word timing for the lyrics ref `key`, from `source`
 *           ('Apple Music', 'LyricsPlus', 'Unison'). lines null with source '' records that no
 *           source had it; the worker asks again after at + ttl.
 *   Voice   { id, kind, lang, scope, text, value, provider, model, at }
 *     kind        'romanization' | 'translation'
 *     lang        the language written: a translation's target ('id', 'en', 'zh-Hans', …), or
 *                 ROMANIZATION_LANG ('und-Latn') for a reading
 *     scope       '' for a voice of the text alone, or the lyrics ref of the song that was its context
 *     text        the source line (or, for Google and DeepL, the part of a line between ' / ')
 *     provider    'deepseek', 'google', 'deepl' or an AI preset; model '' when not known
 *     id          voiceId(): kind|lang|scope|FNV-1a 64 of the text (UTF-8, 16 hex digits)
 *   Font    { id, name, family, fileName, type, bytes: Blob, size, coverage: { latin, ja, ko, zh }, addedAt }
 *           at most FONT_MAX_COUNT fonts of at most FONT_MAX_BYTES each
 *   Meta    { key, value }
 *   Search  { q, at, results }: results is the worker's answer, any JSON array
 *   Genius  { key, at, value }: 'song:<id>' → { data, translated }, 'match:<JSON [title, artist]>'
 *           → { songId, candidates? } (songId 0: nothing found)
 *
 * Export (exportAll, exportShare; importData reads both, and shared-data.json version 1):
 *   { format: 'inori-library', version: 1, kind: 'full' | 'share', exportedAt, app: { name, version },
 *     songs, lyrics, timing, voices, fonts?, settings? }
 *   full    songs, lyrics, timing and voices; fonts ({ …font, base64 } instead of bytes)
 *           only when asked; settings when the caller gives them. AI keys are never part of the library.
 *           The caches (searches, genius) do not travel: a Genius page from a file would put its
 *           links and cover address in the panel unchecked.
 *   share   songs without play times, lyrics, timing and voices. Picks in an imported share
 *           export become 'shared' picks.
 *
 * Reset of one song: forget({ refs, texts }) deletes the lyrics, word timing and context voices of
 * the refs, the readings and translations of the line texts, and every search.
 *
 * Migration. migrateLegacy(dump, sharedOffsets) and fromSharedDataV1(json) are pure transforms
 * of the 0.6 chrome.storage caches into a record set { songs, lyrics, timing, voices, genius }
 * that merge() writes. merge() only fills what the library lacks, so both are idempotent:
 *   inori:youtube:lookup:v1              records → lyrics 'lrclib:<id>' (searches are not kept)
 *   inori:youtube:word-timing:v2         entries → timing 'lrclib:<id>'
 *   inori:youtube:selections:v1          entries → song pick and ref
 *   inori:youtube:settings:v1 .offsets   → song offset; then sharedOffsets where none is set
 *   inori:youtube:deepseek-cache:v1      'romaji' → romanization; 'id' → translation (scope '');
 *                                        'idc:<recording>' → translation scoped to that ref
 *   inori:youtube:google-translation:v1  → translation 'id', provider 'google'
 *   inori:deepl:cache:v1 (JSON text)     → translation 'id', provider 'deepl'
 *   inori:google-latin:cache:v1 (JSON text) → romanization, provider 'google'
 *   inori:youtube:llm-extract:v1         → song extract
 *   inori:youtube:tab-songs:v1           → song ref, duration, names and playedAt
 *   inori:youtube:genius:v1              songs and matches → genius; picks → song geniusPick
 * Legacy songs are YouTube songs (site 'youtube'). Their title and artist come from their
 * lyrics, else the AI extract, else the page; identity uses options.identity when given.
 * The saved DeepSeek key, settings other than offsets, and run states are not library data.
 */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriLibrary = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const DB_NAME = 'inori-library';
  const DB_VERSION = 1;
  const SCHEMA = {
    songs: { keyPath: 'key', indexes: ['identity', 'site', 'playedAt'] },
    lyrics: { keyPath: 'ref', indexes: [] },
    // Indexed by source so counts() can tell found timing from "none found".
    timing: { keyPath: 'key', indexes: ['source'] },
    voices: { keyPath: 'id', indexes: ['scope'] },
    fonts: { keyPath: 'id', indexes: [] },
    meta: { keyPath: 'key', indexes: [] },
    searches: { keyPath: 'q', indexes: ['at'] },
    genius: { keyPath: 'key', indexes: ['at'] },
  };
  const STORES = Object.keys(SCHEMA);
  const CACHES = ['searches', 'genius'];
  const ERROR_CODES = ['quota', 'blocked', 'unavailable', 'invalid', 'version'];
  const PICK_SOURCES = ['user', 'shared', 'carried'];
  const VOICE_KINDS = ['romanization', 'translation'];
  const ROMANIZATION_LANG = 'und-Latn';
  const SONG_KEY = /^(?:[A-Za-z0-9_-]{11}|spm:[0-9a-f]{16}|sc:[a-z0-9_-]{1,64}:[a-z0-9_-]{1,128})$/;
  const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  const LYRICS_REF = /^[a-z][a-z0-9-]{1,15}:[A-Za-z0-9_.-]{1,64}$/;
  const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
  const FONT_ID = /^f[0-9a-z]{6,12}$/;
  const LANG = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/;
  const SCOPE = /^[A-Za-z0-9:._-]{0,200}$/;
  const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
  const MAX_LINES = 600;
  const MAX_TEXT = 1000;
  const MAX_WORDS = 200;
  const MAX_LYRICS_TEXT = 256 * 1024;
  const MAX_OFFSET = 30;
  const MAX_TIME = 8.64e15;
  const DAY = 86400000;
  const FONT_MAX_BYTES = 20 * 1024 * 1024;
  const FONT_MAX_COUNT = 6;
  // Records per write transaction in merge(): small enough to keep a big
  // migration responsive, and a cut-short run resumes where it stopped.
  const BATCH = 250;
  const LEGACY = {
    lookup: 'inori:youtube:lookup:v1',
    words: 'inori:youtube:word-timing:v2',
    settings: 'inori:youtube:settings:v1',
    selections: 'inori:youtube:selections:v1',
    deepseek: 'inori:youtube:deepseek-cache:v1',
    google: 'inori:youtube:google-translation:v1',
    deepl: 'inori:deepl:cache:v1',
    latin: 'inori:google-latin:cache:v1',
    extracts: 'inori:youtube:llm-extract:v1',
    tabSongs: 'inori:youtube:tab-songs:v1',
    genius: 'inori:youtube:genius:v1',
  };

  class LibraryError extends Error {
    constructor(code, message) {
      super(message);
      this.name = 'LibraryError';
      this.code = ERROR_CODES.includes(code) ? code : 'unavailable';
    }

    // Any thrown value as a LibraryError, by its DOMException name. Some
    // browsers report a full disk as UnknownError with "quota" in the text.
    static from(error) {
      if (error instanceof LibraryError) return error;
      const name = typeof error?.name === 'string' ? error.name : '';
      const message = typeof error?.message === 'string' && error.message ? error.message : name || String(error);
      const code = { QuotaExceededError: 'quota', VersionError: 'version', DataError: 'invalid',
        DataCloneError: 'invalid', ConstraintError: 'invalid' }[name] || (/quota/i.test(message) ? 'quota' : 'unavailable');
      return new LibraryError(code, name && name !== 'Error' ? `${name}: ${message}` : message);
    }
  }
  const invalid = message => new LibraryError('invalid', message);

  // Validation. A record cleaner returns the clean record or null; a field
  // cleaner returns the clean value or INVALID, which voids the record.
  const INVALID = Symbol('invalid');
  const absent = value => value === undefined || value === null;
  const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const cleanText = (value, limit) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, limit);
  const isSongKey = value => typeof value === 'string' && SONG_KEY.test(value);
  const isVideoId = value => typeof value === 'string' && VIDEO_ID.test(value);
  const isRef = value => typeof value === 'string' && LYRICS_REF.test(value);
  const bounded = (value, limit) => typeof value === 'string' && value.length <= limit;
  const field = {
    text: limit => value => absent(value) ? '' : typeof value === 'string' ? cleanText(value, limit) : INVALID,
    required: limit => value => (typeof value === 'string' && cleanText(value, limit)) || INVALID,
    number: (low, high) => value => absent(value) ? 0 : Number.isFinite(value) ? clamp(value, low, high) : INVALID,
    time: value => absent(value) ? 0 : Number.isFinite(value) ? Math.round(clamp(value, 0, MAX_TIME)) : INVALID,
    flag: value => absent(value) ? false : typeof value === 'boolean' ? value : INVALID,
    nested: clean => value => absent(value) ? null : clean(value) ?? INVALID,
    oneOf: (list, fallback) => value => absent(value) ? fallback : list.includes(value) ? value : INVALID,
    json: (limit, check = () => true) => value => { const copy = jsonCopy(value, limit); return copy !== undefined && check(copy) ? copy : INVALID; },
  };
  const requiredRef = value => isRef(value) ? value : INVALID;
  const optionalRef = value => absent(value) || value === '' ? '' : requiredRef(value);
  const rawText = limit => value => absent(value) ? null : bounded(value, limit) ? value : INVALID;

  function shape(input, fields) {
    if (!plain(input)) return null;
    const output = {};
    for (const [name, clean] of Object.entries(fields)) {
      const value = clean(input[name]);
      if (value === INVALID) return null;
      output[name] = value;
    }
    return output;
  }

  // A plain JSON copy within a size limit (in characters), or undefined.
  function jsonCopy(value, limit) {
    let encoded;
    try { encoded = JSON.stringify(value); } catch { return undefined; }
    return typeof encoded === 'string' && encoded.length <= limit ? JSON.parse(encoded) : undefined;
  }

  // Word timing as Core.safeWords accepts it.
  function cleanWords(value) {
    if (!Array.isArray(value) || !value.length || value.length > MAX_WORDS) return null;
    const words = [];
    for (const item of value) {
      if (!Array.isArray(item) || item.length !== 3) return null;
      const [start, end, word] = item;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < -1 || end < start || end > 600
        || typeof word !== 'string' || !word || word.length > 200) return null;
      words.push([start, end, word]);
    }
    return words;
  }
  // Lines as the panel shows them; `timed` lines all need a start time.
  function cleanLines(value, timed) {
    if (!Array.isArray(value) || !value.length || value.length > MAX_LINES) return null;
    const lines = [];
    for (const line of value) {
      if (!plain(line) || !bounded(line.text, MAX_TEXT)) return null;
      const untimed = line.time === null && !timed;
      if (!untimed && !(Number.isFinite(line.time) && line.time >= 0 && line.time <= 86400)) return null;
      const entry = { time: untimed ? null : line.time, text: line.text };
      if (line.words !== undefined) {
        entry.words = cleanWords(line.words);
        if (!entry.words) return null;
      }
      lines.push(entry);
    }
    return lines;
  }

  const cleanPick = value => shape(value, { ref: requiredRef, source: field.oneOf(PICK_SOURCES, 'user'), at: field.time });
  const cleanSeed = value => plain(value) && Number.isFinite(value.h) && Number.isFinite(value.c) && value.c >= 0
    ? { h: ((value.h % 360) + 360) % 360, c: Math.min(value.c, 200) } : null;
  const cleanLook = value => shape(value, { seed: field.nested(cleanSeed), source: field.text(40), pinned: field.flag, at: field.time });
  const cleanExtract = value => shape(value, { title: field.required(300), artist: field.text(200), source: field.required(1200), at: field.time });
  const cleanGeniusPick = value => shape(value, {
    songId: songId => Number.isSafeInteger(songId) && songId > 0 ? songId : INVALID, at: field.time });

  const SONG_FIELDS = {
    identity: field.text(400), title: field.text(300), artist: field.text(200), album: field.text(300),
    duration: field.number(0, 86400), ref: optionalRef, pick: field.nested(cleanPick),
    offset: value => absent(value) ? null : Number.isFinite(value) ? clamp(value, -MAX_OFFSET, MAX_OFFSET) : INVALID,
    look: field.nested(cleanLook), extract: field.nested(cleanExtract), geniusPick: field.nested(cleanGeniusPick),
    playedAt: field.time,
  };
  // A video id plays on YouTube and YouTube Music; the other keys name their site.
  const sitesForKey = key => key.startsWith('spm:') ? ['spotify'] : key.startsWith('sc:') ? ['soundcloud'] : ['youtube', 'ytmusic'];
  function normalizeSong(input) {
    if (!plain(input) || !isSongKey(input.key)) return null;
    const sites = sitesForKey(input.key);
    const site = absent(input.site) ? sites[0] : input.site;
    if (!sites.includes(site)) return null;
    const fields = shape(input, SONG_FIELDS);
    if (!fields) return null;
    const song = { key: input.key, site, ...fields };
    if (!absent(input.spotifyId)) {
      if (typeof input.spotifyId !== 'string' || !SPOTIFY_ID.test(input.spotifyId)) return null;
      song.spotifyId = input.spotifyId;
    }
    return song;
  }
  const blankSong = key => normalizeSong({ key });

  const LYRICS_FIELDS = {
    provider: field.required(40), title: field.text(300), artist: field.text(200), duration: field.number(0, 86400),
    instrumental: field.flag, syncedLyrics: rawText(MAX_LYRICS_TEXT), plainLyrics: rawText(MAX_LYRICS_TEXT),
    lines: field.nested(value => cleanLines(value, false)), fetchedAt: field.time, checkedAt: field.time,
  };
  function normalizeLyrics(input) {
    const fields = plain(input) && isRef(input.ref) ? shape(input, LYRICS_FIELDS) : null;
    return fields && { ref: input.ref, ...fields };
  }

  const TIMING_FIELDS = { lines: field.nested(value => cleanLines(value, true)), source: field.text(40), at: field.time,
    ttl: field.number(0, 3650 * DAY) };
  function normalizeTiming(input) {
    const fields = plain(input) && isRef(input.key) ? shape(input, TIMING_FIELDS) : null;
    // Found timing names its source and "none found" names none: counts() relies on it.
    if (!fields || (fields.lines !== null) !== (fields.source !== '')) return null;
    return { key: input.key, ...fields };
  }

  // FNV-1a 64 over the UTF-8 bytes, as 16 hex digits.
  const FNV_OFFSET = 0xcbf29ce484222325n;
  const FNV_PRIME = 0x100000001b3n;
  const encoder = new TextEncoder();
  function fnv64(value) {
    let hash = FNV_OFFSET;
    for (const byte of encoder.encode(value)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV_PRIME);
    return hash.toString(16).padStart(16, '0');
  }
  // The id of a voice, or '' when the fields cannot name one.
  function voiceId(input) {
    if (!plain(input)) return '';
    const { kind, lang, scope = '', text } = input;
    if (!VOICE_KINDS.includes(kind) || typeof lang !== 'string' || !LANG.test(lang)
      || typeof scope !== 'string' || !SCOPE.test(scope) || typeof text !== 'string' || !text || text.length > MAX_TEXT) return '';
    return [kind, lang, scope, fnv64(text)].join('|');
  }
  const VOICE_FIELDS = { value: value => bounded(value, 4000) ? value : INVALID, provider: field.required(40),
    model: field.text(120), at: field.time };
  function normalizeVoice(input) {
    const id = voiceId(input);
    const fields = id ? shape(input, VOICE_FIELDS) : null;
    return fields && { id, kind: input.kind, lang: input.lang, scope: input.scope ?? '', text: input.text, ...fields };
  }

  const cacheKey = value => typeof value === 'string' && value.length > 0 && value.length <= 1000;
  function normalizeGenius(input) {
    const fields = plain(input) && cacheKey(input.key) ? shape(input, { at: field.time, value: field.json(4 * 1024 * 1024) }) : null;
    return fields && { key: input.key, ...fields };
  }
  function normalizeSearch(input) {
    const fields = plain(input) && cacheKey(input.q) ? shape(input, { at: field.time, results: field.json(512 * 1024, Array.isArray) }) : null;
    return fields && { q: input.q, ...fields };
  }

  function fromBase64(value) {
    if (typeof value !== 'string' || value.length > Math.ceil(FONT_MAX_BYTES / 3) * 4 || !BASE64.test(value)) return null;
    let binary;
    try { binary = atob(value); } catch { return null; }
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes;
  }
  async function toBase64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
    return btoa(binary);
  }
  // Bytes come as a Blob, an ArrayBuffer or a typed array, or as base64 from an export.
  function normalizeFont(input) {
    if (!plain(input) || typeof input.id !== 'string' || !FONT_ID.test(input.id)) return null;
    const fields = shape(input, { name: field.text(64), family: field.text(64), fileName: field.text(200), type: field.text(40),
      coverage: value => shape(absent(value) ? {} : value, { latin: field.flag, ja: field.flag, ko: field.flag, zh: field.flag }) ?? INVALID,
      addedAt: field.time });
    let bytes = absent(input.base64) ? input.bytes : fromBase64(input.base64);
    if (bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) bytes = new Blob([bytes], { type: fields?.type || '' });
    if (!fields || !(bytes instanceof Blob) || !bytes.size || bytes.size > FONT_MAX_BYTES) return null;
    return { id: input.id, name: fields.name || fields.fileName.slice(0, 64), family: fields.family, fileName: fields.fileName,
      type: fields.type, bytes, size: bytes.size, coverage: fields.coverage, addedAt: fields.addedAt };
  }
  const fontInfo = ({ bytes, ...info }) => info;

  // How merge() combines a stored record with an incoming one: what is
  // stored wins, and an incoming record only fills what it lacks.
  function combineSong(local, incoming) {
    const song = { ...local };
    for (const name of ['identity', 'title', 'artist', 'album', 'ref', 'duration', 'spotifyId']) {
      if (!song[name] && incoming[name]) song[name] = incoming[name];
    }
    for (const name of ['pick', 'offset', 'look', 'extract', 'geniusPick']) {
      if (song[name] === null && incoming[name] !== null) song[name] = incoming[name];
    }
    song.playedAt = Math.max(local.playedAt, incoming.playedAt);
    return song;
  }
  const keepLocal = local => local;
  const combineTiming = (local, incoming) => local.lines === null && incoming.lines !== null ? incoming : local;
  const combineGenius = (local, incoming) => incoming.at > local.at ? incoming : local;
  const MERGES = [
    ['songs', normalizeSong, combineSong],
    ['lyrics', normalizeLyrics, keepLocal],
    ['timing', normalizeTiming, combineTiming],
    ['voices', normalizeVoice, keepLocal],
    ['genius', normalizeGenius, combineGenius],
  ];

  function same(left, right) {
    if (left === right) return true;
    if (!left || !right || typeof left !== 'object' || typeof right !== 'object' || Array.isArray(left) !== Array.isArray(right)) return false;
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length
      && keys.every(key => Object.prototype.hasOwnProperty.call(right, key) && same(left[key], right[key]));
  }

  // Migration from the 0.6 chrome.storage caches. Pure: no clock, no storage.
  const lrclibId = value => Number.isSafeInteger(value) && value > 0 && value <= 1e12;
  const legacyList = (value, name = 'entries') => plain(value) && value.version === 1 && Array.isArray(value[name]) ? value[name] : [];
  const legacyPairs = (value, name) => legacyList(value, name).filter(item => Array.isArray(item) && item.length === 2);
  function legacyTextPairs(value) {
    if (typeof value !== 'string') return [];
    try { return legacyPairs(JSON.parse(value)); } catch { return []; }
  }
  // A legacy cache key: a JSON array of `length` strings.
  function legacyKey(value, length) {
    let parts;
    try { parts = JSON.parse(value); } catch { return null; }
    return Array.isArray(parts) && parts.length === length && parts.every(part => typeof part === 'string') ? parts : null;
  }
  function legacyPickRef(entry) {
    if (entry.source === undefined) return lrclibId(entry.id) ? 'lrclib:' + entry.id : '';
    return ['unison', 'apple'].includes(entry.source) && Number.isSafeInteger(entry.id) && entry.id > 0 && entry.id <= 1e15
      ? entry.source + ':' + entry.id : '';
  }
  // The recording a DeepSeek translation was made for: "idc:<LRCLIB id>" or "idc:apple:123".
  function legacyRecordingRef(key) {
    if (/^\d{1,13}$/.test(key)) return lrclibId(Number(key)) ? 'lrclib:' + key : '';
    return /^(?:unison|apple):\d{1,15}$/.test(key) ? key : '';
  }

  function legacyRecords(dump, sharedOffsets, options, pickSource) {
    const source = plain(dump) ? dump : {};
    const songs = new Map();
    const pageNames = new Map();
    const lyrics = new Map();
    const timing = new Map();
    const voices = new Map();
    const genius = new Map();
    const song = key => {
      if (!songs.has(key)) songs.set(key, blankSong(key));
      return songs.get(key);
    };
    const add = (map, keyPath, record) => { if (record) map.set(record[keyPath], record); };
    // The same text in two caches: the newer answer is kept.
    const addVoice = input => {
      const voice = normalizeVoice(input);
      if (voice && !(voices.get(voice.id)?.at >= voice.at)) voices.set(voice.id, voice);
    };

    for (const [id, entry] of legacyPairs(source[LEGACY.lookup], 'records')) {
      const record = entry?.record;
      if (!plain(record) || !lrclibId(record.id) || Number(id) !== record.id) continue;
      add(lyrics, 'ref', normalizeLyrics({ ref: 'lrclib:' + record.id, provider: 'LRCLIB', title: record.trackName,
        artist: record.artistName, duration: record.duration, instrumental: record.instrumental,
        syncedLyrics: record.syncedLyrics, plainLyrics: record.plainLyrics, fetchedAt: entry.at, checkedAt: entry.at }));
    }
    for (const [id, entry] of legacyPairs(source[LEGACY.words])) {
      if (!lrclibId(id) || !plain(entry)) continue;
      const found = !absent(entry.lines);
      add(timing, 'key', normalizeTiming({ key: 'lrclib:' + id, lines: found ? entry.lines : null,
        source: found ? entry.source : '', at: entry.at, ttl: entry.ttl }));
    }
    for (const [videoId, entry] of legacyPairs(source[LEGACY.selections])) {
      const ref = isVideoId(videoId) && plain(entry) ? legacyPickRef(entry) : '';
      const pick = ref ? cleanPick({ ref, source: pickSource, at: entry.at }) : null;
      if (!pick) continue;
      Object.assign(song(videoId), { pick, ref });
    }
    // The user's own offsets win over the ones a build ships with.
    const offsets = { ...(plain(sharedOffsets) ? sharedOffsets : {}), ...(plain(source[LEGACY.settings]?.offsets) ? source[LEGACY.settings].offsets : {}) };
    for (const [videoId, offset] of Object.entries(offsets)) {
      if (isVideoId(videoId) && Number.isFinite(offset)) song(videoId).offset = clamp(offset, -MAX_OFFSET, MAX_OFFSET);
    }

    for (const [key, entry] of legacyPairs(source[LEGACY.deepseek])) {
      const parts = legacyKey(key, 2);
      if (!parts || !plain(entry)) continue;
      const [operation, text] = parts;
      const scope = operation.startsWith('idc:') ? legacyRecordingRef(operation.slice(4)) : '';
      const voice = operation === 'romaji' ? { kind: 'romanization', lang: ROMANIZATION_LANG, scope: '' }
        : operation === 'id' ? { kind: 'translation', lang: 'id', scope: '' }
          : scope ? { kind: 'translation', lang: 'id', scope } : null;
      if (voice) addVoice({ ...voice, text, value: entry.value, provider: 'deepseek', model: '', at: entry.at });
    }
    const translations = [[legacyPairs(source[LEGACY.google]), 'google', 'at'], [legacyTextPairs(source[LEGACY.deepl]), 'deepl', 'storedAt']];
    for (const [pairs, provider, stamp] of translations) {
      for (const [key, entry] of pairs) {
        const parts = legacyKey(key, 2);
        if (parts?.[0] === 'ID' && plain(entry)) {
          addVoice({ kind: 'translation', lang: 'id', scope: '', text: parts[1], value: entry.value, provider, model: '', at: entry[stamp] });
        }
      }
    }
    for (const [key, entry] of legacyTextPairs(source[LEGACY.latin])) {
      const parts = legacyKey(key, 3);
      if (parts && plain(entry)) {
        addVoice({ kind: 'romanization', lang: ROMANIZATION_LANG, scope: '', text: parts[2], value: entry.value,
          provider: 'google', model: '', at: entry.storedAt });
      }
    }

    for (const entry of legacyList(source[LEGACY.extracts])) {
      if (!plain(entry) || !isVideoId(entry.videoId)) continue;
      const extract = cleanExtract({ title: entry.title, artist: entry.artist, source: entry.source, at: entry.at });
      if (extract) song(entry.videoId).extract = extract;
    }
    // Tabs remember the record each played video matched; the newest wins.
    for (const [, entry] of legacyPairs(source[LEGACY.tabSongs])) {
      if (!plain(entry) || !isVideoId(entry.videoId) || !lrclibId(entry.recordId)) continue;
      const fields = shape(entry, { title: field.text(300), artist: field.text(200), duration: field.number(0, 86400), at: field.time });
      const target = song(entry.videoId);
      if (!fields || fields.at < target.playedAt) continue;
      target.playedAt = fields.at;
      if (!target.pick) target.ref = 'lrclib:' + entry.recordId;
      if (fields.duration) target.duration = fields.duration;
      if (fields.title) pageNames.set(entry.videoId, fields);
    }

    const saved = source[LEGACY.genius];
    for (const [id, entry] of legacyPairs(saved, 'songs')) {
      if (!Number.isSafeInteger(id) || id <= 0 || !plain(entry) || entry.data?.id !== id || !Array.isArray(entry.data.referents)) continue;
      add(genius, 'key', normalizeGenius({ key: 'song:' + id, at: entry.at, value: { data: entry.data, translated: entry.id ?? null } }));
    }
    for (const [key, entry] of legacyPairs(saved, 'matches')) {
      if (!bounded(key, 700) || !plain(entry) || !Number.isSafeInteger(entry.songId) || entry.songId < 0) continue;
      const value = entry.songId ? { songId: entry.songId } : { songId: 0, candidates: Array.isArray(entry.candidates) ? entry.candidates : [] };
      add(genius, 'key', normalizeGenius({ key: 'match:' + key, at: entry.at, value }));
    }
    for (const [videoId, entry] of legacyPairs(saved, 'picks')) {
      const pick = isVideoId(videoId) ? cleanGeniusPick(entry) : null;
      if (pick) song(videoId).geniusPick = pick;
    }

    const identity = typeof options?.identity === 'function' ? options.identity : null;
    for (const target of songs.values()) {
      const names = lyrics.get(target.ref) || target.extract || pageNames.get(target.key);
      if (!names) continue;
      target.title = cleanText(names.title, 300);
      target.artist = cleanText(names.artist, 200);
      if (identity && target.title) target.identity = cleanText(String(identity(target.artist, target.title) ?? ''), 400);
    }
    return { songs: [...songs.values()].map(normalizeSong).filter(Boolean), lyrics: [...lyrics.values()],
      timing: [...timing.values()], voices: [...voices.values()], genius: [...genius.values()] };
  }

  // dump: chrome.storage.local.get(null); sharedOffsets: Core.SHARED_OFFSETS.
  // options.identity(artist, title) gives the identity (InoriSites.identity).
  function migrateLegacy(dump, sharedOffsets, options = {}) {
    return legacyRecords(dump, sharedOffsets, options, 'user');
  }
  // The shared-data.json that build-youtube-share.mjs writes: { version: 1, id, data }.
  function fromSharedDataV1(json, options = {}) {
    if (!plain(json) || json.version !== 1 || !plain(json.data)) throw invalid('Not shared data of version 1');
    return legacyRecords(json.data, null, options, 'shared');
  }

  function appInfo() {
    let version = '';
    try { version = globalThis.chrome?.runtime?.getManifest?.()?.version || ''; } catch { /* not an extension page */ }
    return { name: 'Inori Lyrics', version };
  }

  function upgrade(db) {
    for (const [name, { keyPath, indexes }] of Object.entries(SCHEMA)) {
      if (db.objectStoreNames.contains(name)) continue;
      const store = db.createObjectStore(name, { keyPath });
      for (const index of indexes) store.createIndex(index, index);
    }
  }

  function connect(factory, name, onLost) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = error => { if (!settled) { settled = true; reject(error); } };
      let request;
      try { request = factory.open(name, DB_VERSION); } catch (error) { fail(LibraryError.from(error)); return; }
      request.onupgradeneeded = () => upgrade(request.result);
      // Another tab holds an older version open; the upgrade waits for it.
      request.onblocked = () => fail(new LibraryError('blocked', 'The library is still open with an older version in another tab'));
      request.onerror = () => fail(LibraryError.from(request.error));
      request.onsuccess = () => {
        const db = request.result;
        if (settled) { db.close(); return; }
        settled = true;
        // A newer version elsewhere, or the browser closing the database
        // (site data cleared): this connection ends and the next call reopens.
        db.onversionchange = () => { db.close(); onLost(); };
        db.onclose = onLost;
        resolve(db);
      };
    });
  }

  function createLibrary(factory, name) {
    let pending = null;
    function connection() {
      if (pending) return pending;
      const attempt = connect(factory, name, () => { if (pending === attempt) pending = null; });
      pending = attempt;
      attempt.catch(() => { if (pending === attempt) pending = null; });
      return attempt;
    }

    // Runs body(step) in one transaction and resolves with the last value
    // given to step.done once it commits. A throw in a request callback
    // aborts the transaction and rejects with that error.
    async function transact(names, mode, body) {
      const db = await connection();
      return new Promise((resolve, reject) => {
        let tx;
        try { tx = db.transaction(names, mode); } catch (error) { reject(LibraryError.from(error)); return; }
        let result;
        let failure = null;
        const fail = error => {
          failure = failure || error;
          try { tx.abort(); } catch { /* already finishing */ }
        };
        const step = {
          store: storeName => tx.objectStore(storeName),
          on: (request, callback) => {
            request.onsuccess = () => { try { callback(request.result); } catch (error) { fail(error); } };
          },
          done: value => { result = value; },
        };
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(LibraryError.from(failure || tx.error || new LibraryError('unavailable', 'The library transaction was aborted')));
        try { body(step); } catch (error) { fail(error); }
      });
    }
    const getRecord = (storeName, key) => transact([storeName], 'readonly', step => {
      step.on(step.store(storeName).get(key), value => step.done(value ?? null));
    });
    const putRecord = (storeName, record) => transact([storeName], 'readwrite', step => {
      step.store(storeName).put(record);
      step.done(record);
    });
    // A put for one store; the `stamps` fields default to now.
    function writer(storeName, normalize, label, stamps = []) {
      return async input => {
        const now = Date.now();
        const stamped = plain(input) ? { ...input } : input;
        if (plain(stamped)) for (const stamp of stamps) if (absent(stamped[stamp])) stamped[stamp] = now;
        const record = normalize(stamped);
        if (!record) throw invalid(`Not a valid ${label} record`);
        return putRecord(storeName, record);
      };
    }

    async function patchSong(key, patch) {
      if (!isSongKey(key) || !plain(patch)) throw invalid('A song patch needs a song key and an object');
      return transact(['songs'], 'readwrite', step => {
        const store = step.store('songs');
        step.on(store.get(key), existing => {
          const base = existing || blankSong(key);
          const next = { ...base };
          for (const [name, value] of Object.entries(patch)) {
            if (name !== 'key') next[name] = plain(value) && plain(base[name]) ? { ...base[name], ...value } : value;
          }
          const song = normalizeSong(next);
          if (!song) throw invalid('Not a valid song patch');
          store.put(song);
          step.done(song);
        });
      });
    }

    async function findByIdentity(identity) {
      if (typeof identity !== 'string' || !identity) return [];
      return transact(['songs'], 'readonly', step => {
        step.on(step.store('songs').index('identity').getAll(identity), step.done);
      });
    }

    async function getVoice(query) {
      const id = voiceId(query);
      if (!id) throw invalid('A voice needs a kind, language, scope and text');
      const voice = await getRecord('voices', id);
      // The hash names the text; the stored text proves it.
      return voice && voice.text === query.text ? voice : null;
    }

    async function prune(storeName, cap) {
      if (!CACHES.includes(storeName)) throw invalid('Only searches and genius are caches; song data never expires');
      if (!Number.isSafeInteger(cap) || cap < 0) throw invalid('The cap must be a whole number');
      return transact([storeName], 'readwrite', step => {
        const store = step.store(storeName);
        step.done(0);
        step.on(store.count(), total => {
          let removed = 0;
          if (total <= cap) return;
          step.on(store.index('at').openCursor(), cursor => {
            if (!cursor || removed >= total - cap) return;
            cursor.delete();
            step.done(++removed);
            cursor.continue();
          });
        });
      });
    }

    async function counts() {
      return transact(STORES.filter(storeName => storeName !== 'meta'), 'readonly', step => {
        const result = {};
        step.done(result);
        const count = (label, request) => step.on(request, value => { result[label] = value; });
        for (const storeName of ['songs', 'lyrics', 'voices', 'fonts', 'searches', 'genius']) count(storeName, step.store(storeName).count());
        count('timing', step.store('timing').index('source').count(IDBKeyRange.lowerBound('', true)));
        for (const kind of VOICE_KINDS) {
          count(kind === 'translation' ? 'translations' : 'romanizations',
            step.store('voices').count(IDBKeyRange.bound(kind + '|', kind + '|\uffff')));
        }
      });
    }

    async function estimate() {
      const storage = globalThis.navigator?.storage;
      if (typeof storage?.estimate !== 'function') return null;
      try {
        const { usage = 0, quota = 0 } = await storage.estimate();
        return { usage, quota };
      } catch (error) { throw LibraryError.from(error); }
    }

    const readAll = names => transact(names, 'readonly', step => {
      const result = {};
      step.done(result);
      for (const storeName of names) step.on(step.store(storeName).getAll(), records => { result[storeName] = records; });
    });
    const envelope = kind => ({ format: 'inori-library', version: 1, kind, exportedAt: new Date().toISOString(), app: appInfo() });

    async function exportAll({ fonts = false, settings } = {}) {
      const data = await readAll(['songs', 'lyrics', 'timing', 'voices', ...(fonts ? ['fonts'] : [])]);
      const result = { ...envelope('full'), songs: data.songs, lyrics: data.lyrics, timing: data.timing, voices: data.voices };
      if (fonts) result.fonts = await Promise.all(data.fonts.map(async font => ({ ...fontInfo(font), base64: await toBase64(font.bytes) })));
      if (settings !== undefined) {
        const copy = jsonCopy(settings, 1024 * 1024);
        if (!plain(copy)) throw invalid('Settings must be a plain object');
        result.settings = copy;
      }
      return result;
    }

    // Play times stay private; everything a friend needs to see the songs travels.
    async function exportShare() {
      const data = await readAll(['songs', 'lyrics', 'timing', 'voices']);
      return { ...envelope('share'), songs: data.songs.map(song => ({ ...song, playedAt: 0 })),
        lyrics: data.lyrics, timing: data.timing, voices: data.voices };
    }

    const listOf = (value, label) => {
      if (absent(value)) return [];
      if (!Array.isArray(value)) throw invalid(`${label} must be a list`);
      return value;
    };

    async function merge(set) {
      if (!plain(set)) throw invalid('Nothing to merge');
      const written = { songs: 0, lyrics: 0, timing: 0, voices: 0, genius: 0, fonts: 0, skipped: 0 };
      for (const [storeName, normalize, combine] of MERGES) {
        const keyPath = SCHEMA[storeName].keyPath;
        const records = new Map();
        for (const item of listOf(set[storeName], storeName)) {
          const record = normalize(item);
          if (!record) { written.skipped++; continue; }
          const key = record[keyPath];
          records.set(key, records.has(key) ? combine(records.get(key), record) : record);
        }
        const list = [...records.values()];
        for (let start = 0; start < list.length; start += BATCH) {
          written[storeName] += await transact([storeName], 'readwrite', step => {
            const store = step.store(storeName);
            let count = 0;
            step.done(0);
            for (const record of list.slice(start, start + BATCH)) {
              step.on(store.get(record[keyPath]), existing => {
                const next = existing ? combine(existing, record) : record;
                if (existing && same(existing, next)) return;
                store.put(next);
                step.done(++count);
              });
            }
          });
        }
      }
      const fonts = [];
      for (const item of listOf(set.fonts, 'fonts')) {
        const font = normalizeFont(item);
        if (font) fonts.push(font); else written.skipped++;
      }
      if (fonts.length) {
        const outcome = await transact(['fonts'], 'readwrite', step => {
          const store = step.store('fonts');
          step.on(store.getAllKeys(), keys => {
            const have = new Set(keys);
            const tally = { added: 0, over: 0 };
            for (const font of fonts) {
              if (have.has(font.id)) continue;
              if (have.size >= FONT_MAX_COUNT) { tally.over++; continue; }
              have.add(font.id);
              store.put(font);
              tally.added++;
            }
            step.done(tally);
          });
        });
        written.fonts += outcome.added;
        written.skipped += outcome.over;
      }
      return written;
    }

    // options.identity(artist, title) names the songs of shared data version 1, as in migrateLegacy.
    async function importData(json, { mode = 'merge', identity } = {}) {
      if (mode !== 'merge') throw invalid('Imports are merged into the library');
      let data = json;
      if (typeof json === 'string') {
        try { data = JSON.parse(json); } catch { throw invalid('The file is not JSON'); }
      }
      if (!plain(data)) throw invalid('The file is not an Inori Lyrics export');
      if (data.format === 'inori-library') {
        if (Number.isFinite(data.version) && data.version > 1) throw new LibraryError('version', 'This export comes from a newer Inori Lyrics');
        if (data.version !== 1) throw invalid('Unknown export version');
        if (data.kind !== 'full' && data.kind !== 'share') throw invalid('Unknown export kind');
        if (data.kind === 'full') {
          return merge({ songs: data.songs, lyrics: data.lyrics, timing: data.timing, voices: data.voices, fonts: data.fonts });
        }
        const songs = listOf(data.songs, 'songs').map(song => plain(song) && plain(song.pick) ? { ...song, pick: { ...song.pick, source: 'shared' } } : song);
        return merge({ songs, lyrics: data.lyrics, timing: data.timing, voices: data.voices });
      }
      return merge(fromSharedDataV1(data, { identity }));
    }

    async function forget({ refs = [], texts = [] } = {}) {
      const scopes = (Array.isArray(refs) ? refs : []).filter(isRef);
      const lines = new Set((Array.isArray(texts) ? texts : []).filter(text => typeof text === 'string'));
      await transact(['lyrics', 'timing', 'voices', 'searches'], 'readwrite', step => {
        for (const ref of scopes) {
          step.store('lyrics').delete(ref);
          step.store('timing').delete(ref);
        }
        // Voices of the text alone go only for the lines named; every voice made in the context
        // of one of the refs goes.
        const byScope = step.store('voices').index('scope');
        for (const scope of lines.size ? ['', ...scopes] : scopes) {
          step.on(byScope.openCursor(IDBKeyRange.only(scope)), cursor => {
            if (!cursor) return;
            if (scope || lines.has(cursor.value.text)) cursor.delete();
            cursor.continue();
          });
        }
        step.store('searches').clear();
      });
    }

    async function listKeys(storeName) {
      if (!STORES.includes(storeName)) throw invalid('Unknown library store');
      return transact([storeName], 'readonly', step => { step.on(step.store(storeName).getAllKeys(), step.done); });
    }

    async function clear(target) {
      const names = target === 'all' ? STORES : STORES.includes(target) ? [target] : null;
      if (!names) throw invalid('Unknown library store');
      await transact(names, 'readwrite', step => { for (const storeName of names) step.store(storeName).clear(); });
    }

    async function putFont(input) {
      const font = normalizeFont(plain(input) && absent(input.addedAt) ? { ...input, addedAt: Date.now() } : input);
      if (!font) throw invalid(`A font needs an id, and bytes of at most ${FONT_MAX_BYTES / 1024 / 1024} MB`);
      return transact(['fonts'], 'readwrite', step => {
        const store = step.store('fonts');
        const save = () => { store.put(font); step.done(fontInfo(font)); };
        step.on(store.get(font.id), existing => {
          if (existing) { save(); return; }
          step.on(store.count(), total => {
            if (total >= FONT_MAX_COUNT) throw invalid(`At most ${FONT_MAX_COUNT} fonts can be imported`);
            save();
          });
        });
      });
    }

    async function setMeta(key, value) {
      const copy = jsonCopy(value, 1024 * 1024);
      if (!bounded(key, 200) || !key || copy === undefined) throw invalid('Meta needs a key and a JSON value');
      await putRecord('meta', { key, value: copy });
    }

    async function close() {
      const current = pending;
      pending = null;
      const db = current && await current.catch(() => null);
      db?.close();
    }

    return {
      connection,
      api: Object.freeze({
        getSong: key => getRecord('songs', key),
        putSong: writer('songs', normalizeSong, 'song'),
        patchSong,
        findByIdentity,
        getLyrics: ref => getRecord('lyrics', ref),
        putLyrics: writer('lyrics', normalizeLyrics, 'lyrics', ['fetchedAt', 'checkedAt']),
        getTiming: key => getRecord('timing', key),
        putTiming: writer('timing', normalizeTiming, 'timing', ['at']),
        getVoice,
        putVoice: writer('voices', normalizeVoice, 'voice', ['at']),
        getGenius: key => getRecord('genius', key),
        putGenius: writer('genius', normalizeGenius, 'Genius', ['at']),
        getSearch: q => getRecord('searches', q),
        putSearch: writer('searches', normalizeSearch, 'search', ['at']),
        prune,
        counts,
        estimate,
        exportAll,
        exportShare,
        importData,
        merge,
        clear,
        forget,
        listSongs: () => readAll(['songs']).then(data => data.songs),
        listKeys,
        putFont,
        getFont: id => getRecord('fonts', id),
        listFonts: () => readAll(['fonts']).then(data => data.fonts.map(fontInfo)),
        deleteFont: id => transact(['fonts'], 'readwrite', step => { step.store('fonts').delete(id); }),
        get: key => getRecord('meta', key).then(record => record ? record.value : null),
        set: setMeta,
        close,
      }),
    };
  }

  // One library per IndexedDB factory and database name; it reconnects by
  // itself after the browser closes the database.
  const libraries = new WeakMap();
  async function open(options = {}) {
    const name = options.name ?? DB_NAME;
    const factory = 'indexedDB' in options ? options.indexedDB : globalThis.indexedDB;
    if (typeof name !== 'string' || !name) throw invalid('The library needs a database name');
    if (!factory || typeof factory.open !== 'function') throw new LibraryError('unavailable', 'IndexedDB is not available here');
    if (!libraries.has(factory)) libraries.set(factory, new Map());
    const named = libraries.get(factory);
    if (!named.has(name)) named.set(name, createLibrary(factory, name));
    const library = named.get(name);
    await library.connection();
    return library.api;
  }

  return Object.freeze({ DB_NAME, DB_VERSION, STORES, ROMANIZATION_LANG, FONT_MAX_BYTES, FONT_MAX_COUNT, LibraryError,
    open, voiceId, migrateLegacy, fromSharedDataV1 });
});
