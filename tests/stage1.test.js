'use strict';
// Aşama 1 düzeltmeleri: kargo/kasa, çift sayım, iade-iptal zararı, komisyon, sipariş düzenleme, kargoya verme.
// Beklenen değerler el ile (bağımsız) hesaplanmıştır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices, today } = require('../src/main/services');
const schema = require('../src/main/schema');

const TL = (x) => Math.round(x * 100);
async function fresh() {
  const db = await Database.open(null);
  return { db, api: createServices(db) };
}
const sum = (api) => api['reports.summary']({ from: today(), to: today() });
const bal = (api, id) => api['accounts.list']().find((a) => a.id === id).balance_kurus;
const custom = (api, price, cost, extra = {}) => api['orders.create']({ customer: { first_name: 'Test' }, items: [{ name: 'Ürün', qty: 1, unit_price_kurus: price, unit_cost_kurus: cost }], ...extra });

test('1 — Kargoya ödenen tutar seçilen kasadan düşer, kârda bir kez sayılır', async () => {
  const { api } = await fresh();
  const [kasa, banka] = api['accounts.list']();
  const o = custom(api, TL(500), TL(200));
  // Kasa seçilmeden kargo ücreti girilemez
  assert.throws(() => api['orders.ship']({ id: o.id, cargo_company: 'Aras Kargo', shipping_cost_kurus: TL(50) }), /hesabını seçin/);
  assert.equal(api['orders.get'](o.id).status, 'alindi'); // hata yarım kayıt bırakmadı
  let g = api['orders.ship']({ id: o.id, cargo_company: 'Aras Kargo', tracking_no: 'AR123', shipping_cost_kurus: TL(50), shipping_account_id: kasa.id });
  assert.equal(g.status, 'kargoda');
  assert.equal(g.tracking_no, 'AR123');
  assert.equal(g.shipping_account_id, kasa.id);
  assert.equal(bal(api, kasa.id), -TL(50));
  let s = sum(api);
  assert.equal(s.cogs_kurus, TL(250)); // 200 maliyet + 50 kargo
  assert.equal(s.expense_pl_kurus, 0); // kargo faaliyet giderine ikinci kez girmez
  assert.equal(s.expense_all_kurus, TL(50)); // ama nakit çıkışıdır
  assert.equal(s.operating_profit_kurus, TL(250)); // 500 − 200 − 50
  // Tutar ve hesap düzeltilir: eski kayıt iptal, yenisi bankadan
  g = api['orders.updateInfo']({ id: o.id, ship: { name: 'Test' }, cargo_company: 'Aras Kargo', tracking_no: 'AR123', shipping_cost_kurus: TL(60), shipping_account_id: banka.id });
  assert.equal(bal(api, kasa.id), 0);
  assert.equal(bal(api, banka.id), -TL(60));
  assert.equal(api['transactions.list']({}).filter((t) => !t.reversed).length, 1);
  s = sum(api);
  assert.equal(s.operating_profit_kurus, TL(240));
  // Hesap seçmeden aynı tutarla kaydetmek mevcut kaydı korur
  api['orders.updateInfo']({ id: o.id, ship: { name: 'Test' }, cargo_company: 'Aras Kargo', shipping_cost_kurus: TL(60) });
  assert.equal(bal(api, banka.id), -TL(60));
  // Siparişe bağlı kargo kaydı Finans'tan iptal edilemez (siparişten düzeltilir)
  const linked = api['transactions.list']({}).find((t) => !t.reversed);
  assert.throws(() => api['transactions.reverse']({ id: linked.id, reason: 'x' }), /kargo ücretidir/);
  // Ücret sıfırlanınca kasaya geri döner
  api['orders.updateInfo']({ id: o.id, ship: { name: 'Test' }, shipping_cost_kurus: 0 });
  assert.equal(bal(api, banka.id), 0);
  // Siparişe bağlı olmayan elle "Kargo" gideri normal gider sayılır
  api['transactions.add']({ kind: 'gider', category: 'Kargo', amount_kurus: TL(30), account_id: kasa.id });
  assert.equal(sum(api).expense_pl_kurus, TL(30));
});

