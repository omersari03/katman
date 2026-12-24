'use strict';
// Sürüm 0.23.0 — tek dosyadaki her tabla ayrı ürün: maliyet, sipariş, üretimde seçim, stok; dilimleyiciye hesaplatma yardımcıları.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { clean } = require('../src/main/sliced');
const schema = require('../src/main/schema');
const slicer = require('../src/main/slicer');
const { parse3mf, readZip, zipReplace } = require('../src/main/threemf');
const { supportShare, parseSliced } = require('../src/main/gcode');

const TL = (x) => Math.round(x * 100);
const fil = (index, grams) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false });
const plate = (index, name, minutes, filaments, more = {}) => ({ index, name, minutes, minutes0: minutes, total_g: filaments.reduce((a, f) => a + f.grams, 0), filaments, settings: {}, ...more });

// Tek dosyada 3 ürün: Kedi 100 g yeşil / 120 dk · Köpek 40 g yeşil + 10 g beyaz / 60 dk · Anahtarlık 30 g beyaz / 30 dk, tabladan 6 adet
async function setup({ mode = 'ayri' } = {}) {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const f = (color, kg) => api['filaments.save']({ name: `PLA ${color}`, material: 'PLA', color, price_kg_kurus: TL(kg), initial_g: 1000 });
  const yesil = f('Yeşil', 500), beyaz = f('Beyaz', 1000), siyah = f('Siyah', 400);
  const sliced = {
    mode, file: 'set.3mf', picked: [1, 2, 3], qty: 1, map: [{ index: 1, filament_id: yesil.id, role: 'ana' }, { index: 2, filament_id: beyaz.id, role: 'renk' }],
    plates: [plate(1, 'Kedi', 120, [fil(1, 100)], { image: 'kedi.png', dims: [80, 60, 90] }), plate(2, 'Köpek', 60, [fil(1, 40), fil(2, 10)]), plate(3, 'Anahtarlık', 30, [fil(2, 30)], { qty: 6 })],
  };
  const urun = api['products.save']({
    name: 'Hayvan seti', price_kurus: TL(200), filament_id: yesil.id, weight_g: 180, support_g: 0, print_minutes: 210, packaging_kurus: 0, sliced,
    materials: [{ filament_id: beyaz.id, grams: 40, role: 'renk' }],
    variants: mode === 'ayri' ? [{ name: 'Kedi', plate: 1 }, { name: 'Köpek', plate: 2, price_kurus: TL(150) }, { name: 'Anahtarlık', plate: 3, price_kurus: TL(20) }] : [],
  });
  const p1 = api['printers.save']({ name: 'Sol' });
  const stock = (x) => api['filaments.list']().find((y) => y.id === x.id).stock_g;
  const reserved = (x) => api['filaments.list']().find((y) => y.id === x.id).reserved_g;
  const row = () => api['products.list']({}).find((x) => x.id === urun.id);
  const v = (name) => api['products.get'](urun.id).variants.find((x) => x.name === name);
  const order = (items) => { const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items }); return api['orders.get'](o.id); };
  return { db, api, urun, p1, yesil, beyaz, siyah, sliced, stock, reserved, row, v, order };
}

test('tek dosyada 3 ürün: her birinin gramı, süresi, maliyeti ve kârı kendi tablasından gelir', async () => {
  const t = await setup();
  const r = t.row();
  assert.equal(r.separate, true);
  assert.deepEqual(r.variants.map((x) => [x.name, x.weight_g, x.print_minutes, x.unit_cost_kurus]), [
    ['Kedi', 100, 120, TL(50)], ['Köpek', 50, 60, TL(30)], ['Anahtarlık', 5, 5, TL(5)]]); // 30 g, 6 adet → 5 g beyaz = 5 ₺
  assert.equal(r.variants[0].image, 'kedi.png');
  // Listedeki maliyet dosyanın toplamı değil, en az kazandıran üründür (Anahtarlık: 20 − 5)
  assert.equal(r.unit_cost_kurus, TL(5));
  const c = t.api['products.costPreview']({ ...t.api['products.get'](t.urun.id), variants: r.variants });
  assert.deepEqual(c.plates.map((x) => [x.name, x.unit_cost_kurus, x.analysis.profit]), [['Kedi', TL(50), TL(150)], ['Köpek', TL(30), TL(120)], ['Anahtarlık', TL(5), TL(15)]]);
});

