/* Imported fonts for the pages that draw lyrics. A font file
   lives in the song library (store 'fonts') on the extension's origin,
   which a content script cannot open, so a tab asks for one by id and gets
   its bytes as base64 in the reply: about 27 M characters for the largest
   file the settings page accepts, well under the 64 MiB message limit.

     INORI_FONT_GET { id } → { ok, base64, family, unicodeRange?, sizeAdjust }
     INORI_FONT_LIST       → { ok, fonts: [{ id, name, family, fileName, type, size, coverage, addedAt }] }

   family is the name the lyric font stacks use (shared/look.js). A font
   with Latin letters only is limited to the Latin ranges, so Japanese,
   Korean and Chinese text falls through to the fonts of their own slots.
   sizeAdjust is the size of the first slot that draws with the
   font ("Sesuaikan ukuran font ini"). */
(() => {
  'use strict';
  const W = self.InoriWorker;
  const FONT_ID = /^f[0-9a-z]{6,12}$/;
  const LATIN_RANGE = 'U+0000-024F, U+0300-036F, U+1E00-1EFF, U+2000-206F, U+20A0-20CF, U+2100-214F';
  const CJK_SLOTS = ['ja', 'ko', 'zh'];

  InoriI18n.define('worker', {
    id: { fonts: { missing: 'Font ini sudah tidak ada di pustaka.' } },
    en: { fonts: { missing: 'This font is no longer in the library.' } },
  });

  const latinOnly = coverage => coverage?.latin === true && !CJK_SLOTS.some(slot => coverage[slot] === true);

  // A slot left on 'auto' draws with the Latin font at the Latin size, so
  // the first slot naming the font decides.
  function sizeAdjust(font, id) {
    const value = 'file:' + id;
    const slot = font.lyric === value ? 'latin' : CJK_SLOTS.find(name => font[name] === value);
    return `${font.size?.[slot] ?? 100}%`;
  }

  // The library's answer, or { ok: false, error } in the words the pages show.
  async function fromLibrary(read) {
    try { return await read(await InoriLibrary.open()); } catch (error) {
      return { ok: false, error: W.library.describe(error) };
    }
  }

  W.router.on('INORI_FONT_GET', message => {
    const id = message.id;
    if (typeof id !== 'string' || !FONT_ID.test(id)) return W.util.failure('invalid', InoriI18n.t('worker.invalid'));
    return fromLibrary(async library => {
      const font = await library.getFont(id);
      if (!font) return W.util.failure('missing', InoriI18n.t('worker.fonts.missing'));
      const bytes = new Uint8Array(await font.bytes.arrayBuffer());
      return {
        ok: true, base64: bytes.toBase64(), family: `Inori Font ${id}`,
        ...(latinOnly(font.coverage) ? { unicodeRange: LATIN_RANGE } : {}),
        sizeAdjust: sizeAdjust(W.settings.current().look.font, id),
      };
    });
  }, { from: 'any' });

  W.router.on('INORI_FONT_LIST', () => fromLibrary(async library => ({ ok: true, fonts: await library.listFonts() })),
    { from: 'any' });
})();
