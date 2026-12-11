/*
 * Derived from liquidglass 1.0.3 (https://github.com/ybouane/liquidglass), MIT License. Copyright (c) ybouane. Modified for Inori Lyrics.
 * The full licence text is in vendor/liquidglass/LICENSE.
 *
 * The WebGL renderer behind "Kaca 3D": liquidglass's GlassRenderer, shaders and defaults, converted once to
 * plain JS. The LiquidGlass class and its page capture are not part of this fork; callers supply what lies
 * behind the glass themselves (a video frame or the cover).
 *
 * API: globalThis.InoriGlassLib = { GlassRenderer, defaults }
 *
 *   const renderer = new GlassRenderer({ failIfMajorPerformanceCaveat })
 *     One WebGL 1 context on a detached canvas that is never attached to a page. Throws when WebGL is
 *     unavailable. Share one renderer per document: Chromium keeps at most 16 live contexts, the host
 *     page's included.
 *
 *   renderer.setSource(source) -> boolean
 *     source: an <img>, <video>, <canvas>, OffscreenCanvas or ImageBitmap, or null to let go of it.
 *     false when the browser forbids reading its pixels (cross-origin without CORS); the source is then
 *     dropped. Images and bitmaps are uploaded once; videos and canvases are read again on every render.
 *     A source without pixels yet (an image still loading, a video before its first frame) is kept.
 *
 *   renderer.render(options) -> { width, height, dpr } | null
 *     Draws one surface into the top-left width x height device pixels of renderer.canvas: the surface
 *     plus defaults.pad CSS px of shadow room on every side. Copy that region out before the next render.
 *     options (omitted ones come from defaults.render):
 *       width, height        surface size in CSS px (required)
 *       dpr                  device pixels per CSS px; lowered when the output would pass the GPU's
 *                            limits, and the value used is returned
 *       sourceRect           { x, y, width, height }: the part of the source behind the surface, in
 *                            source pixels (default: the whole source)
 *       radius, zRadius      corner radius and bevel width in CSS px; radius is at most half the short
 *                            side and zRadius at most radius
 *       refraction, chroma, blur
 *                            bend, colour split and frost per device pixel: the Inori mapping has already multiplied them by dpr, so they are not scaled again here
 *       brightness           multiplies the backdrop by 1 + brightness (-1 or more)
 *       saturation           0 keeps the backdrop's saturation (-1 or more)
 *       tint, tintAmount     [r, g, b] as sRGB components 0-1 (InoriLook's rgb), and 0-1: mixed in
 *                            linear light toward the tint scaled to each pixel's luminance, so the
 *                            luminance stays
 *       shadow               { opacity 0-1, spread CSS px up to 12, offsetY CSS px up to 8 either way }
 *     null when there is no readable source yet (or it is larger than the GPU's texture limit), the
 *     context is lost, the renderer is disposed or an option is not a finite number.
 *
 *   renderer.canvas                 the output canvas
 *   renderer.onContextLost(fn)      called when the GPU context is lost; render returns null until restored
 *   renderer.onContextRestored(fn)  called once the renderer works again
 *     Both return a function that removes the listener.
 *   renderer.dispose()              frees the GPU objects and the context; safe to call twice
 *   renderer.debug                  { sizes: ['WxH', ...], framebuffers }: the cached output sizes (at most
 *                                   defaults.fboSizes) and the framebuffers they hold
 *
 * Changes from liquidglass 1.0.3:
 *   1. The canvas stays detached instead of being added to the page.
 *   2. Blending is off: every pass writes each pixel once. Blending into a cleared region squared the
 *      alpha, which left a grey rim and weakened the shadow.
 *   3. Refraction, chroma and blur work per device pixel and the caller's mapping scales them by dpr;
 *      sizes, radii, the shadow and the 2 px step of the bevel normal are CSS px and scaled here, so a
 *      surface bends the same at dpr 1 and 2.
 *   4. The fixed blue tint became the u_tintRGB uniform with a luminance-preserving mix.
 *   5. zRadius is capped at the corner radius: a wider bevel creases the corners.
 *   6. Output sizes are integers, fit the GPU's limits and share an LRU cache of three FBO sets.
 *   7. Input is checked, nothing renders before a readable source, cross-origin sources are refused,
 *      and context loss and restore have hooks.
 *   8. The shadow is capped and fades out inside the pad, so it never ends in a hard line.
 *   Also removed: edge highlight, specular, fresnel, noise, opacity, the dome bevel, the interior
 *   magnification and the 6% interior brightening (the flat interior now passes the backdrop through
 *   unchanged), and the 2D crop canvas (the source is cropped on the GPU).
 */
