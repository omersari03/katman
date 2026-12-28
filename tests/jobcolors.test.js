'use strict';
// Sürüm 0.32.0 — baskı rengi: üretime verirken seçilir, bitirirken / firede düzeltilir. Stok gerçekten basılan renkten düşer,
// ürünün ve sipariş satırının tanımlı rengi değişmez.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const TL = (x) => Math.round(x * 100);
const fil = (index, grams) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false });
const plate = (index, minutes, filaments) => ({ index, name: null, manual: true, minutes, minutes0: minutes, total_g: filaments.reduce((a, f) => a + f.grams, 0), filaments, settings: {} });

async function atolye() {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const f = (color, price = 500, initial_g = 1000) => api['filaments.save']({ name: `PLA ${color}`, material: 'PLA', color, price_kg_kurus: TL(price), initial_g }).id;
  const F = { kirmizi: f('Kırmızı'), sari: f('Sarı'), mavi: f('Mavi', 800), yesil: f('Yeşil'), az: f('Az', 500, 10) };
  const P = (name, filament_id, weight_g, more = {}) => api['products.save']({ name, price_kurus: TL(100), filament_id, weight_g, print_minutes: 60, packaging_kurus: 0, ...more });
  const vazo = P('Vazo', F.kirmizi, 50);
  const kupa = P('Kupa', F.sari, 30);
  const cift = P('Çift renk', F.kirmizi, 50, { materials: [{ filament_id: F.sari, grams: 20, role: 'renk' }] });
  // 1: kırmızı 100 + sarı 10 · 2: kırmızı 50
  const kutu = P('Kutu', F.kirmizi, 160, { print_minutes: 180, materials: [{ filament_id: F.sari, grams: 10, role: 'renk' }],
    sliced: { file: null, picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: F.kirmizi, role: 'ana' }, { index: 2, filament_id: F.sari, role: 'renk' }], plates: [plate(1, 120, [fil(1, 100), fil(2, 10)]), plate(2, 60, [fil(1, 50)])] } });
  const y = api['printers.save']({ name: 'Y1' });
  const row = (id) => api['filaments.list']({ includeInactive: true }).find((x) => x.id === id);
  const order = (...items) => { const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: items.map((p) => (Array.isArray(p) ? { product_id: p[0].id, qty: p[1] } : { product_id: p.id, qty: 1 })) }); return { id: o.id, items: api['orders.get'](o.id).items }; };
  // Hangi filamentten kaç gram düştü (başlangıca göre)
  const used = () => Object.fromEntries(Object.entries(F).map(([k, id]) => [k, Math.round(((k === 'az' ? 10 : 1000) - row(id).stock_g) * 10) / 10]).filter(([, g]) => g !== 0));
  const finish = (id, grams, more = {}) => { api['jobs.start']({ id }); return api['jobs.finish']({ id, grams, minutes: 60, result: 'sorunsuz', ...more }); };
  const job = (id) => api['production.board']().printers.flatMap((p) => p.jobs).find((j) => j.id === id);
  return { db, api, F, vazo, kupa, cift, kutu, y, row, order, used, finish, job };
}
const pick = (colors, name, filament_id, more = {}) => ({ key: (colors.find((c) => c.name.startsWith(name)) || assert.fail(`${name} listede yok`)).key, filament_id, ...more });

