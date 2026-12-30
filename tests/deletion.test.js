'use strict';
// Kalıcı silme (filament, müşteri, yanlış açılan sipariş, ürün, yazıcı, katalog modeli) ve yazıcı gücü.
// Kural: kullanılmış kayıt silinmez, neden söylenir; kullanılmamış kayıt tamamen silinir ve denetim kaydına yazılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { parseCatalogCsv } = require('../src/main/catalog');
const schema = require('../src/main/schema');

const TL = (x) => Math.round(x * 100);
async function fresh() {
  const db = await Database.open(null);
  return { db, api: createServices(db) };
}
const count = (db, sql, p = []) => db.value(sql, p);
const audited = (db, action) => count(db, 'SELECT COUNT(*) FROM audit_logs WHERE action=?', [action]);

test('Filament: yalnızca açılış stoğu/düzeltmesi olan filament hareketleriyle birlikte silinir', async () => {
  const { db, api } = await fresh();
  const f = api['filaments.save']({ name: 'Yanlış PLA', material: 'PLA', price_kg_kurus: TL(500), initial_g: 1000 });
  api['filaments.move']({ filament_id: f.id, kind: 'duzeltme', grams: -50, note: 'tartı' });
  const c = api['filaments.deleteCheck']({ id: f.id });
  assert.equal(c.ok, true);
  assert.deepEqual(c.reasons, []);
  api['filaments.delete']({ id: f.id });
  assert.equal(count(db, 'SELECT COUNT(*) FROM filaments WHERE id=?', [f.id]), 0);
  assert.equal(count(db, 'SELECT COUNT(*) FROM filament_movements WHERE filament_id=?', [f.id]), 0);
  assert.equal(audited(db, 'filament_sil'), 1);
  assert.equal(api['filaments.list']({ includeInactive: true }).some((x) => x.id === f.id), false);
});

test('Filament: üründe, siparişte, yazıcıda veya firede kullanıldıysa silinmez; neden ve pasife alma önerisi döner', async () => {
  const { db, api } = await fresh();
  const f1 = api['filaments.save']({ name: 'Üründe', price_kg_kurus: TL(500), initial_g: 500 });
  api['products.save']({ name: 'Vazo', price_kurus: TL(100), filament_id: f1.id, weight_g: 10 });
  const f2 = api['filaments.save']({ name: 'Firede', price_kg_kurus: TL(500), initial_g: 500 });
  api['filaments.move']({ filament_id: f2.id, kind: 'fire', grams: 20, note: 'kopma' });
  const f3 = api['filaments.save']({ name: 'Yazıcıda', price_kg_kurus: TL(500) });
  api['printers.save']({ name: 'P', filament_id: f3.id });

  const c1 = api['filaments.deleteCheck']({ id: f1.id });
  assert.equal(c1.ok, false);
  assert.match(c1.reasons.join(' '), /1 üründe/);
  assert.match(c1.alternative, /Pasife/);
  assert.match(api['filaments.deleteCheck']({ id: f2.id }).reasons.join(' '), /fire/);
  assert.match(api['filaments.deleteCheck']({ id: f3.id }).reasons.join(' '), /yazıcıda/);
  // Servis düzeyinde de engellenir (arayüzü atlayan çağrı), hiçbir şey silinmez
  assert.throws(() => api['filaments.delete']({ id: f1.id }), /silinemez/);
  assert.throws(() => api['filaments.delete']({ id: f2.id }), /silinemez/);
  assert.equal(count(db, 'SELECT COUNT(*) FROM filaments'), 3);
  assert.equal(count(db, 'SELECT COUNT(*) FROM filament_movements WHERE filament_id=?', [f2.id]), 2);
  assert.equal(audited(db, 'filament_sil'), 0);
});

