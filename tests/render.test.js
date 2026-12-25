'use strict';
// Sürüm 0.28.0 — yavaş bağlantıda sayfalar arasında hızlı geçiş: geç gelen eski sayfa yenisinin üstüne yazmamalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

/** core.js'i küçük bir sahte sayfada açar; yalnız sayfa çizme bölümü denenir. */
function open() {
  const el = () => ({
    children: [], parent: null, _html: '', scrollTop: 0, listeners: {},
    get innerHTML() { return this._html + this.children.map((c) => c.innerHTML).join(''); },
    set innerHTML(v) { this.children.forEach((c) => { c.parent = null; }); this.children = []; this._html = v; },
    get firstElementChild() { return this.children[0] || null; },
    replaceChildren(...c) { this.innerHTML = ''; this.children = c; c.forEach((x) => { x.parent = this; }); },
    get isConnected() { return this === view || !!(this.parent && this.parent.isConnected); },
    contains() { return false; }, addEventListener() {}, querySelectorAll: () => [], querySelector: () => null,
  });
  const view = el();
  const document = { getElementById: () => view, createElement: el, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, documentElement: { dataset: {} }, activeElement: null };
  const window = { lume: { api: async () => ({ ok: true, data: {} }), sys: async () => ({ ok: true }) }, addEventListener() {} };
  const ctx = { window, document, location: { hash: '' }, console: { error() {} }, setInterval, clearInterval, setTimeout, clearTimeout, Intl, HTMLImageElement: class {}, localStorage: { getItem: () => null }, crypto: globalThis.crypto };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js/core.js'), 'utf8'), ctx);
  return { L: window.L, view, go: (h) => { ctx.location.hash = h; return window.L.render(); } };
}
const gate = () => { let open_; const p = new Promise((r) => { open_ = r; }); return { p, open: open_ }; };

test('yavaş gelen sayfa, sonra açılan sayfanın üstüne yazmaz; hatası da ekrana çıkmaz', async () => {
  const { L, view, go } = open();
  const slow = gate(); const broken = gate();
  L.pages.panel = async (v) => { await slow.p; v.innerHTML = 'PANEL'; };
  L.pages.bozuk = async () => { await broken.p; throw new Error('geç gelen hata'); };
  L.pages.musteriler = async (v) => { v.innerHTML = 'MÜŞTERİLER'; };
  const a = go('#/panel'); const b = go('#/bozuk');
  await go('#/musteriler');
  slow.open(); broken.open(); await Promise.all([a, b]);
  assert.equal(view.innerHTML, 'MÜŞTERİLER');
});

test('yerinde yenileme sayfayı silmeden günceller; açık sayfanın hatası görünür', async () => {
  const { L, view, go } = open();
  let n = 0;
  L.pages.panel = async (v) => { n += 1; if (n > 1) assert.equal(v.innerHTML, 'PANEL 1', 'yenilenirken eski içerik durur'); v.innerHTML = `PANEL ${n}`; };
  await go('#/panel');
  await L.render({ quiet: true });
  assert.equal(view.innerHTML, 'PANEL 2');
  L.pages.panel = async () => { throw new Error('sorgu bozuk'); };
  await L.render();
  assert.match(view.innerHTML, /sorgu bozuk/);
});
