/* Inori Lyrics: player bridge, page world.
   The lyric panel lives in an isolated world and cannot call the YouTube
   player. This file answers "what is the player playing right now" from the
   player's own API: the page text and address lag behind, show the
   advertiser during ads, and lose the video id when YouTube Music leaves the
   player page. The one thing it ever asks the player to do is jump to a
   lyric line the viewer clicked. */
(() => {
  'use strict';
  if (window.__inoriLyricsBridge) return;
  window.__inoriLyricsBridge = true;

  const REQUEST = 'inori-lyrics:player-request';
  const RESPONSE = 'inori-lyrics:player-data';
  const SEEK = 'inori-lyrics:seek';
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const number = value => { const parsed = Number(value); return Number.isFinite(parsed) ? parsed : 0; };

  function read() {
    const player = document.querySelector('#movie_player');
    if (!player || typeof player.getVideoData !== 'function') return null;
    const data = player.getVideoData();
    if (!data || typeof data.video_id !== 'string' || !data.video_id) return null;
    const call = name => {
      try { return typeof player[name] === 'function' ? player[name]() : undefined; } catch { return undefined; }
    };
    const response = call('getPlayerResponse');
    const details = response && response.videoDetails;
    // The player response can still describe the previous video for a moment.
    const sameVideo = !!details && details.videoId === data.video_id;
    const micro = sameVideo && response.microformat
      ? response.microformat.playerMicroformatRenderer || response.microformat.microformatDataRenderer : null;
    return {
      videoId: data.video_id,
      title: text(data.title, 300),
      // YouTube translates titles for the viewer's language; the player
      // response keeps the title the uploader wrote, which is what a lyric
      // catalog knows.
      originalTitle: sameVideo ? text(details.title, 300) : '',
      author: text(data.author, 200),
      duration: number(call('getDuration')),
      currentTime: number(call('getCurrentTime')),
      state: number(call('getPlayerState')),
      rate: number(call('getPlaybackRate')) || 1,
      category: micro ? text(micro.category, 60) : '',
      musicVideoType: sameVideo ? text(details.musicVideoType, 60) : '',
      live: data.isLive === true,
    };
  }

  // A click on a lyric line. Page scripts could send this too, but they can
  // already control the player themselves.
  document.addEventListener(SEEK, event => {
    const seconds = Number(event.detail);
    const player = document.querySelector('#movie_player');
    if (!Number.isFinite(seconds) || seconds < 0 || !player || typeof player.seekTo !== 'function') return;
    if (player.classList.contains('ad-showing')) return;
    try { player.seekTo(seconds, true); } catch { /* The player refuses during transitions. */ }
  });

  // Answered synchronously: the reply is dispatched before the request's
  // dispatchEvent call returns in the isolated world.
  document.addEventListener(REQUEST, () => {
    let payload = '';
    try { const data = read(); if (data) payload = JSON.stringify(data); } catch { payload = ''; }
    document.dispatchEvent(new CustomEvent(RESPONSE, { detail: payload }));
  });
})();