test('2 — Elektrik ve makine bakımı gideri kasadan düşer ama kârdan ikinci kez düşmez', async () => {
  const { api } = await fresh();
  const [kasa] = api['accounts.list']();
  custom(api, TL(300), TL(100));
  api['transactions.add']({ kind: 'gider', category: 'Elektrik', amount_kurus: TL(80), account_id: kasa.id });
  api['transactions.add']({ kind: 'gider', category: 'Makine bakımı', amount_kurus: TL(40), account_id: kasa.id });
  api['transactions.add']({ kind: 'gider', category: 'Kira', amount_kurus: TL(25), account_id: kasa.id });
  assert.equal(bal(api, kasa.id), -TL(145));
  let s = sum(api);
  assert.equal(s.expense_pl_kurus, TL(25));
  assert.equal(s.expense_all_kurus, TL(145));
  assert.equal(s.operating_profit_kurus, TL(300 - 100 - 25));
  assert.equal(s.expenses_by_category.find((e) => e.category === 'Elektrik').in_pl, false);
  // Kullanıcı listeden çıkarırsa gider kâra girer (ayar korunur)
  const list = api['settings.get']().non_pl_categories.filter((c) => c !== 'Elektrik');
  api['settings.set']({ non_pl_categories: list });
  s = sum(api);
  assert.equal(s.expense_pl_kurus, TL(105));
});

test('2b — Güncelleme mevcut ayarları korur, listeye yalnızca eksik kategorileri ekler', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v3-')), 'lume.db');
  const later = schema.migrations.splice(2); // sürüm 2'de bir veritabanı oluştur
  try {
    const old = await Database.open(file);
    old.tx(() => old.run("UPDATE settings SET value=? WHERE key='non_pl_categories'", [JSON.stringify(['Filament alımı', 'Benim kategorim', 'Elektrik'])]));
    old.close();
  } finally { schema.migrations.push(...later); }
  let backups = 0;
  const db = await Database.open(file, { beforeMigrate: () => { backups += 1; } });
  assert.equal(backups, 1); // güncellemeden önce yedek alındı
  const api = createServices(db);
  assert.deepEqual(api['settings.get']().non_pl_categories, ['Filament alımı', 'Benim kategorim', 'Elektrik', 'Makine bakımı', 'Satış komisyonu']);
  db.close();
});

test('3 — İade/iptal edilen siparişin kargo ve malzeme zararı kâr raporunda görünür', async () => {
  const { api } = await fresh();
  const [kasa] = api['accounts.list']();
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const fil = api['filaments.save']({ name: 'PLA', material: 'PLA', price_kg_kurus: TL(500), initial_g: 1000 });
  const p = api['products.save']({ name: 'Vazo', price_kurus: TL(400), filament_id: fil.id, weight_g: 200, packaging_kurus: 0 });
  // Satılan sipariş: 400 ciro, 100 maliyet (200 g × 500 TL/kg)
  custom(api, TL(400), TL(100));
  // İade edilen sipariş: üretildi (200 g = 100 TL), 1 fire (40 g = 20 TL), kargoya 45 TL ödendi, sonra iade
  const r = api['orders.create']({ customer: { first_name: 'İade' }, items: [{ product_id: p.id, qty: 1 }] });
  const item = api['orders.get'](r.id).items[0];
  api['orders.waste']({ item_id: item.id, grams: 40, reason: 'Warping' });
  api['orders.produce']({ item_id: item.id, qty: 1, grams: 200 });
  api['orders.ship']({ id: r.id, shipping_cost_kurus: TL(45), shipping_account_id: kasa.id });
  api['orders.setStatus']({ id: r.id, status: 'iade' });
  // İptal edilen, hiç üretilmemiş sipariş: zarar yok
  const c = custom(api, TL(250), TL(90));
  api['orders.setStatus']({ id: c.id, status: 'iptal' });

  const s = sum(api);
  assert.equal(s.revenue_kurus, TL(400));
  assert.equal(s.lost_count, 2);
  assert.equal(s.lost_shipping_kurus, TL(45));
  assert.equal(s.lost_material_kurus, TL(100));
  assert.equal(s.lost_total_kurus, TL(145));
  assert.equal(s.waste_actual_kurus, TL(20)); // fire ayrı satırda, bir kez
  assert.equal(s.expense_pl_kurus, 0);
  assert.equal(s.operating_profit_kurus, TL(400 - 100 - 20 - 145));
  const g = api['orders.get'](r.id);
  assert.equal(g.profit.lost, true);
  assert.equal(g.profit.profit_kurus, -TL(145));
  // Sipariş listesi raporu da aynı zararı gösterir
  const rep = api['reports.table']({ type: 'siparisler', from: today(), to: today() });
  const row = rep.rows.find((x) => x[0] === g.order_no);
  assert.equal(row[row.length - 1], -TL(145));
  const ozet = api['reports.table']({ type: 'ozet', from: today(), to: today() });
  assert.ok(ozet.rows.some((x) => /İade\/iptal zararı/.test(x[0]) && x[1] === TL(145)));
});

