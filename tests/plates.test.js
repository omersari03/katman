'use strict';
// Sürüm 0.21.0 — tabla tabla gram, renk ve süre: elle giriş, üretim hattında tabla tabla başlat / bitir / fire, stok ve rezerv.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { clean, jobPlates } = require('../src/main/sliced');
const schema = require('../src/main/schema');

const TL = (x) => Math.round(x * 100);
const fil = (index, grams, more = {}) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false, ...more });
const plate = (index, minutes, filaments, more = {}) => ({ index, name: null, manual: true, minutes, minutes0: minutes, total_g: filaments.reduce((a, f) => a + f.grams, 0), filaments, settings: {}, ...more });

// Kutu: 3 tabla. 1: yeşil 100 + beyaz 10 (120 dk) · 2: yeşil 50 (60 dk) · 3: beyaz 40 + PVA 5 (30 dk)
async function kutu({ per = 1, stock = 1000 } = {}) {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const f = (color, material = 'PLA') => api['filaments.save']({ name: `${material} ${color}`, material, color, price_kg_kurus: TL(500), initial_g: stock });
  const yesil = f('Yeşil'), beyaz = f('Beyaz'), pva = f('Natural', 'PVA'), kirmizi = f('Kırmızı'), siyah = f('Siyah');
  const sliced = {
    file: null, picked: [1, 2, 3], qty: per,
    map: [{ index: 1, filament_id: yesil.id, role: 'ana' }, { index: 2, filament_id: beyaz.id, role: 'renk' }, { index: 3, filament_id: pva.id, role: 'destek' }],
    plates: [plate(1, 120, [fil(1, 100), fil(2, 10)], { name: 'Gövde' }), plate(2, 60, [fil(1, 50)]), plate(3, 30, [fil(2, 40), fil(3, 5)])],
  };
  const urun = api['products.save']({
    name: 'Kutu', price_kurus: TL(400), filament_id: yesil.id, weight_g: 200 / per, support_g: 5 / per, print_minutes: 210 / per, packaging_kurus: 0, sliced,
    materials: [{ filament_id: beyaz.id, grams: 50 / per, role: 'renk' }, { filament_id: pva.id, grams: 5 / per, role: 'destek' }],
    variants: [{ name: 'Kırmızı siyah', filament_id: kirmizi.id, materials: [siyah.id, null] }],
  });
  const p1 = api['printers.save']({ name: 'Sol' });
  const p2 = api['printers.save']({ name: 'Sağ' });
  const fils = { yesil, beyaz, pva, kirmizi, siyah };
  const order = (item) => { const o = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: urun.id, qty: 1, ...item }] }); return { o, item: api['orders.get'](o.id).items[0] }; };
  const g = (key, name) => api['filaments.list']().find((x) => x.id === fils[name].id)[key];
  return { db, api, urun, p1, p2, fils, order, stock: (n) => g('stock_g', n), reserved: (n) => g('reserved_g', n) };
}
const run = (api, id, grams, minutes, more = {}) => { api['jobs.start']({ id, ...(more.plate ? { plate: more.plate } : {}) }); return api['jobs.finish']({ id, grams, minutes, result: 'sorunsuz', ...more }); };

