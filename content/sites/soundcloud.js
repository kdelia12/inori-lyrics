/* Inori Lyrics: the SoundCloud adapter. SoundCloud keeps
   playing while other pages are browsed, so the player bar names the song:
   its title link is the permalink the key comes from, its uploader link
   stands in for the artist. The media element never joins the document;
   page-media.js answers for it through the media bridge. Without the bridge
   the bar's own progress, in whole seconds, is the clock. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Core = globalThis.InoriYouTubeCore;
  const Sites = globalThis.InoriSites;
  const site = Sites.SITES.find(entry => entry.id === 'soundcloud');

  const SELECTORS = Object.freeze({
    bar: '.playControls.m-visible',
    title: '.playbackSoundBadge__titleLink',
    uploader: '.playbackSoundBadge__lightLink',
    timeline: '.playbackTimeline__progressWrapper',
    length: '.playbackTimeline__duration span[aria-hidden]',
    playing: '.playControls__play.playing',
    queue: '.playControls__queue .queue.m-visible',
    header: '.header',
    auth: '.modal.auth-modal',
    surface: '#app',
  });
  // Media events that tell whether the element has caught up with the bar.
  const LOADING = ['emptied', 'loadstart', 'durationchange'];
  // A bridge seek that lands this close was inside the loaded part.
  const SEEK_EXACT = 0.25;
  // How long the coarse seek through the progress bar may take to land, and
  // how quiet its seeks must be before the correction sticks.
  const SEEK_WAIT_MS = 5000;
  const SEEK_SETTLE_MS = 250;

  const visible = node => !!node && node.getClientRects().length > 0;
  const bridge = () => Inori.mediaBridge;

  // The playing item as the bar names it.
  function barSong() {
    const link = document.querySelector(SELECTORS.title);
    if (!link) return null;
    const key = Sites.soundcloudKey(link.getAttribute('href') || '');
    if (!key) return null;
    return { key, title: Core.cleanText(link.getAttribute('title'), 300),
      uploader: Core.cleanText(document.querySelector(SELECTORS.uploader)?.getAttribute('title'), 200) };
  }
  const shownLength = () => document.querySelector(SELECTORS.length)?.textContent || '';
  // The bar's progress in whole seconds: [position, length].
  function barProgress() {
    const timeline = document.querySelector(SELECTORS.timeline);
    return ['aria-valuenow', 'aria-valuemax'].map(name => Number.parseFloat(timeline?.getAttribute(name)));
  }
  // The element's length; before anything played, the bar's.
  const lengthOf = data => data?.duration > 0 ? data.duration : Math.max(0, barProgress()[1]) || 0;
  const artworkOf = data => data?.metadata.artwork.find(item => item.sizes === 't500x500')?.src
    || data?.metadata.artwork[0]?.src.replace(/-t\d+x\d+(\.\w+)$/, '-t500x500$1') || '';

  function create() {
    let switcher = Sites.trackSwitch();
    let fallbackClock = Sites.secondsClock();
    let unsubscribe = [];
    let names = { raw: '', title: '', artist: '' };
    let cancelSeek = () => {};

    // The upload clean-up, once per song.
    function cleaned(title, uploader) {
      const raw = title + '\n' + uploader;
      if (names.raw !== raw) names = { raw, ...Core.cleanSoundcloudUpload(title, uploader) };
      return { title: names.title, artist: names.artist };
    }

    function readPlayer() {
      const song = barSong();
      if (!song) return null;
      const data = bridge().read();
      const title = song.title || data?.metadata.title || '';
      const common = { key: song.key, ...cleaned(title, song.uploader || data?.metadata.artist || ''), displayTitle: title,
        album: '', duration: lengthOf(data), music: true };
      if (data) {
        return { ...common, currentTime: data.currentTime, running: !data.paused, rate: data.rate,
          artwork: artworkOf(data), ready: switcher.ready(song.key) };
      }
      // No bridge: the bar's progress, extrapolated between its seconds.
      const running = !!document.querySelector(SELECTORS.playing);
      const now = performance.now();
      fallbackClock.show(barProgress()[0], now);
      return { ...common, currentTime: fallbackClock.at(now, running) ?? 0, running, rate: 1, artwork: '', ready: true };
    }

    const readPage = () => {
      const song = barSong();
      return { ...(song ? cleaned(song.title, song.uploader) : { title: '', artist: '' }), music: true };
    };

    function songState() {
      if (visible(document.querySelector(SELECTORS.auth))) return 'auth';
      return Sites.isSnip(lengthOf(bridge().read()), shownLength()) ? 'snip' : null;
    }

    // Inside the loaded part the bridge moves the element at once. Further
    // away a jump stalls SoundCloud's loader, so the site's own progress bar
    // is pressed there, which lands within about half a second. SoundCloud
    // puts the element back where its player thinks it is right after each
    // seek, so the last bit is corrected once its seeks have settled.
    function seek(seconds) {
      cancelSeek();
      const media = bridge();
      media.seek(seconds);
      const data = media.read();
      if (data && Math.abs(data.currentTime - seconds) <= SEEK_EXACT) return;
      const timeline = document.querySelector(SELECTORS.timeline);
      const box = timeline?.getBoundingClientRect();
      const length = lengthOf(data);
      if (!box || !(box.width > 0) || !(length > 0)) return;
      if (data) {
        let settle = 0;
        const correct = () => {
          cancelSeek();
          if (Math.abs((media.read()?.currentTime ?? seconds) - seconds) > SEEK_EXACT) media.seek(seconds);
        };
        const off = media.on('seeked', () => { clearTimeout(settle); settle = setTimeout(correct, SEEK_SETTLE_MS); });
        const timer = setTimeout(() => cancelSeek(), SEEK_WAIT_MS);
        cancelSeek = () => { off(); clearTimeout(timer); clearTimeout(settle); cancelSeek = () => {}; };
      }
      const init = { bubbles: true, cancelable: true, view: window, button: 0,
        clientX: box.left + box.width * Math.min(1, seconds / length), clientY: box.top + box.height / 2 };
      timeline.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
      timeline.dispatchEvent(new MouseEvent('mouseup', { ...init, buttons: 0 }));
    }

    // The fixed header, the player bar, and the "Next up" queue while open.
    function barInsets() {
      const header = document.querySelector(SELECTORS.header)?.getBoundingClientRect();
      const bar = document.querySelector(SELECTORS.bar)?.getBoundingClientRect();
      const queue = document.querySelector(SELECTORS.queue)?.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      return {
        top: header && header.height > 0 ? Math.max(0, Math.round(header.bottom)) : 0,
        bottom: bar && bar.height > 0 && bar.top < window.innerHeight ? Math.max(0, Math.round(window.innerHeight - bar.top)) : 0,
        right: queue && queue.width > 0 ? Math.max(0, Math.round(width - queue.left)) : 0,
      };
    }

    const pageSurface = () => document.querySelector(SELECTORS.surface) || document.body;

    return {
      id: site.id, label: site.label, metadataKind: site.metadataKind, followsPlayer: site.followsPlayer,
      capabilities: Object.freeze({ video: false, inPlayerCaption: false, hideCaptions: false, dock: false, playerMenu: false,
        sameRecordingToggle: false, ads: 'unknown', bar: true, coverForColour: true }),
      start() {
        switcher = Sites.trackSwitch();
        fallbackClock = Sites.secondsClock();
        // The bar names the next song before the element switches; the song
        // counts once the element has loaded it (trackSwitch).
        unsubscribe = LOADING.map(type => bridge().on(type, () => {
          switcher.media(type, barSong()?.key || '', bridge().read()?.duration || 0);
        }));
      },
      stop() {
        cancelSeek();
        for (const off of unsubscribe) off();
        unsubscribe = [];
      },
      // The address is the page being browsed, never the song.
      routeKey: () => '',
      readPlayer,
      expectedKey: (_route, player) => player?.key || '',
      songState, readPage,
      findMedia: () => null,
      isMainMedia: () => false,
      // No audio ad was met on SoundCloud (capabilities.ads 'unknown').
      isAd: () => false,
      seek,
      navigationEvents: Object.freeze([]),
      mediaEvents: 'bridge',
      dockTarget: () => null,
      captionAnchor: () => null,
      captionBase: 24,
      barInsets,
      pageSurface, pageBackdrop: rect => Inori.sites.pageBackdrop(pageSurface(), rect),
      coverUrl: meta => meta?.key && meta.key === barSong()?.key ? artworkOf(bridge().read()) : '',
      captionCss: null,
      installMenu: () => null,
      lyricsViewOpen: () => false,
    };
  }

  Inori.sites.register(create());
})();