test('sipariş: hangi ürün olduğu seçilmeden kabul edilmez; seçilen yalnız kendi tablası kadar rezerv alır', async () => {
  const t = await setup();
  assert.throws(() => t.order([{ product_id: t.urun.id, qty: 1 }]), /Hangisinin üretileceğini seçin/);
  const o = t.order([{ product_id: t.urun.id, variant_id: t.v('Köpek').id, qty: 2 }]);
  assert.deepEqual([o.items[0].weight_g, o.items[0].print_minutes, o.items[0].unit_cost_kurus, o.items[0].unit_price_kurus], [50, 60, TL(30), TL(150)]);
  assert.deepEqual([t.reserved(t.yesil), t.reserved(t.beyaz)], [80, 20]);
  assert.equal(o.items[0].plates, null); // tek tabla: tabla dökümü yok
});

test('üretim: dosyadaki 3 üründen biri verilince yalnız o basılır, stoktan yalnız onun filamenti düşer', async () => {
  const t = await setup();
  const o = t.order([{ product_id: t.urun.id, variant_id: t.v('Kedi').id, qty: 1 }]);
  const pend = t.api['production.board']().pending;
  assert.equal(pend.length, 1);
  assert.deepEqual([pend[0].variant_name, pend[0].plate_count, pend[0].product_image, pend[0].height_mm], ['Kedi', 0, 'kedi.png', 90]);
  const j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.p1.id, qty: 1 });
  assert.deepEqual([j.plan, j.est_grams, j.est_minutes], [null, 100, 120]);
  t.api['jobs.start']({ id: j.id });
  t.api['jobs.finish']({ id: j.id, grams: 100, minutes: 120, result: 'sorunsuz' });
  assert.deepEqual([t.stock(t.yesil), t.stock(t.beyaz)], [900, 1000]);
  assert.equal(t.api['orders.get'](o.id).items[0].produced_qty, 1);
});

test('varyasyonun filamenti değişince tablanın ana rengi ona geçer', async () => {
  const t = await setup();
  const p = t.api['products.get'](t.urun.id);
  t.api['products.save']({ ...p, variants: [...p.variants, { name: 'Siyah kedi', plate: 1, filament_id: t.siyah.id }] });
  const v = t.row().variants.find((x) => x.name === 'Siyah kedi');
  assert.deepEqual([v.weight_g, v.unit_cost_kurus], [100, TL(40)]);
  const o = t.order([{ product_id: t.urun.id, variant_id: v.id, qty: 1 }]);
  assert.equal(o.items[0].filament_id, t.siyah.id);
  assert.deepEqual([t.reserved(t.siyah), t.reserved(t.yesil)], [100, 0]);
});

// 0.23 öncesinde dosyanın tamamı tek satır olarak sipariş edilmişti; üretime verirken yalnız istenen seçilir
async function oldOrder() {
  const t = await setup({ mode: 'parca' });
  const o = t.order([{ product_id: t.urun.id, qty: 2, unit_price_kurus: TL(200) }]);
  assert.deepEqual([o.items[0].weight_g, o.items[0].unit_cost_kurus], [180, TL(110)]);
  return { ...t, o, item: o.items[0] };
}

test('üretime verirken 5 tabladan bir kısmı seçilir: gram, süre, malzeme ve maliyet seçime göre yenilenir', async () => {
  const t = await oldOrder();
  const choice = t.api['production.assignPlates']({ item_id: t.item.id });
  assert.deepEqual(choice.list.map((x) => [x.index, x.label, x.grams, x.minutes]), [[1, 'Tabla 1 · Kedi', 100, 120], [2, 'Tabla 2 · Köpek', 50, 60], [3, 'Tabla 3 · Anahtarlık', 30, 30]]);
  assert.deepEqual([choice.separate, choice.chosen, choice.locked], [false, null, false]);
  assert.throws(() => t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 1, plates: [] }), /en az bir tabla/);
  const j = t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 1, plates: [1, 3] });
  assert.deepEqual([j.plan.total, j.est_grams, j.est_minutes], [2, 130, 150]);
  const o = t.api['orders.get'](t.o.id);
  assert.deepEqual([o.items[0].variant_name, o.items[0].weight_g, o.items[0].print_minutes, o.items[0].unit_cost_kurus], ['Kedi, Anahtarlık', 130, 150, TL(80)]);
  assert.deepEqual([o.cost_total_kurus, o.total_kurus], [TL(160), t.o.total_kurus]); // müşterinin ödediği değişmez
  assert.deepEqual([t.reserved(t.yesil), t.reserved(t.beyaz)], [200, 60]);
  // Bir kısmı hatta: seçim artık değişmez, kalan adet aynı seçimle verilir
  assert.equal(t.api['production.assignPlates']({ item_id: t.item.id }).locked, true);
  assert.throws(() => t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 1, plates: [2] }), /değiştirilemez/);
  assert.equal(t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 1 }).plan.total, 2);
  // Seçilen tablalar bitince ürün üretilmiş sayılır; seçilmeyenin filamenti düşmez
  for (const p of [1, 3]) { t.api['jobs.start']({ id: j.id, plate: p }); t.api['jobs.finish']({ id: j.id, grams: p === 1 ? 100 : 30, minutes: 10, result: 'sorunsuz' }); }
  assert.equal(t.api['orders.get'](t.o.id).items[0].produced_qty, 1);
  assert.deepEqual([t.stock(t.yesil), t.stock(t.beyaz)], [900, 970]);
});

