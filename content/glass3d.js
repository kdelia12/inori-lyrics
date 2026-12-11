/* Inori Lyrics: Kaca 3D, glass level 3.

   One shared liquidglass renderer (vendor/liquidglass) draws the glass of
   every level-3 surface into a canvas of the surface's own, behind its
   content and clipped to its corners. What the glass bends is our own
   scene, never the page: the video frame under a surface that lies wholly
   inside the video, or the cover light under a cover-lit surface.

   glass.js decides which surfaces are level 3 and hands each one a scene:
     { video,       the video whose frames redraw it, or null (drawn on redraw())
       backdrop(),  { image, box }: the picture behind the surface and where
                    it lies in the surface's viewport, in CSS px; or null
       params() }   { radius, strength, frost, tint } of the look
   This module draws them, at most 30 times a second over a video, keeps the
   time it spends per video frame, and tells glass.js when the GPU context
   is lost or restored, when it can no longer draw a surface (it left its
   video, say) and when frames take too long (the step-down rules).

   Nothing runs at load. The pure parts are Inori.glass3d.math, for the
   unit tests. */
(() => {
  'use strict';

  const Inori = globalThis.Inori = globalThis.Inori || {};
  const Look = globalThis.InoriLook;

  // Rule 1: software renderers do not count as WebGL.
  const SOFTWARE = /SwiftShader|llvmpipe|Basic Render/i;
  const PROBE_KEY = 'glass:webgl';
  // Rule 4 and the frame cap: a render at most every 1/30 s (every second
  // frame at 60 fps; the 4 ms spare absorbs timestamp jitter), and our time
  // per rendered frame at p95 within 6 ms over the last 120 frames.
  const FRAMES = Object.freeze({ gapMs: 1000 / 30 - 4, window: 120, p95Ms: 6 });
  // A surface is inside its video within one CSS px.
  const SLACK = 1;
  // Under the scrim (z-index -1) and over the cover light, which it hides.
  const CANVAS_STYLE = 'position:absolute;inset:0;width:100%;height:100%;z-index:-2;border-radius:inherit;pointer-events:none';

  /* ----------------------------------------------------------------- maths */

  // The 95th percentile of a list of times: the value under which 95% lie.
  function percentile95(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.ceil(0.95 * sorted.length) - 1];
  }

  // A rect wholly inside a box, both in CSS px.
  const inside = (rect, box, slack = SLACK) => !!box && rect.width > 0 && rect.height > 0
    && rect.left >= box.left - slack && rect.top >= box.top - slack
    && rect.left + rect.width <= box.left + box.width + slack && rect.top + rect.height <= box.top + box.height + slack;

  // The part of an image of width × height pixels that lies behind rect,
  // when the image is drawn over box.
  function sourceRect(rect, box, width, height) {
    const sx = width / box.width, sy = height / box.height;
    return { x: (rect.left - box.left) * sx, y: (rect.top - box.top) * sy, width: rect.width * sx, height: rect.height * sy };
  }

  // The look as GlassRenderer options: InoriLook names
  // them for the renderer's config; glassParams has already scaled bend,
  // colour split and frost by dpr. The renderer draws its shadow into the
  // pad, which is not copied out: the surface keeps the shadow of glass.css.
  function renderOptions({ radius, strength, frost, tint }, size, dpr) {
    const lens = Look.glassParams(strength, frost, dpr, radius, size).webgl;
    const tinted = !!tint?.rgb && tint.t > 0;
    return {
      width: size.width, height: size.height, dpr,
      radius: lens.cornerRadius, zRadius: lens.zRadius, refraction: lens.refraction, chroma: lens.chromAberration,
      blur: lens.blurAmount, brightness: lens.brightness, saturation: lens.saturation,
      tint: tinted ? tint.rgb : globalThis.InoriGlassLib.defaults.render.tint, tintAmount: tinted ? tint.t : 0,
      shadow: { opacity: lens.shadowOpacity, spread: lens.shadowSpread, offsetY: lens.shadowOffsetY },
    };
  }

  const sizeOf = image => typeof image.videoWidth === 'number' ? [image.videoWidth, image.videoHeight] : [image.width, image.height];

  /* ----------------------------------------------------------------- state */

  const surfaces = new Map();
  const loops = new Map();
  const listeners = new Map();
  const times = [];
  let renderer = null;
  let probing = null;
  let verdict = null;
  let lost = false;
  let source = null;

  function emit(name, data) {
    for (const fn of [...(listeners.get(name) || [])]) fn(data);
  }

  function on(name, fn) {
    if (!listeners.has(name)) listeners.set(name, new Set());
    listeners.get(name).add(fn);
    return () => listeners.get(name).delete(fn);
  }

  /* ----------------------------------------------------------------- probe */

  // Rule 1: a context that fails, fails with failIfMajorPerformanceCaveat, or
  // runs on a software renderer means no Kaca 3D. The renderer the probe
  // made is the one every surface shares.
  function make() {
    let made;
    try {
      made = new globalThis.InoriGlassLib.GlassRenderer({ failIfMajorPerformanceCaveat: true });
    } catch {
      return { ok: false, reason: 'context' };
    }
    const gl = made.canvas.getContext('webgl');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info && SOFTWARE.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)))) {
      made.dispose();
      return { ok: false, reason: 'software' };
    }
    adopt(made);
    return { ok: true };
  }

  function adopt(made) {
    renderer = made;
    lost = false;
    source = null;
    // Rule 2: a lost context sends its surfaces to level 2 at once; a
    // restored one takes them back, and the next render uploads again.
    renderer.onContextLost(() => {
      lost = true;
      emit('lost');
    });
    renderer.onContextRestored(() => {
      lost = false;
      source = null;
      emit('restored');
    });
  }

  // Runs once per page; the verdict is kept for the browser session, so
  // other tabs and later pages only make their renderer. fresh: this call
  // found it out (a cached failure is not news).
  function probe({ again = false } = {}) {
    if (again) release();
    probing ||= (async () => {
      const cached = again ? null : await Inori.send({ type: 'INORI_SESSION_GET', key: PROBE_KEY });
      const known = cached?.ok && typeof cached.value?.ok === 'boolean' ? cached.value : null;
      if (known && !known.ok) return verdict = { ok: false, reason: known.reason, fresh: false };
      const result = make();
      if (!known || !result.ok) Inori.send({ type: 'INORI_SESSION_SET', key: PROBE_KEY, value: result });
      return verdict = { ...result, fresh: !known || !result.ok };
    })();
    return probing;
  }

  // Frees the renderer and its context when Kaca 3D is off; the next probe
  // makes another from the cached verdict.
  function release() {
    for (const el of [...surfaces.keys()]) detach(el);
    renderer?.dispose();
    renderer = null;
    probing = null;
    verdict = null;
    lost = false;
    times.length = 0;
  }

  /* --------------------------------------------------------------- drawing */

  // One render of a surface into its canvas. false when it cannot be drawn:
  // a surface fed by video that no longer lies wholly inside it, no picture
  // yet, a lost context, an unreadable source.
  function draw(surface) {
    const { el, scene, canvas } = surface;
    if (!renderer || lost) return false;
    const backdrop = scene.backdrop();
    const rect = el.getBoundingClientRect();
    if (!backdrop || !(rect.width > 0) || !(rect.height > 0)) return false;
    if (scene.video && !inside(rect, backdrop.box)) return false;
    if (source !== backdrop.image) {
      source = renderer.setSource(backdrop.image) ? backdrop.image : null;
      if (!source) return false;
    }
    const [imageWidth, imageHeight] = sizeOf(backdrop.image);
    if (!(imageWidth > 0) || !(imageHeight > 0)) return false;
    const params = scene.params();
    // A scaled host draws its corners scaled too.
    const scale = el.offsetWidth > 0 ? rect.width / el.offsetWidth : 1;
    const dpr = el.ownerDocument.defaultView?.devicePixelRatio || 1;
    const options = renderOptions({ ...params, radius: params.radius * scale }, rect, dpr);
    options.sourceRect = sourceRect(rect, backdrop.box, imageWidth, imageHeight);
    const result = renderer.render(options);
    if (!result) return false;
    const width = Math.max(1, Math.round(rect.width * result.dpr)), height = Math.max(1, Math.round(rect.height * result.dpr));
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    if (!surface.context) {
      surface.context = canvas.getContext('2d');
      surface.context.globalCompositeOperation = 'copy';
    }
    // The surface sits in the middle of the output, inside the shadow pad.
    const sw = rect.width * result.dpr, sh = rect.height * result.dpr;
    surface.context.drawImage(renderer.canvas, (result.width - sw) / 2, (result.height - sh) / 2, sw, sh, 0, 0, width, height);
    return true;
  }

  // Every surface over a video frame, timed as one frame (rule 4). A
  // surface it cannot draw any more is handed back to glass.js.
  function frame(video) {
    const begun = performance.now();
    let drawn = false;
    const undrawn = [];
    for (const surface of surfaces.values()) {
      if (surface.scene.video !== video) continue;
      if (draw(surface)) drawn = true;
      else undrawn.push(surface.el);
    }
    if (drawn) record(performance.now() - begun);
    for (const el of undrawn) emit('undrawn', el);
  }

  function record(ms) {
    times.push(ms);
    if (times.length > FRAMES.window) times.shift();
    if (times.length === FRAMES.window && percentile95(times) > FRAMES.p95Ms) {
      times.length = 0;
      emit('slow');
    }
  }

  // requestVideoFrameCallback runs only while frames arrive: a paused video
  // and a hidden tab stop it by themselves.
  function follow(video) {
    if (!video || loops.has(video)) return;
    const loop = { handle: 0, last: -Infinity };
    const tick = now => {
      loop.handle = video.requestVideoFrameCallback(tick);
      if (now - loop.last < FRAMES.gapMs) return;
      loop.last = now;
      frame(video);
    };
    loop.handle = video.requestVideoFrameCallback(tick);
    loops.set(video, loop);
  }

  function unfollow(video) {
    const loop = loops.get(video);
    if (!loop) return;
    video.cancelVideoFrameCallback(loop.handle);
    loops.delete(video);
  }

  // The canvas goes in after the scrim and the cover light, so it paints
  // over the light and under the scrim.
  function place(surface) {
    const { el, canvas } = surface;
    if (canvas.parentNode === el) return;
    const before = el.querySelector(':scope > .cover-light') || el.querySelector(':scope > .scrim');
    if (before) before.after(canvas);
    else el.prepend(canvas);
  }

  /* ------------------------------------------------------------------- API */

  // Draws a surface now; false when it cannot be drawn, and it stays (or
  // goes back to) level 2. The canvas joins the surface only once drawn.
  function attach(el, scene) {
    if (!renderer || lost || !el || !scene) return false;
    let surface = surfaces.get(el);
    if (!surface) {
      const canvas = el.ownerDocument.createElement('canvas');
      canvas.className = 'glass-3d';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = CANVAS_STYLE;
      surface = { el, scene, canvas, context: null, frame: 0 };
      surfaces.set(el, surface);
    }
    const before = surface.scene.video;
    surface.scene = scene;
    if (before && before !== scene.video) unfollowUnused(before);
    if (!draw(surface)) {
      detach(el);
      return false;
    }
    place(surface);
    follow(scene.video);
    return true;
  }

  function unfollowUnused(video) {
    if (![...surfaces.values()].some(surface => surface.scene.video === video)) unfollow(video);
  }

  function detach(el) {
    const surface = surfaces.get(el);
    if (!surface) return;
    surfaces.delete(el);
    if (surface.frame) el.ownerDocument.defaultView?.cancelAnimationFrame(surface.frame);
    surface.canvas.remove();
    if (surface.scene.video) unfollowUnused(surface.scene.video);
    if (!surfaces.size && renderer) {
      renderer.setSource(null);
      source = null;
    }
  }

  // Draws a surface again at the next frame of its window: after a move, a
  // resize or a new look, and for every change of a surface no video feeds.
  function redraw(el) {
    const surface = surfaces.get(el);
    const view = el.ownerDocument.defaultView;
    if (!surface || surface.frame || !view) return;
    surface.frame = view.requestAnimationFrame(() => {
      surface.frame = 0;
      if (surfaces.get(el) === surface && !draw(surface)) emit('undrawn', el);
    });
  }

  // Rule 4 counts from here again: after a step down, or "Coba lagi".
  const resetTiming = () => { times.length = 0; };

  Inori.glass3d = Object.freeze({
    available: () => !!renderer && !lost,
    probe, release, attach, detach, redraw, resetTiming, on,
    stats: () => ({ available: !!renderer && !lost, verdict, lost, surfaces: surfaces.size, frames: times.length,
      p95: percentile95(times), maxMs: times.length ? Math.max(...times) : null }),
    math: Object.freeze({ FRAMES, percentile95, inside, sourceRect, renderOptions }),
  });
})();
