/* Per-song colour ("Warna ikut lagu"): each song's colour
   seed lives in its library record as look { seed, source, pinned, at }, so
   a song played again takes its colour at once.

     INORI_SONG_LOOK_GET { key }                        -> { ok, look: { seed, source, pinned } | null }
     INORI_SONG_LOOK_SET { key, seed, source, pinned }  -> { ok } | { ok: false, error }

   seed is { h, c } (LCh hue and chroma), or null for a cover with almost no
   colour, which keeps the theme's accent. source says where the seed came
   from: 'cover', or 'chosen' on the hue strip. A pinned seed is never read
   from the cover again. */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const Core = self.InoriYouTubeCore;
  const SOURCES = Object.freeze(['cover', 'chosen']);
  const MAX_CHROMA = 200;
  const invalid = () => W.util.failure('invalid', InoriI18n.t('worker.invalid'));
  const plainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

  // { h, c } with the hue in 0-360, null for "no colour", undefined when invalid.
  function cleanSeed(value) {
    if (value === null) return null;
    if (!plainObject(value) || !Number.isFinite(value.h) || !Number.isFinite(value.c) || value.c < 0) return undefined;
    return { h: ((value.h % 360) + 360) % 360, c: Math.min(value.c, MAX_CHROMA) };
  }

  W.router.on('INORI_SONG_LOOK_GET', async message => {
    if (!Core.isSongKey(message.key)) return invalid();
    const look = (await W.cache.getSong(message.key))?.look;
    if (!plainObject(look) || !SOURCES.includes(look.source)) return { ok: true, look: null };
    return { ok: true, look: { seed: cleanSeed(look.seed) ?? null, source: look.source, pinned: look.pinned === true } };
  }, { from: 'content' });

  W.router.on('INORI_SONG_LOOK_SET', async message => {
    const seed = cleanSeed(message.seed);
    if (!Core.isSongKey(message.key) || seed === undefined || !SOURCES.includes(message.source)
      || typeof message.pinned !== 'boolean') return invalid();
    return W.cache.patchSong(message.key, { look: { seed, source: message.source, pinned: message.pinned, at: Date.now() } });
  }, { from: 'content' });
})();
