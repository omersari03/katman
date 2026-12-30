'use strict';
// Sürüm 0.10 — çok renkli / çok malzemeli ürün, üretim hattından otomatik sipariş durumu, otomatik stok kodu.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const TL = (x) => Math.round(x * 100);
async function fresh() {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  return { db, api };
}
const stock = (api, id) => api['filaments.list']().find((f) => f.id === id).stock_g;
const reserved = (api, id) => api['filaments.list']().find((f) => f.id === id).reserved_g;

// Kahve takımı: 120 g ürün (kahve 75 + beyaz 30 + sarı 15), 10 g destek PVA'dan, 5 g purge
async function kahveTakimi() {
  const { db, api } = await fresh();
  const kahve = api['filaments.save']({ name: 'PLA Kahve', material: 'PLA', color: 'Kahve', price_kg_kurus: TL(500), initial_g: 1000 });
  const beyaz = api['filaments.save']({ name: 'PLA Beyaz', material: 'PLA', color: 'Beyaz', price_kg_kurus: TL(600), initial_g: 1000 });
  const sari = api['filaments.save']({ name: 'PLA Sarı', material: 'PLA', color: 'Sarı', price_kg_kurus: TL(700), initial_g: 1000 });
  const pva = api['filaments.save']({ name: 'PVA', material: 'PVA', color: 'Natural', price_kg_kurus: TL(2000), initial_g: 500 });
  const urun = api['products.save']({
    name: 'Kahve takımı', price_kurus: TL(400), filament_id: kahve.id, weight_g: 120, support_g: 10, waste_g: 5, print_minutes: 300, packaging_kurus: 0,
    materials: [{ filament_id: beyaz.id, grams: 30, role: 'renk' }, { filament_id: sari.id, grams: 15, role: 'renk' }, { filament_id: pva.id, grams: 10, role: 'destek' }],
  });
  return { db, api, kahve, beyaz, sari, pva, urun };
}

test('Çok renkli ürün: her malzeme kendi fiyatıyla maliyete girer; ana filament kalan gramı alır', async () => {
  const { api, kahve, beyaz, sari, pva, urun } = await kahveTakimi();
  const p = api['products.get'](urun.id);
  assert.equal(p.materials.length, 3);
  const m = p.cost_breakdown.materials;
  // Ana (kahve) = 120 − 45 renk + 10 − 10 destek + 5 purge = 80 g
  assert.deepEqual(m.map((x) => [x.filament_id, x.grams, x.role]), [[kahve.id, 80, 'ana'], [beyaz.id, 30, 'renk'], [sari.id, 15, 'renk'], [pva.id, 10, 'destek']]);
  // Elle (kuruş/g = TL/kg ÷ 10): 80×50 + 30×60 + 15×70 + 10×200 = 4000 + 1800 + 1050 + 2000 = 8850 kuruş
  assert.equal(p.cost_breakdown.filament, 8850);
  assert.equal(p.cost_breakdown.grams, 135);
  assert.equal(p.unit_cost_kurus, 8850);
  // Canlı önizleme de aynı sonucu verir; yarım satır (gram yok) yok sayılır
  const prev = api['products.costPreview']({ ...p, materials: [...p.materials, { filament_id: kahve.id, grams: '' }] });
  assert.equal(prev.breakdown.filament, 8850);
});

test('Çok renkli ürün: ek renkler ürün ağırlığını, destekler destek ağırlığını aşamaz; filament zorunlu', async () => {
  const { api, beyaz, pva } = await kahveTakimi();
  assert.throws(() => api['products.save']({ name: 'X', price_kurus: 1, weight_g: 20, materials: [{ filament_id: beyaz.id, grams: 25, role: 'renk' }] }), /ürün ağırlığından/);
  assert.throws(() => api['products.save']({ name: 'X', price_kurus: 1, weight_g: 20, support_g: 2, materials: [{ filament_id: pva.id, grams: 5, role: 'destek' }] }), /destek ağırlığından/);
  assert.throws(() => api['products.save']({ name: 'X', price_kurus: 1, weight_g: 20, materials: [{ grams: 5, role: 'renk' }] }), /filament seçin/);
});

test('Çok renkli sipariş: rezerv ve gerçek tüketim her filamente dağıtılır (üretim hattı ve elle "Üretildi")', async () => {
  const { api, kahve, beyaz, sari, pva, urun } = await kahveTakimi();
  const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: urun.id, qty: 2 }] });
  const item = api['orders.get'](o.id).items[0];
  assert.equal(reserved(api, kahve.id), 160);
  assert.equal(reserved(api, beyaz.id), 60);
  assert.equal(reserved(api, pva.id), 20);

  // Hatta 1 adet: gerçek 270 g (tahmin 135 g/adet × 1 = 135 → 2 kat) dağılımla düşer
  const pr = api['printers.save']({ name: 'Çok renkli yazıcı' });
  const job = api['jobs.assign']({ item_id: item.id, printer_id: pr.id, qty: 1 });
  assert.match(api['production.board']().printers[0].jobs[0].filament_name, /Kahve PLA \+ Beyaz PLA, Sarı PLA · destek: Natural PVA/);
  api['jobs.start']({ id: job.id });
  api['jobs.finish']({ id: job.id, grams: 270, minutes: 300 });
  assert.equal(stock(api, kahve.id), 1000 - 160);
  assert.equal(stock(api, beyaz.id), 1000 - 60);
  assert.equal(stock(api, sari.id), 1000 - 30);
  assert.equal(stock(api, pva.id), 500 - 20);

  // Elle "Üretildi": tahmini gram (135) dağılımla düşer
  api['orders.produce']({ item_id: item.id, qty: 1 });
  assert.equal(stock(api, kahve.id), 1000 - 160 - 80);
  assert.equal(stock(api, beyaz.id), 1000 - 60 - 30);
  assert.equal(reserved(api, kahve.id), 0);

  // Fire de dağılımla düşer
  const o2 = api['orders.create']({ customer: { first_name: 'Can' }, items: [{ product_id: urun.id, qty: 1 }] });
  api['orders.waste']({ item_id: api['orders.get'](o2.id).items[0].id, grams: 27, reason: 'Kayma' });
  assert.equal(stock(api, pva.id), 500 - 20 - 10 - 2);
});