test('4 — Komisyon sipariş ve rapor kârından düşer; elle girilen komisyon gideri çift sayılmaz', async () => {
  const { api } = await fresh();
  const [kasa] = api['accounts.list']();
  const old = custom(api, TL(1000), TL(300)); // oran 0 iken açılan sipariş
  api['settings.set']({ commission_rate: '10' });
  const preview = api['orders.cartTotals']({ items: [{ name: 'Ürün', qty: 1, unit_price_kurus: TL(500), unit_cost_kurus: TL(200) }], shipping_kurus: TL(50) });
  assert.equal(preview.commission_kurus, TL(55)); // (500 + 50) × %10
  assert.equal(preview.profit_kurus, TL(550 - 200 - 55));
  const o = custom(api, TL(500), TL(200), { shipping_kurus: TL(50) });
  const g = api['orders.get'](o.id);
  assert.equal(g.commission_kurus, TL(55));
  assert.equal(g.profit.profit_kurus, TL(550 - 200 - 55));
  assert.equal(api['orders.get'](old.id).commission_kurus, 0); // eski sipariş değişmez
  // Platformun kestiği komisyonu elle gider olarak da girersem kâr ikinci kez düşmez
  api['transactions.add']({ kind: 'gider', category: 'Satış komisyonu', amount_kurus: TL(55), account_id: kasa.id });
  const s = sum(api);
  assert.equal(s.commission_kurus, TL(55));
  assert.equal(s.expense_pl_kurus, 0);
  assert.equal(s.gross_profit_kurus, TL(1550 - 500 - 55));
  assert.equal(s.operating_profit_kurus, TL(1550 - 500 - 55));
  assert.equal(bal(api, kasa.id), -TL(55));
  // Ürün raporunda komisyon satır tutarına göre paylaştırılır (550 toplamın ürün payı 500 → 50 TL)
  const byP = api['reports.byProduct']({ from: today(), to: today() });
  assert.equal(byP.reduce((a, r) => a + r.commission_kurus, 0), TL(50));
});

