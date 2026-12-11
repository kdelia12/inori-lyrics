/* Settings, Bantuan: how the panel is used and the keyboard shortcuts, with
   the keys the browser has actually assigned (chrome.commands.getAll). */
(function () {
  'use strict';
  const { t } = InoriI18n;
  const k = (key, vars) => t('options.help.' + key, vars);
  // In the order the shortcuts are listed; manifest command names.
  const COMMANDS = Object.freeze(['toggle-lyrics', 'toggle-research', 'lyrics-later', 'lyrics-sooner']);
  const KEY_NAMES = Object.freeze({ Comma: ',', Period: '.' });

  InoriI18n.define('options', {
    id: {
      help: {
        title: 'Bantuan',
        panelTitle: 'Di panel',
        jump: 'Klik baris lirik untuk melompat ke bagian lagu itu. Tombol jam mengatur setelan waktu untuk tiap video.',
        move: 'Geser judul panel untuk memindahkannya, klik dua kali untuk mengembalikan. Di mode subtitle, geser teks lirik ke atas atau bawah.',
        shortcutsTitle: 'Pintasan keyboard',
        command: {
          'toggle-lyrics': 'Buka atau tutup panel lirik',
          'toggle-research': 'Buka atau tutup anotasi Genius',
          'lyrics-later': 'Lirik 0,5 detik lebih lambat',
          'lyrics-sooner': 'Lirik 0,5 detik lebih cepat',
        },
        unset: 'Belum diatur',
        change: 'Ganti pintasan di {edge} (Chrome: {chrome}).',
        music: 'Buka YouTube Music',
      },
    },
    en: {
      help: {
        title: 'Help',
        panelTitle: 'In the panel',
        jump: 'Click a lyric line to jump to that part of the song. The clock button adjusts the timing for each video.',
        move: 'Drag a panel’s title bar to move it, and double-click to reset it. In subtitle mode, drag the lyrics up or down.',
        shortcutsTitle: 'Keyboard shortcuts',
        command: {
          'toggle-lyrics': 'Open or close the lyrics panel',
          'toggle-research': 'Open or close Genius annotations',
          'lyrics-later': 'Lyrics 0.5 seconds later',
          'lyrics-sooner': 'Lyrics 0.5 seconds sooner',
        },
        unset: 'Not set',
        change: 'Change them at {edge} (Chrome: {chrome}).',
        music: 'Open YouTube Music',
      },
    },
  });

  // "Alt+Comma" as <kbd>Alt</kbd>+<kbd>,</kbd>.
  function keys(el, shortcut) {
    if (!shortcut) return [k('unset')];
    return shortcut.split('+').flatMap((part, index) => [index ? '+' : null, el('kbd', { text: KEY_NAMES[part] ?? part })]);
  }

  // A sentence with {name} placeholders filled by nodes.
  function compose(text, nodes) {
    return text.split(/(\{\w+\})/).map(part => {
      const name = /^\{(\w+)\}$/.exec(part)?.[1];
      return name && Object.hasOwn(nodes, name) ? nodes[name] : part;
    });
  }

  function shortcutsCard(ctx) {
    const { el } = ctx.ui;
    const list = el('dl', { className: 'shortcuts' });
    chrome.commands.getAll().then(commands => {
      const assigned = new Map(commands.map(command => [command.name, command.shortcut]));
      list.replaceChildren(...COMMANDS.flatMap(name => [
        el('dt', { text: k(`command.${name}`) }),
        el('dd', {}, keys(el, assigned.get(name))),
      ]));
    });
    return ctx.ui.card({ title: k('shortcutsTitle') }, list,
      el('p', { className: 'status-line' }, compose(k('change'), {
        edge: el('code', { text: 'edge://extensions/shortcuts' }),
        chrome: el('code', { text: 'chrome://extensions/shortcuts' }),
      })));
  }

  InoriOptions.section({
    id: 'bantuan', order: 60, title: 'options.help.title',
    render(container, ctx) {
      const { el } = ctx.ui;
      container.append(
        ctx.ui.card({ title: k('panelTitle') }, el('p', { text: k('jump') }), el('p', { text: k('move') })),
        shortcutsCard(ctx),
        ctx.ui.card({}, el('a', { href: 'https://music.youtube.com/', target: '_blank', rel: 'noopener noreferrer', text: k('music') })));
    },
  });
})();
