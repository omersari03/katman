'use strict';
// Sürüm 0.17.0 — filament kalibrasyonu (yazıcıya özel) ve ürün baskı tarifi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { advise } = require('../src/main/advisor');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const schema = require('../src/main/schema');

const RISK = { base_mm2: 2500, base_short_mm: 50, height_mm: 40, aspect_ratio: 0.8, min_wall_mm: 2, bridge_mm: 0, overhang_groups: 0, largest_flat_overhang_cm2: 0, islands: 0, min_detail_mm: 3, overhang_hist_cm2: new Array(18).fill(0) };
const DIMS = { width_mm: 50, depth_mm: 50, height_mm: 40 };
const S1 = { id: 1, name: 'S1', brand: 'Anycubic', model: 'Kobra S1', enclosure: 'Kapalı', max_nozzle_c: 320, max_bed_c: 120, nozzle_mm: 0.4 };
const CAL = { name: 'Filamix PLA+', brand: 'Filamix', material: 'PLA+', nozzle_min_c: 210, nozzle_max_c: 230, calibrated: 1, calib_nozzle_c: 213, calib_bed_c: 57, calib_fan_pct: 85,
  flow_ratio: 0.975, pressure_advance: 0.0285, max_flow_mm3s: 17.5, calib_printer_id: 1, calib_printer_name: 'S1' };
const run = (o = {}) => advise({ risk: RISK, dims: DIMS, printer: S1, filament: CAL, goal: 'dengeli', usage: 'standart', ...o });
const get = (a, k) => a.settings.find((s) => s.key === k);
async function fresh() {
  const db = await Database.open(null);
  const api = createServices(db);
  const pr = api['printers.save']({ name: 'Kobra', brand: 'Anycubic', model: 'Kobra S1' });
  const pr2 = api['printers.save']({ name: 'A1', brand: 'Bambu Lab', model: 'A1' });
  const fil = api['filaments.save']({ name: 'PLA+ Siyah', brand: 'Filamix', material: 'PLA+', color: 'Siyah', price_kg_kurus: 50000, initial_g: 1000 });
  return { db, api, pr, pr2, fil };
}

test('bu yazıcıda kalibre filament: danışman kalibre değerleri ve "Yüksek" güveni verir', () => {
  const a = run({ goal: 'hiz' }); // hedef sıcaklığı kaydırsa da kalibre değer değişmez
  const want = { nozzle: '213 °C', bed: '57 °C', fan: '%85', flow_ratio: '0,975', pressure_advance: '0,0285', max_flow_mm3s: '17,5 mm³/s' };
  for (const [k, text] of Object.entries(want)) {
    const s = get(a, k);
    assert.equal(s.text, text, k);
    assert.equal(s.confidence, 'Yüksek', k);
    assert.match(s.reason, /^Filament kartı \(kalibre\)/, k);
  }
  assert.doesNotMatch(get(a, 'nozzle').reason, /üst yarısı/);
  assert.ok(!a.warnings.some((w) => /^T5/.test(w.code)));
  // Girilmemiş kalibrasyon alanı normal kurallarla önerilir; akış satırları çıkmaz
  const b = run({ filament: { ...CAL, calib_bed_c: null, calib_fan_pct: null, flow_ratio: null, pressure_advance: null, max_flow_mm3s: null } });
  assert.notEqual(get(b, 'bed').confidence, 'Yüksek');
  assert.ok(!get(b, 'flow_ratio') && !get(b, 'pressure_advance') && !get(b, 'max_flow_mm3s'));
  // Yazıcının sınırı kalibre değerde de aşılmaz
  assert.equal(get(run({ printer: { ...S1, max_nozzle_c: 205 } }), 'nozzle').text, '205 °C');
});

test('başka yazıcıda kalibre: değerler kullanılmaz, bilgi gösterilir', () => {
  const a = run({ printer: { ...S1, id: 2, name: 'Diğer' } });
  assert.equal(get(a, 'nozzle').text, '220 °C'); // makara etiketi 210–230
  assert.equal(get(a, 'nozzle').confidence, 'Orta');
  assert.notEqual(get(a, 'bed').text, '57 °C');
  assert.ok(!get(a, 'flow_ratio') && !get(a, 'pressure_advance') && !get(a, 'max_flow_mm3s'));
  const w = a.warnings.find((x) => x.code === 'T5 · F1');
  assert.match(w.text, /başka yazıcıda kalibre \(S1\)/);
  // Yazıcısı girilmemiş veya işaretsiz kalibrasyon da kullanılmaz
  assert.match(run({ filament: { ...CAL, calib_printer_id: null } }).warnings.find((x) => x.code === 'T5 · F1').text, /girilmemiş/);
  const off = run({ filament: { ...CAL, calibrated: 0 } });
  assert.equal(get(off, 'nozzle').text, '220 °C');
  assert.ok(off.warnings.some((x) => x.code === 'T5 · F3'));
});