test('5 — Üretime başlamamış siparişte ürün, adet ve fiyat düzenlenir; başlayınca kilitlenir', async () => {
  const { api } = await fresh();
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, commission_rate: '5' });
  const fil = api['filaments.save']({ name: 'PLA', material: 'PLA', price_kg_kurus: TL(500), initial_g: 2000 });
  const a = api['products.save']({ name: 'A', price_kurus: TL(100), filament_id: fil.id, weight_g: 100, packaging_kurus: 0 });
  const b = api['products.save']({ name: 'B', price_kurus: TL(80), filament_id: fil.id, weight_g: 40, packaging_kurus: 0 });
  const o = api['orders.create']({ customer: { first_name: 'D' }, items: [{ product_id: a.id, qty: 1 }], shipping_kurus: TL(20) });
  let g = api['orders.get'](o.id);
  assert.equal(g.editable_items, true);
  assert.equal(g.total_kurus, TL(120));
  // A ürününün maliyeti sonradan değişse de siparişteki satırın maliyeti korunur
  api['filaments.save']({ ...fil, price_kg_kurus: TL(1000) });
  g = api['orders.editItems']({ id: o.id, items: [
    { id: g.items[0].id, product_id: a.id, qty: 3, unit_price_kurus: TL(90) },
    { product_id: b.id, qty: 2 },
  ], order_discount_kurus: TL(10) });
  assert.equal(g.items.length, 2);
  assert.equal(g.items_subtotal_kurus, TL(3 * 90 + 2 * 80));
  assert.equal(g.total_kurus, TL(430 - 10 + 20));
  assert.equal(g.items[0].unit_cost_kurus, TL(50)); // eski anlık görüntü (100 g × 500 TL/kg)
  assert.equal(g.items[1].unit_cost_kurus, TL(40)); // yeni satır güncel fiyatla (40 g × 1000 TL/kg)
  assert.equal(g.cost_total_kurus, TL(3 * 50 + 2 * 40));
  assert.equal(g.commission_kurus, Math.round(TL(440) * 0.05));
  assert.ok(g.history.some((h) => /Ürünler düzenlendi/.test(h.note || '')));
  // Ayrılan filament yeni adetlere göre
  assert.equal(api['filaments.list']()[0].reserved_g, 3 * 100 + 2 * 40);
  // Ödenen tutar yeni toplamı aşarsa fazla ödeme görünür
  const [kasa] = api['accounts.list']();
  api['payments.add']({ order_id: o.id, amount_kurus: TL(440), method: 'Nakit', account_id: kasa.id });
  g = api['orders.editItems']({ id: o.id, items: [{ id: g.items[0].id, product_id: a.id, qty: 1, unit_price_kurus: TL(90) }], order_discount_kurus: 0 });
  assert.equal(g.total_kurus, TL(110));
  assert.equal(g.overpaid_kurus, TL(330));
  assert.equal(g.payment_status, 'Fazla ödeme');
  // Geçersiz girdi hiçbir şeyi değiştirmez
  assert.throws(() => api['orders.editItems']({ id: o.id, items: [] }), /Sepet boş/);
  assert.equal(api['orders.get'](o.id).items.length, 1);
  // Üretim kaydı girildikten sonra düzenlenemez
  api['orders.produce']({ item_id: g.items[0].id, qty: 1 });
  assert.equal(api['orders.get'](o.id).editable_items, false);
  assert.throws(() => api['orders.editItems']({ id: o.id, items: [{ product_id: a.id, qty: 5 }] }), /değiştirilemez/);
  // Baskıya geçmiş siparişte de kilitli
  const o2 = api['orders.create']({ customer: { first_name: 'E' }, items: [{ product_id: b.id, qty: 1 }] });
  api['orders.setStatus']({ id: o2.id, status: 'uretimde' });
  assert.throws(() => api['orders.editItems']({ id: o2.id, items: [{ product_id: b.id, qty: 2 }] }), /değiştirilemez/);
  // Fire girilmiş sipariş de kilitli
  const o3 = api['orders.create']({ customer: { first_name: 'F' }, items: [{ product_id: b.id, qty: 1 }] });
  api['orders.waste']({ item_id: api['orders.get'](o3.id).items[0].id, grams: 10, reason: 'Warping' });
  assert.equal(api['orders.get'](o3.id).editable_items, false);
});

test('6 — Kargoya verme bilgi ister ve tek işlemde kaydedilir; geçersiz geçişte kasa etkilenmez', async () => {
  const { api } = await fresh();
  const [kasa] = api['accounts.list']();
  const o = custom(api, TL(200), TL(50));
  api['orders.setStatus']({ id: o.id, status: 'iptal' });
  assert.throws(() => api['orders.ship']({ id: o.id, cargo_company: 'PTT Kargo', shipping_cost_kurus: TL(40), shipping_account_id: kasa.id }), /yeniden açılamaz/);
  assert.equal(bal(api, kasa.id), 0);
  assert.equal(api['transactions.list']({}).length, 0);
  // Ücretsiz kargo (elden teslim) hesap istemez
  const o2 = custom(api, TL(200), TL(50));
  const g = api['orders.ship']({ id: o2.id, cargo_company: 'Elden Teslim', shipping_cost_kurus: 0, note: 'Panodan taşındı' });
  assert.equal(g.status, 'kargoda');
  assert.equal(g.cargo_company, 'Elden Teslim');
  assert.equal(g.history[g.history.length - 1].note, 'Panodan taşındı · 1 adet üretilmiş sayıldı');
});