test('üretime verirken seçilen renk işe yazılır; stok ondan düşer, ürünün ve siparişin rengi değişmez', async () => {
  const t = await atolye();
  const o = t.order(t.vazo);
  const wait = t.api['production.pending']()[0];
  assert.deepEqual(wait.colors.map((c) => [c.name, c.role, c.grams, c.own_name]), [['Kırmızı PLA', 'ana', 50, null]]);
  let j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1, colors: [pick(wait.colors, 'Kırmızı', t.F.mavi)] });
  assert.equal(j.filament_name, 'PLA Mavi');
  assert.deepEqual(j.colors.map((c) => [c.name, c.own_name]), [['Mavi PLA', 'Kırmızı PLA']]);
  j = t.finish(j.id, 52);
  assert.deepEqual(t.used(), { mavi: 52 });
  assert.equal(t.api['products.get'](t.vazo.id).filament_id, t.F.kirmizi);
  const after = t.api['orders.get'](o.id);
  assert.equal(after.items[0].filament_id, t.F.kirmizi);
  assert.equal(after.items[0].produced_qty, 1);
  // Gerçekleşen maliyet basılan filamentin fiyatıyla: 52 g × 800 ₺/kg
  assert.equal(after.profit.actual_material_kurus, 4160);
  assert.equal(t.api['products.printHistory']({ product_id: t.vazo.id }).rows[0].filament_name, 'PLA Mavi');
});

test('tek tablada basılan farklı ürünlerin her biri bitirirken kendi rengine çevrilir', async () => {
  const t = await atolye();
  const o = t.order(t.vazo, t.kupa);
  const [a, b] = o.items.map((it) => t.api['jobs.assign']({ item_id: it.id, printer_id: t.y.id, qty: 1 }));
  t.api['jobs.plate']({ ids: [a.id, b.id] });
  t.api['jobs.start']({ id: a.id });
  assert.deepEqual(t.api['printers.get'](t.y.id).running.map((j) => j.title), ['Vazo', 'Kupa']); // yazıcı penceresi tablanın bütününü bitirir
  t.api['jobs.finish']({ id: a.id, grams: 80, minutes: 60, result: 'sorunsuz', colors: [pick(t.job(a.id).colors, 'Kırmızı', t.F.mavi, { job_id: a.id }), pick(t.job(b.id).colors, 'Sarı', t.F.yesil, { job_id: b.id })] });
  assert.deepEqual(t.used(), { mavi: 50, yesil: 30 });
  assert.equal(t.api['orders.get'](o.id).status, 'uretildi');
  // Yalnız biri değiştirilirse öteki tanımlı renginden düşer
  const o2 = t.order(t.vazo, t.kupa);
  const [c, d] = o2.items.map((it) => t.api['jobs.assign']({ item_id: it.id, printer_id: t.y.id, qty: 1 }));
  t.api['jobs.plate']({ ids: [c.id, d.id] });
  t.finish(c.id, 80, { colors: [pick(t.job(d.id).colors, 'Sarı', t.F.yesil, { job_id: d.id })] });
  assert.deepEqual(t.used(), { mavi: 50, yesil: 60, kirmizi: 50 });
});

test('çok renkli üründe her renk ayrı değişir; ek renk değişse de ana renk yerinde kalır', async () => {
  const t = await atolye();
  const o = t.order(t.cift);
  let j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1 });
  assert.deepEqual(j.colors.map((c) => [c.name, c.role, c.grams]), [['Kırmızı PLA', 'ana', 30], ['Sarı PLA', 'renk', 20]]);
  t.finish(j.id, 50, { colors: [pick(j.colors, 'Sarı', t.F.yesil)] });
  assert.deepEqual(t.used(), { kirmizi: 30, yesil: 20 });
  // Üretime verirken seçilen, bitirirken yeniden değiştirilebilir; ürünün kendi rengi hep görünür
  const o2 = t.order(t.cift);
  j = t.api['jobs.assign']({ item_id: o2.items[0].id, printer_id: t.y.id, qty: 1, colors: [pick(t.api['production.pending']()[0].colors, 'Sarı', t.F.kirmizi)] });
  assert.match(j.filament_name, /Kırmızı PLA \+ Kırmızı PLA/);
  assert.deepEqual(j.colors.map((c) => [c.name, c.role, c.own_name]), [['Kırmızı PLA', 'ana', null], ['Kırmızı PLA', 'renk', 'Sarı PLA']]);
  t.finish(j.id, 50, { colors: [{ key: j.colors[1].key, filament_id: t.F.mavi }] });
  assert.deepEqual(t.used(), { kirmizi: 60, yesil: 20, mavi: 20 });
});