test('filament kalibrasyonu kaydedilir, doğrulanır ve nozul sıcaklığı olmadan işaretlenemez', async () => {
  const { db, api, pr, fil } = await fresh();
  const vals = { calib_nozzle_c: '213', calib_bed_c: 57, calib_fan_pct: 85, flow_ratio: '0,975', pressure_advance: '0,0285', max_flow_mm3s: 17.5, calib_printer_id: pr.id, calib_date: '2026-12-11', calib_note: '0,4 nozul' };
  assert.throws(() => api['filaments.save']({ ...fil, calibrated: 1 }), /nozul sıcaklığını girin/);
  api['filaments.save']({ ...fil, ...vals, calibrated: 1 });
  const row = () => api['filaments.list']({ includeInactive: true }).find((f) => f.id === fil.id);
  assert.deepEqual(Object.keys(vals).map((k) => row()[k]), [213, 57, 85, 0.975, 0.0285, 17.5, pr.id, '2026-12-11', '0,4 nozul']);
  assert.equal(row().calib_printer_name, 'Kobra');
  // Alanları göndermeyen kayıt kalibrasyonu silmez
  api['filaments.save']({ id: fil.id, name: 'Yeni ad', price_kg_kurus: 50000, active: 1 });
  assert.equal(row().pressure_advance, 0.0285);
  assert.equal(row().calibrated, 1);
  assert.throws(() => api['filaments.save']({ ...row(), flow_ratio: 9 }), /Akış oranı 0,5–1,5/);
  assert.throws(() => api['filaments.save']({ ...row(), calib_date: '2026-02-31' }), /tarihi geçersiz/);
  // Eski sürümde sıcaklıksız işaretlenmiş kart pasife alınabilir
  db.run('UPDATE filaments SET calib_nozzle_c=NULL WHERE id=?', [fil.id]);
  assert.equal(api['filaments.save']({ ...row(), active: 0 }).active, 0);
  // Kalibrasyon yazıcısı silinirse filament kalır, bağ kalkar
  api['printers.delete']({ id: pr.id });
  assert.equal(row().calib_printer_id, null);
});

const RECIPE = { layer_mm: 0.2, walls: 3, top_layers: 4, bottom_layers: 4, infill_pct: 15, infill_pattern: 'Gyroid', support: 'agac', support_deg: 55, brim_mm: 0, nozzle_c: 213, bed_c: 57, fan_pct: 85, note: 'Arka yüz tablada', result: 'sorunsuz', date: '2026-12-11' };

test('baskı tarifi kaydedilir, yeniden açılınca aynı gelir; göndermeyen kayıt ve kopya korur', async () => {
  const { api, pr, fil } = await fresh();
  const sent = { ...RECIPE, printer_id: pr.id, filament_id: fil.id };
  const u = api['products.save']({ name: 'Vazo', price_kurus: 1000, filament_id: fil.id, weight_g: 10, print_minutes: 10, print_recipe: sent });
  const want = { ...sent, printer_name: 'Kobra', filament_name: 'Filamix · PLA+ · Siyah' };
  assert.deepEqual(api['products.get'](u.id).print_recipe, want);
  // Formun yaptığı gibi okunan tarif aynen geri kaydedilir
  api['products.save'](api['products.get'](u.id));
  assert.deepEqual(api['products.get'](u.id).print_recipe, want);
  const { print_recipe, ...rest } = api['products.get'](u.id);
  api['products.save'](rest);
  assert.deepEqual(api['products.get'](u.id).print_recipe, want);
  assert.deepEqual(api['products.duplicate'](u.id).print_recipe, want);
  // Boş form tarif oluşturmaz; geçersiz değer ürünü kaydettirmez
  api['products.save']({ ...rest, print_recipe: { result: 'denenmedi', note: '', layer_mm: null } });
  assert.equal(api['products.get'](u.id).print_recipe, null);
  assert.throws(() => api['products.save']({ ...rest, print_recipe: { nozzle_c: 900 } }), /Nozul sıcaklığı 150–500/);
  assert.throws(() => api['products.save']({ ...rest, print_recipe: { support: 'x' } }), /destek türü/);
  // Yazıcı silinse de ürün kaydedilebilir ve tarifte adı kalır
  api['products.save']({ ...rest, print_recipe: want });
  api['printers.delete']({ id: pr.id });
  const again = api['products.save'](api['products.get'](u.id)).print_recipe;
  assert.deepEqual([again.printer_id, again.printer_name], [null, 'Kobra']);
});

test('panoya kopyalanan tarifte destek eşiği tabladan yazılır (Y5): 55° dikeyden → 35°', async () => {
  const { api, pr, pr2, fil } = await fresh();
  for (const p of [pr.id, pr2.id, null]) {
    const t = api['products.recipeText']({ recipe: { ...RECIPE, printer_id: p, filament_id: fil.id }, title: 'Vazo' });
    assert.match(t, /^Baskı tarifi — Vazo\n/);
    assert.match(t, /\nDestek: Ağaç \(organic\)\nDestek eşiği: 35° \(tabladan ölçülür\)\n/);
    assert.doesNotMatch(t, /55°/);
    assert.match(t, /\nKatman yüksekliği: 0,2 mm\n/);
    assert.match(t, /\nBrim: Yok\n/);
    assert.match(t, /\nSonuç: Sorunsuz \(11\.12\.2026\)$/);
  }
  assert.doesNotMatch(api['products.recipeText']({ recipe: { ...RECIPE, support: 'yok' } }), /eşiği/);
  assert.throws(() => api['products.recipeText']({ recipe: {} }), /boş/);
});

