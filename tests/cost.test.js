'use strict';
// Maliyet kalemleri (0.25.0): amortisman, bakım, sabit gider payı, işlem ücreti, kargo payı, vergi; çift sayım ve geçmiş kayıtlar.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { computeUnitCost, priceAnalysis, fixedCosts, overheadHour } = require('../src/main/cost');

const TL = (x) => Math.round(x * 100);
const FIXED = [{ name: 'Kira', kurus: TL(6000) }, { name: 'İnternet', kurus: TL(500) }];

async function setup(settings = {}) {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: TL(4), labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0, target_margin: 40, commission_rate: 0, ...settings });
  const fil = api['filaments.save']({ name: 'PLA', material: 'PLA', color: 'Siyah', price_kg_kurus: TL(500), initial_g: 1000 });
  const product = (o = {}) => api['products.save']({ name: 'Vazo', price_kurus: TL(300), filament_id: fil.id, weight_g: 100, print_minutes: 300, packaging_kurus: 0, ...o });
  const order = (items, o = {}) => api['orders.get'](api['orders.create']({ customer: { first_name: 'Ayşe' }, items, ...o }).id);
  const today = db.value("SELECT date('now','localtime')");
  return { db, api, fil, product, order, today };
}

test('yeni kalemler boşken maliyet ve fiyat eskisi gibidir', () => {
  const p = { weight_g: 100, print_minutes: 300, filament_price_kg_kurus: TL(500), labor_minutes: 10, packaging_kurus: 1000 };
  const s = { electricity_kwh_kurus: 500, default_power_w: 120, machine_hour_kurus: 500, labor_hour_kurus: 15000, default_fail_rate: 5 };
  const b = computeUnitCost(p, s);
  assert.deepEqual([b.maintenance, b.overhead, b.total], [0, 0, 5000 + 300 + 2500 + 2500 + 1000 + 390]);
  assert.deepEqual(priceAnalysis(10000, 20000, 10, 30), { commission: 2000, fee: 0, shipping: 0, vat: 0, tax: 0, total_cost: 12000, profit: 8000, margin: 40, markup: 100, breakeven: 11112, suggested: 16667 });
});

test('bakım ve sabit gider payı baskı süresiyle eklenir; satırların toplamı birim maliyettir', () => {
  const s = { machine_hour_kurus: 400, maintenance_hour_kurus: 150, fixed_costs: JSON.stringify(FIXED), monthly_print_hours: 200, default_fail_rate: 10 };
  assert.equal(overheadHour(s), 3250);
  assert.equal(overheadHour({ ...s, monthly_print_hours: 0 }), 0, 'saat yoksa dağıtılamaz');
  const b = computeUnitCost({ print_minutes: 90 }, s);
  assert.deepEqual([b.machine, b.maintenance, b.overhead, b.fail_reserve], [600, 225, 4875, 83]);
  assert.equal(b.total, 600 + 225 + 4875 + 83);
  assert.deepEqual(fixedCosts('bozuk'), []);
  assert.deepEqual(fixedCosts([{ name: ' Kira ', kurus: '100' }, { name: '', kurus: 0 }, null, { name: 'x', kurus: -5 }]), [{ name: 'Kira', kurus: 100 }, { name: 'x', kurus: 0 }]);
});

test('işlem ücreti, kargo payı, KDV ve gelir vergisi: önerilen fiyat hedef marjı, başabaş fiyatı sıfır kârı verir', () => {
  for (const sale of [{ fee: 250, shipping: 2000 }, { vat: 20 }, { income_tax: 15 }, { fee: 250, shipping: 2000, vat: 20, income_tax: 15 }]) {
    const a = priceAnalysis(29795, 0, 3, 40, sale);
    const at = priceAnalysis(29795, a.suggested, 3, 40, sale);
    assert.ok(Math.abs(at.margin - 40) < 0.02, `${JSON.stringify(sale)} marj ${at.margin}`);
    const zero = priceAnalysis(29795, a.breakeven, 3, 40, sale);
    assert.ok(zero.profit >= -1 && zero.profit <= 1, `${JSON.stringify(sale)} başabaş kârı ${zero.profit}`);
    assert.equal(a.suggested > a.breakeven, true);
    assert.equal(at.profit, a.suggested - at.vat - at.commission - at.fee - at.shipping - at.tax - 29795, 'satırlar kâra eşittir');
  }
  assert.equal(priceAnalysis(100, 0, 50, 60).suggested, null, 'oranlar fiyatı aşıyorsa öneri yoktur');
  assert.equal(priceAnalysis(1000, 500, 0, 0, { income_tax: 20 }).tax, 0, 'zararda vergi yoktur');
});