test('çok tablalı işte bitirirken seçilen renk yalnız o tablaya yazılır; kalanların hepsi seçilirse her tabla kendi renginden düşer', async () => {
  const t = await atolye();
  const o = t.order([t.kutu, 1]);
  let j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1 });
  j = t.finish(j.id, 110, { colors: [pick(j.plan.list[0].colors, 'Kırmızı', t.F.mavi)] });
  assert.deepEqual(t.used(), { mavi: 100, sari: 10 });
  assert.deepEqual(j.plan.list.map((p) => p.colors.map((c) => c.name)), [['Mavi PLA', 'Sarı PLA'], ['Kırmızı PLA']]);
  assert.deepEqual(j.colors.map((c) => [c.name, c.grams]), [['Kırmızı PLA', 50]]); // kalan
  t.finish(j.id, 50);
  assert.deepEqual(t.used(), { mavi: 100, sari: 10, kirmizi: 50 });

  // Üretime verirken seçilen renk bütün tablalara; sonra tek tabla başka renge; kalanlar tek kayıtla
  const o2 = t.order([t.kutu, 2]);
  const pl = t.api['production.assignPlates']({ item_id: o2.items[0].id });
  let k = t.api['jobs.assign']({ item_id: o2.items[0].id, printer_id: t.y.id, qty: 2, colors: [pick(pl.list[0].colors, 'Kırmızı', t.F.yesil)] });
  assert.deepEqual(k.plan.list.map((p) => p.colors[0].name), ['Yeşil PLA', 'Yeşil PLA']);
  k = t.finish(k.id, 110, { colors: [pick(k.plan.list[0].colors, 'Yeşil', t.F.mavi)] });
  assert.deepEqual(k.colors.map((c) => [c.name, c.grams, c.own_name]), [['Mavi PLA', 100, 'Kırmızı PLA'], ['Sarı PLA', 10, null], ['Yeşil PLA', 100, 'Kırmızı PLA']]);
  t.finish(k.id, 210, { all: true });
  assert.deepEqual(t.used(), { mavi: 300, sari: 30, kirmizi: 50, yesil: 100 });
});

test('fire basılan renkten düşer ve iş o renkle sıraya döner', async () => {
  const t = await atolye();
  const o = t.order(t.vazo, [t.kutu, 1]);
  let j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1 });
  t.api['jobs.start']({ id: j.id });
  j = t.api['jobs.waste']({ id: j.id, grams: 12, reason: 'tabla', colors: [pick(j.colors, 'Kırmızı', t.F.mavi)] });
  assert.deepEqual(t.used(), { mavi: 12 });
  assert.equal(j.colors[0].name, 'Mavi PLA');
  assert.equal(t.db.get(`SELECT filament_id FROM print_jobs WHERE status='fire'`).filament_id, t.F.mavi);
  // Çok tablalı: yalnız basılan tablanın rengi
  let k = t.api['jobs.assign']({ item_id: o.items[1].id, printer_id: t.y.id, qty: 1 });
  t.api['jobs.start']({ id: k.id });
  k = t.api['jobs.waste']({ id: k.id, grams: 11, reason: 'tabla', colors: [pick(k.plan.list[0].colors, 'Kırmızı', t.F.yesil)] });
  assert.deepEqual(t.used(), { mavi: 12, yesil: 10, sari: 1 });
  assert.deepEqual(k.plan.list.map((p) => p.colors[0].name), ['Yeşil PLA', 'Kırmızı PLA']);
});

