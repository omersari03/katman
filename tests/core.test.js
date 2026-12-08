'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices, today } = require('../src/main/services');
const { computeUnitCost, priceAnalysis } = require('../src/main/cost');

async function fresh(file = null) {
  const db = await Database.open(file);
  return { db, api: createServices(db) };
}
const TL = (x) => Math.round(x * 100);

async function seedBasics(api) {
  api['settings.set']({ electricity_kwh_kurus: 500, default_power_w: 120, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0 });
  const fil = api['filaments.save']({ name: 'PLA Siyah', material: 'PLA', price_kg_kurus: TL(450), initial_g: 1000, min_g: 200 });
  const p = api['products.save']({
    name: 'İsimli Anahtarlık', price_kurus: TL(120), filament_id: fil.id, weight_g: 100, support_g: 10, waste_g: 0, print_minutes: 180,
    packaging_kurus: 0, variants: [{ name: 'Kırmızı' }, { name: 'Mavi', price_kurus: TL(130) }],
  });
  return { fil, p };
}

test('Test 4 — filament maliyeti: 100 g + 10 g destek, 450 TL/kg = 49,50 TL', () => {
  const c = computeUnitCost({ weight_g: 100, support_g: 10, waste_g: 0, filament_price_kg_kurus: 45000, print_minutes: 0 }, { default_fail_rate: 0 });
  assert.equal(c.filament, 4950);
});

test('Test 5 — elektrik maliyeti: 120 W, 3 saat, 5 TL/kWh = 1,80 TL', () => {
  const c = computeUnitCost({ print_minutes: 180, power_w: 120 }, { electricity_kwh_kurus: 500, default_fail_rate: 0 });
  assert.equal(c.electricity, 180);
});

test('Maliyet bileşenleri toplamı tutarlı; kâr marjı ve maliyet üstü oran karışmıyor', () => {
  const c = computeUnitCost({ weight_g: 50, print_minutes: 90, labor_minutes: 10, extras_kurus: 300, packaging_kurus: 500, fail_rate: 10, filament_price_kg_kurus: 60000 },
    { electricity_kwh_kurus: 500, machine_hour_kurus: 400, labor_hour_kurus: 12000, default_power_w: 150 });
  assert.equal(c.total, c.filament + c.electricity + c.machine + c.labor + c.extras + c.packaging + c.fail_reserve);
  const a = priceAnalysis(10000, 14286, 0, 30); // 100 TL maliyet, ~142,86 TL fiyat => %30 marj
  assert.ok(Math.abs(a.margin - 30) < 0.01);
  assert.ok(Math.abs(a.markup - 42.86) < 0.01);
  assert.equal(priceAnalysis(10000, 0, 10, 30).suggested, Math.ceil(10000 / 0.6)); // komisyon + marj birlikte
  assert.equal(priceAnalysis(10000, 0, 10, 0).breakeven, Math.ceil(10000 / 0.9));
});

test('Test 1 — ürün kaydı program kapanıp açılınca korunur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-'));
  const file = path.join(dir, 'lume.db');
  let { db, api } = await fresh(file);
  const { p } = await seedBasics(api);
  db.close();
  ({ db, api } = await fresh(file));
  const again = api['products.get'](p.id);
  assert.equal(again.name, 'İsimli Anahtarlık');
  assert.equal(again.price_kurus, 12000);
  assert.equal(again.weight_g, 100);
  assert.equal(again.print_minutes, 180);
  assert.equal(again.variants.length, 2);
  assert.equal(again.unit_cost_kurus, 4950 + 180);
  db.close();
});