test('danışman önerisi tarife kopyalanabilir ve dilimleyici metni danışmanla aynı eşiği verir', async () => {
  const { api, pr, fil } = await fresh();
  const hist = new Array(18).fill(0); hist[15] = 6;
  const a = run({ risk: { ...RISK, overhang_groups: 7, overhang_hist_cm2: hist } });
  assert.deepEqual(a.recipe, { layer_mm: 0.2, walls: 3, top_layers: 4, bottom_layers: 4, infill_pct: 20, infill_pattern: 'Grid', support: 'agac', support_deg: 55, brim_mm: 0, nozzle_c: 213, bed_c: 57, fan_pct: 85 });
  assert.match(get(a, 'support_slicer').text, /^35°/);
  const t = api['products.recipeText']({ recipe: { ...a.recipe, printer_id: pr.id, filament_id: fil.id } });
  assert.match(t, /Destek eşiği: 35°/);
  // Desteksiz denenebilir (G15) → destek yok, ikinci seçenek nota yazılır
  const h2 = new Array(18).fill(0); h2[12] = 5;
  const b = run({ risk: { ...RISK, overhang_groups: 1, overhang_hist_cm2: h2 } }).recipe;
  assert.equal(b.support, 'yok');
  assert.match(b.note, /desteksiz denenebilir; sorun çıkarsa Normal destek, eşik 35° \(tabladan\)/);
  // Değer bilinmiyorsa uydurulmaz
  assert.equal(run({ filament: { material: 'TPU' } }).recipe.nozzle_c, undefined);
});

test('iş kartında ürünün tarifi okunur; farklı yazıcı ve filament not edilir', async () => {
  const { api, pr, pr2, fil } = await fresh();
  const other = api['filaments.save']({ name: 'PETG', material: 'PETG', price_kg_kurus: 50000, initial_g: 1000 });
  const u = api['products.save']({ name: 'Vazo', price_kurus: 1000, filament_id: fil.id, weight_g: 10, print_minutes: 10, print_recipe: { ...RECIPE, printer_id: pr.id, filament_id: fil.id } });
  const same = api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: u.id, qty: 1 });
  const jobs = () => api['production.board']().printers.flatMap((p) => p.jobs);
  const r = jobs().find((j) => j.id === same.id).recipe;
  assert.equal(r.summary, '0,2 mm · 3 duvar · %15 dolgu · ağaç destek · 213/57 °C');
  assert.equal(r.result_text, 'Sorunsuz (11.12.2026)');
  assert.deepEqual(r.notes, []);
  assert.deepEqual(r.lines.find((x) => x[0] === 'Destek eşiği'), ['Destek eşiği', '35° (tabladan ölçülür)']);
  api['products.save']({ ...api['products.get'](u.id), filament_id: other.id });
  const diff = api['jobs.manual']({ printer_id: pr2.id, kind: 'stok', product_id: u.id, filament_id: other.id, qty: 1 });
  assert.equal(jobs().find((j) => j.id === diff.id).recipe.notes.length, 2);
  // Tarifi olmayan ürünün işinde tarif yok
  const v = api['products.save']({ name: 'Tarifsiz', price_kurus: 1000, filament_id: fil.id, weight_g: 10, print_minutes: 10 });
  const j = api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: v.id, qty: 1 });
  assert.equal(jobs().find((x) => x.id === j.id).recipe, null);
});

test('v12 → v13: önce yedek çağrılır, eski filament ve ürünler korunur', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v13-')), 'lume.db');
  const later = schema.migrations.splice(12);
  try {
    const old = await Database.open(file);
    old.tx(() => {
    old.run("INSERT INTO filaments(name, material, price_kg_kurus, calibrated, created_at, updated_at) VALUES ('Eski', 'PLA', 1000, 1, '2026-01-01', '2026-01-01')");
    old.run("INSERT INTO products(code, name, price_kurus, created_at, updated_at) VALUES ('URN-1', 'Eski ürün', 500, '2026-01-01', '2026-01-01')");
    });
  } finally { schema.migrations.push(...later); }
  const calls = [];
  const db = await Database.open(file, { beforeMigrate: (from) => calls.push(from) });
  assert.deepEqual(calls, [12]);
  const api = createServices(db);
  const f = api['filaments.list']().find((x) => x.name === 'Eski');
  assert.deepEqual([f.calibrated, f.calib_nozzle_c, f.calib_printer_id], [1, null, null]);
  const p = api['products.list']({}).find((x) => x.name === 'Eski ürün');
  assert.equal(api['products.get'](p.id).print_recipe, null);
});
