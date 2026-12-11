/* Inori Lyrics: the YouTube and YouTube Music adapters.
   Everything that knows YouTube's markup lives here: where the page names
   the song, the player bridge of page.js, the ad markers, the column the
   panel docks into, the player the caption sits in, and the player's own
   menus, which get an Inori Lyrics entry. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Core = globalThis.InoriYouTubeCore;
  const I18n = globalThis.InoriI18n;

  I18n.define('youtube', {
    id: { menuDetail: 'Lirik' },
    en: { menuDetail: 'Lyrics' },
  });

  const REQUEST = 'inori-lyrics:player-request';
  const RESPONSE = 'inori-lyrics:player-data';
  const SEEK = 'inori-lyrics:seek';
  const AD = '#movie_player.ad-showing, #movie_player.ad-interrupting, .html5-video-player.ad-showing, .html5-video-player.ad-interrupting';
  const CAPTION_CSS = 'html[data-inori-hide-cc] .ytp-caption-window-container, html[data-inori-hide-cc] .caption-window { display: none !important; }';
  const PRODUCT = 'Inori Lyrics';
  const finite = value => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };
  // Auto-generated channels are named "<artist> - Topic".
  const withoutTopic = artist => artist.replace(/\s*-\s*Topic$/i, '');

  function create(id) {
    const music = id === 'ytmusic';
    const site = globalThis.InoriSites.SITES.find(entry => entry.id === id);

    // The bridge in page.js answers a request synchronously, so its reply
    // has arrived when dispatchEvent returns. Page scripts can fake the
    // reply; every field is treated as untrusted text and can at most start
    // a lookup for another song.
    let bridgeReply = '';
    const onReply = event => { bridgeReply = typeof event.detail === 'string' ? event.detail : ''; };

    function routeKey(value) {
      let url;
      try { url = new URL(value); } catch { return ''; }
      return url.protocol === 'https:' && site.hosts.includes(url.hostname) ? Core.routeVideoId(url.href) : '';
    }

    const coverUrl = meta => Core.VIDEO_ID.test(meta?.key || '') ? `https://i.ytimg.com/vi/${meta.key}/mqdefault.jpg` : '';

    function readPlayer() {
      bridgeReply = '';
      try { document.dispatchEvent(new CustomEvent(REQUEST)); } catch { return null; }
      if (!bridgeReply || bridgeReply.length > 4096) return null;
      let data;
      try { data = JSON.parse(bridgeReply); } catch { return null; }
      if (!data || typeof data !== 'object' || !Core.VIDEO_ID.test(data.videoId || '')) return null;
      const shown = Core.cleanText(data.title, 300);
      // YouTube translates titles for the viewer; the player response keeps
      // the uploader's own title, which is what a lyric catalogue knows.
      const original = Core.cleanText(data.originalTitle, 300);
      const category = Core.cleanText(data.category, 60);
      return {
        key: data.videoId, title: original || shown, displayTitle: shown || original,
        artist: withoutTopic(Core.cleanText(data.author, 200)), album: '',
        duration: Math.max(0, finite(data.duration)), currentTime: Math.max(0, finite(data.currentTime)),
        running: finite(data.state) === 1, rate: finite(data.rate) || 1, artwork: coverUrl({ key: data.videoId }),
        // Only the player's own category can say "not music"; unknown stays open.
        music: music ? true : category ? category === 'Music' : null,
        ready: true,
      };
    }

    // Text the page shows for the playing item. It lags behind the player
    // and names the advertiser during ads, so it is only a fallback for the
    // title and a nicer source for the artist name.
    function readPage() {
      const titleNode = document.querySelector(music ? 'ytmusic-player-bar .title'
        : 'ytd-watch-metadata #title h1, #title h1, h1.ytd-watch-metadata, h1.title');
      let title = (titleNode?.textContent || '').trim();
      // The YT Music player bar can stay empty for a while (slow hydration)
      // even though the track is already playing; the tab title still names it.
      if (music && !title) {
        const pageTitle = (document.title || '').replace(/\s*[|–—-]\s*YouTube Music\s*$/i, '').trim();
        if (pageTitle && pageTitle !== 'YouTube Music') title = pageTitle;
      }
      const media = navigator.mediaSession?.metadata;
      if (!title && typeof media?.title === 'string') title = media.title.trim();
      // Prefer the artist link itself. The .byline row also carries view and
      // like counts ("EVERGLOW • 137m views • 2.4m likes") and must not become
      // the artist; without a link, only the segment before the bullet counts.
      const artistNode = document.querySelector(music ? 'ytmusic-player-bar .byline a'
        : '#owner #channel-name a, ytd-video-owner-renderer #channel-name a');
      let artist = (artistNode?.textContent || '').trim();
      if (music && !artist) {
        const byline = document.querySelector('ytmusic-player-bar .byline');
        artist = (byline?.textContent || '').split(/[•·|]/)[0].trim();
      }
      if (!artist && typeof media?.artist === 'string') artist = media.artist.trim();
      return { title, artist: withoutTopic(artist), music: music ? true : null };
    }

    const isAd = () => !!document.querySelector(AD);

    function findMedia() {
      return document.querySelector('#movie_player video.html5-main-video')
        || document.querySelector('#movie_player video') || document.querySelector('ytmusic-player video');
    }
    // Hover previews and other players on the page have their own <video>;
    // only the main player's media drives the lyrics.
    const isMainMedia = node => node instanceof HTMLMediaElement && !!node.closest('#movie_player, ytmusic-player');

    function seek(seconds) {
      try { document.dispatchEvent(new CustomEvent(SEEK, { detail: Math.max(0, seconds) })); } catch { /* No bridge. */ }
    }

    function dockTarget() {
      if (music) {
        const layout = document.querySelector('ytmusic-app-layout');
        if (layout && layout.getAttribute('player-ui-state') !== 'PLAYER_PAGE_OPEN') return null;
        return document.querySelector('ytmusic-player-page #side-panel');
      }
      const flexy = document.querySelector('ytd-watch-flexy');
      if (!flexy || !flexy.hasAttribute('is-two-columns_') || flexy.hasAttribute('fullscreen')) return null;
      return flexy.querySelector('#secondary-inner');
    }

    // On YouTube a caption lives inside the player, so it scrolls with the
    // video instead of following it after the page has stopped scrolling.
    // YouTube Music's player is not a place to live in; the caption follows
    // its box from the document.
    function captionAnchor() {
      if (music) {
        const player = document.querySelector('#movie_player, ytmusic-player, video');
        return player && player.getBoundingClientRect().height > 100 ? player : null;
      }
      const player = document.querySelector('#movie_player');
      if (!player || (document.fullscreenElement && !document.fullscreenElement.contains(player))) return null;
      const rect = player.getBoundingClientRect();
      return rect.width >= 240 && rect.height > 100 ? player : null;
    }

    // The masthead, YouTube Music's player bar, and the player's own
    // controls in fullscreen.
    function barInsets() {
      if (document.fullscreenElement) return { top: 0, bottom: 72, right: 0 };
      if (!music) return { top: 56, bottom: 0, right: 0 };
      const bar = document.querySelector('ytmusic-player-bar')?.getBoundingClientRect();
      const visible = !!bar && bar.height > 0 && bar.top < window.innerHeight;
      return { top: 64, bottom: visible ? Math.max(0, Math.round(window.innerHeight - bar.top)) : 0, right: 0 };
    }

    const pageSurface = () => document.querySelector(music ? 'ytmusic-app' : 'ytd-app') || document.body;

    // An "Inori Lyrics" entry at the top of the player's settings menu
    // (YouTube) or of the player bar's "more" menu (YouTube Music).
    function installMenu(open) {
      const timers = new Set();
      const soon = (task, delays) => {
        for (const delay of delays) {
          const timer = setTimeout(() => { timers.delete(timer); task(); }, delay);
          timers.add(timer);
        }
      };
      const injectMusicMenu = () => {
        const popup = document.querySelector('ytmusic-menu-popup-renderer');
        const list = popup?.querySelector('#items');
        if (!list) return;
        let item = list.querySelector('[data-inori-settings]');
        if (item) {
          if (list.firstElementChild !== item) list.prepend(item);
          return;
        }
        item = document.createElement('div');
        item.dataset.inoriSettings = 'true';
        item.setAttribute('role', 'menuitem');
        item.tabIndex = -1;
        Object.assign(item.style, { display: 'flex', alignItems: 'center', gap: '16px', padding: '0 16px',
          height: '40px', cursor: 'pointer', font: '14px/20px Roboto, "Segoe UI", Arial, sans-serif',
          color: 'inherit', userSelect: 'none' });
        const glyph = Inori.icon('lyrics');
        Object.assign(glyph.style, { width: '18px', height: '18px', flex: 'none' });
        item.append(glyph, Inori.el('span', '', PRODUCT));
        // The menu's own text colour, as its other entries are drawn.
        item.addEventListener('mouseenter', () => { item.style.background = 'color-mix(in srgb, currentColor 10%, transparent)'; });
        item.addEventListener('mouseleave', () => { item.style.background = 'transparent'; });
        item.addEventListener('click', event => {
          event.stopPropagation();
          const anchor = item.getBoundingClientRect();
          const dropdown = popup.closest('tp-yt-iron-dropdown');
          if (dropdown) dropdown.opened = false;
          open(anchor);
        });
        list.prepend(item);
      };
      // The popup is shared by every "more" menu on YouTube Music. The entry
      // belongs to the player bar's menu only.
      const removeMusicItem = () => {
        document.querySelector('ytmusic-menu-popup-renderer [data-inori-settings]')?.remove();
      };
      const injectPlayerMenu = () => {
        // Submenus such as Quality reuse the same container and carry a
        // header with a back button; the entry belongs to the main list only.
        let menu = null;
        for (const list of document.querySelectorAll('.ytp-settings-menu .ytp-panel-menu')) {
          const panel = list.closest('.ytp-panel');
          if (panel?.querySelector('.ytp-panel-header')) list.querySelector('[data-inori-settings]')?.remove();
          else if (!menu) menu = list;
        }
        if (!menu) return;
        const existing = menu.querySelector('[data-inori-settings]');
        if (existing) {
          if (menu.firstElementChild !== existing) menu.prepend(existing);
          // Written only when the language changed: every write is a
          // mutation the observer would answer.
          const detail = existing.querySelector('.ytp-menuitem-content');
          if (detail && detail.textContent !== I18n.t('youtube.menuDetail')) detail.textContent = I18n.t('youtube.menuDetail');
          return;
        }
        const item = document.createElement('div');
        item.className = 'ytp-menuitem';
        item.dataset.inoriSettings = 'true';
        item.setAttribute('role', 'menuitem');
        item.tabIndex = 0;
        const itemIcon = document.createElement('div');
        itemIcon.className = 'ytp-menuitem-icon';
        const glyph = Inori.icon('lyrics');
        for (const [name, value] of [['width', '24'], ['height', '24'], ['stroke-width', '1.6']]) glyph.setAttribute(name, value);
        itemIcon.append(glyph);
        const label = document.createElement('div');
        label.className = 'ytp-menuitem-label';
        label.textContent = PRODUCT;
        const content = document.createElement('div');
        content.className = 'ytp-menuitem-content';
        content.textContent = I18n.t('youtube.menuDetail');
        item.append(itemIcon, label, content);
        item.addEventListener('click', event => {
          event.stopPropagation();
          const anchor = item.getBoundingClientRect();
          document.querySelector('.ytp-settings-button')?.click();
          open(anchor);
        });
        menu.prepend(item);
      };
      // On YouTube Music one popup serves every "more" menu, so it matters
      // which button opened it: only the player bar's own menu gets the entry.
      let musicOpener = '';
      const noteOpener = event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target || target.closest('ytmusic-popup-container, tp-yt-iron-dropdown')) return;
        musicOpener = target.closest('ytmusic-player-bar ytmusic-menu-renderer') ? 'bar' : 'other';
      };
      const musicPopup = () => {
        if (musicOpener === 'bar') injectMusicMenu(); else removeMusicItem();
      };
      // The menus themselves are watched, not the click that opens them:
      // YouTube also opens them by keyboard, rebuilds them after a submenu
      // such as Quality, and differs between accounts in which button opens
      // them. Only the small menu containers are observed, never the page.
      const watched = new Map();
      let pending = 0;
      const settle = task => { if (!pending) pending = setTimeout(() => { pending = 0; task(); }, 30); };
      const watch = (node, task) => {
        if (!node || watched.has(node)) return;
        const observer = new MutationObserver(() => settle(task));
        observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'hidden', 'aria-hidden'] });
        watched.set(node, observer);
        task();
      };
      // YouTube rebuilds the player now and then; the heartbeat calls this to
      // keep watching its menus.
      const refresh = () => {
        for (const [node, observer] of watched) {
          if (!node.isConnected) { observer.disconnect(); watched.delete(node); }
        }
        if (music) watch(document.querySelector('ytmusic-popup-container'), musicPopup);
        else for (const menu of document.querySelectorAll('.ytp-settings-menu')) watch(menu, injectPlayerMenu);
      };
      // The first opening can happen before the heartbeat has found the menu.
      const onClick = event => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target || target.closest('[data-inori-settings]')) return;
        if (music) { if (target.closest('ytmusic-player-bar ytmusic-menu-renderer')) soon(() => { refresh(); musicPopup(); }, [60, 260]); }
        else if (target.closest('.ytp-settings-button, .ytp-settings-menu')) soon(() => { refresh(); injectPlayerMenu(); }, [60, 260]);
      };
      const release = () => {
        for (const timer of timers) clearTimeout(timer);
        timers.clear(); clearTimeout(pending); pending = 0;
        for (const observer of watched.values()) observer.disconnect();
        watched.clear();
      };
      if (music) {
        document.addEventListener('pointerdown', noteOpener, true);
        document.addEventListener('keydown', noteOpener, true);
      }
      document.addEventListener('click', onClick, true);
      window.addEventListener('pagehide', release);
      refresh();
      return {
        refresh,
        uninstall() {
          release();
          document.removeEventListener('pointerdown', noteOpener, true);
          document.removeEventListener('keydown', noteOpener, true);
          document.removeEventListener('click', onClick, true);
          window.removeEventListener('pagehide', release);
          for (const item of document.querySelectorAll('[data-inori-settings]')) item.remove();
        },
      };
    }

    return {
      id, label: site.label, metadataKind: site.metadataKind, followsPlayer: site.followsPlayer,
      capabilities: Object.freeze({ video: true, inPlayerCaption: !music, hideCaptions: true, dock: true, playerMenu: true,
        sameRecordingToggle: music, ads: 'detected', bar: false, coverForColour: true }),
      start() { document.addEventListener(RESPONSE, onReply); },
      stop() { document.removeEventListener(RESPONSE, onReply); bridgeReply = ''; },
      routeKey, readPlayer,
      // YouTube Music keeps playing while other pages are browsed, so there
      // the player names the song; on YouTube the address does.
      expectedKey: (route, player) => music ? player?.key || route : route,
      songState: () => isAd() ? 'ad' : null,
      readPage, findMedia, isMainMedia, isAd, seek,
      navigationEvents: Object.freeze(['yt-navigate-start', 'yt-navigate-finish', 'yt-page-data-updated', 'popstate']),
      mediaEvents: 'document',
      dockTarget, captionAnchor, captionBase: music ? 124 : 112, barInsets,
      pageSurface, pageBackdrop: rect => Inori.sites.pageBackdrop(pageSurface(), rect),
      coverUrl, captionCss: CAPTION_CSS, installMenu,
      lyricsViewOpen: () => false,
    };
  }

  Inori.sites.register(create('youtube'));
  Inori.sites.register(create('ytmusic'));
})();