test('Test 2 — çok ürünlü, varyasyonlu, indirim ve kargolu sipariş toplamı', async () => {
  const { api } = await fresh();
  const { p } = await seedBasics(api);
  const p2 = api['products.save']({ name: 'Vazo', price_kurus: TL(300) });
  const [kirmizi, mavi] = p.variants;
  const o = api['orders.create']({
    customer: { first_name: 'Ayşe', last_name: 'Yılmaz', phone: '0532 111 22 33', city: 'İzmir', address: 'Alsancak' },
    items: [
      { product_id: p.id, variant_id: kirmizi.id, qty: 2 },               // 2 x 120 = 240
      { product_id: p.id, variant_id: mavi.id, qty: 1, discount_kurus: TL(10) }, // 130 - 10 = 120
      { product_id: p2.id, qty: 1 },                                      // 300
      { name: 'Özel logo isimlik', qty: 1, unit_price_kurus: TL(200), unit_cost_kurus: TL(50) }, // 200
    ],
    order_discount_kurus: TL(60), shipping_kurus: TL(80),
  });
  const g = api['orders.get'](o.id);
  assert.equal(g.items_subtotal_kurus, TL(860));
  assert.equal(g.total_kurus, TL(860 - 60 + 80));
  assert.match(g.order_no, new RegExp(`^SP-${today().slice(0, 4)}-000001$`));
  assert.equal(g.items.length, 4);
  assert.equal(g.ship_city, 'İzmir');
});

test('Test 3 — kısmi ödeme: 1000 TL siparişe 400 TL kapora, sonra kalan', async () => {
  const { api } = await fresh();
  const o = api['orders.create']({ customer: { first_name: 'Ali' }, items: [{ name: 'Set', qty: 1, unit_price_kurus: TL(1000), unit_cost_kurus: 0 }] });
  const acc = api['accounts.list']()[0];
  let g = api['payments.add']({ order_id: o.id, amount_kurus: TL(400), method: 'Nakit', account_id: acc.id });
  assert.equal(g.paid_kurus, TL(400));
  assert.equal(g.balance_kurus, TL(600));
  assert.equal(g.payment_status, 'Kısmi ödendi');
  g = api['payments.add']({ order_id: o.id, amount_kurus: TL(600), method: 'Havale/EFT', account_id: acc.id });
  assert.equal(g.balance_kurus, 0);
  assert.equal(g.payment_status, 'Tamamı ödendi');
  const s = api['reports.summary']({ from: today(), to: today() });
  assert.equal(s.revenue_kurus, TL(1000)); // ciro bir kez sayılır
  assert.equal(s.collected_kurus, TL(1000));
});

test('Test 6/7 — rezerve stok fiziksel stoktan düşmez; üretimde gerçek tüketim düşer', async () => {
  const { api } = await fresh();
  const { fil } = await seedBasics(api);
  const p = api['products.save']({ name: 'Figür', price_kurus: TL(500), filament_id: fil.id, weight_g: 250 });
  const o = api['orders.create']({ customer: { first_name: 'Can' }, items: [{ product_id: p.id, qty: 1 }] });
  let f = api['filaments.list']().find((x) => x.id === fil.id);
  assert.equal(f.stock_g, 1000);
  assert.equal(f.reserved_g, 250);
  assert.equal(f.available_g, 750);
  const item = api['orders.get'](o.id).items[0];
  api['orders.produce']({ item_id: item.id, qty: 1, grams: 270 });
  f = api['filaments.list']().find((x) => x.id === fil.id);
  assert.equal(f.stock_g, 730);
  assert.equal(f.reserved_g, 0);
});

test('Test 8 — başarısız baskı fire olarak bir kez düşer, yeniden üretim ayrıca düşer', async () => {
  const { api } = await fresh();
  const { fil, p } = await seedBasics(api);
  const o = api['orders.create']({ customer: { first_name: 'Deniz' }, items: [{ product_id: p.id, qty: 1 }] });
  const item = api['orders.get'](o.id).items[0];
  let g = api['orders.waste']({ item_id: item.id, grams: 60, reason: 'Warping' });
  assert.equal(g.profit.waste_kurus, Math.round(0.06 * 45000));
  api['orders.produce']({ item_id: item.id, qty: 1 }); // 110 g tahmini
  const f = api['filaments.list']().find((x) => x.id === fil.id);
  assert.equal(f.stock_g, 1000 - 60 - 110);
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 1 }), /En fazla 0/);
});