(function () {
  'use strict';

  const PAD = 20;
  // Without a limit every new size kept 3 FBOs: 886.8 MB after 301 sizes (pustaka 14).
  const FBO_SIZES = 3;
  const BLUR_ITERATIONS = 6;
  const MAX_SHADOW_SPREAD = 12;
  const MAX_SHADOW_OFFSET = 8;
  const HAVE_CURRENT_DATA = 2;

  // Strength 60 at dpr 1 without frost, and the values fixed for WebGL.
  const defaults = Object.freeze({
    pad: PAD,
    fboSizes: FBO_SIZES,
    render: Object.freeze({
      dpr: 1, radius: 28, zRadius: 21.28, refraction: 0.72, chroma: 0.046, blur: 0,
      brightness: 0, saturation: 0.12, tint: Object.freeze([1, 1, 1]), tintAmount: 0,
      shadow: Object.freeze({ opacity: 0.12, spread: 12, offsetY: 4 }),
    }),
  });

  // One full-target quad serves every pass.
  const VS_QUAD = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

  // Copies the part of the source behind the output; u_scale and u_offset crop it and turn it upright.
  const FS_BLIT = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_scale;
uniform vec2 u_offset;
varying vec2 v_uv;
void main() {
  gl_FragColor = texture2D(u_tex, v_uv * u_scale + u_offset);
}`;

  // 9-tap Gaussian in one direction; run horizontally, then vertically, BLUR_ITERATIONS times.
  const FS_BLUR = `
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_dir;
varying vec2 v_uv;
void main() {
  vec4 s = texture2D(u_tex, v_uv) * 0.227027;
  s += texture2D(u_tex, v_uv + u_dir * 1.0) * 0.194594;
  s += texture2D(u_tex, v_uv - u_dir * 1.0) * 0.194594;
  s += texture2D(u_tex, v_uv + u_dir * 2.0) * 0.121622;
  s += texture2D(u_tex, v_uv - u_dir * 2.0) * 0.121622;
  s += texture2D(u_tex, v_uv + u_dir * 3.0) * 0.054054;
  s += texture2D(u_tex, v_uv - u_dir * 3.0) * 0.054054;
  s += texture2D(u_tex, v_uv + u_dir * 4.0) * 0.016216;
  s += texture2D(u_tex, v_uv - u_dir * 4.0) * 0.016216;
  gl_FragColor = s;
}`;

  // The glass: a rounded slab whose bevel bends the backdrop, with a drop shadow in the pad around it.
  const FS_GLASS = `
precision highp float;

uniform sampler2D u_sharp;
uniform sampler2D u_blurred;
uniform vec2 u_res;
uniform vec2 u_size;
uniform float u_radius;
uniform float u_zRadius;
uniform float u_normalStep;
uniform float u_refract;
uniform float u_chroma;
uniform float u_brightness;
uniform float u_saturation;
uniform vec3 u_tintRGB;
uniform float u_tintAmount;
uniform float u_shadowAlpha;
uniform float u_shadowSpread;
uniform float u_shadowOffY;
uniform float u_shadowFade;

varying vec2 v_uv;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float rrSDF(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + vec2(r);
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2(0.0))) - r;
}

