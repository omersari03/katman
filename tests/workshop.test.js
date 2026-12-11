'use strict';
// Sürüm 0.18.0 — iş başlarken tarif fotoğrafı, baskı sonucu/nedeni ve danışmanın atölye kaydından öğrenmesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { advise } = require('../src/main/advisor');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const schema = require('../src/main/schema');

const RECIPE = { layer_mm: 0.2, walls: 3, infill_pct: 15, support: 'yok', nozzle_c: 220, bed_c: 60 };
const RISK = { base_mm2: 2500, base_short_mm: 50, height_mm: 40, aspect_ratio: 0.8, min_wall_mm: 2, bridge_mm: 0, overhang_groups: 0, largest_flat_overhang_cm2: 0, islands: 0, min_detail_mm: 3, overhang_hist_cm2: new Array(18).fill(0) };
async function fresh() {
  const db = await Database.open(null);
  const api = createServices(db);
  const pr = api['printers.save']({ name: 'Kobra', brand: 'Anycubic', model: 'Kobra S1', enclosure: 'Kapalı', max_nozzle_c: 320, max_bed_c: 120 });
  const pr2 = api['printers.save']({ name: 'A1', brand: 'Bambu Lab', model: 'A1' });
  const fil = api['filaments.save']({ name: 'PLA+ Siyah', brand: 'Filamix', material: 'PLA+', color: 'Siyah', price_kg_kurus: 50000, initial_g: 5000 });
  const prod = api['products.save']({ name: 'Vazo', price_kurus: 1000, filament_id: fil.id, weight_g: 10, print_minutes: 10, print_recipe: RECIPE });
  const start = (o = {}) => { const j = api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: prod.id, qty: 1, ...o }); api['jobs.start']({ id: j.id }); return j.id; };
  const finish = (o = {}, jo = {}) => api['jobs.finish']({ id: start(jo), grams: 10, minutes: 10, result: 'sorunsuz', ...o });
  const waste = (reason, o = {}) => { const id = start(o); api['jobs.waste']({ id, grams: 5, reason }); api['jobs.remove']({ id }); return id; };
  const snap = (id) => JSON.parse(db.value('SELECT recipe_snapshot FROM print_jobs WHERE id=?', [id]));
  const advice = (o = {}, x = {}) => advise({ risk: RISK, printer: api['printers.get'](pr.id), filament: fil, workshop: api['production.workshop']({ product_id: prod.id, printer_id: pr.id, filament_id: fil.id, ...o }), ...x }).workshop;
  return { db, api, pr, pr2, fil, prod, start, finish, waste, snap, advice };
}

test('iş başlayınca tarif kopyalanır; tarif değişince eski kayıt değişmez', async () => {
  const { db, api, pr, fil, prod, start, snap } = await fresh();
  const id = start();
  assert.equal(snap(id).nozzle_c, 220);
  // Tarifte yazmayan yazıcı ve filament işin gerçeğinden gelir
  assert.deepEqual([snap(id).printer_id, snap(id).printer_name, snap(id).filament_id, snap(id).filament_name], [pr.id, 'Kobra', fil.id, 'Filamix · PLA+ · Siyah']);
  const before = db.value('SELECT recipe_snapshot FROM print_jobs WHERE id=?', [id]);
  api['products.save']({ ...api['products.get'](prod.id), print_recipe: { ...RECIPE, nozzle_c: 205 } });
  assert.equal(db.value('SELECT recipe_snapshot FROM print_jobs WHERE id=?', [id]), before);
  const card = api['production.board']().printers[0].jobs.find((j) => j.id === id);
  assert.match(card.recipe.summary, /220\/60 °C/); // basılan işte başladığı andaki tarif görünür
  api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'sorunsuz' });
  assert.equal(snap(id).nozzle_c, 220);
  // Tarifi olmayan ürün
  const bare = api['products.save']({ name: 'Tarifsiz', price_kurus: 1000, filament_id: fil.id, weight_g: 10, print_minutes: 10 });
  assert.equal(snap(start({ product_id: bare.id })), null);
});

