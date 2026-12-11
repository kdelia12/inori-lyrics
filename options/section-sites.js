/* Settings, Situs: one card per site (InoriSites.SITES) with its switch,
   bound to settings.sites, and for the sites with gaps an honest account of
   what works there and what does not. Spotify carries its
   Beta label. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.sites.' + key, vars);
  // The sites with gaps to own up to; on YouTube and YouTube
  // Music everything works, so their cards say only how complete they are.
  const WITH_LIMITS = new Set(['soundcloud', 'spotify']);

  InoriI18n.define('options', {
    id: {
      sites: {
        title: 'Situs',
        beta: 'Beta',
        use: 'Pakai di {site}',
        reload: 'Setelah dinyalakan, muat ulang tab {site} yang sudah terbuka.',
        worksLabel: 'Yang jalan:',
        limitsLabel: 'Yang belum:',
        youtube: { summary: 'Paling lengkap.' },
        ytmusic: { summary: 'Sama lengkapnya dengan YouTube.' },
        soundcloud: {
          summary: 'Nyala dari awal, tanpa login. Banyak lagunya remix atau cuplikan 30 detik, jadi lirik bersinkron sering tidak ada.',
          works: 'Panel lirik, bilah lirik di atas pemutar, jendela mengambang, dan anotasi.',
          limits: 'Tidak bisa ditempel di samping halaman. Cuplikan 30 detik tidak disinkronkan. Lirik belum berhenti saat ada iklan audio.',
        },
        spotify: {
          summary: 'Beta, mati dari awal. Nyalakan untuk mencoba.',
          works: 'Panel lirik, bilah lirik di atas pemutar, jendela mengambang, dan anotasi. Kalau lirik Spotify sedang dibuka, panel Inori mengecil jadi tombol.',
          limits: 'Sinkron, lompat ke baris, jeda saat iklan, dan lagu dari perangkat lain (waktunya bisa meleset) belum diuji dengan akun sungguhan. Kalau Spotify mengubah halamannya, panel bilang sinkron belum bisa dipakai. Tidak bisa ditempel di samping halaman.',
        },
      },
    },
    en: {
      sites: {
        title: 'Sites',
        beta: 'Beta',
        use: 'Use on {site}',
        reload: 'After switching it on, reload any {site} tab that is already open.',
        worksLabel: 'What works:',
        limitsLabel: 'What does not, yet:',
        youtube: { summary: 'The most complete.' },
        ytmusic: { summary: 'As complete as YouTube.' },
        soundcloud: {
          summary: 'On by default, no sign-in needed. Many tracks are remixes or 30-second previews, so synced lyrics are often missing.',
          works: 'The lyrics panel, the lyrics bar above the player, the floating window, and annotations.',
          limits: 'No docking beside the page. 30-second previews are not synced. Lyrics don’t pause for audio ads yet.',
        },
        spotify: {
          summary: 'Beta, off by default. Switch it on to try it.',
          works: 'The lyrics panel, the lyrics bar above the player, the floating window, and annotations. While Spotify\'s own lyrics are open, the Inori panel shrinks to a button.',
          limits: 'Sync, jumping to a line, pausing for ads, and songs playing on another device (timing may be off) haven’t been tested with a real account. If Spotify changes its page, the panel says sync isn’t available. No docking beside the page.',
        },
      },
    },
  });

  InoriOptions.section({
    id: 'situs', order: 40, title: 'options.sites.title',
    render(container, ctx) {
      const { el } = ctx.ui;
      // Sites the manifest covers run at once when switched on; the others
      // get their scripts with the next load of the page.
      const covered = new Set(chrome.runtime.getManifest().content_scripts.flatMap(entry => entry.matches));
      container.append(...InoriSites.SITES.map(site => {
        const own = key => k(`${site.id}.${key}`);
        const registered = !site.matches.every(pattern => covered.has(pattern));
        return ctx.ui.card({ title: site.label, hint: own('summary'),
          aside: site.beta ? el('span', { className: 'chip chip-note', text: k('beta') }) : null },
        ctx.ui.switchRow({
          label: k('use', { site: site.label }),
          hint: registered ? k('reload', { site: site.label }) : site.hosts[0],
          get: settings => InoriSites.isEnabled(settings, site.id),
          patch: on => ({ sites: { [site.id]: on } }),
        }),
        WITH_LIMITS.has(site.id) ? el('ul', {},
          el('li', {}, el('strong', { text: k('worksLabel') }), ' ', own('works')),
          el('li', {}, el('strong', { text: k('limitsLabel') }), ' ', own('limits'))) : null);
      }));
    },
  });
})();