test('Test 9 — filament fiyatı değişince eski siparişin maliyeti değişmez', async () => {
  const { api } = await fresh();
  const { fil, p } = await seedBasics(api);
  const o1 = api['orders.create']({ customer: { first_name: 'E' }, items: [{ product_id: p.id, qty: 1 }] });
  api['filaments.save']({ ...fil, price_kg_kurus: TL(600) });
  const o2 = api['orders.create']({ customer: { first_name: 'F' }, items: [{ product_id: p.id, qty: 1 }] });
  assert.equal(api['orders.get'](o1.id).items[0].unit_cost_kurus, 4950 + 180);
  assert.equal(api['orders.get'](o2.id).items[0].unit_cost_kurus, 6600 + 180);
  assert.equal(api['orders.get'](o1.id).items[0].cost_snapshot.filament_price_kg_kurus, 45000);
});

test('Test 10 — iptal: rezervasyon serbest kalır, para iadesi ayrıca kaydedilir', async () => {
  const { api } = await fresh();
  const { fil, p } = await seedBasics(api);
  const acc = api['accounts.list']()[0];
  const o = api['orders.create']({ customer: { first_name: 'G' }, items: [{ product_id: p.id, qty: 2 }], initial_payment: { amount_kurus: TL(100), method: 'Nakit', account_id: acc.id } });
  assert.equal(api['filaments.list']().find((x) => x.id === fil.id).reserved_g, 220);
  let g = api['orders.setStatus']({ id: o.id, status: 'iptal', note: 'Müşteri vazgeçti' });
  assert.equal(api['filaments.list']().find((x) => x.id === fil.id).reserved_g, 0);
  assert.equal(g.payment_status, 'İade bekliyor');
  g = api['payments.add']({ order_id: o.id, kind: 'iade', amount_kurus: TL(100), method: 'Nakit', account_id: acc.id });
  assert.equal(g.paid_kurus, 0);
  assert.equal(api['accounts.list']()[0].balance_kurus, 0);
  assert.throws(() => api['orders.setStatus']({ id: o.id, status: 'alindi' }), /yeniden açılamaz/);
  assert.throws(() => api['payments.add']({ order_id: o.id, kind: 'iade', amount_kurus: 1, method: 'Nakit', account_id: acc.id }), /aşamaz/);
});

test('Test 11 — kısmi üretim: 5 adetten 3ü üretildi, 2 bekliyor', async () => {
  const { api } = await fresh();
  const { p } = await seedBasics(api);
  const o = api['orders.create']({ customer: { first_name: 'H' }, items: [{ product_id: p.id, qty: 5 }] });
  const item = api['orders.get'](o.id).items[0];
  const g = api['orders.produce']({ item_id: item.id, qty: 3 });
  assert.equal(g.items[0].produced_qty, 3);
  assert.equal(api.dashboard({}).production.waiting_qty, 2);
});

test('Test 13 — kasa→banka transferi toplam parayı ve geliri değiştirmez', async () => {
  const { api } = await fresh();
  const [kasa, banka] = api['accounts.list']();
  api['transactions.add']({ kind: 'sermaye', amount_kurus: TL(5000), account_id: kasa.id });
  api['transactions.add']({ kind: 'transfer', amount_kurus: TL(1000), account_id: kasa.id, to_account_id: banka.id });
  const acc = api['accounts.list']();
  assert.equal(acc[0].balance_kurus, TL(4000));
  assert.equal(acc[1].balance_kurus, TL(1000));
  const s = api['reports.summary']({ from: today(), to: today() });
  assert.equal(s.revenue_kurus + s.other_income_kurus, 0); // sermaye ve transfer gelir değildir
});

test('Test 14 — aynı sipariş/tahsilat iki kez gönderilirse tek kayıt oluşur', async () => {
  const { api } = await fresh();
  const acc = api['accounts.list']()[0];
  const args = { client_ref: 'abc-1', customer: { first_name: 'I' }, items: [{ name: 'X', qty: 1, unit_price_kurus: 1000, unit_cost_kurus: 0 }] };
  const a = api['orders.create'](args);
  const b = api['orders.create'](args);
  assert.equal(a.id, b.id);
  assert.equal(b.duplicate, true);
  api['payments.add']({ order_id: a.id, client_ref: 'pay-1', amount_kurus: 500, method: 'Nakit', account_id: acc.id });
  api['payments.add']({ order_id: a.id, client_ref: 'pay-1', amount_kurus: 500, method: 'Nakit', account_id: acc.id });
  assert.equal(api['orders.get'](a.id).paid_kurus, 500);
  assert.equal(api['orders.list']({}).length, 1);
});