test('çok tablalı iş tabla tabla biter: her tabla kendi renginden düşer, ürün yalnız son tablada üretildi sayılır', async () => {
  const t = await kutu();
  const { o, item } = t.order();
  assert.equal(t.api['production.board']().pending[0].plate_count, 3);
  assert.deepEqual([t.reserved('yesil'), t.reserved('beyaz'), t.reserved('pva')], [150, 50, 5]);
  let j = t.api['jobs.assign']({ item_id: item.id, printer_id: t.p1.id, qty: 1 });
  assert.deepEqual([j.plan.total, j.plan.done, j.plan.next, j.est_grams, j.est_minutes], [3, 0, 1, 205, 210]);
  assert.deepEqual(j.plan.list.map((p) => [p.label, p.grams, p.minutes, p.colors.map((c) => `${c.name} ${c.grams}`)]),
    [['Tabla 1 · Gövde', 110, 120, ['Yeşil PLA 100', 'Beyaz PLA 10']], ['Tabla 2', 50, 60, ['Yeşil PLA 50']], ['Tabla 3', 45, 30, ['Beyaz PLA 40', 'Natural PVA 5']]]);

  j = t.api['jobs.start']({ id: j.id });
  assert.equal(j.plan.current, 1);
  assert.throws(() => t.api['jobs.start']({ id: j.id }));
  j = t.api['jobs.finish']({ id: j.id, grams: 121, minutes: 130, result: 'sorunsuz' });
  assert.deepEqual([j.status, j.plan.done, j.plan.next, j.plan.current, j.left_grams, j.left_minutes], ['sirada', 1, 2, null, 95, 90]);
  assert.deepEqual([t.stock('yesil'), t.stock('beyaz'), t.stock('pva')], [890, 989, 1000]); // 121 g, 100:10 oranında
  assert.deepEqual([t.reserved('yesil'), t.reserved('beyaz'), t.reserved('pva')], [50, 40, 5]); // basılan tabla rezervden çıkar
  assert.equal(t.api['orders.get'](o.id).items[0].produced_qty, 0);
  assert.equal(t.api['printers.list']().find((p) => p.id === t.p1.id).queued_minutes, 90);
  assert.equal(t.api['printers.get'](t.p1.id).status, 'bosta');

  // Tabla seçilerek başlatılabilir; biten tabla yeniden başlatılamaz
  assert.throws(() => t.api['jobs.start']({ id: j.id, plate: 1 }), /zaten basılmış/);
  j = run(t.api, j.id, 45, 33, { plate: 3 });
  assert.deepEqual([j.plan.list.map((p) => p.done), t.stock('beyaz'), t.stock('pva')], [[1, 0, 1], 949, 995]);
  j = run(t.api, j.id, 52, 61, { result: 'kusurlu', reason: 'tabla', note: 'köşe' });
  assert.deepEqual([j.status, j.result, j.actual_grams, j.actual_minutes, j.result_note], ['bitti', 'kusurlu', 218, 224, 'Tabla 2: köşe']);
  const item2 = t.api['orders.get'](o.id).items[0];
  assert.equal(item2.produced_qty, 1);
  assert.deepEqual([t.stock('yesil'), t.stock('beyaz'), t.stock('pva')], [838, 949, 995]); // son tablada bütün iş yeniden düşmez
  assert.deepEqual([t.reserved('yesil'), t.reserved('beyaz'), t.reserved('pva')], [0, 0, 0]);
  const h = t.api['products.printHistory']({ product_id: t.urun.id });
  assert.deepEqual([h.stats.total, h.stats.ok, h.stats.defective, h.stats.fire, h.rows.length, h.rows[0].plate_count], [3, 2, 1, 0, 1, 3]);
});

test('tabla firesi: yalnız o tablanın renkleri düşer, biten tablalar durur, fire oranı tabla sayısına göre', async () => {
  const t = await kutu();
  const { item } = t.order();
  let j = t.api['jobs.assign']({ item_id: item.id, printer_id: t.p1.id, qty: 1 });
  j = run(t.api, j.id, 110, 120);
  t.api['jobs.start']({ id: j.id });
  t.api['jobs.waste']({ id: j.id, grams: 20, reason: 'tabla' });
  j = t.api['production.board']().printers[0].jobs[0];
  assert.deepEqual([j.id, j.status, j.plan.done, j.plan.next, j.plan.current, j.fire_grams], [j.id, 'sirada', 1, 2, null, 20]);
  assert.deepEqual([t.stock('yesil'), t.stock('beyaz'), t.stock('pva')], [880, 990, 1000]);
  // Başka yazıcıya taşınınca ilerleme korunur; kalanlar tek kayıtla bitirilebilir
  j = t.api['jobs.move']({ id: j.id, printer_id: t.p2.id });
  assert.equal(j.plan.done, 1);
  j = run(t.api, j.id, 95, 90, { all: true });
  assert.deepEqual([j.status, j.actual_grams, j.actual_minutes], ['bitti', 205, 210]);
  assert.deepEqual([t.stock('yesil'), t.stock('beyaz'), t.stock('pva')], [830, 950, 995]);
  const h = t.api['products.printHistory']({ product_id: t.urun.id });
  assert.deepEqual([h.stats.total, h.stats.fire, h.stats.fire_pct], [4, 1, 25]);
  assert.deepEqual(t.db.all(`SELECT title, qty, grams_per, minutes_per FROM print_jobs WHERE status='fire'`), [{ title: 'Kutu — Tabla 2', qty: 1, grams_per: 50, minutes_per: 60 }]);
});

