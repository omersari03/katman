'use strict';
// Sürüm 0.11 — raf stoğu, tabla (çoklu iş), renk kombinasyonlu varyasyon, stok uyarısı, filament alımı → finans, 3MF boyama okuma.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const TL = (x) => Math.round(x * 100);
async function fresh() {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0, stock_tracking: '1' });
  const kahve = api['filaments.save']({ name: 'PLA Kahve', material: 'PLA', color: 'Kahve', price_kg_kurus: TL(500), initial_g: 1000 });
  const beyaz = api['filaments.save']({ name: 'PLA Beyaz', material: 'PLA', color: 'Beyaz', price_kg_kurus: TL(600), initial_g: 1000 });
  const pr = api['printers.save']({ name: 'Y1' });
  return { db, api, kahve, beyaz, pr };
}
const stock = (api, id) => api['filaments.list']().find((f) => f.id === id).stock_g;

test('Raf stoğu: stok için baskı rafa girer, sipariş raftan karşılanır, iptal rafa geri döndürür', async () => {
  const { api, kahve, pr } = await fresh();
  const u = api['products.save']({ name: 'Vazo', price_kurus: TL(200), filament_id: kahve.id, weight_g: 50, print_minutes: 60 });
  const j = api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: u.id, qty: 3 });
  api['jobs.start']({ id: j.id });
  api['jobs.finish']({ id: j.id, grams: 150, minutes: 180 });
  assert.equal(api['products.get'](u.id).stock[0].qty, 3);
  assert.equal(api['products.list']({}).find((p) => p.id === u.id).stock_qty, 3);
  assert.equal(stock(api, kahve.id), 850);

  const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: u.id, qty: 2 }] });
  const it = api['orders.get'](o.id).items[0];
  assert.throws(() => api['orders.fromStock']({ item_id: it.id, qty: 3 }), /en fazla 2/);
  const g = api['orders.fromStock']({ item_id: it.id, qty: 2 });
  assert.equal(g.status, 'uretildi');
  assert.equal(api['products.get'](u.id).stock[0].qty, 1);
  assert.equal(stock(api, kahve.id), 850); // raftan karşılanan için filament düşmez
  api['orders.setStatus']({ id: o.id, status: 'iptal', note: 'vazgeçti' });
  assert.equal(api['products.get'](u.id).stock[0].qty, 3);
  // Elle düzeltme: açıklama zorunlu, eksiye düşemez
  assert.throws(() => api['products.stockMove']({ product_id: u.id, qty: -1 }), /açıklama/);
  assert.throws(() => api['products.stockMove']({ product_id: u.id, qty: -5, note: 'sayım' }), /yeterli/);
  api['products.stockMove']({ product_id: u.id, qty: -1, note: 'kırıldı' });
  assert.equal(api['products.get'](u.id).stock[0].qty, 2);
});

