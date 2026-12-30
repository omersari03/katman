'use strict';
// Aşama 2 — Üretim hattı: katalog, yazıcılarım, atama/bölme/sıra, elle iş, Başlat/Bitir/Fire, yazıcı detayı, sığma uyarısı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices, today } = require('../src/main/services');
const { parseCatalogCsv } = require('../src/main/catalog');
const { fitCheck } = require('../src/main/production');
const schema = require('../src/main/schema');

const TL = (x) => Math.round(x * 100);
async function fresh() {
  const db = await Database.open(null);
  return { db, api: createServices(db) };
}
// Elektrik/makine/işçilik 0: gram ve maliyet elle doğrulanabilsin
function seed(api) {
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const fil = api['filaments.save']({ name: 'PLA Siyah', material: 'PLA', price_kg_kurus: TL(500), initial_g: 2000 });
  const vazo = api['products.save']({ name: 'Vazo', price_kurus: TL(300), filament_id: fil.id, weight_g: 100, print_minutes: 120, packaging_kurus: 0, width_mm: 150, depth_mm: 120, height_mm: 200 });
  const a1mini = api['printerCatalog.list']({ search: 'A1 mini' })[0];
  const p1 = api['printers.save']({ name: 'A1 mini – sol', catalog_id: a1mini.id, nozzle_mm: 0.4, filament_id: fil.id });
  const p2 = api['printers.save']({ name: 'Büyük yazıcı', bed_x_mm: 300, bed_y_mm: 300, bed_z_mm: 300, nozzle_mm: 0.6 });
  const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: vazo.id, qty: 10 }] });
  const item = api['orders.get'](o.id).items[0];
  return { fil, vazo, p1, p2, o, item };
}
const stock = (api, id) => api['filaments.list']().find((f) => f.id === id).stock_g;

test('Katalog CSV: tırnaklı alan, boş alan boş kalır, hatalı satır raporlanır', () => {
  const text = '﻿marka;model;baski_x_mm;baski_y_mm;baski_z_mm;kasa;max_nozzle_c;max_tabla_c;max_oda_c;not;kaynak_turu;kaynak\r\n'
    + 'Bambu Lab;H2D;325;320;325;Kapalı;350;120;65;"Tek nozzle; iki nozzle ""toplam"" X 350";Üretici;https://x\r\n'
    + 'Snapmaker;U1;270;270;270;;300;100;;4 kafa;Üretici;http://y\r\n'
    + 'Hatalı;Z;abc;1;1;;;;;;;\r\n'
    + ';Markasız;1;1;1;;;;;;;\r\n';
  const r = parseCatalogCsv(text);
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[0].note, 'Tek nozzle; iki nozzle "toplam" X 350');
  assert.equal(r.rows[0].max_chamber_c, 65);
  assert.equal(r.rows[1].enclosure, null); // boş kalır, tahmin edilmez
  assert.equal(r.rows[1].max_chamber_c, null);
  assert.equal(r.errors.length, 2);
  assert.match(r.errors[0].message, /sayı değil/);
  assert.equal(r.errors[0].line, 4);
});