test('Müşteri: siparişi olmayan silinir, siparişi olan (arşivde bile) silinmez', async () => {
  const { db, api } = await fresh();
  const bos = api['customers.save']({ first_name: 'Yanlış', last_name: 'Kayıt', phone: '05550000000' });
  api['customers.delete']({ id: bos.id });
  assert.equal(count(db, 'SELECT COUNT(*) FROM customers WHERE id=?', [bos.id]), 0);
  assert.equal(audited(db, 'musteri_sil'), 1);

  const o = api['orders.create']({ customer: { first_name: 'Ayşe', phone: '05551112233' }, items: [{ name: 'Ü', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  api['orders.setStatus']({ id: o.id, status: 'teslim' }); // arşive yalnız kapanmış sipariş kalkar
  api['orders.archive']({ id: o.id, archived: true });
  const cid = api['orders.get'](o.id).customer_id;
  const c = api['customers.deleteCheck']({ id: cid });
  assert.equal(c.ok, false);
  assert.match(c.reasons[0], /1 siparişi var/);
  assert.throws(() => api['customers.delete']({ id: cid }), /silinemez/);
  assert.equal(count(db, 'SELECT COUNT(*) FROM customers WHERE id=?', [cid]), 1);
});

test('Sipariş: yanlış açılan (ödeme/üretim yok) sipariş satırları ve geçmişiyle silinir; müşteri, kasa ve stok değişmez', async () => {
  const { db, api } = await fresh();
  const f = api['filaments.save']({ name: 'PLA', price_kg_kurus: TL(500), initial_g: 1000 });
  const p = api['products.save']({ name: 'Vazo', price_kurus: TL(100), filament_id: f.id, weight_g: 50 });
  const o = api['orders.create']({ customer: { first_name: 'Ali' }, items: [{ product_id: p.id, qty: 2 }, { name: 'Ek', qty: 1, unit_price_kurus: 500, unit_cost_kurus: 0 }] });
  api['orders.setStatus']({ id: o.id, status: 'sirada' });
  const cid = api['orders.get'](o.id).customer_id;
  const balances = JSON.stringify(api['accounts.list']().map((a) => a.balance_kurus));
  const before = api['filaments.list']().find((x) => x.id === f.id);
  assert.equal(before.reserved_g, 100);

  assert.equal(api['orders.deleteCheck']({ id: o.id }).ok, true);
  api['orders.delete']({ id: o.id });
  assert.equal(count(db, 'SELECT COUNT(*) FROM orders WHERE id=?', [o.id]), 0);
  assert.equal(count(db, 'SELECT COUNT(*) FROM order_items WHERE order_id=?', [o.id]), 0);
  assert.equal(count(db, 'SELECT COUNT(*) FROM order_status_history WHERE order_id=?', [o.id]), 0);
  assert.equal(count(db, 'SELECT COUNT(*) FROM customers WHERE id=?', [cid]), 1); // müşteri ayrıca silinir
  assert.equal(JSON.stringify(api['accounts.list']().map((a) => a.balance_kurus)), balances);
  const after = api['filaments.list']().find((x) => x.id === f.id);
  assert.equal(after.stock_g, 1000);
  assert.equal(after.reserved_g, 0); // rezerv serbest kaldı
  assert.equal(audited(db, 'siparis_sil'), 1);
  // Sipariş numarası yeniden kullanılmaz
  const o2 = api['orders.create']({ customer: { first_name: 'Ali' }, items: [{ name: 'Ü', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  assert.notEqual(api['orders.get'](o2.id).order_no, o.order_no);
});

test('Sipariş: ödeme (iptal edilmiş olsa bile), üretim, fire, kargo ücreti veya hat işi varsa silinmez', async () => {
  const { db, api } = await fresh();
  const [kasa] = api['accounts.list']();
  const f = api['filaments.save']({ name: 'PLA', price_kg_kurus: TL(500), initial_g: 1000 });
  const p = api['products.save']({ name: 'Vazo', price_kurus: TL(100), filament_id: f.id, weight_g: 50 });
  const mk = () => api['orders.create']({ customer: { first_name: 'X' }, items: [{ product_id: p.id, qty: 2 }] });

  const paid = mk();
  const payId = db.value('SELECT MAX(id) FROM payments') || 0;
  api['payments.add']({ order_id: paid.id, amount_kurus: TL(50), account_id: kasa.id });
  const pid = db.value('SELECT id FROM payments WHERE id>? AND order_id=?', [payId, paid.id]);
  api['payments.reverse']({ id: pid, reason: 'yanlış' });
  assert.match(api['orders.deleteCheck']({ id: paid.id }).reasons.join(' '), /ödeme kaydı/);

  const produced = mk();
  api['orders.produce']({ item_id: api['orders.get'](produced.id).items[0].id, qty: 1 });
  const pr = api['orders.deleteCheck']({ id: produced.id });
  assert.match(pr.reasons.join(' '), /üretim kaydı/);
  assert.match(pr.alternative, /İptal edildi/);

  const wasted = mk();
  api['orders.waste']({ item_id: api['orders.get'](wasted.id).items[0].id, grams: 10, reason: 'kopma' });
  assert.match(api['orders.deleteCheck']({ id: wasted.id }).reasons.join(' '), /filament/);

  const shipped = mk();
  api['orders.setStatus']({ id: shipped.id, status: 'sirada' });
  api['orders.updateInfo']({ id: shipped.id, shipping_cost_kurus: TL(40), shipping_account_id: kasa.id });
  assert.match(api['orders.deleteCheck']({ id: shipped.id }).reasons.join(' '), /Kargo/);

  const lined = mk();
  const printer = api['printers.save']({ name: 'P' });
  api['jobs.assign']({ item_id: api['orders.get'](lined.id).items[0].id, printer_id: printer.id, qty: 1 });
  assert.match(api['orders.deleteCheck']({ id: lined.id }).reasons.join(' '), /üretim hattı/);

  for (const o of [paid, produced, wasted, shipped, lined]) assert.throws(() => api['orders.delete']({ id: o.id }), /silinemez/);
  assert.equal(count(db, 'SELECT COUNT(*) FROM orders'), 5);
  assert.equal(audited(db, 'siparis_sil'), 0);
});

test('Ürün, yazıcı ve katalog modeli: kullanılmamışsa silinir, kullanılmışsa silinmez', async () => {
  const { db, api } = await fresh();
  // Ürün
  const bos = api['products.save']({ name: 'Taslak', price_kurus: TL(10), variants: [{ name: 'Mavi', price_kurus: TL(12) }] });
  api['products.delete']({ id: bos.id });
  assert.equal(count(db, 'SELECT COUNT(*) FROM products WHERE id=?', [bos.id]), 0);
  assert.equal(count(db, 'SELECT COUNT(*) FROM product_variants WHERE product_id=?', [bos.id]), 0);
  const satilan = api['products.save']({ name: 'Satılan', price_kurus: TL(10) });
  api['orders.create']({ customer: { first_name: 'X' }, items: [{ product_id: satilan.id, qty: 1 }] });
  const pc = api['products.deleteCheck']({ id: satilan.id });
  assert.equal(pc.ok, false);
  assert.match(pc.alternative, /Pasife/);
  assert.throws(() => api['products.delete']({ id: satilan.id }), /silinemez/);

  // Yazıcı: ürüne bağlıysa bağ kaldırılır, ürünün kendi gücü korunur; işi varsa silinmez
  const pBos = api['printers.save']({ name: 'Yanlış yazıcı', power_w: 150 });
  const urun = api['products.save']({ name: 'Bağlı', price_kurus: TL(10), printer_id: pBos.id, power_w: 150 });
  const r = api['printers.delete']({ id: pBos.id });
  assert.equal(r.products_cleared, 1);
  const u = api['products.get'](urun.id);
  assert.equal(u.printer_id, null);
  assert.equal(u.power_w, 150);
  const pIs = api['printers.save']({ name: 'İşi olan' });
  api['jobs.manual']({ printer_id: pIs.id, kind: 'deneme', title: 'Küp', qty: 1 });
  assert.match(api['printers.deleteCheck']({ id: pIs.id }).reasons[0], /üretim işi/);
  assert.throws(() => api['printers.delete']({ id: pIs.id }), /silinemez/);

  // Katalog modeli: bağlı yazıcı varsa silinmez
  const kat = api['printerCatalog.save']({ brand: 'Deneme', model: 'X1' });
  const bagli = api['printerCatalog.list']({ search: 'A1 mini' })[0];
  api['printers.save']({ name: 'A1', catalog_id: bagli.id });
  api['printerCatalog.delete']({ id: kat.id });
  assert.equal(count(db, 'SELECT COUNT(*) FROM printer_catalog WHERE id=?', [kat.id]), 0);
  assert.throws(() => api['printerCatalog.delete']({ id: bagli.id }), /silinemez/);
  for (const a of ['urun_sil', 'yazici_sil', 'katalog_sil']) assert.equal(audited(db, a), 1, a);
});

test('Yazıcı gücü: katalogdan dolar, elle değiştirilir; ürüne yazıcı bağlanır; elektrik maliyeti ürünün gücüyle hesaplanır', async () => {
  const { api } = await fresh();
  api['settings.set']({ electricity_kwh_kurus: TL(2), default_power_w: 120 });
  const kat = api['printerCatalog.save']({ brand: 'Deneme', model: 'G1', power_w: 110 });
  const p1 = api['printers.save']({ name: 'Katalogdan', catalog_id: kat.id });
  assert.equal(p1.power_w, 110); // formda boş bırakıldı → katalogdan
  const p2 = api['printers.save']({ name: 'Elle', catalog_id: kat.id, power_w: 95 });
  assert.equal(p2.power_w, 95); // elle girilen korunur
  assert.throws(() => api['printers.save']({ name: 'Hatalı', power_w: -5 }), /Ortalama güç geçersiz/);

  const urun = api['products.save']({ name: 'Vazo', price_kurus: TL(100), print_minutes: 300, printer_id: p2.id, power_w: p2.power_w });
  const g = api['products.get'](urun.id);
  assert.equal(g.printer_id, p2.id);
  // Elektrik = 95 W ÷ 1000 × 5 sa × 2 TL = 0,95 TL (elle hesap)
  assert.equal(g.cost_breakdown.electricity, 95);
  assert.throws(() => api['products.save']({ name: 'Y', price_kurus: 1, printer_id: 9999 }), /yazıcı bulunamadı/);

  // CSV'de "guc_w" sütunu varsa okunur; yoksa boş kalır
  const r = parseCatalogCsv('marka;model;guc_w\nA;B;150\nC;D;\n');
  assert.equal(r.rows[0].power_w, 150);
  assert.equal(r.rows[1].power_w, null);
  assert.equal(api['printerCatalog.list']({ search: 'A1 mini' })[0].power_w, 80); // 0.14'ten beri paketteki katalogda kaynaklı ortalama güç var
});

test('Sürüm 5 güncellemesi: öncesinde yedek alınır, yazıcılar ve ürünler korunur, güç boş gelir', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v5-')), 'lume.db');
  const later = schema.migrations.splice(4);
  try {
    const old = await Database.open(file);
    old.run("INSERT INTO printers(name, status, created_at, updated_at) VALUES ('Eski yazıcı','bosta','2026-01-01','2026-01-01')");
    // Eski sürümün kaydı düz SQL ile yazılır; bugünkü servis o tabloda olmayan sütunları da yazar
    const at = '2026-01-01 10:00:00';
    old.tx(() => {
      old.run("INSERT INTO customers(id, first_name, created_at, updated_at) VALUES (1,'Eski',?,?)", [at, at]);
      old.run("INSERT INTO orders(id, order_no, customer_id, status, order_date, ship_name, items_subtotal_kurus, total_kurus, created_at, updated_at) VALUES (1,'SP-2026-000001',1,'alindi','2026-01-01','Eski',100,100,?,?)", [at, at]);
      old.run("INSERT INTO order_items(order_id, name, qty, unit_price_kurus, unit_cost_kurus, line_total_kurus, created_at) VALUES (1,'Ü',1,100,0,100,?)", [at]);
    });
    old.close();
  } finally { schema.migrations.push(...later); }
  const calls = [];
  const db = await Database.open(file, { beforeMigrate: (from) => calls.push(from) });
  assert.deepEqual(calls, [4]);
  const api = createServices(db);
  const pr = api['printers.list']();
  assert.equal(pr.length, 1);
  assert.equal(pr[0].power_w, null);
  assert.equal(api['orders.list']({}).length, 1);
  db.close();
});
