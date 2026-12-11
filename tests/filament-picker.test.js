'use strict';
// Sürüm 0.16.4 — ürün formundaki filament seçicisi. Gerçek core.js + products.js, küçük bir sahte DOM ile çalışır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const win = { addEventListener() {} };
const ctx = vm.createContext({ window: win, console, setTimeout, Intl, Event: class { constructor(type) { this.type = type; } }, document: { addEventListener() {} } });
const JS = path.join(__dirname, '../src/renderer/js');
for (const f of ['core.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
const L = win.L;

// Seçiciyi bağlar; kutuların görünen değerini ve renk düğmelerini okuyup kullanan yardımcılar döner
function mount(filaments, selectedId) {
  const el = () => ({ innerHTML: '', textContent: '', classes: new Set(), scrollIntoView() {}, get classList() { return { add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c) }; } });
  const parts = { material: el(), brand: el(), feature: el(), colors: el(), info: el() };
  const pick = L.filamentPicker(filaments, selectedId);
  const hidden = { value: pick.html.match(/name="filament_id" value="([^"]*)"/)[1], changes: 0, dispatchEvent() { this.changes++; } };
  let buttons = [];
  const box = {
    querySelector: (s) => (s === '[name=filament_id]' ? hidden : parts[s.match(/data-fp=(\w+)/)[1]]),
    querySelectorAll: () => (buttons = [...parts.colors.innerHTML.matchAll(/data-fid="(\d+)"/g)].map((m) => ({ dataset: { fid: m[1] } }))),
  };
  const api = pick.bind({ querySelector: () => box });
  return {
    api, hidden, parts,
    shown: () => ['material', 'brand', 'feature'].map((k) => { const m = parts[k].innerHTML.match(/ selected>([^<]*)</); return m ? m[1] : parts[k].innerHTML.match(/<option value="">([^<]*)</)[1]; }),
    filter: (k, value) => parts[k].onchange({ target: { value } }),
    click: (id) => buttons.find((b) => b.dataset.fid === String(id)).onclick(),
    ids: () => buttons.map((b) => Number(b.dataset.fid)),
    save: () => { api.check(); return hidden.value ? Number(hidden.value) : null; }, // Kaydet'in yaptığı sıra
  };
}

const F = (id, brand, material, feature, color) => ({ id, name: `F${id}`, brand, material, feature, color, active: 1, stock_g: 1000, price_kg_kurus: 50000 });
const LIST = [F(1, 'Filamix', 'PLA', 'Hyper', 'Beyaz'), F(2, 'Filamix', 'PLA', 'Hyper', 'Siyah'), F(3, 'Filamix', 'PLA', '', 'Gri'), F(4, 'eSUN', 'PETG', '', 'Şeffaf'), F(5, 'eSUN', 'PETG', 'CF', 'Siyah')];

test('filtre seçilip renk seçilmeden kaydetme engellenir, Renk alanı vurgulanır', () => {
  const p = mount(LIST, null);
  assert.equal(p.save(), null); // hiçbir kutu seçili değilse filamentsiz ürün kaydedilebilir
  p.filter('material', 'PLA');
  assert.deepEqual(p.ids().sort(), [1, 2, 3]);
  assert.throws(() => p.save(), { message: 'Filament seçilmedi: Renk satırından bir renge tıklayın.' });
  assert.ok(p.parts.colors.classes.has('invalid'));
  p.click(2);
  assert.ok(!p.parts.colors.classes.has('invalid'));
  assert.equal(p.save(), 2);
  assert.match(p.parts.colors.innerHTML, /data-fid="2" aria-pressed="true"[^]*?Seçili/);
  assert.equal(p.parts.colors.innerHTML.match(/fil-sel-tag/g).length, 1);
});

test('kaydedilen ürün yeniden açılınca üç kutu doğru değerleri gösterir', async () => {
  const api = createServices(await Database.open(null));
  const add = (o) => api['filaments.save']({ price_kg_kurus: 50000, initial_g: 1000, ...o }).id;
  const hyper = add({ name: 'A', brand: 'Filamix', material: 'PLA', feature: 'Hyper', color: 'Beyaz' });
  add({ name: 'B', brand: 'Filamix', material: 'PLA', feature: 'Hyper', color: 'Siyah' });
  const duz = add({ name: 'C', brand: 'eSUN', material: 'PETG', color: 'Gri' });
  add({ name: 'D', brand: 'eSUN', material: 'PETG', color: 'Mavi' });
  const list = api['filaments.list']({ includeInactive: true });
  for (const [fid, want] of [[hyper, ['PLA', 'Filamix', 'Hyper']], [duz, ['PETG', 'eSUN', 'Standart (özellik yok)']]]) {
    const form = mount(list, null);
    form.filter('material', want[0]);
    form.click(fid);
    const saved = api['products.save']({ name: 'Ürün ' + fid, price_kurus: 10000, filament_id: form.save(), weight_g: 10, print_minutes: 10 });
    const again = mount(list, api['products.get'](saved.id).filament_id);
    assert.deepEqual(again.shown(), want);
    assert.equal(again.save(), fid);
  }
});

test('filApi.set üç kutuyu doldurur; boş değer hepsini temizler', () => {
  const p = mount(LIST, null);
  p.api.set(4);
  assert.deepEqual(p.shown(), ['PETG', 'eSUN', 'Standart (özellik yok)']);
  assert.equal(p.save(), 4);
  p.api.set(null);
  assert.deepEqual(p.shown(), ['Tümü', 'Tüm markalar', 'Tüm özellikler']);
  assert.equal(p.save(), null);
});

test('filtre tek filamente inince o seçilir ve form haberdar edilir', () => {
  const p = mount(LIST, null);
  p.filter('material', 'PETG');
  assert.equal(p.hidden.value, '');
  p.filter('feature', 'CF');
  assert.equal(p.save(), 5);
  assert.equal(p.hidden.changes, 1);
});

test('filtre seçili filamenti dışarıda bırakırsa eski seçim gizlice kaydedilmez', () => {
  const p = mount(LIST, 1);
  p.filter('material', 'PETG');
  assert.equal(p.hidden.value, '');
  assert.throws(() => p.save(), /Filament seçilmedi/);
});

test('filament kaldırılabilir: seçim kaldırılıp kutular Tümü yapılınca otomatik seçim araya girmez', () => {
  const p = mount(LIST, 5);
  p.click(5);
  for (const k of ['feature', 'brand', 'material']) p.filter(k, '');
  assert.equal(p.save(), null);
});