// Half-circle bevel profile: d is the distance inside the edge, zR the bevel width.
float bevelHeight(float d, float zR) {
  if (d <= 0.0) return 0.0;
  if (d >= zR) return zR;
  return sqrt(d * (2.0 * zR - d));
}

vec3 toLinear(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
}

vec3 toSrgb(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  // Pixels from the surface centre, y down as on the page.
  vec2 localPx = (v_uv - 0.5) * u_res * vec2(1.0, -1.0);
  vec2 half_ = u_size * 0.5;
  float sdf = rrSDF(localPx, half_, u_radius);

  if (sdf > 0.0) {
    float d = max(rrSDF(localPx - vec2(0.0, u_shadowOffY), half_, u_radius) - 1.0, 0.0);
    float spread = max(u_shadowSpread, 1.0);
    float outerShadow = exp(-d * d / (spread * spread)) * 0.65;
    float contactShadow = exp(-d * 0.08 / max(spread * 0.04, 0.01)) * 0.35;
    vec2 room = 0.5 * u_res - abs(localPx);
    float fade = smoothstep(1.0, u_shadowFade, min(room.x, room.y));
    gl_FragColor = vec4(0.0, 0.0, 0.0, (outerShadow + contactShadow) * u_shadowAlpha * fade);
    return;
  }

  float mask = 1.0 - smoothstep(-1.5, 0.5, sdf);
  float inside = -sdf;
  float edge = smoothstep(min(half_.x, half_.y) * 0.35, 0.0, inside);

  // Surface normal from the bevel height field; flat (and the normal straight up) past the bevel.
  float e = u_normalStep;
  float hC = bevelHeight(inside, u_zRadius);
  float hR = bevelHeight(-rrSDF(localPx + vec2(e, 0.0), half_, u_radius), u_zRadius);
  float hL = bevelHeight(-rrSDF(localPx - vec2(e, 0.0), half_, u_radius), u_zRadius);
  float hU = bevelHeight(-rrSDF(localPx + vec2(0.0, e), half_, u_radius), u_zRadius);
  float hD = bevelHeight(-rrSDF(localPx - vec2(0.0, e), half_, u_radius), u_zRadius);
  vec2 hGrad = vec2(hR - hL, hU - hD) / (2.0 * e);
  vec3 N = normalize(vec3(-hGrad, 1.0));

  // Biconvex refraction: the light bends entering and leaving the slab, and more where it is thicker.
  float refrPow = 1.0 - 1.0 / 1.5;
  float thickNorm = hC * 2.0 / max(u_zRadius * 2.0, 1.0);
  vec2 exitRefr = hGrad * refrPow;
  vec2 entryRefr = hGrad * refrPow;
  vec2 throughRefr = entryRefr * thickNorm * 0.5;
  vec2 refrPx = (exitRefr + entryRefr + throughRefr) * u_refract * 30.0;
  vec2 pxToUV = vec2(1.0, -1.0) / u_res;
  vec2 base = v_uv + refrPx * pxToUV;

  // Chromatic aberration along the bevel normal.
  vec2 caD = N.xy * u_chroma * 18.0 * (edge * 0.7 + 0.3) * 2.0 * pxToUV;
  vec3 sharp = vec3(
    texture2D(u_sharp, base + caD).r,
    texture2D(u_sharp, base).g,
    texture2D(u_sharp, base - caD).b);
  vec3 blurred = vec3(
    texture2D(u_blurred, base + caD).r,
    texture2D(u_blurred, base).g,
    texture2D(u_blurred, base - caD).b);
  // The rim leans toward the sharp sample so the bend stays crisp under frost.
  vec3 col = mix(sharp, blurred, 1.0 - edge * 0.15);

  col *= 1.0 + u_brightness;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  col = clamp(mix(vec3(lum), col, 1.0 + u_saturation), 0.0, 1.0);

  if (u_tintAmount > 0.0) {
    vec3 lin = toLinear(col);
    vec3 tinted = u_tintRGB * (dot(lin, LUMA) / max(dot(u_tintRGB, LUMA), 0.0001));
    col = toSrgb(clamp(mix(lin, tinted, u_tintAmount), 0.0, 1.0));
  }

  gl_FragColor = vec4(col, mask);
}`;

  const GLASS_UNIFORMS = ['u_sharp', 'u_blurred', 'u_res', 'u_size', 'u_radius', 'u_zRadius', 'u_normalStep', 'u_refract',
    'u_chroma', 'u_brightness', 'u_saturation', 'u_tintRGB', 'u_tintAmount', 'u_shadowAlpha', 'u_shadowSpread',
    'u_shadowOffY', 'u_shadowFade'];

  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
  const toLinear = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

  // Duck-typed rather than instanceof: a source may belong to another document, such as Document
  // Picture-in-Picture, whose element classes are not this window's.
  const isSource = value => !!value && typeof value === 'object' && (typeof value.videoWidth === 'number'
    || typeof value.naturalWidth === 'number' || (typeof value.width === 'number' && typeof value.height === 'number'));
  const isLive = source => typeof source.videoWidth === 'number' || typeof source.getContext === 'function';
  function sourceSize(source) {
    if (typeof source.videoWidth === 'number') return source.readyState >= HAVE_CURRENT_DATA ? [source.videoWidth, source.videoHeight] : [0, 0];
    if (typeof source.naturalWidth === 'number') return source.complete ? [source.naturalWidth, source.naturalHeight] : [0, 0];
    return [source.width, source.height];
  }

  // The options of one render, checked and clamped; null when one is unusable.
  function readOptions(options) {
    if (!options || typeof options !== 'object') return null;
    const base = defaults.render;
    const given = (value, fallback) => value === undefined ? fallback : value;
    const shadow = given(options.shadow, base.shadow);
    const tint = given(options.tint, base.tint);
    if (!shadow || typeof shadow !== 'object' || !tint || tint.length !== 3) return null;
    const read = {
      width: options.width, height: options.height, dpr: given(options.dpr, base.dpr),
      radius: given(options.radius, base.radius), zRadius: given(options.zRadius, base.zRadius),
      refraction: given(options.refraction, base.refraction), chroma: given(options.chroma, base.chroma),
      blur: given(options.blur, base.blur), brightness: given(options.brightness, base.brightness),
      saturation: given(options.saturation, base.saturation), tintAmount: given(options.tintAmount, base.tintAmount),
      red: tint[0], green: tint[1], blue: tint[2],
      shadowOpacity: given(shadow.opacity, base.shadow.opacity), shadowSpread: given(shadow.spread, base.shadow.spread),
      shadowOffsetY: given(shadow.offsetY, base.shadow.offsetY),
    };
    if (!Object.values(read).every(finite) || read.width <= 0 || read.height <= 0 || read.dpr <= 0) return null;
    const rect = options.sourceRect;
    if (rect !== undefined && !(rect && [rect.x, rect.y, rect.width, rect.height].every(finite)
      && rect.width > 0 && rect.height > 0)) return null;
    const radius = clamp(read.radius, 0, Math.min(read.width, read.height) / 2);
    return {
      width: read.width, height: read.height, dpr: read.dpr, sourceRect: rect,
      radius, zRadius: clamp(read.zRadius, 0, radius),
      refraction: Math.max(0, read.refraction), chroma: Math.max(0, read.chroma), blur: Math.max(0, read.blur),
      brightness: Math.max(-1, read.brightness), saturation: Math.max(-1, read.saturation),
      tint: [read.red, read.green, read.blue].map(channel => toLinear(clamp(channel, 0, 1))),
      tintAmount: clamp(read.tintAmount, 0, 1),
      shadowOpacity: clamp(read.shadowOpacity, 0, 1),
      shadowSpread: clamp(read.shadowSpread, 0, MAX_SHADOW_SPREAD),
      shadowOffsetY: clamp(read.shadowOffsetY, -MAX_SHADOW_OFFSET, MAX_SHADOW_OFFSET),
    };
  }

  function createTexture(gl, width, height) {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (width) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return texture;
  }

  function createTarget(gl, width, height) {
    const texture = createTexture(gl, width, height);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, framebuffer };
  }

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error('GlassRenderer: shader does not compile: ' + log);
    }
    return shader;
  }

  function createProgram(gl, fragmentSource, uniformNames) {
    const vertex = compile(gl, gl.VERTEX_SHADER, VS_QUAD);
    const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    // Every program reads the quad from attribute 0, so it is set up once.
    gl.bindAttribLocation(program, 0, 'a_pos');
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error('GlassRenderer: program does not link: ' + log);
    }
    const uniforms = {};
    for (const name of uniformNames) uniforms[name] = gl.getUniformLocation(program, name);
    return { program, uniforms };
  }

  function subscribe(listeners, listener) {
    if (typeof listener !== 'function') throw new TypeError('GlassRenderer: a listener must be a function');
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  // One failing listener must not keep the others from hearing about the context.
  function notify(listeners) {
    for (const listener of [...listeners]) {
      try { listener(); } catch (error) { globalThis.reportError(error); }
    }
  }

  class GlassRenderer {
    #canvas;
    #gl;
    #programs = null;
    #quad = null;
    #sourceTexture = null;
    #maxTexture = 0;
    #maxOutput = 0;
    // 'WxH' -> { width, height, bg, blurA, blurB }, least recently used first.
    #targets = new Map();
    #source = null;
    #sourceWidth = 0;
    #sourceHeight = 0;
    #sourceUploaded = false;
    #lost = false;
    #disposed = false;
    #lostListeners = new Set();
    #restoredListeners = new Set();

    constructor({ failIfMajorPerformanceCaveat = false } = {}) {
      this.#canvas = document.createElement('canvas');
      const gl = this.#canvas.getContext('webgl', {
        alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true,
        failIfMajorPerformanceCaveat: !!failIfMajorPerformanceCaveat,
      });
      if (!gl) throw new Error('GlassRenderer: WebGL is not available');
      this.#gl = gl;
      this.#setUp();
      this.#canvas.addEventListener('webglcontextlost', this.#handleLost);
      this.#canvas.addEventListener('webglcontextrestored', this.#handleRestored);
    }

    get canvas() { return this.#canvas; }

    get debug() {
      let framebuffers = 0;
      for (const target of this.#targets.values()) framebuffers += target.blurA ? 3 : 1;
      return { sizes: [...this.#targets.keys()], framebuffers };
    }

    onContextLost(listener) { return subscribe(this.#lostListeners, listener); }

    onContextRestored(listener) { return subscribe(this.#restoredListeners, listener); }

    setSource(source) {
      if (source !== null && !isSource(source)) {
        throw new TypeError('GlassRenderer: the source must be an image, video, canvas or ImageBitmap');
      }
      if (this.#disposed) return false;
      this.#source = source;
      this.#sourceUploaded = false;
      if (!source || this.#unusable()) return true;
      return this.#upload() !== 'tainted';
    }

    render(options) {
      if (this.#unusable() || !this.#source) return null;
      const o = readOptions(options);
      if (!o) return null;
      if ((isLive(this.#source) || !this.#sourceUploaded) && this.#upload() !== 'ok') return null;

      // Integer output sizes, the dpr lowered as far as the GPU's limits need.
      const fit = Math.min(1, this.#maxOutput / ((o.width + 2 * PAD) * o.dpr), this.#maxOutput / ((o.height + 2 * PAD) * o.dpr));
      const dpr = o.dpr * fit;
      const width = clamp(Math.round((o.width + 2 * PAD) * dpr), 1, this.#maxOutput);
      const height = clamp(Math.round((o.height + 2 * PAD) * dpr), 1, this.#maxOutput);
      const target = this.#target(width, height);
      const gl = this.#gl;
      if (gl.drawingBufferWidth < width || gl.drawingBufferHeight < height) return null;

      // The padded region in source pixels, from the part of the source behind the surface.
      const rect = o.sourceRect || { x: 0, y: 0, width: this.#sourceWidth, height: this.#sourceHeight };
      const perPixelX = rect.width / (o.width * dpr);
      const perPixelY = rect.height / (o.height * dpr);
      const left = rect.x - (width - o.width * dpr) / 2 * perPixelX;
      const top = rect.y - (height - o.height * dpr) / 2 * perPixelY;
      const spanX = width * perPixelX;
      const spanY = height * perPixelY;

      const { blit, blur, glass } = this.#programs;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.bg.framebuffer);
      gl.viewport(0, 0, width, height);
      gl.useProgram(blit.program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.#sourceTexture);
      gl.uniform1i(blit.uniforms.u_tex, 0);
      // The texture holds the source top row first; the targets keep GL's bottom-up rows.
      gl.uniform2f(blit.uniforms.u_scale, spanX / this.#sourceWidth, -spanY / this.#sourceHeight);
      gl.uniform2f(blit.uniforms.u_offset, left / this.#sourceWidth, (top + spanY) / this.#sourceHeight);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      let blurred = target.bg.texture;
      if (o.blur > 0) {
        if (!target.blurA) {
          target.blurA = createTarget(gl, width, height);
          target.blurB = createTarget(gl, width, height);
        }
        const stride = o.blur * 2.5;
        gl.useProgram(blur.program);
        gl.uniform1i(blur.uniforms.u_tex, 0);
        for (let i = 0; i < BLUR_ITERATIONS; i++) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.blurB.framebuffer);
          gl.bindTexture(gl.TEXTURE_2D, blurred);
          gl.uniform2f(blur.uniforms.u_dir, stride / width, 0);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          gl.bindFramebuffer(gl.FRAMEBUFFER, target.blurA.framebuffer);
          gl.bindTexture(gl.TEXTURE_2D, target.blurB.texture);
          gl.uniform2f(blur.uniforms.u_dir, 0, stride / height);
          gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
          blurred = target.blurA.texture;
        }
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, gl.drawingBufferHeight - height, width, height);
      gl.useProgram(glass.program);
      gl.bindTexture(gl.TEXTURE_2D, target.bg.texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, blurred);
      const u = glass.uniforms;
      gl.uniform1i(u.u_sharp, 0);
      gl.uniform1i(u.u_blurred, 1);
      gl.uniform2f(u.u_res, width, height);
      gl.uniform2f(u.u_size, o.width * dpr, o.height * dpr);
      gl.uniform1f(u.u_radius, o.radius * dpr);
      gl.uniform1f(u.u_zRadius, o.zRadius * dpr);
      // 2 CSS px, as liquidglass used at dpr 1: in device px the rim bent harder at dpr 2.
      gl.uniform1f(u.u_normalStep, 2 * dpr);
      gl.uniform1f(u.u_refract, o.refraction);
      gl.uniform1f(u.u_chroma, o.chroma);
      gl.uniform1f(u.u_brightness, o.brightness);
      gl.uniform1f(u.u_saturation, o.saturation);
      gl.uniform3f(u.u_tintRGB, o.tint[0], o.tint[1], o.tint[2]);
      gl.uniform1f(u.u_tintAmount, o.tintAmount);
      gl.uniform1f(u.u_shadowAlpha, o.shadowOpacity);
      gl.uniform1f(u.u_shadowSpread, o.shadowSpread * dpr);
      gl.uniform1f(u.u_shadowOffY, o.shadowOffsetY * dpr);
      // The shadow fades out over the outer 30% of the pad and is zero on the outermost pixel.
      gl.uniform1f(u.u_shadowFade, Math.max(2, PAD * 0.3 * dpr));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return { width, height, dpr };
    }

    dispose() {
      if (this.#disposed) return;
      this.#disposed = true;
      this.#canvas.removeEventListener('webglcontextlost', this.#handleLost);
      this.#canvas.removeEventListener('webglcontextrestored', this.#handleRestored);
      this.#lostListeners.clear();
      this.#restoredListeners.clear();
      this.#source = null;
      const gl = this.#gl;
      if (!this.#lost && !gl.isContextLost()) {
        for (const target of this.#targets.values()) this.#free(target);
        for (const { program } of Object.values(this.#programs)) gl.deleteProgram(program);
        gl.deleteBuffer(this.#quad);
        gl.deleteTexture(this.#sourceTexture);
        // Gives the context slot back now instead of at garbage collection.
        const loseContext = gl.getExtension('WEBGL_lose_context');
        if (loseContext) loseContext.loseContext();
      }
      this.#targets.clear();
    }

    #setUp() {
      const gl = this.#gl;
      this.#programs = {
        blit: createProgram(gl, FS_BLIT, ['u_tex', 'u_scale', 'u_offset']),
        blur: createProgram(gl, FS_BLUR, ['u_tex', 'u_dir']),
        glass: createProgram(gl, FS_GLASS, GLASS_UNIFORMS),
      };
      this.#quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      this.#sourceTexture = createTexture(gl);
      gl.disable(gl.BLEND);
      const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
      this.#maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      this.#maxOutput = Math.min(this.#maxTexture, viewport[0], viewport[1]);
    }

    #unusable() {
      return this.#disposed || this.#lost || this.#gl.isContextLost();
    }

    // Reads the source's current pixels: 'ok', 'empty' while it has none, or 'tainted' when the browser
    // refuses them, which also drops the source.
    #upload() {
      const [width, height] = sourceSize(this.#source);
      if (!(width > 0 && height > 0) || width > this.#maxTexture || height > this.#maxTexture) return 'empty';
      const gl = this.#gl;
      gl.bindTexture(gl.TEXTURE_2D, this.#sourceTexture);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.#source);
      } catch (error) {
        if (!error || error.name !== 'SecurityError') throw error;
        this.#source = null;
        this.#sourceUploaded = false;
        return 'tainted';
      }
      this.#sourceWidth = width;
      this.#sourceHeight = height;
      this.#sourceUploaded = true;
      return 'ok';
    }

    // The FBO set for one output size, made most recently used; the canvas grows to the largest cached size.
    #target(width, height) {
      const key = width + 'x' + height;
      let target = this.#targets.get(key);
      if (target) this.#targets.delete(key);
      else {
        target = { width, height, bg: createTarget(this.#gl, width, height), blurA: null, blurB: null };
        if (this.#targets.size >= FBO_SIZES) {
          const [oldestKey, oldest] = this.#targets.entries().next().value;
          this.#targets.delete(oldestKey);
          this.#free(oldest);
        }
      }
      this.#targets.set(key, target);
      let canvasWidth = 0;
      let canvasHeight = 0;
      for (const cached of this.#targets.values()) {
        canvasWidth = Math.max(canvasWidth, cached.width);
        canvasHeight = Math.max(canvasHeight, cached.height);
      }
      if (this.#canvas.width !== canvasWidth || this.#canvas.height !== canvasHeight) {
        this.#canvas.width = canvasWidth;
        this.#canvas.height = canvasHeight;
      }
      return target;
    }

    #free(target) {
      const gl = this.#gl;
      for (const part of [target.bg, target.blurA, target.blurB]) {
        if (!part) continue;
        gl.deleteFramebuffer(part.framebuffer);
        gl.deleteTexture(part.texture);
      }
    }

    #handleLost = event => {
      // Asks the browser to restore the context; every GPU object died with it.
      event.preventDefault();
      this.#lost = true;
      this.#targets.clear();
      this.#sourceUploaded = false;
      notify(this.#lostListeners);
    };

    #handleRestored = () => {
      try {
        this.#setUp();
      } catch {
        // A context that cannot rebuild the programs stays lost, so its surfaces keep their fallback.
        return;
      }
      this.#lost = false;
      notify(this.#restoredListeners);
    };
  }

  globalThis.InoriGlassLib = Object.freeze({ GlassRenderer, defaults });
})();