test('ayrılan gram ve "stok yetersiz" uyarısı işin rengine göre hesaplanır; iş kaldırılınca eski renge döner', async () => {
  const t = await atolye();
  const res = () => Object.fromEntries(Object.entries(t.F).map(([k, id]) => [k, t.row(id).reserved_g]).filter(([, g]) => g));
  const o = t.order([t.vazo, 2], [t.kutu, 1]);
  assert.deepEqual(res(), { kirmizi: 250, sari: 10 });
  const wait = t.api['production.pending']();
  const j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1, colors: [pick(wait[0].colors, 'Kırmızı', t.F.az)] });
  assert.deepEqual(res(), { kirmizi: 200, sari: 10, az: 50 });
  assert.match(j.warnings.join(' '), /Stok yetersiz: PLA Az — gereken 50 g, stokta 10 g/);
  t.api['jobs.remove']({ id: j.id });
  assert.deepEqual(res(), { kirmizi: 250, sari: 10 });
  let k = t.api['jobs.assign']({ item_id: o.items[1].id, printer_id: t.y.id, qty: 1, colors: [pick(t.api['production.assignPlates']({ item_id: o.items[1].id }).list[0].colors, 'Kırmızı', t.F.mavi)] });
  assert.deepEqual(res(), { kirmizi: 100, sari: 10, mavi: 150 });
  k = t.finish(k.id, 110);
  assert.deepEqual(res(), { kirmizi: 100, mavi: 50 });
  // Sipariş iptal edilince hattaki yarım iş, öteki siparişlerin ayrılan gramını azaltmaz
  t.order([t.vazo, 2]);
  const kirmizi = t.order([t.kutu, 1]);
  const y = t.api['jobs.assign']({ item_id: kirmizi.items[0].id, printer_id: t.y.id, qty: 1 });
  t.finish(y.id, 110);
  t.api['orders.setStatus']({ id: kirmizi.id, status: 'iptal', note: 'vazgeçti' });
  assert.equal(res().kirmizi, 200);
});

test('elle eklenen işte her ürünün her rengi ayrı seçilir; gram elle yazılsa da renkler korunur', async () => {
  const t = await atolye();
  const c = t.api['production.productColors']({ product_id: t.cift.id });
  assert.deepEqual(c.map((x) => [x.variant_id, x.colors.map((y) => y.name)]), [[null, ['Kırmızı PLA', 'Sarı PLA']]]);
  let j = t.api['jobs.manual']({ printer_id: t.y.id, kind: 'stok', product_id: t.cift.id, qty: 1, grams_per: 100, minutes_per: 90, colors: [pick(c[0].colors, 'Sarı', t.F.yesil)] });
  assert.deepEqual(j.colors.map((x) => [x.name, x.grams, x.own_name]), [['Kırmızı PLA', 60, null], ['Yeşil PLA', 40, 'Sarı PLA']]);
  t.finish(j.id, 100);
  assert.deepEqual(t.used(), { kirmizi: 60, yesil: 40 });
  // Aynı dosyadaki ayrı ürünler: her satırın kendi rengi
  const takim = t.api['products.save']({ name: 'Takım', price_kurus: TL(100), filament_id: t.F.kirmizi, weight_g: 70, print_minutes: 60,
    sliced: { file: null, picked: [1, 2], qty: 1, mode: 'ayri', map: [{ index: 1, filament_id: t.F.kirmizi, role: 'ana' }], plates: [plate(1, 30, [fil(1, 40)]), plate(2, 30, [fil(1, 30)])] },
    variants: [{ name: 'Kedi', plate: 1, price_kurus: TL(50) }, { name: 'Köpek', plate: 2, price_kurus: TL(50) }] });
  const vs = t.api['production.productColors']({ product_id: takim.id }).filter((x) => x.variant_id);
  assert.deepEqual(vs.map((x) => [x.title, x.colors[0].grams]), [['Kedi', 40], ['Köpek', 30]]);
  const jobs = t.api['jobs.manual']({ printer_id: t.y.id, kind: 'stok', product_id: takim.id, lines: [{ variant_id: vs[0].variant_id, qty: 1, colors: [pick(vs[0].colors, 'Kırmızı', t.F.mavi)] }, { variant_id: vs[1].variant_id, qty: 1 }] });
  jobs.forEach((x, i) => t.finish(x.id, i ? 30 : 40));
  assert.deepEqual(t.used(), { kirmizi: 90, yesil: 40, mavi: 40 });
});