test('adet: bir takımdan birden çok ürün çıkıyorsa tabla sayısı ona göre; bölme ve birleştirme kuralları', async () => {
  const t = await kutu({ per: 2 });
  const { item } = t.order({ qty: 3 });
  let j = t.api['jobs.assign']({ item_id: item.id, printer_id: t.p1.id, qty: 3 });
  assert.deepEqual([j.plan.total, j.plan.list.map((p) => p.need), j.est_grams], [6, [2, 2, 2], 410]);
  const part = t.api['jobs.split']({ id: j.id, qty: 1, printer_id: t.p2.id });
  const jobs = t.api['production.board']().printers.flatMap((p) => p.jobs);
  assert.deepEqual(jobs.map((x) => [x.qty, x.plan.total]), [[2, 3], [1, 3]]);
  assert.ok(part);
  j = run(t.api, j.id, 110, 120);
  assert.equal(j.plan.next, 2);
  assert.throws(() => t.api['jobs.split']({ id: j.id, qty: 1, printer_id: t.p2.id }), /bölünemez/);
  const elle = t.api['jobs.manual']({ printer_id: t.p1.id, kind: 'deneme', title: 'Küp', qty: 1, grams_per: 5, minutes_per: 10, filament_id: t.fils.yesil.id });
  assert.throws(() => t.api['jobs.plate']({ ids: [j.id, elle.id] }), /3 ayrı tabladan/);
  // 2'li takımdan 1 ürünlük sipariş: basılan tablanın fazlası başka siparişin rezervini azaltmaz
  const k = await kutu({ per: 2 });
  const tek = k.order({ qty: 1 });
  k.order({ qty: 2 });
  assert.equal(k.reserved('yesil'), 225);
  const b = k.api['jobs.assign']({ item_id: tek.item.id, printer_id: k.p1.id, qty: 1 });
  run(k.api, b.id, 110, 120);
  assert.equal(k.reserved('yesil'), 175);
});

test('varyasyon: ana ve ek rengin filamenti tabla tabla değişir', async () => {
  const t = await kutu();
  const v = t.api['products.get'](t.urun.id).variants[0];
  const { item } = t.order({ variant_id: v.id });
  let j = t.api['jobs.assign']({ item_id: item.id, printer_id: t.p1.id, qty: 1 });
  assert.deepEqual(j.plan.list.map((p) => p.colors.map((c) => c.name)), [['Kırmızı PLA', 'Siyah PLA'], ['Kırmızı PLA'], ['Siyah PLA', 'Natural PVA']]);
  j = run(t.api, j.id, 110, 120);
  assert.deepEqual([t.stock('kirmizi'), t.stock('siyah'), t.stock('yesil'), t.stock('beyaz')], [900, 990, 1000, 1000]);
});

test('stok için baskı: ürün rafa bir kez girer; gram elle yazılırsa veya tek tabla varsa eski düzen sürer', async () => {
  const t = await kutu();
  let j = t.api['jobs.manual']({ printer_id: t.p1.id, kind: 'stok', product_id: t.urun.id, qty: 1 });
  for (const [g, m] of [[110, 120], [50, 60], [45, 30]]) {
    assert.equal(t.api['products.get'](t.urun.id).stock.reduce((a, x) => a + x.qty, 0), 0);
    j = run(t.api, j.id, g, m);
  }
  assert.equal(j.status, 'bitti');
  assert.equal(t.api['products.get'](t.urun.id).stock.reduce((a, x) => a + x.qty, 0), 1);
  assert.equal(t.api['jobs.manual']({ printer_id: t.p1.id, kind: 'stok', product_id: t.urun.id, qty: 1, grams_per: 10, minutes_per: 5 }).plan, null);
  const p = t.api['products.get'](t.urun.id);
  t.api['products.save']({ ...p, sliced: { ...p.sliced, picked: [1] } });
  j = t.api['jobs.manual']({ printer_id: t.p1.id, kind: 'stok', product_id: t.urun.id, qty: 1 });
  assert.equal(j.plan, null);
  assert.equal(run(t.api, j.id, 200, 100).status, 'bitti');
});

test('stok yetersizse iş kartında baskıdan önce söylenir; basılan tablalar yeniden istenmez', async () => {
  const t = await kutu({ stock: 120 });
  const { item } = t.order();
  let j = t.api['jobs.assign']({ item_id: item.id, printer_id: t.p1.id, qty: 1 });
  assert.ok(j.warnings.some((w) => /Stok yetersiz: PLA Yeşil — gereken 150 g, stokta 120 g/.test(w)), j.warnings.join());
  j = run(t.api, j.id, 110, 120);
  assert.ok(j.warnings.some((w) => /gereken 50 g, stokta 20 g/.test(w)));
  t.api['settings.set']({ stock_tracking: 0 });
  assert.ok(!t.api['production.board']().printers[0].jobs[0].warnings.some((w) => /Stok yetersiz/.test(w)));
});

