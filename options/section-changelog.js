/* Settings, Catatan versi: every release in InoriChangelog, newest first, in
   the interface language. */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.changelog.' + key, vars);

  InoriI18n.define('options', {
    id: { changelog: { title: 'Catatan versi', version: 'Versi {version}' } },
    en: { changelog: { title: 'Release notes', version: 'Version {version}' } },
  });

  InoriOptions.section({
    id: 'versi', order: 70, title: 'options.changelog.title',
    render(container, ctx) {
      const { el } = ctx.ui;
      const lang = InoriI18n.lang();
      const day = date => new Date(`${date}T00:00:00`).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en', { dateStyle: 'long' });
      container.append(...InoriChangelog.entries.map(entry => ctx.ui.card(
        { title: k('version', { version: entry.version }), aside: el('span', { className: 'release-date', text: day(entry.date) }) },
        el('ul', {}, (entry[lang] ?? entry.id).map(item => el('li', { text: item }))))));
    },
  });
})();