test('Katalog: proje CSV dosyası ilk kurulumda eksiksiz aktarılır; düzenleme ve yeni model; yeniden içe aktarma üzerine yazmaz', async () => {
  const { api } = await fresh();
  const csv = fs.readFileSync(path.join(__dirname, '../assets/yazici-katalogu.csv'), 'utf8');
  const expected = parseCatalogCsv(csv).rows;
  const list = api['printerCatalog.list']();
  assert.equal(list.length, expected.length);
  assert.equal(list.length, 52);
  // Her satır dosyadaki değerlerle birebir (boşlar null)
  for (const e of expected) {
    const c = list.find((x) => x.brand === e.brand && x.model === e.model);
    for (const k of ['bed_x_mm', 'bed_y_mm', 'bed_z_mm', 'enclosure', 'max_nozzle_c', 'max_bed_c', 'max_chamber_c', 'note', 'source_type', 'source_url']) assert.equal(c[k], e[k], `${e.model} ${k}`);
  }
  // Düzenleme
  const a1 = list.find((x) => x.model === 'A1 mini');
  api['printerCatalog.save']({ ...a1, note: 'Benim notum', max_chamber_c: '' });
  // Yeni model
  const mine = api['printerCatalog.save']({ brand: 'Kendi', model: 'Yapım 1', bed_x_mm: '200', bed_y_mm: '200', bed_z_mm: '' });
  assert.equal(mine.bed_z_mm, null);
  assert.equal(mine.origin, 'elle');
  assert.throws(() => api['printerCatalog.save']({ brand: 'bambu lab', model: 'a1 MINI' }), /zaten var/);
  assert.throws(() => api['printerCatalog.save']({ brand: 'X', model: 'Y', bed_x_mm: 'çok' }), /geçersiz/);
  // Yeniden içe aktarma: düzenlenen kayıt korunur, yalnızca yeni model eklenir
  const r = api['printerCatalog.import']({ text: csv + 'Yeni Marka;Model Z;100;100;100;;;;;;;\r\n' });
  assert.equal(r.added, 1);
  assert.equal(r.skipped.length, 52);
  assert.equal(api['printerCatalog.list']({ search: 'A1 mini' })[0].note, 'Benim notum');
  assert.throws(() => api['printerCatalog.import']({ text: 'a;b\n1;2' }), /zorunlu sütun/);
});

test('Yazıcılarım: katalogdan teknik veriler dolar, elle değer korunur; durum ve doğrulama', async () => {
  const { api } = await fresh();
  const fil = api['filaments.save']({ name: 'PETG', material: 'PETG', price_kg_kurus: TL(600), initial_g: 500 });
  const h2d = api['printerCatalog.list']({ search: 'H2D' })[0];
  let p = api['printers.save']({ name: 'H2D', catalog_id: h2d.id, nozzle_mm: '0,4', filament_id: fil.id, note: 'Atölye', bed_z_mm: 300 });
  assert.equal(p.bed_x_mm, 325);
  assert.equal(p.bed_z_mm, 300); // elle girilen korunur
  assert.equal(p.enclosure, 'Kapalı');
  assert.equal(p.nozzle_mm, 0.4);
  assert.equal(p.filament_name, 'PETG');
  assert.equal(p.status, 'bosta');
  p = api['printers.setStatus']({ id: p.id, status: 'bakimda' });
  assert.equal(p.status_label, 'Bakımda');
  const manual = api['printers.save']({ name: 'Elle eklenen', brand: 'Kendi', model: 'X', bed_x_mm: 220, bed_y_mm: 220, bed_z_mm: 250, status: 'arizali' });
  assert.equal(manual.catalog_id, null);
  assert.equal(manual.status, 'arizali');
  assert.throws(() => api['printers.save']({ name: '' }), /adı zorunlu/);
  assert.throws(() => api['printers.save']({ name: 'X', nozzle_mm: 5 }), /Nozzle/);
  assert.throws(() => api['printers.setStatus']({ id: manual.id, status: 'uçuyor' }), /Geçersiz/);
});