test('fire nedeni zorunlu ve listeden; her deneme kendi tarifi, notu ve fotoğrafıyla ayrı saklanır', async () => {
  const { db, api, prod, start, snap } = await fresh();
  const id = start();
  assert.throws(() => api['jobs.waste']({ id, grams: 5 }), /Fire nedeni zorunludur/);
  assert.throws(() => api['jobs.waste']({ id, grams: 5, reason: 'uydurma' }), /listede yok/);
  assert.throws(() => api['jobs.waste']({ id, grams: 5, reason: 'tabla', photo: '../x.png' }), /Fotoğraf adı/);
  assert.equal(api['production.defects']().length, 10);
  api['jobs.waste']({ id, grams: 5, reason: 'tabla', note: 'sol köşe', photo: 'a1.jpg' });
  api['products.save']({ ...api['products.get'](prod.id), print_recipe: { ...RECIPE, bed_c: 65 } });
  api['jobs.start']({ id });
  api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'sorunsuz' });
  const h = api['products.printHistory']({ product_id: prod.id });
  assert.equal(h.rows.length, 2);
  const f = h.rows.find((r) => r.result === 'fire');
  assert.deepEqual([f.reason_label, f.result_note, f.result_photo, f.actual_grams], ['Tablaya yapışmadı / kalktı', 'sol köşe', 'a1.jpg', 5]);
  assert.equal(snap(f.id).bed_c, 60);
  assert.equal(snap(id).bed_c, 65);
  assert.deepEqual([h.stats.total, h.stats.ok_pct, h.stats.fire_pct, h.stats.fire_grams_pct], [2, 50, 50, 33.3]);
  // Fire stoktan bir kez düşer
  assert.equal(db.value("SELECT SUM(-grams) FROM filament_movements WHERE kind='fire'"), 5);
});

test('Bitir: kusurluda neden zorunlu; sonucu kayıtsız eski işler yüzdeye katılmaz', async () => {
  const { api, prod, start, finish } = await fresh();
  const id = start();
  assert.throws(() => api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'kusurlu' }), /Kusurlu baskıda neden zorunludur/);
  assert.throws(() => api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'fire', reason: 'tabla' }), /Fire/);
  assert.throws(() => api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'olmaz' }), /geçersiz/);
  assert.equal(api['jobs.finish']({ id, grams: 10, minutes: 10, result: 'kusurlu', reason: 'ipciklenme' }).reason_label, 'İpçiklenme');
  finish();
  finish({ result: undefined });
  const { stats } = api['products.printHistory']({ product_id: prod.id });
  assert.deepEqual([stats.total, stats.recorded, stats.ok_pct, stats.fire_pct], [3, 2, 50, 0]);
});

test('2 kez "tablaya yapışmadı" → öneri çıkar; 1 kez veya başka yazıcıda → çıkmaz', async () => {
  const { db, pr2, waste, advice } = await fresh();
  waste('tabla');
  waste('tabla', { printer_id: pr2.id });
  assert.deepEqual(advice().tips, []);
  waste('tabla');
  const [t] = advice().tips;
  assert.equal(t.text, 'Brim 5 mm, tabla +5 °C (60 → 65 °C), tablayı temizle');
  assert.equal(t.reason, 'neden: son 30 günde 2 kez tablaya yapışmadı');
  assert.equal(t.source, 'Atölye kaydı');
  // 30 günden eski kayıtlar sayılmaz
  db.run("UPDATE print_jobs SET finished_at='2020-01-01 10:00:00' WHERE result='fire'");
  assert.deepEqual(advice().tips, []);
});

test('aynı tabladaki işler tek baskı sayılır', async () => {
  const { api, pr, fil, prod, advice } = await fresh();
  const ids = [1, 2].map(() => api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: prod.id, qty: 1 }).id);
  api['jobs.plate']({ ids });
  const fail = () => { api['jobs.start']({ id: ids[0] }); api['jobs.waste']({ id: ids[0], grams: 6, reason: 'tabla' }); };
  fail();
  assert.deepEqual(advice().tips, []);
  assert.equal(api['filaments.printStats']({ filament_id: fil.id }).fire, 1);
  fail();
  assert.equal(advice().tips[0].count, 2);
});

test('öneriler: sarkma, ipçiklenme, katman ayrılması, tıkanma; yazıcı sınırı ve çelişki', async () => {
  const { api, pr, waste, advice } = await fresh();
  for (const r of ['sarkma', 'ipciklenme', 'katman', 'tikanma', 'olcu']) { waste(r); waste(r); }
  const w = advice();
  const tip = (k, x = w) => x.tips.find((t) => t.key === k).text;
  assert.equal(tip('sarkma'), 'Desteği aç (eşik 35° tabladan)');
  assert.equal(tip('ipciklenme'), 'Filamenti kurut, nozul −5 °C (220 → 215 °C)');
  assert.equal(tip('katman'), 'Nozul +5 °C (220 → 225 °C), fanı azalt');
  assert.equal(tip('tikanma'), 'Nozul −5 °C (220 → 215 °C), kapalı kasada kapağı arala, en çok akışı düşür');
  assert.ok(!w.tips.some((t) => t.key === 'olcu')); // önerisi olmayan neden
  assert.match(w.conflict, /çelişiyor/);
  // Destek zaten açıksa eşik düşer: dikeyden 55 → 50, dilimleyicide tabladan 35 → 40 (Y5)
  const hist = new Array(18).fill(0); hist[15] = 6;
  const s = advice({}, { risk: { ...RISK, overhang_hist_cm2: hist, overhang_groups: 1 } });
  assert.match(tip('sarkma', s), /dikeyden 55° → 50° \(dilimleyicide tabladan 35° → 40°\)/);
  const p = api['printers.get'](pr.id);
  assert.match(tip('katman', advice({}, { printer: { ...p, max_nozzle_c: 222 } })), /en çok 222 °C/);
  assert.match(tip('katman', advice({}, { printer: { ...p, max_nozzle_c: 220 } })), /artırılamaz/);
  assert.doesNotMatch(tip('tikanma', advice({}, { printer: { ...p, enclosure: 'Açık' } })), /kapağı/);
});