test('Tabla: aynı yazıcıdaki işler birlikte başlar, gram/süre payına göre bölünür; fire hepsini sıraya döndürür', async () => {
  const { api, kahve, beyaz, pr } = await fresh();
  const a = api['products.save']({ name: 'A', price_kurus: TL(10), filament_id: kahve.id, weight_g: 30, print_minutes: 60 });
  const b = api['products.save']({ name: 'B', price_kurus: TL(10), filament_id: beyaz.id, weight_g: 10, print_minutes: 20 });
  const o = api['orders.create']({ customer: { first_name: 'Can' }, items: [{ product_id: a.id, qty: 1 }, { product_id: b.id, qty: 1 }] });
  const [ia, ib] = api['orders.get'](o.id).items;
  const ja = api['jobs.assign']({ item_id: ia.id, printer_id: pr.id, qty: 1 });
  const jb = api['jobs.assign']({ item_id: ib.id, printer_id: pr.id, qty: 1 });
  assert.throws(() => api['jobs.plate']({ ids: [ja.id] }), /en az iki/);
  api['jobs.plate']({ ids: [ja.id, jb.id] });
  api['jobs.start']({ id: jb.id });
  const board = api['production.board']().printers[0].jobs;
  assert.ok(board.every((x) => x.status === 'basiyor'));
  // Fire 20 g → 15 / 5; ikisi de sıraya döner, tabla korunur
  api['jobs.waste']({ id: ja.id, grams: 20, reason: 'Tabla kalktı' });
  assert.equal(stock(api, kahve.id), 985);
  assert.equal(stock(api, beyaz.id), 995);
  api['jobs.start']({ id: ja.id });
  api['jobs.finish']({ id: ja.id, grams: 44, minutes: 100 });
  assert.equal(stock(api, kahve.id), 985 - 33);
  assert.equal(stock(api, beyaz.id), 995 - 11);
  assert.equal(api['orders.get'](o.id).status, 'uretildi');
  assert.equal(api['production.board']().printers[0].status, 'bosta');
  // Tabladan çıkarma: tek iş kalınca tabla dağılır
  const o2 = api['orders.create']({ customer: { first_name: 'Can' }, items: [{ product_id: a.id, qty: 1 }, { product_id: b.id, qty: 1 }] });
  const [x1, x2] = api['orders.get'](o2.id).items;
  const k1 = api['jobs.assign']({ item_id: x1.id, printer_id: pr.id, qty: 1 });
  const k2 = api['jobs.assign']({ item_id: x2.id, printer_id: pr.id, qty: 1 });
  api['jobs.plate']({ ids: [k1.id, k2.id] });
  api['jobs.unplate']({ id: k2.id });
  assert.ok(api['production.board']().printers[0].jobs.every((x) => !x.plate_id));
});

test('Renk kombinasyonlu varyasyon: ek rengin filamenti varyasyona göre değişir', async () => {
  const { api, kahve, beyaz } = await fresh();
  const sari = api['filaments.save']({ name: 'PLA Sarı', material: 'PLA', color: 'Sarı', price_kg_kurus: TL(700), initial_g: 1000 });
  const u = api['products.save']({ name: 'Fincan', price_kurus: TL(100), filament_id: kahve.id, weight_g: 40,
    materials: [{ filament_id: beyaz.id, grams: 10, role: 'renk' }],
    variants: [{ name: 'Kahve-Sarı', materials: [sari.id] }] });
  const v = api['products.get'](u.id).variants[0];
  assert.deepEqual(v.materials, [sari.id]);
  const o = api['orders.create']({ customer: { first_name: 'Ece' }, items: [{ product_id: u.id, variant_id: v.id, qty: 1 }] });
  api['orders.produce']({ item_id: api['orders.get'](o.id).items[0].id, qty: 1 });
  assert.equal(stock(api, sari.id), 990);
  assert.equal(stock(api, beyaz.id), 1000);
  assert.equal(stock(api, kahve.id), 970);
});

test('Stok uyarısı: sepetteki ihtiyaç kullanılabilir filamenti aşarsa eksik gösterilir', async () => {
  const { api, kahve } = await fresh();
  const u = api['products.save']({ name: 'Büyük', price_kurus: TL(100), filament_id: kahve.id, weight_g: 400 });
  assert.equal(api['orders.cartTotals']({ items: [{ product_id: u.id, qty: 2 }] }).shortages.length, 0);
  const t = api['orders.cartTotals']({ items: [{ product_id: u.id, qty: 3 }] });
  assert.equal(t.shortages[0].missing_g, 200);
  const o = api['orders.create']({ customer: { first_name: 'X' }, items: [{ product_id: u.id, qty: 2 }] });
  // Diğer sipariş 800 g ayırdı → 1 adet bile eksik; ama o siparişi düzenlerken kendi rezervi sayılmaz
  assert.equal(api['orders.cartTotals']({ items: [{ product_id: u.id, qty: 1 }] }).shortages[0].missing_g, 200);
  assert.equal(api['orders.cartTotals']({ items: [{ product_id: u.id, qty: 2 }], edit_order_id: o.id }).shortages.length, 0);
});