test('Atama: adet yazıcılar arasında bölünür, bekleyen liste güncellenir, fazla atama engellenir', async () => {
  const { api } = await fresh();
  const { p1, p2, item } = seed(api);
  assert.equal(api['production.pending']()[0].remaining, 10);
  const j1 = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 6 });
  const j2 = api['jobs.assign']({ item_id: item.id, printer_id: p2.id, qty: 4 });
  assert.equal(j1.est_grams, 600);
  assert.equal(j2.est_minutes, 480);
  assert.equal(api['production.pending']().length, 0);
  assert.throws(() => api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 }), /en fazla 0/);
  // Sıradaki işi böl: 6'nın 2'si büyük yazıcıya
  const r = api['jobs.split']({ id: j1.id, qty: 2, printer_id: p2.id });
  assert.equal(r.job.qty, 4);
  assert.equal(r.new_job.qty, 2);
  assert.equal(r.new_job.printer_id, p2.id);
  assert.throws(() => api['jobs.split']({ id: j1.id, qty: 4 }), /1 ile 3/);
  // Kaldırılan iş bekleyenlere geri döner
  api['jobs.remove']({ id: r.new_job.id });
  assert.equal(api['production.pending']()[0].remaining, 2);
  // Sipariş ekranında "hatta" adedi görünür; elle "Üretildi" hattaki adetleri ikinci kez sayamaz
  const g = api['orders.get'](item.order_id);
  assert.equal(g.items[0].line_qty, 8);
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 3 }), /üretim hattında/);
  api['orders.produce']({ item_id: item.id, qty: 2 }); // atanmamış 2 adet elle üretilebilir
  assert.equal(api['production.pending']().length, 0);
  // Hatta iş varken sipariş ürünleri düzenlenemez
  assert.equal(api['orders.get'](item.order_id).editable_items, false);
});

test('Sıra: yukarı/aşağı, sürükleyerek araya koyma ve başka yazıcıya taşıma', async () => {
  const { api } = await fresh();
  const { p1, p2, item } = seed(api);
  const a = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 });
  const b = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 });
  const c = api['jobs.manual']({ printer_id: p1.id, kind: 'deneme', title: 'Kalibrasyon küpü', qty: 1, grams_per: 5, minutes_per: 20 });
  const order = () => api['printers.get'](p1.id).queue.map((j) => j.id);
  assert.deepEqual(order(), [a.id, b.id, c.id]);
  api['jobs.step']({ id: c.id, dir: 'up' });
  assert.deepEqual(order(), [a.id, c.id, b.id]);
  api['jobs.move']({ id: b.id, before_id: a.id });
  assert.deepEqual(order(), [b.id, a.id, c.id]);
  api['jobs.move']({ id: a.id, printer_id: p2.id });
  assert.deepEqual(order(), [b.id, c.id]);
  assert.deepEqual(api['printers.get'](p2.id).queue.map((j) => j.id), [a.id]);
});

test('Başlat/Bitir: filament stoktan bir kez düşer, siparişte "Üretildi" artar, yazıcı durumu güncellenir', async () => {
  const { api } = await fresh();
  const { fil, p1, item, o } = seed(api);
  const j = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 4 });
  const j2 = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 });
  assert.throws(() => api['jobs.finish']({ id: j.id, grams: 400, minutes: 480 }), /başlatılmış/);
  api['jobs.start']({ id: j.id });
  assert.equal(api['printers.get'](p1.id).status, 'basiyor');
  assert.throws(() => api['jobs.start']({ id: j2.id }), /zaten basılan/);
  assert.throws(() => api['printers.setStatus']({ id: p1.id, status: 'bakimda' }), /basılan iş var/);
  assert.throws(() => api['jobs.finish']({ id: j.id, grams: '', minutes: 400 }), /Gerçek filament|geçersiz/);
  const done = api['jobs.finish']({ id: j.id, grams: 410.5, minutes: 470 });
  assert.equal(done.status, 'bitti');
  assert.equal(done.actual_grams, 410.5);
  assert.equal(done.actual_minutes, 470);
  assert.equal(stock(api, fil.id), 2000 - 410.5);
  const g = api['orders.get'](o.id);
  assert.equal(g.items[0].produced_qty, 4);
  assert.equal(g.consumption.filter((m) => m.kind === 'tuketim').length, 1);
  assert.equal(g.consumption[0].cost_kurus, Math.round(0.4105 * TL(500)));
  assert.equal(api['printers.get'](p1.id).status, 'bosta');
  // Aynı iş ikinci kez bitirilemez; stok ikinci kez düşmez
  assert.throws(() => api['jobs.finish']({ id: j.id, grams: 410.5, minutes: 470 }), /zaten bitirilmiş/);
  assert.equal(stock(api, fil.id), 2000 - 410.5);
  // Ürün maliyet hesabı değişmez
  assert.equal(g.items[0].unit_cost_kurus, TL(50));
  // Bakımdaki yazıcıda iş başlamaz
  api['printers.setStatus']({ id: p1.id, status: 'bakimda' });
  assert.throws(() => api['jobs.start']({ id: j2.id }), /Bakımda/);
});

