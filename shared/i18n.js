/* InoriI18n: interface strings in Indonesian and English. Every file defines
   the strings it shows next to the code that uses them:

     InoriI18n.define('panel', { id: { close: 'Tutup' }, en: { close: 'Close' } });
     InoriI18n.t('panel.close');

   Nested tables become dotted keys. A missing string falls back to English,
   then Indonesian, then the key itself. Pure: no DOM or chrome calls. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.InoriI18n = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';

  const LANGS = Object.freeze(['id', 'en']);
  const strings = { id: Object.create(null), en: Object.create(null) };
  let current = 'id';

  function flatten(prefix, table, into) {
    for (const [key, value] of Object.entries(table)) {
      const name = prefix + '.' + key;
      if (typeof value === 'string') into[name] = value;
      else if (value && typeof value === 'object' && !Array.isArray(value)) flatten(name, value, into);
    }
  }

  // Repeated calls for one namespace add to it; a key defined again wins.
  function define(namespace, tables) {
    if (typeof namespace !== 'string' || !namespace || !tables || typeof tables !== 'object') {
      throw new TypeError('InoriI18n.define(namespace, { id, en })');
    }
    for (const lang of LANGS) {
      if (tables[lang] && typeof tables[lang] === 'object') flatten(namespace, tables[lang], strings[lang]);
    }
  }

  // '{name}' is replaced by vars.name; a placeholder without a value stays.
  function t(key, vars) {
    const text = strings[current][key] ?? strings.en[key] ?? strings.id[key] ?? key;
    if (!vars) return text;
    return text.replace(/\{(\w+)\}/g, (whole, name) => Object.hasOwn(vars, name) ? String(vars[name]) : whole);
  }

  function setLang(lang) {
    if (LANGS.includes(lang)) current = lang;
    return current;
  }

  const lang = () => current;

  // The interface language for a uiLang setting: 'auto' follows the browser.
  function resolve(uiLang, navigatorLanguage) {
    if (LANGS.includes(uiLang)) return uiLang;
    return /^id(?:[-_]|$)/i.test(String(navigatorLanguage ?? '')) ? 'id' : 'en';
  }

  // Keys that exist in one language only.
  function missing() {
    const only = (from, other) => Object.keys(strings[from]).filter(key => !(key in strings[other]));
    return [...only('id', 'en'), ...only('en', 'id')].sort();
  }

  define('common', {
    id: {
      save: 'Simpan', cancel: 'Batal', close: 'Tutup', saved: 'Tersimpan', reset: 'Kembalikan', delete: 'Hapus',
      retry: 'Coba lagi', settings: 'Pengaturan',
      saveError: {
        quota: 'Belum tersimpan: penyimpanan browser penuh. Kosongkan sedikit ruang, lalu coba lagi.',
        blocked: 'Belum tersimpan: pustaka lagu sedang dipakai halaman Inori Lyrics lain. Tutup halaman itu, lalu coba lagi.',
        unknown: 'Belum tersimpan. Coba lagi.',
      },
    },
    en: {
      save: 'Save', cancel: 'Cancel', close: 'Close', saved: 'Saved', reset: 'Reset', delete: 'Delete',
      retry: 'Try again', settings: 'Settings',
      saveError: {
        quota: 'Not saved: the browser storage is full. Free up some space, then try again.',
        blocked: 'Not saved: another Inori Lyrics page is using the song library. Close that page, then try again.',
        unknown: 'Not saved. Try again.',
      },
    },
  });

  return { LANGS, define, t, setLang, lang, resolve, missing };
});
