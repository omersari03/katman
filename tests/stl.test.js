'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStl, analyze, densityFor } = require('../src/main/stl');

// Dışa dönük normallerle kutu üçgenleri
function box(x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return f.map((t) => t.map((i) => v[i]));
}
function binary(tris) {
  const b = Buffer.alloc(84 + tris.length * 50);
  b.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => { let o = 84 + i * 50 + 12; for (const p of t) for (const c of p) { b.writeFloatLE(c, o); o += 4; } });
  return b;
}
function ascii(tris) {
  return Buffer.from('solid test\n' + tris.map((t) => `facet normal 0 0 0\n outer loop\n${t.map((p) => `  vertex ${p.join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n') + '\nendsolid test\n');
}

test('STL: 20 mm küp — ölçü, hacim, kapalılık, desteksiz', () => {
  const a = analyze(parseStl(binary(box(0, 0, 0, 20, 20, 20))));
  assert.equal(a.triangles, 12);
  assert.deepEqual([a.width_mm, a.depth_mm, a.height_mm], [20, 20, 20]);
  assert.equal(a.volume_cm3, 8);
  assert.equal(a.area_cm2, 24);
  assert.equal(a.watertight, true);
  assert.equal(a.support_g, 0);
  assert.equal(a.needs_support, false);
  assert.equal(a.layers, 100);
  // Bağımsız hesap: içteki boşluk (20 − 2×0,84)² × (20 − 2×0,8) → gerçek kabuk 1825 mm³; köşeler iki kez sayılırsa 1984 çıkıyordu
  const shell = 8000 - (20 - 1.68) ** 2 * (20 - 1.6);
  const exact = (shell + (8000 - shell) * 0.15) * 1.24 / 1000;
  assert.ok(Math.abs(a.part_g - exact) / exact < 0.03, `${a.part_g} g ≈ ${exact.toFixed(2)} g`);
  // Süre: itilen hacim / 12 mm³/sn + katman başına 9 sn
  const sec = (a.part_g / 1.24) * 1000 / 12 + 100 * 9;
  assert.ok(Math.abs(a.print_minutes - sec / 60) <= 1, `${a.print_minutes} dk ≈ ${(sec / 60).toFixed(1)} dk`);
});

test('STL: ASCII ve ikili dosya aynı sonucu verir', () => {
  const tris = box(-5, -5, 3, 15, 10, 8);
  const a = analyze(parseStl(ascii(tris)));
  const b = analyze(parseStl(binary(tris)));
  assert.equal(a.volume_cm3, b.volume_cm3);
  assert.equal(a.part_g, b.part_g);
  assert.deepEqual([a.width_mm, a.depth_mm, a.height_mm], [20, 15, 5]);
});

test('STL: mantar şekli — şapka altı destek ister, ters çevrilince istemez', () => {
  const tris = [...box(10, 10, 0, 20, 20, 20), ...box(0, 0, 20, 30, 30, 25)];
  const a = analyze(parseStl(binary(tris)));
  assert.equal(a.needs_support, true);
  // Çıkıntı alanı = 900 − 100 (gövdenin üstü) = 800 mm²; destek hacmi ≈ 800 × 20 mm
  assert.ok(Math.abs(a.overhang_cm2 - 8) < 0.5, 'çıkıntı ' + a.overhang_cm2);
  const expect = 800 * 20 * 0.15 * 1.24 / 1000;
  assert.ok(Math.abs(a.support_g - expect) / expect < 0.08, `destek ${a.support_g} ≈ ${expect}`);
  const flipped = analyze(parseStl(binary(tris)), { rotate: 'x180' });
  assert.equal(flipped.needs_support, false);
  assert.equal(flipped.height_mm, 25);
});

test('STL: dolgu, yoğunluk ve kalibrasyon katsayıları gramaja yansır', () => {
  const mesh = parseStl(binary(box(0, 0, 0, 40, 40, 40)));
  const base = analyze(mesh);
  const full = analyze(mesh, { infill_pct: 100 });
  assert.equal(full.part_g, Math.round(64000 * 1.24 / 1000 * 10) / 10); // %100 dolgu = katı hacim
  assert.ok(full.part_g > base.part_g);
  const petg = analyze(mesh, { density: densityFor('PETG') });
  assert.ok(petg.part_g > base.part_g);
  const cal = analyze(mesh, { weight_factor: 1.1, time_factor: 0.5 });
  assert.ok(Math.abs(cal.part_g - base.part_g * 1.1) < 0.11);
  assert.ok(Math.abs(cal.print_minutes - base.print_minutes * 0.5) <= 1);
});

test('STL: ters normaller düzeltilir, açık model uyarılır, bozuk dosya reddedilir', () => {
  const inv = box(0, 0, 0, 10, 10, 10).map((t) => [t[0], t[2], t[1]]);
  const a = analyze(parseStl(binary(inv)));
  assert.equal(a.volume_cm3, 1);
  assert.equal(a.inverted, true);
  const open = analyze(parseStl(binary(box(0, 0, 0, 10, 10, 10).slice(0, 11))));
  assert.equal(open.watertight, false);
  assert.ok(open.warnings.some((w) => w.includes('kapalı değil')));
  assert.throws(() => parseStl(Buffer.from('bu bir stl değil, sadece metin dosyası')), /STL/);
  assert.equal(densityFor('petg'), 1.27);
  assert.equal(densityFor('Silk PLA'), 1.24);
});

test('STL: ürün kaydı STL alanlarını saklar, ayarlar ve filament yoğunluğu analize girer', async () => {
  const { Database } = require('../src/main/db');
  const { createServices } = require('../src/main/services');
  const db = await Database.open(null);
  const api = createServices(db);
  assert.equal(db.value('SELECT MAX(version) FROM schema_migrations'), require('../src/main/schema').migrations.length);
  const petg = api['filaments.save']({ name: 'PETG Siyah', material: 'PETG', price_kg_kurus: 60000, stock_g: 1000 });
  api['settings.set']({ slice_infill_pct: '20', slice_weight_factor: '1.1' });
  const P = api['stl.params']({ filament_id: petg.id, rotate: 'x90' });
  assert.equal(P.density, 1.27);
  assert.equal(P.infill_pct, 20);
  assert.equal(P.weight_factor, 1.1);
  assert.equal(P.rotate, 'x90');
  const a = analyze(parseStl(binary(box(0, 0, 0, 20, 20, 20))), P);
  const file = 'a'.repeat(64) + '.stl';
  const p = api['products.save']({ name: 'Küp', price_kurus: 10000, filament_id: petg.id, weight_g: a.part_g, support_g: a.support_g, print_minutes: a.print_minutes,
    width_mm: a.width_mm, depth_mm: a.depth_mm, height_mm: a.height_mm, stl_file: file, stl_name: 'küp.stl', stl_analysis: a });
  assert.equal(p.stl_file, file);
  assert.equal(p.stl_name, 'küp.stl');
  assert.equal(JSON.parse(p.stl_analysis).part_g, a.part_g);
  assert.ok(p.unit_cost_kurus > 0);
  // Kopyalanan ürün STL bağlantısını korur
  const c = api['products.duplicate'](p.id);
  assert.equal(c.stl_file, file);
  // Dosya adı dışarıdan yol içeremez
  assert.throws(() => api['products.save']({ name: 'X', price_kurus: 1, stl_file: '../../etc/passwd' }), /STL/);
  db.close();
});

test('Şema güncellemesi: eski sürüm veritabanı güncellenmeden önce yedek kancası çağrılır, veri korunur', async () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const schema = require('../src/main/schema');
  const { Database } = require('../src/main/db');
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-upg-')), 'lume.db');
  const later = schema.migrations.splice(1);
  try {
    const old = await Database.open(file);
    old.tx(() => old.run("INSERT INTO products(code,name,price_kurus,created_at,updated_at) VALUES ('URN-1','Eski',100,'2026-01-01','2026-01-01')"));
    old.close();
  } finally { schema.migrations.push(...later); }
  const calls = [];
  const db = await Database.open(file, { beforeMigrate: (from, bytes) => calls.push({ from, bytes }) });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].from, 1);
  const copy = await Database.openBytes(calls[0].bytes);
  assert.equal(copy.value('SELECT MAX(version) FROM schema_migrations'), 1); // yedek eski sürümde
  assert.equal(copy.value('SELECT name FROM products'), 'Eski');
  copy.close();
  assert.equal(db.value('SELECT MAX(version) FROM schema_migrations'), require('../src/main/schema').migrations.length);
  assert.equal(db.value('SELECT name FROM products'), 'Eski');
  db.close();
  // Güncel veritabanında kanca tekrar çağrılmaz
  const again = await Database.open(file, { beforeMigrate: () => calls.push('x') });
  assert.equal(calls.length, 1);
  again.close();
});