test('Fire: mevcut fire kaydı kullanılır, iş sıraya döner; yeniden basılınca tüketim ayrıca bir kez düşer', async () => {
  const { api } = await fresh();
  const { fil, p1, item, o } = seed(api);
  const j = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 });
  api['jobs.start']({ id: j.id });
  assert.throws(() => api['jobs.waste']({ id: j.id, grams: 30 }), /nedeni zorunlu/);
  const w = api['jobs.waste']({ id: j.id, grams: 30, reason: 'tabla' });
  assert.equal(w.status, 'sirada');
  assert.equal(w.fire_grams, 30);
  assert.equal(api['printers.get'](p1.id).status, 'bosta');
  assert.equal(api['printers.get'](p1.id).fires.length, 1);
  let g = api['orders.get'](o.id);
  assert.equal(g.profit.waste_kurus, Math.round(0.03 * TL(500))); // siparişin gerçek maliyetine yazıldı
  assert.equal(g.items[0].produced_qty, 0);
  assert.equal(api['reports.summary']({ from: today(), to: today() }).waste_actual_kurus, Math.round(0.03 * TL(500)));
  api['jobs.start']({ id: j.id });
  api['jobs.finish']({ id: j.id, grams: 101, minutes: 125 });
  assert.equal(stock(api, fil.id), 2000 - 30 - 101);
  g = api['orders.get'](o.id);
  assert.equal(g.items[0].produced_qty, 1);
  // Yazıcı geçmişi: bitmiş iş ve fire görünür
  const pr = api['printers.get'](p1.id);
  assert.equal(pr.current, null);
  assert.equal(pr.history[0].id, j.id);
  assert.equal(pr.fires[0].job_title, j.title);
});

test('Siparişe bağlı olmayan iş: stok/deneme baskısı filamenti bir kez düşer, sipariş kaydı oluşturmaz', async () => {
  const { api } = await fresh();
  const { fil, vazo, p2 } = seed(api);
  const j = api['jobs.manual']({ printer_id: p2.id, kind: 'stok', product_id: vazo.id, qty: 3 });
  assert.equal(j.kind_label, 'Stok için baskı');
  assert.equal(j.title, 'Vazo');
  assert.equal(j.est_grams, 300); // ürün gramından
  assert.equal(j.filament_id, fil.id);
  assert.throws(() => api['jobs.manual']({ printer_id: p2.id, kind: 'deneme', qty: 1 }), /İş adı/);
  api['jobs.start']({ id: j.id });
  api['jobs.finish']({ id: j.id, grams: 290, minutes: 350 });
  assert.equal(stock(api, fil.id), 2000 - 290);
  assert.equal(api['orders.list']({}).length, 1); // yalnızca seed siparişi
  const s = api['reports.summary']({ from: today(), to: today() });
  assert.equal(s.revenue_kurus, TL(3000)); // stok baskısı ciro/kârı değiştirmez
});