test('Üretim hattı sipariş durumunu ilerletir: atama → Üretim sırasında, başlat → Baskıda, hepsi bitince → Üretim tamamlandı', async () => {
  const { api, urun } = await kahveTakimi();
  const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: urun.id, qty: 2 }, { name: 'Özel kutu', qty: 1, unit_price_kurus: 100, unit_cost_kurus: 0 }] });
  const [a, b] = api['orders.get'](o.id).items;
  const pr = api['printers.save']({ name: 'Y1' });
  const st = () => api['orders.get'](o.id).status;
  const j1 = api['jobs.assign']({ item_id: a.id, printer_id: pr.id, qty: 2 });
  assert.equal(st(), 'sirada');
  api['jobs.start']({ id: j1.id });
  assert.equal(st(), 'uretimde');
  api['jobs.finish']({ id: j1.id, grams: 270, minutes: 600 });
  assert.equal(st(), 'sirada'); // özel kutu henüz üretilmedi; yazıcıda basılan işi de kalmadı
  api['orders.produce']({ item_id: b.id, qty: 1 });
  assert.equal(st(), 'uretildi');
  const g = api['orders.get'](o.id);
  assert.equal(g.status_label, 'Üretim tamamlandı');
  assert.match(g.history.at(-1).note, /otomatik/);
  // Beklemedeki sipariş hatta verilince devam eder; baskı sürerken beklemeye alınırsa bitince de beklemede kalır
  const o2 = api['orders.create']({ customer: { first_name: 'Can' }, items: [{ product_id: urun.id, qty: 1 }] });
  api['orders.setStatus']({ id: o2.id, status: 'beklemede' });
  const j2 = api['jobs.assign']({ item_id: api['orders.get'](o2.id).items[0].id, printer_id: pr.id, qty: 1 });
  assert.equal(api['orders.get'](o2.id).status, 'sirada');
  api['jobs.start']({ id: j2.id });
  assert.equal(api['orders.get'](o2.id).status, 'uretimde');
  api['orders.setStatus']({ id: o2.id, status: 'beklemede' });
  api['jobs.finish']({ id: j2.id, grams: 135, minutes: 300 });
  assert.equal(api['orders.get'](o2.id).status, 'beklemede');
});

test('Stok kodu: boş bırakılırsa kategoriye göre otomatik verilir, sıra devam eder, çakışma engellenir', async () => {
  const { api } = await fresh();
  const cats = api['categories.list']();
  const anahtarlik = cats.find((c) => c.name === 'Anahtarlık');
  const kisi = cats.find((c) => c.name === 'Kişiye Özel');
  assert.equal(api['products.skuSuggest']({ category_id: anahtarlik.id }), 'ANA-0001');
  const p1 = api['products.save']({ name: 'A', price_kurus: 1, category_id: anahtarlik.id });
  const p2 = api['products.save']({ name: 'B', price_kurus: 1, category_id: anahtarlik.id });
  const p3 = api['products.save']({ name: 'C', price_kurus: 1, category_id: kisi.id });
  const p4 = api['products.save']({ name: 'D', price_kurus: 1 });
  assert.deepEqual([p1.sku, p2.sku, p3.sku, p4.sku], ['ANA-0001', 'ANA-0002', 'KIS-0001', 'STK-0001']);
  // Elle girilen kod korunur; aynı kod başka üründe kullanılamaz; kopya yeni kod alır
  const p5 = api['products.save']({ name: 'E', price_kurus: 1, sku: 'ANA-0010' });
  assert.equal(p5.sku, 'ANA-0010');
  assert.equal(api['products.save']({ name: 'F', price_kurus: 1, category_id: anahtarlik.id }).sku, 'ANA-0011');
  assert.throws(() => api['products.save']({ name: 'G', price_kurus: 1, sku: 'ANA-0001' }), /başka bir üründe/);
  assert.equal(api['products.save']({ ...api['products.get'](p1.id) }).sku, 'ANA-0001'); // kendi kodu çakışma sayılmaz
  assert.equal(api['products.duplicate'](p1.id).sku, 'ANA-0012');
});

test('Stok kodu: işletmenin kodları sayıysa (00001, 00002…) aynı düzen sürdürülür', async () => {
  const { api } = await fresh();
  for (const sku of ['00001', '00002', '00006']) api['products.save']({ name: 'Eski ' + sku, price_kurus: 1, sku });
  api['products.save']({ name: 'Kodsuz eski', price_kurus: 1, sku: 'ÖZEL-A' });
  assert.equal(api['products.skuSuggest']({}), '00007');
  assert.equal(api['products.save']({ name: 'Yeni', price_kurus: 1 }).sku, '00007');
  assert.equal(api['products.save']({ name: 'Yeni 2', price_kurus: 1, category_id: api['categories.list']()[0].id }).sku, '00008');
});
