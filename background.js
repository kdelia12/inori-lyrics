/* Inori Lyrics: the extension's service worker. Credentials never enter page
   context. Each part lives in worker/ and registers itself on load; the two vendor providers export through a CommonJS shim. */
'use strict';
importScripts(
  'shared/i18n.js', 'shared/settings.js', 'shared/sites.js', 'shared/library.js', 'shared/ai-providers.js',
  'core.js');
globalThis.module = { exports: {} };
importScripts('vendor/google-latin.js');
self.InoriGoogleLatin = globalThis.module.exports;
globalThis.module = { exports: {} };
importScripts('vendor/deepl.js');
self.InoriDeepL = globalThis.module.exports;
delete globalThis.module;
importScripts(
  'worker/base.js', 'worker/store.js', 'worker/net.js', 'worker/cache.js', 'worker/settings.js',
  'worker/ai.js', 'worker/enrich.js', 'worker/lyrics.js', 'worker/genius.js', 'worker/shared-import.js',
  'worker/library.js', 'worker/sites.js', 'worker/look.js', 'worker/fonts.js', 'worker/router.js');
