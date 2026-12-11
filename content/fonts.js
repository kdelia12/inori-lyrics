/* Inori Lyrics: lyric fonts. The look gives each script
   slot (Latin, Jepang, Korea, Cina, and the translation line) a font value:

     'system'          the system stack; nothing to load
     'spidol'          the bundled marker face, Yusei Magic
     'local:<family>'  a font installed on this computer, used by its name
     'file:<id>'       a file imported on the settings page, kept in the
                       song library; its bytes come from the worker
                       (INORI_FONT_GET) as base64, never as a data: URL

   A face declared inside a shadow root is ignored, so faces are added to the
   document that shows the lyrics, and again to the floating window's
   document, which has a font list of its own. Each document keeps its faces.

   appearance.js asks for the Latin slot's font each time it draws a look
   into a document. The look it is drawing (Inori.appearance.current()) comes
   along whole: the other slots get their fonts too, and an imported face
   takes the size of the first slot that draws with it ("Sesuaikan ukuran
   font ini" through FontFace sizeAdjust; installed and bundled fonts are
   sized by the --size-* tokens instead). */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};

  const MARKER = Object.freeze({ family: 'Inori Marker', file: 'fonts/YuseiMagic-Regular.woff', format: 'woff' });
  const FILE_ID = /^f[0-9a-z]{6,12}$/;
  // An installed font's name as the settings keep it: letters,
  // digits and ". _ -", single spaces between words, at most 64 characters.
  const LOCAL_FAMILY = /^[\p{L}\p{N}._-]+(?: [\p{L}\p{N}._-]+)*$/u;
  const SLOTS = Object.freeze(['latin', 'ja', 'ko', 'zh']);
  const SIZE = Object.freeze({ min: 80, max: 120 });

  // A font value of the look as { kind, family?, id? }, or null for anything
  // else ('theme' and 'auto' are choices that resolve to a font value).
  function parse(value) {
    if (value === 'system') return { kind: 'system' };
    if (value === 'spidol') return { kind: 'spidol', family: MARKER.family };
    if (typeof value !== 'string') return null;
    if (value.startsWith('local:')) {
      const family = value.slice(6);
      return [...family].length <= 64 && LOCAL_FAMILY.test(family) ? { kind: 'local', family } : null;
    }
    const id = value.startsWith('file:') ? value.slice(5) : '';
    return FILE_ID.test(id) ? { kind: 'file', id } : null;
  }

  // A slot's size factor (0.8-1.2) as a FontFace sizeAdjust.
  function sizeAdjust(factor) {
    const percent = Number.isFinite(factor) ? Math.round(factor * 100) : 100;
    return `${Math.min(SIZE.max, Math.max(SIZE.min, percent))}%`;
  }

  // The fonts the lyrics draw with: every slot of the look drawn last, plus
  // any other value asked for. sizes: 'file:<id>' → sizeAdjust.
  let wanted = { values: new Set(), sizes: new Map() };

  function follow(value) {
    const fonts = Inori.appearance?.current()?.fonts;
    if (fonts) {
      const sizes = new Map();
      for (const slot of SLOTS) {
        const { value: slotValue, size } = fonts[slot];
        if (parse(slotValue)?.kind === 'file' && !sizes.has(slotValue)) sizes.set(slotValue, sizeAdjust(size));
      }
      wanted = { values: new Set([...SLOTS, 'translation'].map(slot => fonts[slot].value)), sizes };
    }
    wanted.values.add(value);
  }

  // Per document: value → { family: Promise<family | null>, face }. A face
  // that failed is forgotten, so the next request tries again.
  const loaded = new WeakMap();

  function load(value, doc) {
    const font = parse(value);
    if (!font || font.kind === 'system') return Promise.resolve(null);
    if (font.kind === 'local') return Promise.resolve(font.family);
    const View = doc?.defaultView;
    if (!View || typeof View.FontFace !== 'function') return Promise.resolve(null);
    if (!loaded.has(doc)) loaded.set(doc, new Map());
    const faces = loaded.get(doc);
    if (!faces.has(value)) {
      const entry = { face: null, family: null };
      // A face joins the document's list, then loads; one that fails leaves it.
      const join = async face => {
        doc.fonts.add(face);
        try { await face.load(); } catch (error) { doc.fonts.delete(face); throw error; }
        entry.face = face;
        fit(doc);
        return face.family;
      };
      // The marker is a packaged file and joins at once; an imported face
      // joins once its bytes have come from the worker.
      entry.family = (font.kind === 'spidol' ? join(marker(View)) : imported(font.id, View).then(join))
        .catch(error => {
          faces.delete(value);
          console.warn(`Inori Lyrics: the font ${value} did not load`, error);
          return null;
        });
      faces.set(value, entry);
    }
    return faces.get(value).family;
  }

  const marker = View => new View.FontFace(MARKER.family,
    `url("${chrome.runtime.getURL(MARKER.file)}") format("${MARKER.format}")`, { display: 'swap' });

  // Built from the bytes with the whole weight range: a variable font gets
  // its real weights and a static one is drawn as it is, never made bold.
  // A Latin-only font is limited to the Latin ranges, so the
  // other scripts fall through to their own slots.
  async function imported(id, View) {
    const reply = await Inori.send({ type: 'INORI_FONT_GET', id });
    if (reply.ok !== true || typeof reply.base64 !== 'string') {
      throw new Error(reply.error?.message || 'no reply from the extension');
    }
    const descriptors = { weight: '100 900', sizeAdjust: reply.sizeAdjust };
    if (reply.unicodeRange) descriptors.unicodeRange = reply.unicodeRange;
    return new View.FontFace(reply.family, Uint8Array.fromBase64(reply.base64).buffer, descriptors);
  }

  // Imported faces in `doc` take the size the look gives them. A face takes
  // a new sizeAdjust only when it joins the document's font list again.
  function fit(doc) {
    for (const [value, entry] of loaded.get(doc) ?? []) {
      const size = entry.face && wanted.sizes.get(value);
      if (!size || entry.face.sizeAdjust === size) continue;
      entry.face.sizeAdjust = size;
      doc.fonts.delete(entry.face);
      doc.fonts.add(entry.face);
    }
  }

  function prepare(doc) {
    const ready = Promise.all([...wanted.values].map(value => load(value, doc)));
    fit(doc);
    return ready;
  }

  // Resolves the family `value` draws with in `doc` once it has loaded, or
  // null (the system stack, or a font that could not be loaded).
  function ensure(value, doc = document) {
    follow(value);
    prepare(doc);
    return load(value, doc);
  }

  // A new floating window: its document asks for every font in use again.
  const ensurePip = win => prepare(win.document);

  Inori.fonts = Object.freeze({ ensure, ensurePip, parse, sizeAdjust });
})();
