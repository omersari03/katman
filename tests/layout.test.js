'use strict';
// Yazı kayması (0.25.0): boşluksuz uzun adlar (dosya adından gelen ürün adı) kartların dışına taşmamalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const css = fs.readFileSync(path.join(__dirname, '../src/renderer/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
// Seçici ve özellik → değer (aynı seçici birden çok kuralda olabilir, sonuncusu geçerlidir)
const valueOf = (selector, prop) => {
  let v = null;
  for (const [, sel, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!sel.split(',').map((x) => x.trim()).includes(selector)) continue;
    const m = body.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`));
    if (m) v = m[1].trim();
  }
  return v;
};

test('uzun adlar maliyet tablosu, panel listesi, üretim kartı, sipariş ürünü ve pencere başlığında satır içinden bölünür', () => {
  for (const s of ['.cost-table td:first-child', '.bar-list .item > span', '.kcard', '.order-prods > span:last-child', '.modal-head h2', '.prod-cell']) assert.equal(valueOf(s, 'overflow-wrap'), 'anywhere', s);
  assert.equal(valueOf('.cost-table .n', 'white-space'), 'nowrap', 'tutarlar bölünmez');
});

test('sipariş listesi ve detayındaki ürün hücresi bu kuralı kullanır', () => {
  const orders = fs.readFileSync(path.join(__dirname, '../src/renderer/js/pages/orders.js'), 'utf8');
  assert.ok((orders.match(/prod-cell/g) || []).length >= 2);
});

test('Ayarlar → Maliyet ekranındaki her tutar ve oran programın hesabında kullanılır', () => {
  const page = fs.readFileSync(path.join(__dirname, '../src/renderer/js/pages/settings.js'), 'utf8');
  const tab = page.slice(page.indexOf("tabName === 'maliyet'"), page.indexOf("tabName === 'listeler'"));
  const names = [...tab.matchAll(/name: '([a-z_0-9]+)'/g)].map((m) => m[1]).filter((n) => !/^(x|tax)_/.test(n));
  assert.ok(names.includes('machine_price_kurus') && names.includes('maintenance_hour_kurus') && names.includes('monthly_print_hours'));
  const read = (f) => fs.readFileSync(path.join(__dirname, '../src', f), 'utf8');
  const engine = ['main/cost.js', 'main/services.js', 'main/stl.js', 'main/main.js', 'main/slicer.js', 'main/modelservice.js', 'main/advisor.js', 'main/production.js', 'renderer/js/pages/products.js'].filter((f) => fs.existsSync(path.join(__dirname, '../src', f))).map(read).join('\n');
  for (const n of names) assert.ok(engine.includes(n), `${n} hiçbir hesapta kullanılmıyor`);
});
