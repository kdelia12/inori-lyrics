/* Inori Lyrics: the site registry. Each file under
   content/sites registers one adapter per site it serves; the content
   controller asks for the adapter of the page it runs on. On pages no
   adapter serves, such as the options page, current() is null.

   An adapter is a plain object:
     id, label, metadataKind ('upload' | 'catalogue'), followsPlayer
     capabilities: { video, inPlayerCaption, hideCaptions, dock, playerMenu,
       sameRecordingToggle, ads: 'detected' | 'unknown', bar, coverForColour }
     start({ rescan }), stop()
     routeKey(url)            the song key the address names, '' for none
     readPlayer()             { key, title, displayTitle?, artist, album,
                                duration, currentTime, running, rate, artwork,
                                music, ready } or null
     expectedKey(route, player)  the song the lyrics belong to
     songState()              null | 'ad' | 'snip' | 'auth' | 'broken' | 'remote'
     readPage()               { title, artist, music } from the page text
     findMedia(), isMainMedia(node), isAd(), seek(seconds)
     navigationEvents         window events that may mean another page
     mediaEvents              'document' (captured media events) | 'bridge'
     dockTarget()             the column the panel docks into, or null
     captionAnchor()          the video box a caption sits on, or null
     captionBase              px from that box's bottom edge to the caption
     barInsets()              { top, bottom, right }: the site's bars, in px
     pageSurface(), pageBackdrop(rect)   what lies behind a surface
     coverUrl(meta)           artwork for { key, title, artist }, or ''
     captionCss               a style that hides the site's own captions, or null
     installMenu(open)        an entry in the site's player menu that calls
                              open(anchorRect); returns { refresh, uninstall }
     lyricsViewOpen()         the site shows lyrics of its own */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const adapters = new Map();

  // Our own hosts never count as the page behind a surface.
  const OWN = '[id^="inori-"]';
  const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const opaque = colour => !!colour && colour !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(colour);

  // The classification for a surface rect: 'imagery' when it
  // overlaps an image, picture, video or background image inside the page
  // surface, else 'flat' with the colour painted behind its centre, which
  // may belong to an overlay outside the surface (a consent banner, a
  // dialog). 'Canvas' stands for the browser's own background when the page
  // paints none.
  function pageBackdrop(surface, rect) {
    if (!surface || !(rect.width > 0) || !(rect.height > 0)) return { kind: 'flat', color: 'Canvas' };
    for (const node of surface.querySelectorAll('img, picture, video')) {
      const box = node.getBoundingClientRect();
      if (box.width > 0 && box.height > 0 && intersects(box, rect) && !node.closest(OWN)) return { kind: 'imagery' };
    }
    const behind = (x, y) => document.elementsFromPoint(x, y).filter(node => !node.closest(OWN));
    for (const fx of [0.2, 0.5, 0.8]) {
      for (const fy of [0.2, 0.5, 0.8]) {
        const stack = behind(rect.left + rect.width * fx, rect.top + rect.height * fy);
        if (stack.some(node => surface.contains(node) && /url\(/.test(getComputedStyle(node).backgroundImage))) return { kind: 'imagery' };
      }
    }
    const centre = behind(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const painted = centre.map(node => getComputedStyle(node).backgroundColor).find(opaque);
    return { kind: 'flat', color: painted || 'Canvas' };
  }

  Inori.sites = Object.freeze({
    register(adapter) { adapters.set(adapter.id, Object.freeze(adapter)); },
    current() {
      const site = globalThis.InoriSites.siteForUrl(globalThis.location?.href);
      return site ? adapters.get(site.id) || null : null;
    },
    pageBackdrop,
  });
})();