test('eski siparişte tek tabla seçilince satır o ürüne bağlanır; tümü işaretliyse hiçbir şey değişmez', async () => {
  const t = await oldOrder();
  const p = t.api['products.get'](t.urun.id);
  t.api['products.save']({ ...p, sliced: { ...p.sliced, mode: 'ayri' }, variants: [{ name: 'Kedi', plate: 1 }, { name: 'Köpek', plate: 2 }] });
  assert.equal(t.api['orders.get'](t.o.id).items[0].weight_g, 180); // ürün değişince eski sipariş kendiliğinden değişmez
  assert.equal(t.api['production.assignPlates']({ item_id: t.item.id }).separate, true);
  const j = t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 2, plates: [2] });
  assert.equal(j.plan, null);
  const it = t.api['orders.get'](t.o.id).items[0];
  assert.deepEqual([it.variant_name, it.weight_g, it.print_minutes, j.est_grams], ['Köpek', 50, 60, 100]);

  const u = await oldOrder();
  const k = u.api['jobs.assign']({ item_id: u.item.id, printer_id: u.p1.id, qty: 2, plates: [1, 2, 3] });
  assert.deepEqual([k.plan.list.length, k.plan.total], [3, 6]); // 2 takım × 3 tabla
  assert.deepEqual([u.api['orders.get'](u.o.id).items[0].variant_name, u.api['orders.get'](u.o.id).items[0].weight_g], [null, 180]);
});

test('seçilen tablalar sipariş düzenlenince korunur', async () => {
  const t = await oldOrder();
  const j = t.api['jobs.assign']({ item_id: t.item.id, printer_id: t.p1.id, qty: 1, plates: [1, 3] });
  t.api['jobs.remove']({ id: j.id });
  const o = t.api['orders.get'](t.o.id);
  t.api['orders.editItems']({ id: o.id, items: [{ id: o.items[0].id, product_id: t.urun.id, variant_id: null, qty: 2, unit_price_kurus: TL(200), discount_kurus: 0, note: '' }] });
  const it = t.api['orders.get'](o.id).items[0];
  assert.deepEqual([it.variant_name, it.weight_g], ['Kedi, Anahtarlık', 130]);
  assert.deepEqual(t.api['production.assignPlates']({ item_id: it.id }).chosen, [1, 3]);
});

test('elle iş: dosyadaki ürünlerden seçilenler tek seferde sıraya girer, biri hatalıysa hiçbiri eklenmez', async () => {
  const t = await setup();
  const base = { kind: 'stok', printer_id: t.p1.id, product_id: t.urun.id };
  assert.throws(() => t.api['jobs.manual']({ ...base, qty: 1 }), /Hangisinin üretileceğini seçin/);
  assert.throws(() => t.api['jobs.manual']({ ...base, lines: [] }), /en az bir ürün/);
  assert.throws(() => t.api['jobs.manual']({ ...base, lines: [{ variant_id: t.v('Kedi').id, qty: 1 }, { variant_id: 9999, qty: 1 }] }), /Varyasyon bulunamadı/);
  assert.equal(t.api['production.board']().printers[0].jobs.length, 0);
  const jobs = t.api['jobs.manual']({ ...base, lines: [{ variant_id: t.v('Kedi').id, qty: 1 }, { variant_id: t.v('Anahtarlık').id, qty: 6 }] });
  assert.deepEqual(jobs.map((j) => [j.title, j.est_grams, j.est_minutes]), [['Hayvan seti (Kedi)', 100, 120], ['Hayvan seti (Anahtarlık)', 30, 30]]);
  t.api['jobs.start']({ id: jobs[1].id });
  t.api['jobs.finish']({ id: jobs[1].id, grams: 30, minutes: 30, result: 'sorunsuz' });
  assert.deepEqual([t.stock(t.yesil), t.stock(t.beyaz)], [1000, 970]);
  const raf = t.api['products.get'](t.urun.id).stock;
  assert.deepEqual(raf.map((x) => [x.variant_name, x.qty]), [['Anahtarlık', 6]]);
});