test('sipariş ekranından fire: seçilen tablanın renklerinden düşer', async () => {
  const t = await kutu();
  const { o, item } = t.order();
  assert.deepEqual(item.plates.map((p) => [p.label, p.need]), [['Tabla 1 · Gövde', 1], ['Tabla 2', 1], ['Tabla 3', 1]]);
  t.api['orders.waste']({ item_id: item.id, grams: 9, reason: 'tabla', printer_id: t.p1.id, plate: 3 });
  assert.deepEqual([t.stock('yesil'), t.stock('beyaz'), t.stock('pva')], [1000, 992, 999]);
  assert.throws(() => t.api['orders.waste']({ item_id: item.id, grams: 9, reason: 'tabla', printer_id: t.p1.id, plate: 9 }), /Tabla bulunamadı/);
  assert.equal(t.api['orders.get'](o.id).items[0].produced_qty, 0);
});

test('0,01 g hassasiyetindeki destek ve renk kaydı engellemez; ek renkte kullanılan filament silinemez', async () => {
  const t = await kutu();
  const p = t.api['products.save']({ name: 'x', price_kurus: 1, filament_id: t.fils.yesil.id, weight_g: 50, support_g: 12.36, materials: [{ filament_id: t.fils.pva.id, grams: 12.36, role: 'destek' }, { filament_id: t.fils.beyaz.id, grams: 0.04, role: 'renk' }] });
  assert.deepEqual(p.materials.map((m) => m.grams), [12.36, 0.04]);
  assert.throws(() => t.api['products.save']({ ...p, materials: [{ filament_id: t.fils.pva.id, grams: 12.5, role: 'destek' }] }), /destek ağırlığından/);
  for (const n of ['beyaz', 'pva', 'siyah']) assert.equal(t.api['filaments.deleteCheck']({ id: t.fils[n].id }).ok, false, n);
  const bos = t.api['filaments.save']({ name: 'Boş', material: 'PLA', price_kg_kurus: 1, initial_g: 1 });
  assert.equal(t.api['filaments.deleteCheck']({ id: bos.id }).ok, true);
});

test('tabla listesi: seçilmeyen tabla katılmaz, ana filamente eşlenen renk ana sayılır, bozuk kayıt temizlenir', () => {
  const s = clean({ qty: 0, picked: [1, 2, 99], map: [{ index: 1, filament_id: 5, role: 'ana' }, { index: 2, filament_id: 5, role: 'renk' }, { index: 3, filament_id: 6, role: 'renk' }],
    plates: [plate(1, 10, [fil(1, 10), fil(2, 2)]), plate(2, 20, [fil(3, 4), fil(1, 0)]), plate(3, 30, [fil(1, 99)])] });
  assert.deepEqual([s.qty, s.picked, s.plates[0].manual], [1, [1, 2], true]);
  const list = jobPlates(s, { extras: [{ filament_id: 7, grams: 4, role: 'renk' }], mainId: 5 }); // 6 yerine formda 7 seçilmiş
  assert.deepEqual(list.map((p) => [p.index, p.grams, p.materials]), [[1, 12, [{ filament_id: 5, role: 'ana', grams: 12 }]], [2, 4, [{ filament_id: 7, role: 'renk', grams: 4 }]]]);
  assert.equal(jobPlates({ ...s, picked: [1] }), null);
  assert.equal(jobPlates(null), null);
});