test('Test 15 — rapor tutarları bağımsız hesapla eşleşir; stok alımı kârı iki kez düşürmez', async () => {
  const { api } = await fresh();
  const acc = api['accounts.list']()[0];
  const mk = (price, cost) => api['orders.create']({ customer: { first_name: 'J' }, items: [{ name: 'Ü', qty: 1, unit_price_kurus: price, unit_cost_kurus: cost }] });
  const o1 = mk(TL(300), TL(100));
  mk(TL(200), TL(50));
  const o3 = mk(TL(500), TL(200));
  api['payments.add']({ order_id: o1.id, amount_kurus: TL(300), method: 'Nakit', account_id: acc.id });
  api['payments.add']({ order_id: o3.id, amount_kurus: TL(100), method: 'Nakit', account_id: acc.id });
  api['orders.setStatus']({ id: o3.id, status: 'iptal' });
  api['payments.add']({ order_id: o3.id, kind: 'iade', amount_kurus: TL(100), method: 'Nakit', account_id: acc.id });
  api['transactions.add']({ kind: 'gider', category: 'Reklam', amount_kurus: TL(40), account_id: acc.id });
  api['transactions.add']({ kind: 'gider', category: 'Filament alımı', amount_kurus: TL(900), account_id: acc.id });
  const s = api['reports.summary']({ from: today(), to: today() });
  assert.equal(s.revenue_kurus, TL(500));
  assert.equal(s.cogs_kurus, TL(150));
  assert.equal(s.gross_profit_kurus, TL(350));
  assert.equal(s.expense_pl_kurus, TL(40));
  assert.equal(s.operating_profit_kurus, TL(310));
  assert.equal(s.collected_kurus, TL(400));
  assert.equal(s.refunds_kurus, TL(100));
  assert.equal(s.expense_all_kurus, TL(940));
  assert.equal(api['accounts.list']()[0].balance_kurus, TL(300 + 100 - 100 - 40 - 900));
  assert.equal(api.dashboard({}).receivables_kurus, TL(200));
});