test('elle iş: tek ürünün yalnız bir tablası basılırsa rafa hazır ürün girmez', async () => {
  const t = await setup({ mode: 'parca' });
  assert.equal(t.api['production.productPlates']({ product_id: t.urun.id }).list.length, 3);
  const j = t.api['jobs.manual']({ kind: 'stok', printer_id: t.p1.id, product_id: t.urun.id, qty: 1, plates: [2] });
  assert.deepEqual([j.kind, j.title, j.est_grams], ['deneme', 'Hayvan seti — Tabla 2', 50]);
  t.api['jobs.start']({ id: j.id });
  t.api['jobs.finish']({ id: j.id, grams: 50, minutes: 60, result: 'sorunsuz' });
  assert.equal((t.api['products.get'](t.urun.id).stock || []).reduce((a, x) => a + x.qty, 0), 0);
  assert.deepEqual([t.stock(t.yesil), t.stock(t.beyaz)], [960, 990]);
});

test('Trendyol: dosyadaki her ürün ayrı satırdır, fiyatı ve desisi ayrı saklanır', async () => {
  const t = await setup();
  const rows = () => t.api['market.products']().filter((x) => x.id === t.urun.id);
  assert.deepEqual(rows().map((x) => [x.name, x.cost_kurus, x.price_kurus]), [['Hayvan seti · Kedi', TL(50), TL(200)], ['Hayvan seti · Köpek', TL(30), TL(150)], ['Hayvan seti · Anahtarlık', TL(5), TL(20)]]);
  t.api['market.saveProduct']({ id: t.urun.id, variant_id: t.v('Köpek').id, commission: 15, desi: 3, price_kurus: TL(299.9) });
  assert.deepEqual(rows().map(({ markets: { trendyol: x } }) => [x.listed_kurus || null, x.commission]), [[null, 15], [TL(299.9), 15], [null, 15]]);
  const q = t.api['market.quote']({ product_id: t.urun.id, variant_id: t.v('Köpek').id, goal: 'same' });
  assert.deepEqual([q.desi, q.product.cost_kurus], [3, TL(30)]);
  assert.notEqual(t.api['market.quote']({ product_id: t.urun.id, variant_id: t.v('Kedi').id, goal: 'same' }).desi, 3);
  t.api['market.saveProduct']({ market: 'dolap', id: t.urun.id, variant_id: t.v('Kedi').id, desi: 1.2, price_kurus: TL(249.9) });
  assert.deepEqual(rows().map((x) => [x.markets.trendyol.listed_kurus, x.markets.dolap.listed_kurus]), [[null, TL(249.9)], [TL(299.9), null], [null, null]]);
});

test('kayıt temizliği: kip, adet, kaynak ve model bağı bilinen değerlerle sınırlıdır; olmayan tablaya ürün bağlanamaz', async () => {
  const t = await setup();
  const model = `${'a'.repeat(64)}.stl`;
  const s = clean({ mode: 'başka', plates: [plate(1, 'a', 1, [fil(1, 1)], { qty: -5, source: 'x', model: '../kötü.stl', dims: [1, 2] }), plate(2, 'b', 1, [fil(1, 1)], { qty: 4, source: 'program', model, dims: [1, 2, 3] })], picked: [1, 2] });
  assert.equal(s.mode, 'parca');
  assert.deepEqual(s.plates.map((p) => [p.qty, p.source, p.model, p.dims]), [[1, null, null, null], [4, 'program', model, [1, 2, 3]]]);
  assert.equal(clean({ mode: 'ayri', plates: [plate(1, 'a', 1, [fil(1, 1)])], picked: [1] }).mode, null); // tek tabla: ayrım yok
  const p = t.api['products.get'](t.urun.id);
  assert.throws(() => t.api['products.save']({ ...p, variants: [{ name: 'Yok', plate: 9 }] }), /tabla dosyada yok/);
  assert.throws(() => t.api['products.save']({ ...p, variants: [] }), /hiçbir tablaya ad verilmemiş/);
});