test('tabla penceresi yardımcıları: renk sütunları, ikinci dosyanın eklenmesi, elle girilen tablo', () => {
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, console, setTimeout, Intl, document: { addEventListener() {} } });
  for (const f of ['core.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', f), 'utf8'), ctx, { filename: f });
  const L = win.L;
  const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  const pla = (i, g, color) => fil(i, g, { type: 'PLA', color });
  const a = { file: 'a.gcode.3mf', plates: [plate(1, 10, [pla(1, 5, '#111111'), pla(2, 3, '#FFFFFF')], { manual: false })] };
  const b = { file: 'kapak.gcode', plates: [plate(1, 20, [pla(1, 7, '#FFFFFF'), pla(2, 1, '#FF0000')], { manual: false })] };
  same(L.slicedSlots(a.plates).map((s) => [s.index, s.color]), [[1, '#111111'], [2, '#FFFFFF']]);
  const r = L.slicedAppend(L.slicedOpen(a), b);
  same(r.plates.map((p) => [p.index, p.name, p.filaments.map((f) => [f.index, f.grams])]), [[1, null, [[1, 5], [2, 3]]], [2, 'kapak', [[2, 7], [3, 1]]]]);
  assert.equal(r.file, 'a.gcode.3mf + kapak.gcode');
  same(L.slicedMerge(r.plates).filaments.map((f) => [f.index, f.grams]), [[1, 5], [2, 10], [3, 1]]);
  // Elle girilen tabla "düzeltildi" sayılmaz
  const m = plate(1, 60, [fil(1, 20)]); m.filaments[0].grams = 25;
  assert.equal(L.slicedEdited(m), false);
  assert.equal(L.slicedEdited({ ...m, manual: false }), true);
  L.state = { info: { imagesUrl: '' } };
  const html = L.slicedTable({ picked: [1, 2], map: [{ index: 1, filament_id: 4, role: 'ana' }], plates: [plate(1, 60, [fil(1, 20)], { name: '<b>Kapak' }), plate(2, 30, [fil(1, 10), fil(2, 3)])] }, [{ id: 4, color: 'Mavi', color_hex: '#0000FF', price_kg_kurus: 50000 }]);
  assert.match(html, /Mavi/);
  assert.match(html, /Toplam \(2 tabla\)/);
  assert.match(html, /&lt;b&gt;Kapak/);
});

test('iş kartı: tablalar, basılanın gerçek gramı renklere dağıtılır, ad kaçışlanır, yalnız basılmamış tabla başlatılır', () => {
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, console, setTimeout, Intl, Date, document: { addEventListener() {} } });
  for (const f of ['core.js', 'pages/production.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', f), 'utf8'), ctx, { filename: f });
  const L = win.L;
  const p = (index, done, more) => ({ index, label: `Tabla ${index}`, image: null, minutes: 60, grams: 100, need: 1, done, actual_grams: done ? 110 : 0, actual_minutes: done ? 70 : 0, colors: [{ name: 'Yeşil PLA', grams: 90, color_hex: '#00AA00' }, { name: 'Beyaz PLA', grams: 10, color_hex: null }], ...more });
  const plan = { done: 1, total: 2, current: null, next: 2, list: [p(1, 1), p(2, 0, { label: 'Tabla 2 · <img src=x>' })] };
  const html = L.planHtml(plan, { startJob: 5 });
  assert.match(html, /1\/2 tabla basıldı/);
  assert.match(html, /Yeşil PLA 99 g/);
  assert.match(html, /Yeşil PLA 90 g/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.equal((html.match(/data-act="start"/g) || []).length, 1);
  assert.match(html, /data-part="2"/);
  assert.equal((L.planHtml({ ...plan, current: 2 }).match(/data-act="start"/g) || []).length, 0);
  assert.match(L.jobEta('2020-01-01 10:00:00', 90), /^01\.01 11:30 \(süre doldu\)$/);
});

test('sürüm 15 → 16: yedek istenir, sıradaki işler olduğu gibi kalır ve eskisi gibi biter', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v16-')), 'lume.db');
  const later = schema.migrations.splice(schema.migrations.findIndex((m) => m.version === 16));
  let id;
  try {
    const old = await Database.open(file);
    old.tx(() => {
    old.run(`INSERT INTO filaments(name, material, price_kg_kurus, stock_g, created_at, updated_at) VALUES ('PLA','PLA',50000,1000,'2026-01-01','2026-01-01')`);
    old.run(`INSERT INTO printers(name, status, created_at, updated_at) VALUES ('Sol','bosta','2026-01-01','2026-01-01')`);
    id = old.run(`INSERT INTO print_jobs(printer_id, kind, title, qty, filament_id, grams_per, minutes_per, position, status, created_at, updated_at) VALUES (1,'deneme','Eski iş',2,1,10,20,1,'sirada','2026-01-01','2026-01-01')`).lastId;
    });
    old.close();
  } finally { schema.migrations.push(...later); }
  const calls = [];
  const db = await Database.open(file, { beforeMigrate: (from) => calls.push(from) });
  assert.deepEqual(calls, [15]);
  const api = createServices(db);
  const j = run(api, id, 25, 40);
  assert.deepEqual([j.status, j.plan, j.est_grams, j.actual_grams], ['bitti', null, 20, 25]);
  assert.equal(api['filaments.list']()[0].stock_g, 975);
  db.close();
});