test('Filament alımı: ödenen tutar girilirse finansa gider yazılır, istenirse kg fiyatı güncellenir', async () => {
  const { api, kahve } = await fresh();
  const acc = api['accounts.list']()[0];
  api['filaments.move']({ filament_id: kahve.id, kind: 'giris', grams: 2000, paid_kurus: TL(1100), account_id: acc.id, update_price: true });
  const tx = api['transactions.list']({}).find((x) => x.category === 'Filament alımı');
  assert.equal(tx.amount_kurus, TL(1100));
  assert.equal(tx.kind, 'gider');
  const f = api['filaments.list']().find((x) => x.id === kahve.id);
  assert.equal(f.price_kg_kurus, TL(550));
  assert.equal(f.stock_g, 3000);
  // Tutarsız giriş finansa yazılmaz
  api['filaments.move']({ filament_id: kahve.id, kind: 'giris', grams: 100 });
  assert.equal(api['transactions.list']({}).filter((x) => x.category === 'Filament alımı').length, 1);
});

test('3MF boyama verisi (PrusaSlicer/Bambu biçimi) çözülür; bağlı gövdeler ayrılır', () => {
  const { decodePaint } = require('../src/main/threemf');
  const { connectedBodies } = require('../src/main/stl');
  // "8" = yaprak, durum 2 (2<<2) → tamamı 2. ekstruder
  const d = decodePaint('8');
  assert.equal(d.get(2), 1);
  // İki ayrı üçgen (ortak köşe yok) → 2 gövde
  const pos = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 5, 5, 6, 5, 5, 5, 6, 5]);
  const r = connectedBodies(pos);
  assert.equal(r.count, 2);
});

test('Model boyama: gövde renkleri hacim payıyla, yüzey boyası kabuk kalınlığıyla grama çevrilir', () => {
  global.L = {};
  require('../src/renderer/js/colorpaint.js');
  const P = global.L.paint;
  // RLE gidiş-dönüş
  const a = new Uint8Array([255, 255, 1, 1, 1, 0]);
  assert.deepEqual([...P.rleDecode(P.rleEncode(a), 6)], [...a]);
  assert.equal(P.rleEncode(new Uint8Array(4).fill(255)), null);
  // İki gövde: hacim 3:1 → 40 g parça 30 / 10 g
  const cd = { labels: new Uint8Array([0, 0, 1, 1]), bodies: [{ vol_mm3: 3000, area_mm2: 10 }, { vol_mm3: 1000, area_mm2: 10 }], paint: [], filamentColors: [] };
  const geo = { n: 4, shell: new Float32Array([100, 100, 100, 100]) };
  const analysis = { part_g: 40, params: { density: 1, weight_factor: 1 } };
  const st = { slots: [{ filament_id: 1 }, { filament_id: 2 }], bodies: [0, 1], user: new Uint8Array(4).fill(255) };
  assert.deepEqual(P.grams(cd, geo, st, analysis), [30, 10]);
  // 1. gövdenin bir yüzeyi 2. renge boyanır: 100 mm³ × 1 g/cm³ = 0,1 g taşınır
  st.user[0] = 1;
  assert.deepEqual(P.grams(cd, geo, st, analysis), [29.9, 10.1]);
  // Toplam her zaman parça gramına eşit
  st.user.fill(1);
  const g = P.grams(cd, geo, st, analysis);
  assert.equal(Math.round((g[0] + g[1]) * 10) / 10, 40);
  // Toplamlar: aynı filament birleşir, adetle çarpılır
  const tot = P.totals([{ qty: 2, color: { slots: [{ filament_id: 5 }, { filament_id: 6 }], grams: [3, 1] } }, { qty: 1, color: { slots: [{ filament_id: 5 }], grams: [4] } }]);
  assert.deepEqual(tot.sort((x, y) => x.filament_id - y.filament_id), [{ filament_id: 5, grams: 10 }, { filament_id: 6, grams: 2 }]);
});