test('sürüm 18: eski süre ayarı yenilenir, elle ayarlanmış olan aynı süreyi veren karşılığına çevrilir', async () => {
  for (const [flow, layer, factor, want] of [['8', '2', '1', ['12', '9']], ['20', '4', '1', ['9.57', '4.6']], ['8', '2', '1.3', ['3.83', '2.3']]]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v18-'));
    const file = path.join(dir, 'lume.db');
    const later = schema.migrations.splice(17);
    try {
      const old = await Database.open(file);
      old.tx(() => {
      for (const [k, v] of [['slice_flow_mm3s', flow], ['slice_layer_change_s', layer], ['slice_time_factor', factor]]) old.run('INSERT OR REPLACE INTO settings(key, value) VALUES (?,?)', [k, v]);
      old.run("INSERT INTO products(code, name, price_kurus, created_at, updated_at) VALUES ('U1','Eski',100,'2026-01-01','2026-01-01')");
      old.run("INSERT INTO product_variants(product_id, name, created_at) VALUES (1,'Kırmızı','2026-01-01')");
      });
      old.close();
    } finally { schema.migrations.push(...later); }
    const calls = [];
    const db = await Database.open(file, { beforeMigrate: (from) => calls.push(from) });
    assert.deepEqual(calls, [17]);
    const get = (k) => db.value('SELECT value FROM settings WHERE key=?', [k]);
    assert.deepEqual([get('slice_flow_mm3s'), get('slice_layer_change_s'), get('slice_time_factor')], [...want, factor]);
    assert.deepEqual(db.get('SELECT name, plate FROM product_variants'), { name: 'Kırmızı', plate: null });
    db.close();
    const again = await Database.open(file); // ikinci açılışta ayar yeniden çevrilmez
    assert.equal(again.value("SELECT value FROM settings WHERE key='slice_flow_mm3s'"), want[0]);
    again.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ------------------------------------------------------------------ dosya okuma ve dilimleyici
function zip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content, 'utf8'); const data = zlib.deflateRawSync(raw); const nb = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, data); centrals.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const project = (cfg = {}) => {
  const tri = (id, n) => `<object id="${id}"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles>${'<triangle v1="0" v2="1" v3="2"/>'.repeat(n)}</triangles></mesh></object>`;
  const at = (id, x) => `<item objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${x} 0 0"/>`;
  const pl = (i, ids) => `<plate><metadata key="plater_id" value="${i}"/>${ids.map((o, k) => `<model_instance><metadata key="object_id" value="${o}"/><metadata key="instance_id" value="${k}"/></model_instance>`).join('')}</plate>`;
  const obj = (id, name) => `<object id="${id}"><metadata key="name" value="${name}"/></object>`;
  return zip({
    '3D/3dmodel.model': `<model unit="millimeter"><resources>${tri(1, 3)}${tri(2, 5)}</resources><build>${at(1, 0)}${at(2, 300)}${at(2, 320)}</build></model>`,
    'Metadata/model_settings.config': `<config>${obj(1, 'Kedi.stl')}${obj(2, 'Köpek.stl')}${pl(1, [1])}${pl(2, [2, 2])}</config>`,
    'Metadata/project_settings.config': JSON.stringify({ layer_height: '0.16', wall_loops: '3', sparse_infill_density: '20%', enable_support: '0', ...cfg }),
  });
};

test('3MF projesi: tablalar üçgen aralığı, parça adı ve kopya sayısıyla ayrılır; projenin kendi ayarları okunur', () => {
  const m = parse3mf(project(), { plates: true });
  assert.deepEqual(m.plateRanges.map((r) => [r.index, r.name, r.objects, r.copies, r.from, r.to]), [[1, 'Kedi', 1, 1, 0, 3], [2, 'Köpek', 2, 2, 3, 13]]);
  assert.deepEqual([m.settings.layer_mm, m.settings.walls, m.settings.infill_pct, m.settings.support], [0.16, 3, 20, false]);
});

test('dilimlenmemiş dosya ve modelsiz dosya hata koduyla ayırt edilir', () => {
  assert.throws(() => parseSliced(project(), 'a.3mf'), { code: 'UNSLICED' });
  assert.throws(() => parse3mf(zip({ '3D/3dmodel.model': '<model><resources/><build/></model>', 'Metadata/plate_1.gcode': 'G1' })), { code: 'NO_MODEL' });
});

test('dilimleyici ayarı: dosyadaki komut dosyası hiçbir zaman çalıştırılmaz, uyumsuz değerler düzeltilir, diğer dosyalar aynen kalır', () => {
  const cfg = { layer_height: '0.2', post_process: ['C:/kotu.bat'], skin_infill_line_width: '100%', retraction_distances_when_cut: ['0', '12'] };
  const fixed = slicer.fixedProject(cfg);
  assert.deepEqual(fixed, { layer_height: '0.2', post_process: [], retraction_distances_when_cut: ['18', '12'] });
  assert.deepEqual(cfg.post_process, ['C:/kotu.bat']); // kullanıcının ayarı yerinde değişmez
  assert.equal(slicer.fixedProject({ layer_height: '0.2', post_process: [] }), null);
  const buf = project({ post_process: ['x'] });
  const out = readZip(zipReplace(buf, 'Metadata/project_settings.config', Buffer.from(JSON.stringify(fixed))));
  const text = (z, n) => z.read(n).toString('utf8');
  assert.deepEqual(JSON.parse(text(out, 'Metadata/project_settings.config')), fixed);
  assert.equal(text(out, '3D/3dmodel.model'), text(readZip(buf), '3D/3dmodel.model'));
});

test('dilimleme profili: yazıcı adı ve nozul tam tutar, malzemeye uygun filament seçilir; bilinmeyen yazıcıda profil uydurulmaz', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-profil-'));
  const put = (kind, name, j) => { fs.mkdirSync(path.join(root, 'Marka', kind), { recursive: true }); fs.writeFileSync(path.join(root, 'Marka', kind, `${name}.json`), JSON.stringify({ name, ...j })); };
  put('machine', 'ortak', { gcode_flavor: 'marlin', post_process: ['x.bat'] });
  put('machine', 'Marka X1 0.4 nozzle', { inherits: 'ortak', default_print_profile: '0.20mm @X1', default_filament_profile: ['Marka PLA @Marka X1'] });
  put('process', '0.20mm @X1', { layer_height: '0.2' });
  put('filament', 'Marka PLA @Marka X1', { filament_type: ['PLA'] });
  put('filament', 'Generic PETG @Marka X1', { filament_type: ['PETG'] });
  const find = (o) => slicer.findProfiles([path.join(root, 'Marka')], { brand: 'Marka', model: 'X1', nozzle_mm: 0.4, material: 'PLA', ...o });
  assert.deepEqual([find({}).filament.name, find({}).machine.gcode_flavor, find({}).machine.post_process, find({ material: 'PETG' }).filament.name], ['Marka PLA @Marka X1', 'marlin', [], 'Generic PETG @Marka X1']);
  assert.equal(find({ model: 'X2' }), null);
  assert.equal(find({ nozzle_mm: 0.6 }), null);
  fs.rmSync(root, { recursive: true, force: true });
});

