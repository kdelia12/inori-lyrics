/* Inori Lyrics: media bridge, page world.
   Spotify and SoundCloud play through media elements that never join the
   document, so the lyric panel in the isolated world cannot reach them. The
   worker registers this file on those sites, only while their switch is on,
   to run before the site's own scripts. It wraps exactly two things, play()
   and the Audio constructor, to learn which elements play; each wrapper
   returns what the original returns, and a failure of ours never reaches
   the page. It answers the panel's synchronous request with the element
   that is playing, forwards that element's media events, and moves it to a
   lyric line the viewer clicked when that part is loaded already. Nothing
   else of the page is touched: no createElement, no network. */
(() => {
  'use strict';
  if (window.__inoriLyricsMedia) return;
  window.__inoriLyricsMedia = true;

  const REQUEST = 'inori-lyrics:media-request';
  const DATA = 'inori-lyrics:media-data';
  const EVENT = 'inori-lyrics:media';
  const SEEK = 'inori-lyrics:media-seek';
  const FORWARDED = ['play', 'pause', 'seeked', 'ratechange', 'durationchange', 'emptied', 'loadstart', 'ended'];
  const WATCHED = [...FORWARDED, 'playing', 'timeupdate'];
  // An element counts as advancing while its time moved this recently.
  const ADVANCING_MS = 1000;

  // WeakRefs to every element seen, and what is known about each: the order
  // in which it last started (0 before it ever did), when its time last
  // moved, and the time seen then.
  const elements = new Set();
  const known = new WeakMap();
  let starts = 0;
  let current = null;

  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const finite = value => Number.isFinite(value) ? value : 0;
  const announce = type => document.dispatchEvent(new CustomEvent(EVENT, { detail: JSON.stringify({ type }) }));

  function sample(element, info, now) {
    const time = element.currentTime;
    if (time === info.time) return;
    if (info.time !== null && !element.paused) info.movedAt = now;
    info.time = time;
  }
  const advancing = (element, info, now) => !element.paused && !element.ended && now - info.movedAt < ADVANCING_MS;

  // The element the lyrics follow: one that is advancing before one that is
  // not, and among those the one started last.
  function choose() {
    const now = performance.now();
    let best = null;
    let bestMoving = false;
    let bestStart = 0;
    for (const ref of elements) {
      const element = ref.deref();
      if (!element) { elements.delete(ref); continue; }
      const info = known.get(element);
      sample(element, info, now);
      if (!info.started) continue;
      const moving = advancing(element, info, now);
      if ((moving && !bestMoving) || (moving === bestMoving && info.started > bestStart)) {
        best = element; bestMoving = moving; bestStart = info.started;
      }
    }
    return best;
  }

  // Moves to the element choose() names. To the panel the move is a new
  // load (loadstart, then durationchange once the length is known), so it
  // follows one media whichever element plays it. During a request the news
  // waits until the request has returned.
  function follow(later) {
    const next = choose();
    if (!next || next === current) return current;
    current = next;
    const length = Number.isFinite(next.duration) && next.duration > 0;
    const tell = () => { announce('loadstart'); if (length) announce('durationchange'); };
    if (later) setTimeout(tell, 0); else tell();
    return current;
  }

  function onMedia(event) {
    const element = event.currentTarget;
    const info = known.get(element);
    // An element can also start on its own (autoplay).
    if (event.type === 'playing' && !info.started) info.started = ++starts;
    if (follow(false) === element && FORWARDED.includes(event.type)) announce(event.type);
  }

  function adopt(element, started) {
    let info = known.get(element);
    if (!info) {
      info = { started: 0, movedAt: 0, time: null };
      known.set(element, info);
      elements.add(new WeakRef(element));
      for (const type of WATCHED) element.addEventListener(type, onMedia);
    }
    if (started) {
      info.started = ++starts;
      follow(false);
    }
  }

  const nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function play() {
    try { adopt(this, true); } catch { /* Never in the page's way. */ }
    return nativePlay.apply(this, arguments);
  };

  const NativeAudio = window.Audio;
  function Audio(...args) {
    if (!new.target) return NativeAudio.apply(this, args);
    const element = Reflect.construct(NativeAudio, args, new.target === Audio ? NativeAudio : new.target);
    try { adopt(element, false); } catch { /* Never in the page's way. */ }
    return element;
  }
  Audio.prototype = NativeAudio.prototype;
  window.Audio = Audio;

  function snapshot() {
    const element = follow(true);
    const info = element && known.get(element);
    const session = navigator.mediaSession;
    const meta = session && session.metadata;
    return {
      currentTime: element ? finite(element.currentTime) : 0,
      paused: element ? element.paused : true,
      rate: element ? finite(element.playbackRate) || 1 : 1,
      duration: element ? finite(element.duration) : 0,
      advancing: !!element && advancing(element, info, performance.now()),
      playbackState: session ? text(session.playbackState, 20) : 'none',
      metadata: {
        title: text(meta && meta.title, 300), artist: text(meta && meta.artist, 300), album: text(meta && meta.album, 300),
        artwork: Array.from((meta && meta.artwork) || []).slice(0, 8).map(item => ({ src: text(item.src, 2048), sizes: text(item.sizes, 40) })),
      },
    };
  }

  // Answered synchronously: the reply is dispatched before the request's
  // dispatchEvent call returns in the isolated world.
  document.addEventListener(REQUEST, () => {
    let payload = '';
    try { payload = JSON.stringify(snapshot()); } catch { payload = ''; }
    document.dispatchEvent(new CustomEvent(DATA, { detail: payload }));
  });

  // Only inside what is loaded, or a fine correction close to where the
  // element is: a jump past the loaded part stalls SoundCloud's loader, so
  // the panel takes the site's own progress bar for that.
  const NEAR_S = 2;
  function loaded(element, time) {
    const ranges = element.buffered;
    for (let index = 0; index < ranges.length; index++) {
      if (time >= ranges.start(index) && time <= ranges.end(index)) return true;
    }
    return false;
  }
  document.addEventListener(SEEK, event => {
    let time;
    try { time = Number(JSON.parse(event.detail).time); } catch { return; }
    const element = current;
    if (!element || !Number.isFinite(time) || time < 0) return;
    if (!loaded(element, time) && !(Math.abs(time - element.currentTime) <= NEAR_S)) return;
    try { element.currentTime = time; } catch { /* The element refuses while it loads. */ }
  });
})();