test('Baskı alanı uyarısı: 90° çevirme hesaba katılır, ölçü/alan yoksa söylenir', async () => {
  assert.equal(fitCheck({ width_mm: 150, depth_mm: 120, height_mm: 200 }, { bed_x_mm: 180, bed_y_mm: 180, bed_z_mm: 180 }).status, 'sigmaz'); // yükseklik
  assert.equal(fitCheck({ width_mm: 250, depth_mm: 100, height_mm: 50 }, { bed_x_mm: 120, bed_y_mm: 260, bed_z_mm: 100 }).status, 'sigar'); // çevrilince sığar
  assert.equal(fitCheck({ width_mm: 250, depth_mm: 130, height_mm: 50 }, { bed_x_mm: 120, bed_y_mm: 260, bed_z_mm: 100 }).status, 'sigmaz');
  assert.equal(fitCheck({ width_mm: 0 }, { bed_x_mm: 1, bed_y_mm: 1, bed_z_mm: 1 }).status, 'olcu-yok');
  assert.equal(fitCheck({ width_mm: 1, depth_mm: 1, height_mm: 1 }, { bed_x_mm: 1, bed_y_mm: null, bed_z_mm: 1 }).status, 'alan-yok');
  const { api } = await fresh();
  const { p1, p2, item } = seed(api);
  const small = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 }); // A1 mini 180³, vazo 200 yüksek
  assert.equal(small.fit.status, 'sigmaz');
  assert.match(small.warnings[0], /sığmıyor/);
  const big = api['jobs.assign']({ item_id: item.id, printer_id: p2.id, qty: 1 });
  assert.equal(big.fit.status, 'sigar');
  assert.equal(big.warnings.length, 0);
  // Uyarı engellemez: iş başlatılabilir
  assert.equal(api['jobs.start']({ id: small.id }).status, 'basiyor');
});

test('İptal edilen sipariş: bekleyenlerden ve sıradan düşer, basılan işin filamenti sipariş zararına yazılır', async () => {
  const { api, db } = await fresh();
  const { fil, p1, p2, item, o } = seed(api);
  const running = api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 2 });
  const queued = api['jobs.assign']({ item_id: item.id, printer_id: p2.id, qty: 2 });
  api['jobs.start']({ id: running.id });
  api['orders.setStatus']({ id: o.id, status: 'iptal' });
  assert.equal(api['production.pending']().length, 0);
  assert.equal(api['printers.get'](p2.id).queue.length, 0, 'sıradaki iş kendiliğinden kalkar');
  // 0.32.0 ve öncesinden sırada kalmış iş uyarı verir ve başlatılamaz
  db.run("INSERT INTO print_jobs(printer_id, kind, order_item_id, title, qty, grams_per, minutes_per, status, position, created_at, updated_at) VALUES (?,'siparis',?,'Vazo',2,100,120,'sirada',1,'2026-01-01','2026-01-01')", [p2.id, item.id]);
  queued.id = api['printers.get'](p2.id).queue[0].id;
  assert.throws(() => api['jobs.start']({ id: queued.id }), /iptal/);
  assert.ok(api['printers.get'](p2.id).queue[0].warnings.some((w) => /iptal/.test(w)));
  api['jobs.finish']({ id: running.id, grams: 200, minutes: 240 });
  assert.equal(stock(api, fil.id), 1800);
  assert.equal(api['orders.get'](o.id).items[0].produced_qty, 0);
  assert.equal(api['reports.summary']({ from: today(), to: today() }).lost_material_kurus, TL(100));
  api['jobs.remove']({ id: queued.id });
  assert.equal(api['printers.get'](p2.id).queue.length, 0);
  assert.throws(() => api['jobs.assign']({ item_id: item.id, printer_id: p1.id, qty: 1 }), /atanamaz/);
});

test('Sürüm 4 güncellemesi: öncesinde yedek alınır, eski veriler korunur, katalog eklenir', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v4-')), 'lume.db');
  const later = schema.migrations.splice(3);
  try {
    const old = await Database.open(file);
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
  assert.deepEqual(calls, [3]);
  const api = createServices(db);
  assert.equal(api['orders.list']({}).length, 1);
  assert.equal(api['printerCatalog.list']().length, 52);
  db.close();
});