test('ayarlar ürün maliyetine işler, vergi ancak açılınca düşer; geçersiz değer kaydedilmez', async () => {
  const { api, product } = await setup();
  const p = product();
  assert.equal(p.unit_cost_kurus, TL(50 + 20));
  api['settings.set']({ maintenance_hour_kurus: TL(1), fixed_costs: FIXED, monthly_print_hours: 650, sale_fee_kurus: TL(2), sale_shipping_kurus: TL(20) });
  const q = api['products.get'](p.id);
  assert.equal(q.unit_cost_kurus, TL(50 + 20 + 5 + 50));
  assert.equal(q.analysis.profit, TL(300 - 125 - 2 - 20));
  assert.deepEqual(api['settings.get']().fixed_costs, FIXED);
  assert.equal(api['market.quote']({ product_id: p.id, goal: 'same' }).direct.fixed, TL(22), 'pazar yeriyle karşılaştırma aynı giderleri bilir');
  api['market.saveConfig']({ ...api['market.config']({}), market: 'trendyol', vat: 20, kdv_payer: true, income_tax: 10 });
  assert.equal(api['products.get'](p.id).analysis.vat, 0);
  api['settings.set']({ sale_tax: '1' });
  const t = api['products.get'](p.id).analysis;
  assert.deepEqual([t.vat, t.tax, t.profit], [TL(50), TL(10.3), TL(92.7)]);
  assert.throws(() => api['settings.set']({ maintenance_hour_kurus: '-5' }), /Bakım/);
  assert.throws(() => api['settings.set']({ commission_rate: '100' }), /Komisyon/);
  assert.equal(api['settings.get']().maintenance_hour_kurus, '100');
  // Örnek hesap kaydedilmemiş ayarı kullanır ve hiçbir şey yazmaz
  const x = api['settings.preview']({ settings: { maintenance_hour_kurus: TL(3), fixed_costs: [], sale_tax: '0' }, grams: 100, minutes: 300 });
  assert.deepEqual([x.breakdown.maintenance, x.breakdown.overhead, x.analysis.vat, x.last30.jobs], [TL(15), 0, 0, 0]);
  assert.ok(Math.abs(x.analysis.margin - 40) < 0.02);
  assert.equal(api['settings.get']().maintenance_hour_kurus, '100');
});

test('işlem ücreti siparişe bir kez yazılır; ayar değişse de eski sipariş kendi ücretiyle kalır, pazar yeri siparişine eklenmez', async () => {
  const { api, product, order } = await setup({ commission_rate: 2, sale_fee_kurus: TL(3) });
  const p = product();
  const o = order([{ product_id: p.id, qty: 2 }]);
  assert.deepEqual([o.commission_kurus, o.sale_fee_kurus], [TL(12 + 3), TL(3)]);
  assert.equal(o.profit.profit_kurus, TL(600 - 140 - 15));
  api['settings.set']({ commission_rate: 5, sale_fee_kurus: TL(9) });
  const items = [{ product_id: p.id, qty: 1, id: o.items[0].id }];
  assert.equal(api['orders.cartTotals']({ items, edit_order_id: o.id, commission_rate: o.commission_rate, channel: o.channel }).commission_kurus, TL(6 + 3));
  api['orders.editItems']({ id: o.id, items });
  assert.deepEqual([api['orders.get'](o.id).commission_kurus, api['orders.get'](o.id).sale_fee_kurus], [TL(9), TL(3)]);
  assert.equal(api['orders.cartTotals']({ items: [{ product_id: p.id, qty: 1 }] }).commission_kurus, TL(15 + 9));
  assert.equal(order([{ product_id: p.id, qty: 1 }], { channel: 'Trendyol' }).sale_fee_kurus, 0);
  assert.equal(api['orders.cartTotals']({ items: [{ product_id: p.id, qty: 1, unit_price_kurus: TL(1) }] }).commission_kurus <= TL(1), true, 'ücret tutarı aşamaz');
});

test('sabit gider hem ürün maliyetinde hem Finans kaydında olsa da kârdan bir kez düşer', async () => {
  const { api, product, order, today } = await setup({ fixed_costs: FIXED, monthly_print_hours: 650 });
  const p = product(); // 5 saat × 10 ₺ = 50 ₺ pay
  order([{ product_id: p.id, qty: 2 }]);
  const sum = () => api['reports.summary']({ from: today, to: today });
  const before = sum();
  assert.deepEqual([before.overhead_in_cost_kurus, before.operating_profit_kurus], [0, TL(600 - 240)], 'gider kaydı yoksa geri eklenecek bir şey yoktur');
  const acc = api['accounts.list']()[0].id;
  const pay = (category, kurus) => api['transactions.add']({ kind: 'gider', category, amount_kurus: kurus, account_id: acc, tx_date: today });
  pay('Kira', TL(60));
  assert.deepEqual([sum().overhead_in_cost_kurus, sum().operating_profit_kurus], [TL(60), TL(360)], 'en çok kaydedilen gider kadar');
  pay('Kira', TL(5940));
  assert.deepEqual([sum().overhead_in_cost_kurus, sum().operating_profit_kurus], [TL(100), TL(360 - 6000 + 100)]);
  pay('Reklam', TL(10));
  assert.equal(sum().overhead_in_cost_kurus, TL(100), 'sabit gider listesinde olmayan kategori etkilemez');
});

test('eski veritabanı açılır: siparişlerin işlem ücreti sıfırdır, tutarları değişmez', async () => {
  const src = path.join(__dirname, '../deneme/ornek-veri/lume.db');
  if (!fs.existsSync(src)) return;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v20-'));
  try {
    fs.copyFileSync(src, path.join(dir, 'lume.db'));
    const db = await Database.open(path.join(dir, 'lume.db'));
    const list = db.all('SELECT sale_fee_kurus, commission_kurus FROM orders');
    assert.ok(list.length > 0);
    assert.ok(list.every((o) => o.sale_fee_kurus === 0));
    db.close();
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
