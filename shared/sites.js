/* InoriSites: the sites Inori Lyrics runs on, the song keys they produce
   and the small rules their adapters share: times as the
   pages print them, SoundCloud's 30-second previews, when a player has
   caught up with the song it names, and a clock read from a display that
   changes once a second. Pure: no DOM or chrome calls.

   Song keys: YouTube and YouTube Music keep the bare 11-character video id;
   Spotify uses 'spm:' plus a hash of the catalogue metadata; SoundCloud uses
   'sc:<user>:<slug>' from the track permalink. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriSites = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const site = (id, label, host, options) => Object.freeze({ id, label, hosts: Object.freeze([host]),
    matches: Object.freeze([`https://${host}/*`]), ...options });
  // metadataKind: 'upload' titles need the uploader clean-up, 'catalogue'
  // titles only lose version tags (Core.normalizeMetadata). followsPlayer:
  // the player, not the address, names the song.
  const SITES = Object.freeze([
    site('youtube', 'YouTube', 'www.youtube.com',
      { defaultOn: true, beta: false, metadataKind: 'upload', followsPlayer: false }),
    site('ytmusic', 'YouTube Music', 'music.youtube.com',
      { defaultOn: true, beta: false, metadataKind: 'upload', followsPlayer: true }),
    site('spotify', 'Spotify', 'open.spotify.com',
      { defaultOn: false, beta: true, metadataKind: 'catalogue', followsPlayer: true }),
    site('soundcloud', 'SoundCloud', 'soundcloud.com',
      { defaultOn: true, beta: false, metadataKind: 'upload', followsPlayer: true }),
  ]);

  const SONG_KEY = /^(?:[A-Za-z0-9_-]{11}|spm:[0-9a-f]{16}|sc:[a-z0-9_-]{1,64}:[a-z0-9_-]{1,128})$/;
  const SOUNDCLOUD_HOSTS = Object.freeze(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
  // First path segments that are SoundCloud pages, not user names, and
  // second segments that are a user's lists, not tracks.
  const NOT_A_USER = new Set(['discover', 'you', 'search', 'stations', 'tags', 'charts', 'upload', 'settings',
    'messages', 'notifications', 'feed', 'stream', 'people', 'pages', 'popular', 'terms-of-use']);
  const NOT_A_TRACK = new Set(['sets', 'likes', 'reposts', 'tracks', 'albums', 'popular-tracks', 'followers',
    'following', 'spotlight']);
  const SECRET_SEGMENT = /^s-[A-Za-z0-9]+$/;

  function siteForUrl(value) {
    let url;
    try { url = new URL(value); } catch { return null; }
    if (url.protocol !== 'https:') return null;
    return SITES.find(entry => entry.hosts.includes(url.hostname)) || null;
  }

  // A switched-off site loads nothing; settings from before the switch
  // existed follow the site's default.
  function isEnabled(settings, id) {
    const entry = SITES.find(candidate => candidate.id === id);
    if (!entry) return false;
    const value = settings?.sites?.[id];
    return typeof value === 'boolean' ? value : entry.defaultOn;
  }

  function matchesFor(ids) {
    const wanted = new Set(ids || []);
    return SITES.filter(entry => wanted.has(entry.id)).flatMap(entry => entry.matches);
  }

  const isSongKey = value => typeof value === 'string' && SONG_KEY.test(value);

  // FNV-1a, 64 bits, over the UTF-8 bytes of `text`, as 16 hex digits.
  function fnv1a64(text) {
    let hash = 0xcbf29ce484222325n;
    for (const byte of new TextEncoder().encode(text)) hash = ((hash ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
    return hash.toString(16).padStart(16, '0');
  }

  const field = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

  // The same song gives the same key wherever its metadata was read; the
  // duration is left out on purpose. A track without a title has no key.
  function spotifyKey(artist, title, album) {
    const name = field(title);
    return name ? 'spm:' + fnv1a64([field(artist), name, field(album)].join('\n')) : '';
  }

  // 'sc:<user>:<slug>' for a track permalink (a URL or a path). The secret
  // segment of a private link is dropped, so it never travels in shared data.
  // Anything that is not a track page gives ''.
  function soundcloudKey(urlOrPath) {
    if (typeof urlOrPath !== 'string') return '';
    let path = urlOrPath.trim();
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) {
      let url;
      try { url = new URL(path); } catch { return ''; }
      if (url.protocol !== 'https:' || !SOUNDCLOUD_HOSTS.includes(url.hostname)) return '';
      path = url.pathname;
    }
    const parts = path.split(/[?#]/)[0].split('/').filter(Boolean);
    if (parts.length === 3 && SECRET_SEGMENT.test(parts[2])) parts.pop();
    if (parts.length !== 2) return '';
    const [user, slug] = parts.map(part => part.toLowerCase());
    if (NOT_A_USER.has(user) || NOT_A_TRACK.has(slug)) return '';
    return /^[a-z0-9_-]{1,64}$/.test(user) && /^[a-z0-9_-]{1,128}$/.test(slug) ? `sc:${user}:${slug}` : '';
  }

  const BRACKETED = /\s*(?:\([^()]*\)|\[[^[\]]*\]|【[^【】]*】)/g;
  const CREDIT = /\s+(?:feat\.?|ft\.?|featuring)\s.*$/i;
  const OTHER_ARTISTS = /[,&;、×]|\s(?:x|vs\.?)\s/i;

  const plain = value => value.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
  function withoutBrackets(text) {
    let previous;
    do { previous = text; text = text.replace(BRACKETED, ' '); } while (text !== previous);
    return text;
  }
  function credited(value, primaryOnly) {
    const text = String(value ?? '').normalize('NFKC');
    let bare = withoutBrackets(text).replace(CREDIT, '');
    if (primaryOnly) bare = bare.split(OTHER_ARTISTS)[0];
    // A name that is nothing but brackets keeps them.
    return plain(bare) || plain(text);
  }

  // The same song on another site: the first credited artist and the title,
  // without "feat." credits or bracketed additions, case and punctuation
  // folded. '' when either is missing.
  function identity(artist, title) {
    const by = credited(artist, true);
    const name = credited(title, false);
    return by && name ? by + '\n' + name : '';
  }

  // A time as a player prints it ('3:05', '1:02:03') in seconds. A leading
  // minus counts down ('-1:20' is 80 seconds left) and gives a negative
  // number; anything else ('-:--', '') is null.
  function clockSeconds(text) {
    const match = /^([-−])?(\d{1,3}(?::[0-5]\d){1,2})$/.exec(String(text ?? '').trim());
    if (!match) return null;
    const seconds = match[2].split(':').reduce((total, part) => total * 60 + Number(part), 0);
    return match[1] ? -seconds : seconds;
  }

  // SoundCloud plays a 30-second preview of a track it may not stream in
  // full (policy SNIP): the element lasts 30 ± 0.5 s and the bar says 0:30.
  // Both must agree, because an element can pass through a 30-second length
  // while it loads. A track that really lasts 30 seconds looks the same.
  const isSnip = (duration, shown) => Math.abs(Number(duration) - 30) <= 0.5 && clockSeconds(shown) === 30;

  // Whether the playing element has caught up with the song the page names
  //. SoundCloud names the next song 0.4-0.8 s before its element
  // switches (emptied or loadstart), and the element knows the new length
  // only at the durationchange after that; a lookup in between would pair
  // the new song with the old length. Songs are compared by key.
  function trackSwitch() {
    let settled = '';
    let loading = false;
    return {
      // A media event, with the song the page names at that moment and the
      // element's duration in seconds.
      media(type, song, duration) {
        if (type === 'emptied' || type === 'loadstart') loading = true;
        else if (type === 'durationchange' && loading && duration > 0) { loading = false; settled = song; }
      },
      // Whether the element plays `song`. The first song seen while nothing
      // is loading is taken as the one playing, also when the element loaded
      // before the page named anything.
      ready(song) {
        if (!settled && !loading && song) settled = song;
        return !!song && !loading && song === settled;
      },
    };
  }

  // A clock read from a display that changes once a second (a position
  // text, aria-valuenow): the second shown plus the time since it appeared,
  // at most a second ahead. Times are in milliseconds (performance.now()).
  // The phase is known from the first change seen on; until then, and after
  // a resume, it can be up to a second off.
  function secondsClock() {
    let shown = null;
    let since = 0;
    let moving = null;
    return {
      show(seconds, now) {
        if (Number.isFinite(seconds) && seconds !== shown) { shown = seconds; since = now; }
      },
      // null until a second was shown.
      at(now, running, rate = 1) {
        // A resume starts a new second at an unknown phase.
        if (running && moving === false) since = now;
        moving = running;
        if (shown === null) return null;
        return running ? shown + Math.min(0.999, Math.max(0, now - since) / 1000 * rate) : shown;
      },
    };
  }

  return { SITES, SONG_KEY, siteForUrl, isEnabled, matchesFor, isSongKey, fnv1a64, spotifyKey, soundcloudKey, identity,
    clockSeconds, isSnip, trackSwitch, secondsClock };
});