test('dilimleyici: kurulu değilse söylenir; sonuç veremezse neden döner ve geçici klasör silinir', async () => {
  assert.equal(slicer.findExe({ ProgramFiles: 'C:\\yok' }, () => false), null);
  assert.equal(slicer.createSlicer({ exe: () => null, work: null, log: () => {} }).available(), false);
  let dir = null;
  const work = async (op, d) => { dir = path.dirname(d.out); return { project: true, path: d.path }; };
  const s = slicer.createSlicer({ exe: () => process.execPath, work, log: () => {} }); // dilimleyici olmayan bir program: result.json yazmaz
  await assert.rejects(s.project('a.3mf', { name: 'a', plates: [1] }), /beklenmedik şekilde kapandı/);
  assert.equal(fs.existsSync(dir), false);
  s.cancel('is-1');
  await assert.rejects(s.project('a.3mf', { name: 'a', plates: [1], job: 'is-1' }), { cancelled: true });
});

test('Ayarlar → Maliyet sayfasındaki her alan kaydedilebilir (adında rakam olan ayar bütün sayfanın kaydını engelliyordu)', async () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/js/pages/settings.js'), 'utf8');
  const names = [...new Set([...src.matchAll(/name: '([a-z0-9_]+)'/g)].map((m) => m[1]))].filter((n) => n.startsWith('slice_'));
  assert.ok(names.includes('slice_flow_mm3s') && names.includes('slice_engine'));
  const { api } = await setup();
  const r = api['settings.set'](Object.fromEntries(names.map((n) => [n, n === 'slice_engine' ? 'off' : 7])));
  for (const n of names) assert.equal(String(r[n]), n === 'slice_engine' ? 'off' : '7', n);
  assert.throws(() => api['settings.set']({ "x'; --": 1 }), /Geçersiz ayar/);
});

