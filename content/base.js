/* Inori Lyrics: what every content module shares. A message helper that
   survives a worker restart, small DOM builders, the icon set, and the
   content bus, through which modules hear about songs, lines and
   playback without knowing each other. The options and welcome pages load
   this file too, so nothing runs at load except registration. */
(() => {
  'use strict';
  const Inori = globalThis.Inori = globalThis.Inori || {};
  const I18n = globalThis.InoriI18n;

  I18n.define('base', {
    id: { reloaded: 'Ekstensi diperbarui. Muat ulang halaman ini.' },
    en: { reloaded: 'The extension was updated. Reload this page.' },
  });

  const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
  const dead = () => ({ ok: false, dead: true, error: I18n.t('base.reloaded') });

  // Every reply is an object. A failed call says whether trying again can
  // help: the worker can restart between two requests, which is worth
  // another try; only a reloaded or removed extension is final.
  async function send(message) {
    if (!alive()) return dead();
    try {
      const response = await chrome.runtime.sendMessage(message);
      return response && typeof response === 'object' ? response : { ok: false, retry: true };
    } catch {
      return alive() ? { ok: false, retry: true } : dead();
    }
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  const PATHS = Object.freeze({
    lyrics: ['M6 3v12.5a3.5 3.5 0 1 1-2-3.16V5l14-2v10.5a3.5 3.5 0 1 1-2-3.16V3.3'],
    close: ['m6 6 12 12M18 6 6 18'],
    search: ['M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm5-1.5L21 21'],
    settings: ['M4 7h16M4 17h16M9 4v6M15 14v6'],
    popout: ['M20 10V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h6', 'M14 13h7v7h-7z'],
    subs: ['M3 6h18v12H3z', 'M7 13h4M13 13h4'],
    dock: ['M3 5h18v14H3z', 'M15 5v14'],
    clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7.5V12l3 2'],
    refresh: ['M20 12a8 8 0 1 1-2.34-5.66', 'M20 4v5h-5'],
    notes: ['M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5Z', 'M5 19.5A1.5 1.5 0 0 0 6.5 21H19', 'M9 7.5h6M9 11h4'],
    collapse: ['m6 14.5 6-6 6 6'],
    expand: ['m6 9.5 6 6 6-6'],
  });
  const SVG = 'http://www.w3.org/2000/svg';
  const SVG_ATTRIBUTES = Object.freeze({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.7',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });

  function icon(name) {
    const svg = document.createElementNS(SVG, 'svg');
    for (const [key, value] of Object.entries(SVG_ATTRIBUTES)) svg.setAttribute(key, value);
    for (const data of PATHS[name]) {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', data);
      svg.append(path);
    }
    return svg;
  }

  // The name a control is announced and hovered by.
  function setLabel(node, text) {
    node.title = text;
    node.setAttribute('aria-label', text);
  }

  function button(iconName, action, className = 'icon-button') {
    const node = el('button', className);
    node.type = 'button';
    if (iconName) node.append(icon(iconName));
    node.addEventListener('click', action);
    return node;
  }

  function textButton(className, text, action) {
    const node = el('button', className, text);
    node.type = 'button';
    node.addEventListener('click', action);
    return node;
  }

  // A row of mutually exclusive choices; the pressed one carries
  // aria-pressed. The caller names the group and its options.
  function segmented(values, onPick) {
    const group = el('div', 'segmented');
    group.setAttribute('role', 'group');
    for (const value of values) {
      const option = textButton('', '', () => onPick(value));
      option.dataset.value = value;
      group.append(option);
    }
    return group;
  }

  function markPressed(group, value) {
    for (const option of group.children) option.setAttribute('aria-pressed', String(option.dataset.value === value));
  }

  // Events between content modules. A failing listener is
  // reported and does not keep the others from hearing the event.
  const listeners = new Map();
  const bus = Object.freeze({
    on(name, fn) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name).add(fn);
      return () => listeners.get(name).delete(fn);
    },
    emit(name, data) {
      for (const fn of [...(listeners.get(name) || [])]) {
        try { fn(data); } catch (error) { console.error(error); }
      }
    },
  });

  Object.assign(Inori, { alive, send, el, icon, setLabel, button, textButton, segmented, markPressed, bus });
})();
