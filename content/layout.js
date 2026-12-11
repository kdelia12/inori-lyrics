/* Inori Lyrics: where the lyrics view stands on the page. Floating over the
   page (moved by its header, resized by its corner), docked in the site's
   column, as a caption on the video (lifted by dragging the line), or in
   the floating window (Document Picture-in-Picture). An open sheet makes
   the panel taller where there is room, else it lies over the lyrics. The
   site adapter says where its column, video box and bars are; the
   controller says what the viewer chose (ctx). */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const I18n = globalThis.InoriI18n;

  I18n.define('layout', {
    id: { pipFailed: 'Jendela mengambang belum bisa dibuka. Panel di halaman tetap bisa digeser.' },
    en: { pipFailed: 'The floating window couldn’t open. The panel on the page can still be moved.' },
  });

  // Two boxes closer than the gap between them count as touching.
  const PANEL_GAP = 16;
  // The narrowest the panel can be resized to.
  const NARROWEST = 240;
  // The panel's width before the viewer resizes it.
  const NORMAL_WIDTH = 420;
  const PIP_SIZE = Object.freeze({ width: 440, height: 360 });
  // The free band kept between a growing panel and the window or the site's bars.
  const SHEET_EDGE = 16;

  const overlaps = (a, b) => a.left < b.right + PANEL_GAP && a.right > b.left - PANEL_GAP
    && a.top < b.bottom + PANEL_GAP && a.bottom > b.top - PANEL_GAP;
  const viewWidth = () => document.documentElement.clientWidth || window.innerWidth;

  // Where a box goes beside the annotations instead of under them, as its
  // left edge and width: on the side it is already on when that has room,
  // else the other. When neither side has room for its width (a small
  // window, or fullscreen on a small screen), it narrows into the larger
  // side, down to the narrowest the panel can be resized to.
  function besideAnnotations(box, clear, width) {
    if (!clear || !overlaps(box, clear)) return null;
    const own = box.right - box.left;
    const room = { left: clear.left - PANEL_GAP - 16, right: width - 16 - clear.right - PANEL_GAP };
    const at = (side, size) => ({ left: side === 'left' ? clear.left - PANEL_GAP - size : clear.right + PANEL_GAP, width: size });
    const onLeft = box.left + own / 2 < (clear.left + clear.right) / 2;
    for (const side of onLeft ? ['left', 'right'] : ['right', 'left']) if (room[side] >= own) return at(side, own);
    const side = room.left >= room.right ? 'left' : 'right';
    return room[side] >= NARROWEST ? at(side, Math.floor(room[side])) : null;
  }

  // Whether an open sheet fits by making the panel taller or
  // must lie over the lower part of the lyrics. box: the panel's top and
  // bottom without the sheet; sheet: the height it adds; band: the free
  // { top, bottom } of the window; anchor: the edge that stays put ('top'
  // for a moved or docked panel, 'bottom' for the default corner); fixed:
  // the panel cannot change size (the floating window).
  function sheetFit({ box, sheet, band, anchor, fixed = false }) {
    if (fixed) return 'overlay';
    const room = anchor === 'top' ? band.bottom - box.bottom : box.top - band.top;
    return room >= sheet ? 'grow' : 'overlay';
  }

  // ctx: settings() (the site's view of the settings), subs() (shown as a
  // caption), collapsed() (only the pill shows), save(patch), render(force),
  // status(text), pipChanged().
  function create({ view, adapter, research, ctx }) {
    const host = view.el;
    const { panel, header, current, resizeHandle, sheet } = view.parts;
    let dockSlot = null;
    // What the open sheet adds to the panel's height while it grows.
    let grown = 0;
    let pip = null;
    let dragging = null;
    let resizing = null;
    let lifting = null;

    const floating = () => !pip && !host.classList.contains('dock') && !host.classList.contains('subs');
    const settings = () => ctx.settings();
    const lift = () => lifting ? lifting.value : Number(settings().subsLift) || 0;

    // A caption lives in the site's video box when the site allows it. A
    // Kaca caption goes where the glass can bend the video.
    function captionAnchor() {
      if (!adapter.capabilities.inPlayerCaption || !ctx.subs() || ctx.collapsed()) return null;
      if (Inori.appearance.current()?.subs.style === 'glass' && Inori.glass.captionPlacement() !== 'player') return null;
      return adapter.captionAnchor();
    }

    function place() {
      // The floating window holds only the lyrics; the annotations stay on the page.
      if (pip) { research.place(null); return; }
      const wanted = adapter.capabilities.dock && settings().dock === true && !ctx.subs() && !ctx.collapsed()
        && !document.fullscreenElement && !!adapter.routeKey(location.href) ? adapter.dockTarget() : null;
      const target = wanted && wanted.getBoundingClientRect().width >= 240 ? wanted : null;
      if (target) {
        if (!dockSlot) {
          dockSlot = document.createElement('div');
          dockSlot.id = 'inori-lyrics-dock';
          dockSlot.style.cssText = 'flex: none; margin: 0 0 12px;';
        }
        if (target.firstElementChild !== dockSlot) target.prepend(dockSlot);
        if (host.parentElement !== dockSlot) dockSlot.append(host);
        if (!host.classList.contains('dock')) {
          host.classList.add('dock');
          view.setDocked(true);
          requestAnimationFrame(() => { applySize(); fitSheet(); ctx.render(true); });
        }
        research.place(dockSlot);
        return;
      }
      const anchor = captionAnchor();
      const root = anchor || document.fullscreenElement || document.body || document.documentElement;
      if (host.parentElement !== root) root.append(host);
      host.classList.toggle('in-player', !!anchor);
      if (host.classList.contains('dock')) {
        host.classList.remove('dock');
        view.setDocked(false);
        requestAnimationFrame(() => { applySize(); positionPanel(); fitSheet(); ctx.render(true); });
      }
      dockSlot?.remove();
      research.place(null);
    }

    function positionSubs() {
      if (!ctx.subs()) return;
      // Inside the player only the height above its bottom edge is needed;
      // centre and width follow the player through the stylesheet.
      if (host.classList.contains('in-player') && host.parentElement) {
        const height = host.parentElement.clientHeight;
        const bottom = Math.max(8, Math.min(height - 80, (document.fullscreenElement ? 120 : adapter.captionBase) + lift()));
        host.style.setProperty('--inori-subs-bottom', `${bottom}px`);
        return;
      }
      let base;
      // Centred on the video, not on the window: with the column beside it
      // the two centres are far apart.
      let center = window.innerWidth / 2;
      let width = Math.min(900, window.innerWidth - 64);
      if (document.fullscreenElement) base = 120;
      else {
        const rect = adapter.captionAnchor()?.getBoundingClientRect();
        if (rect && rect.height > 100) {
          base = Math.max(24, Math.round(window.innerHeight - rect.bottom + adapter.captionBase));
          center = rect.left + rect.width / 2;
          width = Math.max(240, Math.min(900, rect.width - 48));
        } else {
          // No video box: a bar above the site's own bars.
          base = Math.max(adapter.captionBase, adapter.barInsets().bottom + 24);
        }
      }
      host.style.setProperty('--inori-subs-left', `${Math.round(center)}px`);
      host.style.setProperty('--inori-subs-width', `${Math.round(width)}px`);
      // The viewer can drag the caption up or down; it stays on screen.
      const bottom = Math.max(8, Math.min(window.innerHeight - 120, base + lift()));
      host.style.setProperty('--inori-subs-bottom', `${bottom}px`);
    }

    const sizeBounds = () => ({
      width: Math.max(240, Math.min(1200, window.innerWidth - 32)),
      height: Math.max(180, Math.min(1200, window.innerHeight - 32)),
    });
    function applySize(size = settings().size) {
      const bounds = sizeBounds();
      if (size && Number.isFinite(size.width) && Number.isFinite(size.height)) {
        const width = Math.max(240, Math.min(size.width, bounds.width));
        const height = Math.max(180, Math.min(size.height, bounds.height));
        host.style.width = `${width}px`;
        host.style.removeProperty('height');
        // The scrolling view keeps this height; the one-line view grows from
        // it when a long line needs more room.
        host.style.setProperty('--inori-height', `${height}px`);
        host.dataset.sized = 'true';
      } else {
        host.style.removeProperty('width'); host.style.removeProperty('height');
        host.style.removeProperty('--inori-height');
        delete host.dataset.sized;
      }
      // Lyric type follows the width so a narrow panel shows smaller lines
      // instead of overflowing, and a wider one scales up. A− / A+ add a
      // manual factor on top; the floating window uses the manual value
      // only. The panel's own controls keep their size: only the lyrics scale.
      const manual = Math.max(0.5, Math.min(2.5, settings().floatScale || 1));
      const width = host.offsetWidth || Math.min(NORMAL_WIDTH, window.innerWidth - 32);
      const base = host.classList.contains('subs') ? Math.max(0.75, Math.min(1.15, width / 900))
        : host.classList.contains('pip') ? 1
        : Math.max(0.85, Math.min(1.6, width / NORMAL_WIDTH));
      const scale = Math.max(0.5, Math.min(2.5, base * manual));
      host.style.setProperty('--inori-scale', String(Math.round(scale * 1000) / 1000));
    }

    // The panel's own width, as resized or by default, before any narrowing.
    const ownWidth = () => host.dataset.sized ? parseFloat(host.style.width) : Math.min(NORMAL_WIDTH, window.innerWidth - 32);
    // Narrowing is a cap on top of the panel's own width, never saved.
    function narrowTo(width) {
      if (width === null) host.style.removeProperty('--inori-room');
      else host.style.setProperty('--inori-room', `${Math.floor(width)}px`);
    }
    function positionPanel(position = settings().position) {
      if (!floating()) { narrowTo(null); return; }
      // Not while the viewer moves or resizes it: both gestures end by placing it.
      if (dragging || resizing) return;
      const clear = research.avoid();
      const width = viewWidth();
      const own = Math.min(ownWidth(), width - 32);
      if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) {
        host.style.removeProperty('left'); host.style.removeProperty('top');
        host.style.removeProperty('right'); host.style.removeProperty('bottom');
        // The default place is anchored at the bottom right, so the panel
        // keeps growing upwards and leftwards from there, above the site's
        // own bars.
        const bars = adapter.barInsets();
        let rect = clear || bars.bottom > 0 ? host.getBoundingClientRect() : null;
        if (rect?.height && bars.bottom > 0 && rect.bottom > window.innerHeight - bars.bottom - PANEL_GAP) {
          host.style.bottom = `${Math.round(bars.bottom + PANEL_GAP)}px`;
          rect = host.getBoundingClientRect();
        }
        const spot = clear && rect?.height ? besideAnnotations({ left: rect.right - own, right: rect.right, top: rect.top, bottom: rect.bottom }, clear, width) : null;
        narrowTo(spot && spot.width < own ? spot.width : null);
        if (spot) host.style.right = `${Math.round(width - spot.left - spot.width)}px`;
        return;
      }
      const height = Math.min(host.offsetHeight || panel.scrollHeight || 260, window.innerHeight - 32);
      let x = Math.max(16, Math.min(position.x, width - own - 16));
      const y = Math.max(16, Math.min(position.y, window.innerHeight - height - 16));
      const spot = besideAnnotations({ left: x, top: y, right: x + own, bottom: y + height }, clear, width);
      narrowTo(spot && spot.width < own ? spot.width : null);
      if (spot) x = spot.left;
      Object.assign(host.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, right: 'auto', bottom: 'auto' });
    }

    // The open sheet grows the panel away from its anchored edge while the
    // window has room for it; otherwise it lies over the lyrics.
    function fitSheet() {
      if (sheet.hidden || ctx.subs()) {
        grown = 0;
        host.style.removeProperty('--sheet-grow');
        view.setSheetFit('');
        return;
      }
      // Measured in the footer's flow, as it would grow the panel, not as
      // an overlay clamps it.
      view.setSheetFit('');
      const style = getComputedStyle(sheet);
      const height = Math.ceil(sheet.offsetHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom));
      const rect = host.getBoundingClientRect();
      const docked = host.classList.contains('dock');
      const anchor = docked || host.style.top ? 'top' : 'bottom';
      const bars = adapter.barInsets();
      const band = { top: bars.top + SHEET_EDGE, bottom: docked ? Infinity : window.innerHeight - bars.bottom - SHEET_EDGE };
      const box = { top: anchor === 'bottom' ? rect.top + grown : rect.top, bottom: anchor === 'top' ? rect.bottom - grown : rect.bottom };
      const fit = sheetFit({ box, sheet: height, band, anchor, fixed: !!pip });
      grown = fit === 'grow' ? height : 0;
      if (grown) host.style.setProperty('--sheet-grow', `${grown}px`);
      else host.style.removeProperty('--sheet-grow');
      view.setSheetFit(fit);
      positionPanel();
    }
    view.on('sheet', fitSheet);

    // Moving: the header drags the floating panel.
    header.addEventListener('pointerdown', event => {
      if (!floating() || event.button !== 0 || event.target.closest('button')) return;
      const rect = host.getBoundingClientRect();
      dragging = { pointer: event.pointerId, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top,
        width: rect.width, height: rect.height, dx: 0, dy: 0, moved: false };
      header.setPointerCapture(event.pointerId); header.classList.add('dragging');
      event.preventDefault();
    });
    header.addEventListener('pointermove', event => {
      if (!dragging || event.pointerId !== dragging.pointer) return;
      const dx = event.clientX - dragging.x; const dy = event.clientY - dragging.y;
      if (!dragging.moved && Math.hypot(dx, dy) < 4) return;
      dragging.moved = true;
      // Keep the panel on screen while it is being moved, not only on
      // release; the page scrollbar is not screen.
      dragging.dx = Math.max(16 - dragging.left, Math.min(dx, viewWidth() - dragging.width - 16 - dragging.left));
      dragging.dy = Math.max(16 - dragging.top, Math.min(dy, window.innerHeight - dragging.height - 16 - dragging.top));
      host.style.transform = `translate(${dragging.dx}px, ${dragging.dy}px)`;
    });
    const finishDrag = event => {
      if (!dragging || event.pointerId !== dragging.pointer) return;
      const { moved, left, top, dx, dy } = dragging;
      dragging = null; header.classList.remove('dragging'); host.style.removeProperty('transform');
      // A plain click on the header is not a move: the saved place stays as is.
      if (!moved) return;
      const position = { x: left + dx, y: top + dy };
      ctx.save({ position });
      positionPanel(position);
      fitSheet();
    };
    // Capture is lost when the panel is moved into or out of fullscreen
    // mid-drag; the gesture ends there instead of following a released button.
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) header.addEventListener(name, finishDrag);
    // A double click on the header returns the panel to its usual corner.
    header.addEventListener('dblclick', event => {
      if (!floating() || event.target.closest('button') || !settings().position) return;
      ctx.save({ position: null });
      positionPanel();
    });

    // Resizing: the corner handle. Docked, the column decides the width; only
    // the height changes.
    resizeHandle.addEventListener('pointerdown', event => {
      if (pip || event.button !== 0) return;
      const rect = host.getBoundingClientRect();
      resizing = { pointer: event.pointerId, x: event.clientX, y: event.clientY, width: rect.width, height: rect.height,
        docked: host.classList.contains('dock'), own: Math.round(ownWidth()), next: null };
      resizeHandle.setPointerCapture(event.pointerId);
      host.classList.add('resizing');
      event.preventDefault(); event.stopPropagation();
    });
    resizeHandle.addEventListener('pointermove', event => {
      if (!resizing || event.pointerId !== resizing.pointer) return;
      const bounds = sizeBounds();
      // Pulled only up or down, a panel narrowed to fit beside the
      // annotations keeps its own width rather than saving the narrowed one.
      const dx = event.clientX - resizing.x;
      const width = resizing.docked ? (settings().size?.width || NORMAL_WIDTH)
        : Math.abs(dx) < 2 ? resizing.own
        : Math.max(240, Math.min(resizing.width + dx, bounds.width));
      const height = Math.max(180, Math.min(resizing.height + event.clientY - resizing.y, bounds.height));
      resizing.next = width;
      applySize({ width, height });
      view.centerActive(false);
    });
    const finishResize = event => {
      if (!resizing || event.pointerId !== resizing.pointer) return;
      const { docked, own, next } = resizing;
      resizing = null; host.classList.remove('resizing');
      const rect = host.getBoundingClientRect();
      const size = { width: docked ? (settings().size?.width || NORMAL_WIDTH) : Math.round(next ?? own), height: Math.round(rect.height) };
      ctx.save({ size });
      applySize(size); positionPanel(); view.centerActive(false);
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) resizeHandle.addEventListener(name, finishResize);
    // A panel that was moved is anchored at its top, so it is nudged back
    // whenever it would grow past the bottom of the window; the scrolling
    // view also re-centres its line when the panel changes size.
    if ('ResizeObserver' in window) {
      new ResizeObserver(() => { if (!dragging && !resizing) { positionPanel(); view.centerActive(false); } }).observe(panel);
    }

    // Lifting: the caption can be dragged up or down; a plain click does nothing.
    current.addEventListener('pointerdown', event => {
      if (!ctx.subs() || event.button !== 0) return;
      const start = Number(settings().subsLift) || 0;
      lifting = { pointer: event.pointerId, y: event.clientY, start, value: start, moved: false };
      current.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    current.addEventListener('pointermove', event => {
      if (!lifting || event.pointerId !== lifting.pointer) return;
      const dy = event.clientY - lifting.y;
      if (!lifting.moved && Math.abs(dy) < 4) return;
      lifting.moved = true;
      lifting.value = Math.round(Math.max(-600, Math.min(600, lifting.start - dy)));
      positionSubs();
    });
    const finishLift = event => {
      if (!lifting || event.pointerId !== lifting.pointer) return;
      const { moved, value } = lifting;
      lifting = null;
      if (moved) ctx.save({ subsLift: value });
      positionSubs();
    };
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) current.addEventListener(name, finishLift);

    // The floating window: the whole panel moves there and comes back when
    // it closes.
    async function openPip() {
      if (pip) { pip.focus(); return; }
      try {
        const win = await window.documentPictureInPicture.requestWindow({ ...PIP_SIZE, disallowReturnToOpener: false });
        pip = win;
        win.document.title = 'Inori Lyrics';
        // The panel fills the window and draws its own glass; the page under
        // it only shows while the window opens, in the dark system colour.
        win.document.documentElement.style.colorScheme = 'dark';
        Object.assign(win.document.body.style, { margin: '0', overflow: 'hidden' });
        if (host.classList.contains('dock')) { host.classList.remove('dock'); view.setDocked(false); }
        dockSlot?.remove();
        host.style.removeProperty('transform');
        Inori.fonts.ensurePip(win);
        win.document.body.append(host);
        win.addEventListener('resize', () => { applySize(); fitSheet(); ctx.render(true); });
        win.addEventListener('pagehide', () => {
          pip = null;
          (document.fullscreenElement || document.body || document.documentElement).append(host);
          ctx.pipChanged();
          applySize(); positionPanel(); positionSubs(); fitSheet(); ctx.render(true);
        }, { once: true });
        // The floating window always shows the full panel, also when the page
        // was in caption mode.
        ctx.pipChanged();
        applySize(); fitSheet(); ctx.render(true);
      } catch {
        ctx.status(I18n.t('layout.pipFailed'));
      }
    }
    function closePip() {
      if (!pip) return;
      const win = pip;
      pip = null;
      win.close();
    }

    // The site's layout moves under the view: window size, fullscreen, and
    // (for a caption outside the player) scrolling.
    window.addEventListener('resize', () => { applySize(); positionPanel(); positionSubs(); fitSheet(); });
    let subsFrame = 0;
    window.addEventListener('scroll', () => {
      if (!ctx.subs() || host.classList.contains('in-player') || subsFrame) return;
      subsFrame = requestAnimationFrame(() => { subsFrame = 0; positionSubs(); });
    }, { capture: true, passive: true });

    return Object.freeze({
      place, positionSubs, applySize, positionPanel, openPip, closePip,
      pip: () => pip,
      // Everything that depends on the settings or the window.
      refresh() { applySize(); positionPanel(); positionSubs(); fitSheet(); },
    });
  }

  Inori.layout = Object.freeze({ create, sheetFit });
})();