test('sipariş ekranındaki "Üretildi" ve "Fire" de basılan renkten düşer', async () => {
  const t = await atolye();
  const o = t.order([t.cift, 2], [t.kutu, 1]);
  assert.deepEqual(o.items[0].colors.map((c) => c.name), ['Kırmızı PLA', 'Sarı PLA']);
  t.api['orders.produce']({ item_id: o.items[0].id, qty: 1, grams: 50, printer_id: t.y.id, minutes: 60, result: 'sorunsuz', colors: [pick(o.items[0].colors, 'Kırmızı', t.F.mavi)] });
  assert.deepEqual(t.used(), { mavi: 30, sari: 20 });
  assert.equal(t.db.get(`SELECT filament_id FROM print_jobs WHERE status='bitti'`).filament_id, t.F.mavi);
  t.api['orders.waste']({ item_id: o.items[1].id, grams: 5, reason: 'tabla', plate: 2, colors: [pick(o.items[1].plates[1].colors, 'Kırmızı', t.F.yesil)] });
  assert.deepEqual(t.used(), { mavi: 30, sari: 20, yesil: 5 });
  assert.equal(t.api['orders.get'](o.id).items[0].filament_id, t.F.kirmizi);
});

test('filamenti seçilmemiş işte renk bitirirken seçilebilir; geçersiz veya bayat seçim hiçbir şey yazmadan reddedilir', async () => {
  const t = await atolye();
  const bos = t.api['products.save']({ name: 'Renksiz', price_kurus: TL(10), weight_g: 20, print_minutes: 10 });
  const o = t.order(bos, t.vazo);
  const j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1 });
  assert.deepEqual(j.colors.map((c) => [c.name, c.filament_id]), [['Filament seçilmedi', null]]);
  t.finish(j.id, 20, { colors: [{ key: j.colors[0].key, filament_id: t.F.mavi }] });
  assert.deepEqual(t.used(), { mavi: 20 });

  const k = t.api['jobs.assign']({ item_id: o.items[1].id, printer_id: t.y.id, qty: 1 });
  t.api['jobs.start']({ id: k.id });
  const end = (colors) => () => t.api['jobs.finish']({ id: k.id, grams: 50, minutes: 60, result: 'sorunsuz', colors });
  assert.throws(end([{ key: k.colors[0].key, filament_id: 9999 }]), /Filament bulunamadı/);
  assert.throws(end([{ key: 'renk|77|77', filament_id: t.F.mavi }]), /Renk listesi değişmiş/);
  assert.throws(end([{ key: k.colors[0].key, filament_id: t.F.mavi, job_id: j.id }]), /Renk listesi değişmiş/);
  assert.equal(t.job(k.id).status, 'basiyor');
  assert.deepEqual(t.used(), { mavi: 20 });
});

test('üretime verirken işaretli tablaların renkleri tek listede toplanır (adet başına)', async () => {
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, document: { addEventListener() {} }, Intl, console });
  for (const f of ['core.js', 'jobcolors.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', f), 'utf8'), ctx, { filename: f });
  const t = await atolye();
  const o = t.order(t.kutu);
  const pl = t.api['production.assignPlates']({ item_id: o.items[0].id });
  const merged = win.L.mergeColors(pl.list, pl.per);
  assert.deepEqual(Array.from(merged, (c) => [c.name, c.grams]), [['Kırmızı PLA', 150], ['Sarı PLA', 10]]);
  // Listedeki anahtar, açılan işte bütün tablaları boyar
  const j = t.api['jobs.assign']({ item_id: o.items[0].id, printer_id: t.y.id, qty: 1, colors: [{ group: 0, key: merged[0].key, filament_id: t.F.mavi }] });
  assert.deepEqual(j.plan.list.map((p) => p.colors[0].name), ['Mavi PLA', 'Mavi PLA']);
  assert.equal(win.L.mergeColors(pl.list.slice(1), 2)[0].grams, 25);
});