test('sorunsuz baskı → kanıtlı tarif öne çıkar; ürün, yazıcı ve filament eşleşmeli; tarif kendiliğinden değişmez', async () => {
  const { api, pr, pr2, fil, prod, finish, advice } = await fresh();
  assert.equal(advice().proven, null);
  finish({ result: 'kusurlu', reason: 'tabla' });
  assert.equal(advice().proven, null);
  finish(); finish();
  // Farklı ayarla tek sorunsuz baskı: çok kanıtlı tarif önde kalır
  api['products.save']({ ...api['products.get'](prod.id), print_recipe: { ...RECIPE, nozzle_c: 205 } });
  finish();
  const { proven } = advice();
  assert.equal(proven.title, 'Kanıtlı tarif (2 sorunsuz baskı)');
  assert.equal(proven.confidence, 'Yüksek');
  assert.deepEqual([proven.recipe.nozzle_c, proven.recipe.printer_id, proven.recipe.filament_id, proven.defective], [220, pr.id, fil.id, 1]);
  assert.equal(advice({ printer_id: pr2.id }).proven, null);
  assert.equal(advice({ product_id: null }).proven, null);
  assert.equal(api['products.get'](prod.id).print_recipe.nozzle_c, 205);
  const text = advise({ risk: RISK, printer: api['printers.get'](pr.id), filament: fil, workshop: api['production.workshop']({ product_id: prod.id, printer_id: pr.id, filament_id: fil.id }) }).text;
  assert.match(text, /Kanıtlı tarif \(2 sorunsuz baskı\)/);
});

test('filament kartı: sorunsuz ve fire sayısı, en sık fire nedeni', async () => {
  const { api, fil, finish, waste } = await fresh();
  assert.deepEqual(api['filaments.printStats']({ filament_id: fil.id }), { ok: 0, defective: 0, fire: 0, top_reason: null, top_count: 0 });
  finish(); waste('katman'); waste('tabla'); waste('tabla');
  assert.deepEqual(api['filaments.printStats']({ filament_id: fil.id }), { ok: 1, defective: 0, fire: 3, top_reason: 'Tablaya yapışmadı / kalktı', top_count: 2 });
});

test('v13 → v14: önce yedek çağrılır; basılmakta olan ve biten işler korunur, sonuç boş gelir', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'katman-v14-')), 'lume.db');
  const later = schema.migrations.splice(13);
  try {
    const old = await Database.open(file);
    old.tx(() => {
      old.run("INSERT INTO printers(name, status, created_at, updated_at) VALUES ('P','basiyor','2026-01-01','2026-01-01')");
      old.run("INSERT INTO products(code, name, price_kurus, created_at, updated_at) VALUES ('URN-1','Ü',500,'2026-01-01','2026-01-01')");
      for (const s of ['basiyor', 'bitti']) old.run("INSERT INTO print_jobs(printer_id, kind, product_id, title, qty, grams_per, minutes_per, status, finished_at, created_at, updated_at) VALUES (1,'stok',1,'Ü',1,5,5,?,'2026-01-01 10:00:00','2026-01-01','2026-01-01')", [s]);
    });
  } finally { schema.migrations.push(...later); }
  const calls = [];
  const db = await Database.open(file, { beforeMigrate: (from) => calls.push(from) });
  assert.deepEqual(calls, [13]);
  const api = createServices(db);
  api['jobs.finish']({ id: 1, grams: 5, minutes: 5, result: 'sorunsuz' });
  const { stats, rows } = api['products.printHistory']({ product_id: 1 });
  assert.deepEqual([stats.total, stats.recorded], [2, 1]);
  assert.equal(rows.find((r) => r.id === 2).result, null);
});