test('Geçersiz durum geçişleri engellenir; durum geçmişi tutulur', async () => {
  const { api } = await fresh();
  const o = api['orders.create']({ customer: { first_name: 'K' }, items: [{ name: 'X', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  assert.throws(() => api['orders.setStatus']({ id: o.id, status: 'iade' }), /iade edilebilir/);
  api['orders.setStatus']({ id: o.id, status: 'uretimde' });
  api['orders.setStatus']({ id: o.id, status: 'kargoda' });
  const g = api['orders.setStatus']({ id: o.id, status: 'teslim' });
  assert.equal(g.history.length, 4);
  assert.ok(g.shipped_at && g.delivered_at);
  assert.throws(() => api['orders.setStatus']({ id: o.id, status: 'uretimde' }), /yalnızca/);
});

test('Müşteri adresi değişince eski siparişin adresi korunur; telefonla bulunur', async () => {
  const { api } = await fresh();
  const o = api['orders.create']({ customer: { first_name: 'Leyla', phone: '+90 (532) 999 88 77', address: 'Eski adres' }, items: [{ name: 'X', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  const c = api['customers.findByPhone']('05329998877');
  assert.ok(c);
  api['customers.save']({ ...c, address: 'Yeni adres' });
  assert.equal(api['orders.get'](o.id).ship_address, 'Eski adres');
  const o2 = api['orders.create']({ customer: { first_name: 'Leyla', phone: '0532 999 88 77' }, items: [{ name: 'Y', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  assert.equal(api['orders.get'](o2.id).customer_id, c.id);
  assert.equal(api['customers.list']({}).length, 1);
});

test('Negatif stok engellenir; düzeltmede açıklama zorunlu', async () => {
  const { api } = await fresh();
  const f = api['filaments.save']({ name: 'PETG', price_kg_kurus: 50000, initial_g: 100 });
  assert.throws(() => api['filaments.move']({ filament_id: f.id, kind: 'duzeltme', grams: -50 }), /açıklama/);
  assert.throws(() => api['filaments.move']({ filament_id: f.id, kind: 'duzeltme', grams: -150, note: 'sayım' }), /yetersiz/);
  const after = api['filaments.move']({ filament_id: f.id, kind: 'duzeltme', grams: -30, note: 'sayım farkı' });
  assert.equal(after.stock_g, 70);
});

test('Hatalı işlem yarım kayıt bırakmaz (transaction geri alınır)', async () => {
  const { api } = await fresh();
  assert.throws(() => api['orders.create']({ customer: { first_name: 'M' }, items: [{ name: 'X', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }], initial_payment: { amount_kurus: 50, account_id: 999 } }));
  assert.equal(api['orders.list']({}).length, 0);
  assert.equal(api['customers.list']({}).length, 0);
});

test('Filament özelliği (Mat, Silk…) kaydedilir, güncellenir ve boş bırakılabilir', async () => {
  const { api } = await fresh();
  const a = api['filaments.save']({ name: 'Filamix PLA+ Gri Mat', material: 'PLA+', brand: 'Filamix', feature: 'Mat', color: 'Gri', color_hex: '#8a8d91', price_kg_kurus: TL(510), initial_g: 1000, min_g: 200 });
  assert.equal(a.feature, 'Mat');
  assert.equal(a.brand, 'Filamix');
  const b = api['filaments.save']({ ...a, feature: 'Silk' });
  assert.equal(b.feature, 'Silk');
  const c = api['filaments.save']({ ...a, feature: '' });
  assert.equal(c.feature, null);
  const listed = api['filaments.list']().find((f) => f.id === a.id);
  assert.equal(listed.stock_g, 1000);
});

test('Montaj ürünü: birden çok STL parçası adetleriyle kaydedilir; eski tek STL kaydı tek parça olarak okunur', async () => {
  const { db, api } = await fresh();
  const A = (g, min) => ({ width_mm: 50, depth_mm: 40, height_mm: 30, part_g: g, support_g: 2, print_minutes: min, volume_cm3: 10, params: { rotate: 'none' }, warnings: [] });
  const f1 = 'a'.repeat(64) + '.stl', f2 = 'b'.repeat(64) + '.stl';
  const p = api['products.save']({ name: 'Lamba', price_kurus: TL(300), weight_g: 0, support_g: 0, waste_g: 0, print_minutes: 0,
    stl_parts: [{ file: f1, name: 'govde.stl', qty: 1, analysis: A(80, 120) }, { file: f2, name: 'ayak.stl', qty: 4, no_support: true, analysis: A(10, 20) }] });
  assert.equal(p.stl_parts.length, 2);
  assert.deepEqual(p.stl_parts.map((x) => [x.name, x.qty, x.no_support]), [['govde.stl', 1, false], ['ayak.stl', 4, true]]);
  assert.equal(p.stl_file, f1); // eski sürümler ilk parçayı görür
  // kopyalama parçaları da taşır
  const c = api['products.duplicate'](p.id);
  assert.equal(api['products.get'](c.id).stl_parts.length, 2);
  // parça listesi boşaltılınca STL bağlantısı tamamen kalkar
  const e = api['products.save']({ ...p, stl_parts: [] });
  assert.equal(e.stl_parts.length, 0);
  assert.equal(e.stl_file, null);
  // geçersiz girdiler
  assert.throws(() => api['products.save']({ ...p, stl_parts: [{ file: '../x.stl', analysis: A(1, 1) }] }), /Geçersiz STL/);
  assert.throws(() => api['products.save']({ ...p, stl_parts: [{ file: f1, qty: 0, analysis: A(1, 1) }] }), /adedi/);
  // eski kayıt: yalnızca stl_file/stl_analysis dolu
  const old = api['products.save']({ name: 'Eski', price_kurus: TL(10), weight_g: 0, support_g: 0, waste_g: 0, print_minutes: 0, stl_file: f2, stl_name: 'eski.stl', stl_analysis: JSON.stringify(A(5, 5)) });
  const g = api['products.get'](old.id);
  assert.equal(g.stl_parts.length, 1);
  assert.equal(g.stl_parts[0].name, 'eski.stl');
  assert.equal(g.stl_parts[0].qty, 1);
  assert.ok(db);
});
