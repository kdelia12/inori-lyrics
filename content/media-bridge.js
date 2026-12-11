/* Inori Lyrics: the client of the page-world media bridge. On
   Spotify and SoundCloud the media elements never join the document, so the
   isolated world cannot reach them; page-media.js, registered in the page
   world while such a site is switched on, answers for them.

     read()          the playing media now, or null when no bridge answers:
                     { currentTime, paused, rate, duration, advancing,
                       playbackState, metadata: { title, artist, album,
                       artwork: [{ src, sizes }] } }
     on(type, fn)    fn(type) for play, pause, seeked, ratechange,
                     durationchange, emptied, loadstart and ended; returns
                     the function that stops it
     seek(seconds)   moves the media there when that part is loaded already

   Replies and events are text the page could also write, so every field is
   checked; at worst a page names another song. Nothing listens until the
   first call, so loading this file touches no document. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};

  const REQUEST = 'inori-lyrics:media-request';
  const DATA = 'inori-lyrics:media-data';
  const EVENT = 'inori-lyrics:media';
  const SEEK = 'inori-lyrics:media-seek';
  const TYPES = new Set(['play', 'pause', 'seeked', 'ratechange', 'durationchange', 'emptied', 'loadstart', 'ended']);
  const STATES = new Set(['none', 'paused', 'playing']);
  const MAX_SECONDS = 2 * 86400;

  const handlers = new Map();
  let reply = '';
  let listening = false;

  const parse = text => {
    if (typeof text !== 'string' || !text || text.length > 16384) return null;
    try {
      const value = JSON.parse(text);
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
    } catch { return null; }
  };
  const text = (value, limit) => typeof value === 'string'
    ? value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, limit) : '';
  const within = (value, low, high, fallback) => Number.isFinite(value) && value >= low && value <= high ? value : fallback;
  const artwork = list => (Array.isArray(list) ? list.slice(0, 8) : []).map(item => {
    const src = text(item?.src, 2048);
    return src.startsWith('https://') ? { src, sizes: text(item.sizes, 40) } : null;
  }).filter(Boolean);

  function listen() {
    if (listening || typeof document === 'undefined') return;
    listening = true;
    document.addEventListener(DATA, event => { reply = typeof event.detail === 'string' ? event.detail : ''; });
    document.addEventListener(EVENT, event => {
      const type = parse(event.detail)?.type;
      if (!TYPES.has(type)) return;
      for (const fn of [...(handlers.get(type) || [])]) {
        try { fn(type); } catch (error) { console.error(error); }
      }
    });
  }

  // The bridge answers synchronously: its reply is in when dispatchEvent returns.
  function read() {
    if (typeof document === 'undefined') return null;
    listen();
    reply = '';
    try { document.dispatchEvent(new CustomEvent(REQUEST)); } catch { return null; }
    const data = parse(reply);
    if (!data) return null;
    const meta = data.metadata && typeof data.metadata === 'object' ? data.metadata : {};
    return {
      currentTime: within(data.currentTime, 0, MAX_SECONDS, 0),
      paused: data.paused !== false,
      rate: within(data.rate, 0.0625, 16, 1),
      duration: within(data.duration, 0, MAX_SECONDS, 0),
      advancing: data.advancing === true,
      playbackState: STATES.has(data.playbackState) ? data.playbackState : 'none',
      metadata: { title: text(meta.title, 300), artist: text(meta.artist, 300), album: text(meta.album, 300),
        artwork: artwork(meta.artwork) },
    };
  }

  function on(type, fn) {
    listen();
    if (!handlers.has(type)) handlers.set(type, new Set());
    handlers.get(type).add(fn);
    return () => { handlers.get(type).delete(fn); };
  }

  function seek(seconds) {
    if (typeof document === 'undefined' || !Number.isFinite(seconds) || seconds < 0) return;
    try { document.dispatchEvent(new CustomEvent(SEEK, { detail: JSON.stringify({ time: seconds }) })); } catch { /* No bridge. */ }
  }

  Inori.mediaBridge = Object.freeze({ read, on, seek });
})();