test('kalınlığı olmayan dosya 0 gramlık ürün olmaz, nedeni söylenir', () => {
  const flat = 'solid x\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 9 0 0\nvertex 0 9 0\nendloop\nendfacet\nendsolid x\n';
  const { parseModel, analyze } = require('../src/main/stl');
  assert.throws(() => analyze(parseModel(Buffer.from(flat), 'duz.stl')), /kalınlığı yok/);
});

test('destek payı G-code bölümlerinden ölçülür (göreli ve mutlak ekstrüzyon)', () => {
  assert.equal(supportShare('M83\n; FEATURE: Outer wall\nG1 X1 E3\n; FEATURE: Support\nG1 X2 E1\n'), 0.25);
  assert.equal(supportShare('M82\n;TYPE:WALL-OUTER\nG1 X1 E3\n;TYPE:SUPPORT\nG1 X2 E4\n'), 0.25);
  assert.equal(supportShare('; boş\n'), 0);
});

test('arayüzde aynı ada iki işlev atanmaz (yeni bir işlev eskisini sessizce ezmesin)', () => {
  const dir = path.join(__dirname, '../src/renderer/js');
  const files = [...fs.readdirSync(dir).filter((f) => f.endsWith('.js')), ...fs.readdirSync(path.join(dir, 'pages')).map((f) => `pages/${f}`)];
  const names = files.flatMap((f) => [...fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/^(L\.[\w.]+) = /gm)].map((m) => m[1]));
  assert.ok(names.length > 100);
  assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), ['L.render']); // app.js çekirdeğin L.render'ını bilerek sarar
});

test('seçim listesi: seçilen ürün ve adetler okunur, işaretsiz satır sayılmaz', () => {
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, console, setTimeout, Intl, document: { addEventListener() {} } });
  for (const f of ['core.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', f), 'utf8'), ctx, { filename: f });
  const L = win.L;
  const box = (id, checked) => ({ dataset: { pid: String(id) }, checked });
  const inp = (v) => ({ value: v, classList: { add() {} }, focus() {} });
  const root = (q) => ({ querySelectorAll: () => [box(1, true), box(2, false), box(3, true)], querySelector: (s) => q[/"(\d+)"/.exec(s)[1]] });
  assert.deepEqual([...L.pickRead(root({ 1: inp('2'), 3: inp('1') }))].map((x) => [x.id, x.qty]), [[1, 2], [3, 1]]);
  assert.throws(() => L.pickRead(root({ 1: inp('0'), 3: inp('1') })), /Adet en az 1/);
  assert.match(L.pickList([{ id: 1, title: '<b>x</b>', checked: true }]), /&lt;b&gt;x/);
  assert.equal(L.minMax([30, 10, 20], (x) => `${x} g`), '10 g – 30 g');
  assert.equal(L.minMax([5, 5], (x) => `${x} g`), '5 g');
  assert.deepEqual([L.slicedFileName('a.stl', null), L.slicedFileName('a.stl', 'b.3mf'), L.slicedFileName(L.slicedFileName('a.stl + b.3mf', 'c.stl'), 'd.stl')], ['a.stl', 'a.stl + b.3mf', 'a.stl + b.3mf + 2 dosya']);
  const plates = [{ index: 1 }, { index: 2 }];
  assert.deepEqual([L.slicedSeparate({ mode: 'ayri', plates, picked: [1, 2] }), L.slicedSeparate({ mode: 'ayri', plates, picked: [1] }), L.slicedSeparate({ mode: 'parca', plates, picked: [1, 2] }), L.slicedSeparate(null)], [true, false, false, false]);
});
