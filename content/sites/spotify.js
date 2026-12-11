/* Inori Lyrics: the Spotify Web adapter, Beta. Spotify
   keeps playing while other pages are browsed, so the player names the
   song: the media session Spotify fills itself (title, artists, album), with
   the now-playing widget as a fallback. The audible element never joins the
   document; page-media.js answers for it through the media bridge. When
   Spotify plays but no element advances (Spotify Connect, or an element the
   bridge missed), the bar's position text is the clock (remote mode).
   Only the page's own markup is read: no React internals, no Spotify
   modules, no Spotify lyrics. Ads are only detected; nothing is skipped,
   muted or hidden. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Core = globalThis.InoriYouTubeCore;
  const Sites = globalThis.InoriSites;
  const site = Sites.SITES.find(entry => entry.id === 'spotify');

  const SELECTORS = Object.freeze({
    bar: '[data-testid="now-playing-bar"]',
    signup: '[data-testid="signup-bar"]',
    widget: '[data-testid="now-playing-widget"], [data-testid="now-playing-widget-v2"]',
    title: '[data-testid="context-item-info-title"]',
    artists: 'a[href*="/artist/"]',
    track: 'a[href*="/track/"]',
    position: '[data-testid="playback-position"]',
    length: '[data-testid="playback-duration"]',
    range: '[data-testid="playback-progressbar"] input[type="range"]',
    lyrics: '[data-testid="lyrics-button"]',
  });
  const NO_AD = 'ad-type-none';
  // The title Spotify gives an ad in the media session.
  const AD_TITLE = 'Advertisement';
  const TRACK_ID = /\/track\/([A-Za-z0-9]{22})(?:[/?#]|$)/;
  // Playing with no element advancing for this long means remote mode.
  const REMOTE_AFTER_MS = 1500;
  // A bar that names nothing for this long while something plays means
  // Spotify changed its page.
  const BROKEN_AFTER_MS = 10000;
  // The element and the bar must agree on the length before a lookup.
  const LENGTH_AGREE = 2;
  // Spotify's main view starts below its top bar.
  const TOP_BAR = 64;

  const bridge = () => Inori.mediaBridge;
  const text = node => Core.cleanText(node?.textContent, 300);

  // What the media session says, through the bridge or read directly.
  function session(data) {
    if (data) return { ...data.metadata, playbackState: data.playbackState };
    const media = navigator.mediaSession;
    const meta = media?.metadata;
    return { title: Core.cleanText(meta?.title, 300), artist: Core.cleanText(meta?.artist, 300),
      album: Core.cleanText(meta?.album, 300), artwork: Array.from(meta?.artwork || []).slice(0, 8),
      playbackState: media?.playbackState || 'none' };
  }
  // The now-playing widget, when the media session is empty.
  function widgetSong() {
    const widget = document.querySelector(SELECTORS.widget);
    if (!widget) return null;
    const title = text(widget.querySelector(SELECTORS.title));
    const artist = [...widget.querySelectorAll(SELECTORS.artists)].map(text).filter(Boolean).join(', ');
    return title ? { title, artist, album: '' } : null;
  }
  // The length the bar prints; a count-down ('-1:20') is added to the position.
  function barLength() {
    const shown = Sites.clockSeconds(document.querySelector(SELECTORS.length)?.textContent);
    if (shown === null) return 0;
    if (shown >= 0) return shown;
    const position = Sites.clockSeconds(document.querySelector(SELECTORS.position)?.textContent);
    return position === null ? 0 : position - shown;
  }
  // The largest cover; on Spotify's image host the 640 px one, whose size
  // code replaces the 64 or 300 px code in the image id.
  function largestArtwork(list) {
    const size = item => Number(String(item?.sizes || '').split('x')[0]) || 0;
    const best = [...(list || [])].filter(item => typeof item?.src === 'string' && item.src.startsWith('https://'))
      .sort((a, b) => size(b) - size(a))[0];
    if (!best) return '';
    return best.src.replace(/^(https:\/\/i\.scdn\.co\/image\/ab67616d0000)(?:4851|1e02)/, '$1b273');
  }
  function isAd(data = bridge().read()) {
    const kind = document.querySelector(SELECTORS.bar)?.getAttribute('data-testadtype');
    return (!!kind && kind !== NO_AD) || session(data).title === AD_TITLE;
  }

  function create() {
    let last = null;
    let quietSince = 0;
    let unnamedSince = 0;
    let remoteClock = Sites.secondsClock();
    let positionNode = null;
    let positionObserver = null;
    let state = null;

    // The position text is watched only in remote mode, so its second
    // boundaries are known to within a frame.
    function watchPosition(on) {
      const node = on ? document.querySelector(SELECTORS.position) : null;
      if (node === positionNode) return;
      positionObserver?.disconnect();
      positionObserver = null;
      positionNode = node;
      if (!node) return;
      const show = () => remoteClock.show(Sites.clockSeconds(node.textContent), performance.now());
      positionObserver = new MutationObserver(show);
      positionObserver.observe(node, { characterData: true, childList: true, subtree: true });
      show();
    }

    function readPlayer() {
      const now = performance.now();
      const data = bridge().read();
      const ad = isAd(data);
      const meta = session(data);
      const named = !ad && (meta.title ? meta : widgetSong());
      const playing = meta.playbackState === 'playing';
      const local = !!data?.advancing;
      quietSince = local || !playing ? 0 : quietSince || now;
      const remote = !ad && !!quietSince && now - quietSince >= REMOTE_AFTER_MS;
      // Something plays and neither the session nor the widget names it.
      const moving = local || playing;
      unnamedSince = ad || named || !moving || !document.querySelector(SELECTORS.bar) || document.querySelector(SELECTORS.signup)
        ? 0 : unnamedSince || now;
      const broken = !!unnamedSince && now - unnamedSince >= BROKEN_AFTER_MS;
      state = ad ? 'ad' : broken ? 'broken' : remote ? 'remote' : null;
      watchPosition(remote);
      // During an ad, or while nothing names the song, the last song stays
      // the one the lyrics belong to; nothing is looked up meanwhile.
      if (!named) return last && { ...last, running: false, ready: false };
      const key = Sites.spotifyKey(named.artist, named.title, named.album);
      if (!key) return null;
      const shownLength = barLength();
      const elementLength = !remote && data?.duration > 0 ? data.duration : 0;
      const trackId = TRACK_ID.exec(document.querySelector(SELECTORS.bar)?.querySelector(SELECTORS.track)?.getAttribute('href') || '')?.[1];
      const clock = remote
        ? { currentTime: remoteClock.at(now, playing) ?? 0, running: playing, rate: 1 }
        : { currentTime: data?.currentTime ?? 0, running: !!data && !data.paused, rate: data?.rate ?? 1 };
      // The bar follows the session at once; the element can still be on
      // the previous track.
      const ready = !(shownLength && elementLength) || Math.abs(shownLength - elementLength) <= LENGTH_AGREE;
      last = {
        key, title: named.title, displayTitle: named.title, artist: named.artist, album: named.album,
        duration: elementLength && ready ? elementLength : shownLength || elementLength, ...clock,
        artwork: largestArtwork(meta.artwork),
        ...(trackId ? { spotifyId: trackId } : {}),
        music: trackId ? true : null,
        ready,
      };
      return last;
    }

    // The bar's own range input, set as a person would set it: through the
    // native value setter, then input and change.
    function seek(seconds) {
      if (isAd()) return;
      const input = document.querySelector(SELECTORS.range);
      const max = Number(input?.max);
      const length = last?.duration;
      if (!input || !(max > 0) || !(length > 0)) return;
      const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setValue.call(input, String(Math.round(Math.min(1, Math.max(0, seconds) / length) * max)));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function barInsets() {
      const bar = (document.querySelector(SELECTORS.bar) || document.querySelector(SELECTORS.signup))?.getBoundingClientRect();
      return { top: TOP_BAR, right: 0,
        bottom: bar && bar.height > 0 && bar.top < window.innerHeight ? Math.max(0, Math.round(window.innerHeight - bar.top)) : 0 };
    }

    // Spotify's own lyrics view is open while its lyrics button is pressed.
    function lyricsViewOpen() {
      const button = document.querySelector(SELECTORS.lyrics);
      return !!button && (button.getAttribute('data-active') === 'true' || button.getAttribute('aria-pressed') === 'true');
    }

    const pageSurface = () => document.body;

    return {
      id: site.id, label: site.label, metadataKind: site.metadataKind, followsPlayer: site.followsPlayer,
      capabilities: Object.freeze({ video: false, inPlayerCaption: false, hideCaptions: false, dock: false, playerMenu: false,
        sameRecordingToggle: false, ads: 'detected', bar: true, coverForColour: true }),
      start() {
        last = null; quietSince = 0; unnamedSince = 0; state = null;
        remoteClock = Sites.secondsClock();
      },
      stop() { watchPosition(false); },
      // The address is the page being browsed, never the song.
      routeKey: () => '',
      readPlayer,
      expectedKey: (_route, player) => player?.key || '',
      // As of the last readPlayer(), which every scan calls first.
      songState: () => state,
      readPage: () => ({ ...(widgetSong() || { title: '', artist: '' }), music: null }),
      findMedia: () => null,
      isMainMedia: () => false,
      isAd: () => isAd(),
      seek,
      navigationEvents: Object.freeze([]),
      mediaEvents: 'bridge',
      dockTarget: () => null,
      captionAnchor: () => null,
      captionBase: 24,
      barInsets,
      pageSurface, pageBackdrop: rect => Inori.sites.pageBackdrop(pageSurface(), rect),
      coverUrl: meta => meta?.key && meta.key === last?.key ? last.artwork : '',
      captionCss: null,
      installMenu: () => null,
      lyricsViewOpen,
    };
  }

  Inori.sites.register(create());
})();
