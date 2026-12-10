'use strict';
// Sürüm 0.16 — Baskı Danışmanı (kurallar motoru). Beklenen değerler bilgi bankasından elle çıkarıldı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { advise, RULES } = require('../src/main/advisor');
const { analyzeRisk } = require('../src/main/printrisk');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const S1 = { id: 1, name: 'S1', brand: 'Anycubic', model: 'Kobra S1', enclosure: 'Kapalı', max_nozzle_c: 320, max_bed_c: 120, nozzle_mm: 0.4 };
const RP = { layer_mm: 0.2, line_mm: 0.42, overhang_deg: 45, nozzle_mm: 0.4 };
// Sorunsuz, orta boy bir parçanın risk ölçümü (sentetik)
const PLAIN = { base_mm2: 2500, base_short_mm: 50, height_mm: 40, aspect_ratio: 0.8, min_wall_mm: 2, bridge_mm: 0, overhang_groups: 0, largest_flat_overhang_cm2: 0, islands: 0, min_detail_mm: 3, overhang_hist_cm2: new Array(18).fill(0) };
const DIMS = { width_mm: 50, depth_mm: 50, height_mm: 40 };
const get = (a, key) => a.settings.find((s) => s.key === key);
const codes = (a) => a.warnings.map((w) => w.code);
const num = (s) => Number(String(s).match(/\d+(?:,\d+)?/)[0].replace(',', '.'));

// Kapalı kutu ağı (x0,y0,z0)-(x1,y1,z1), normaller dışa
function box(x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const pos = [];
  for (const t of f) for (const i of t) pos.push(...v[i]);
  return { pos: new Float32Array(pos), triangles: f.length };
}

test('kurallar dosyası: her kuralın kodu, güveni ve kaynağı var', () => {
  for (const r of RULES.rules) {
    assert.ok(r.code, JSON.stringify(r));
    assert.ok(RULES.confidence_levels.includes(r.confidence), r.code);
    assert.ok(r.source, r.code);
    if (r.kind === 'warning') assert.ok(Array.isArray(r.when) && r.text, r.code);
    else assert.ok(r.when && r.then && r.why, r.code);
  }
  // Bilgi bankası güncellemesi: eSUN ABS+ tablası 95–111, G2 PLA 55° / ABS 45°
  assert.deepEqual(RULES.brand_table.find((r) => r.brand === 'eSUN' && r.material === 'ABS').bed, [95, 111]);
  assert.equal(RULES.materials.PLA.overhang_deg, 55);
  assert.equal(RULES.materials.ABS.overhang_deg, 45);
});

test('yivli PLA+ vazo + Kobra S1 + Dekoratif: destek yok (eşik 55°), brim yok, katman 0,20–0,28', () => {
  const m = require('./vase-model')({ U: 240, V: 60 });
  const r = analyzeRisk(m, RP);
  // Vazonun ağzı 45–55° arasında sarkar: 45° eşiğiyle destek isterdi, 55° ile istemez
  const over45 = r.overhang_hist_cm2.slice(9).reduce((s, v) => s + v, 0);
  const over55 = r.overhang_hist_cm2.slice(11).reduce((s, v) => s + v, 0);
  assert.ok(over45 > 20, `45° üstü ${over45} cm²`);
  assert.ok(over55 < 1, `55° üstü ${over55} cm²`);
  const a = advise({ risk: r, dims: { width_mm: 90, depth_mm: 90, height_mm: 178 }, printer: S1, filament: { name: 'Filamix PLA+', brand: 'Filamix', material: 'PLA+' }, goal: 'dengeli', usage: 'dekoratif' });
  assert.equal(get(a, 'support').text, 'Yok');
  assert.match(get(a, 'support').codes, /G2/);
  assert.equal(get(a, 'brim').text, 'Yok');
  const layer = num(get(a, 'layer').text);
  assert.ok(layer >= 0.2 && layer <= 0.28, `katman ${layer}`);
  // Y5: Anycubic Slicer Next tabladan ölçer → 90 − 55 = 35°
  assert.match(get(a, 'support_slicer').text, /^35°/);
  // Aynı vazo PETG ile (eşik 45°) destek ister
  const b = advise({ risk: r, dims: {}, printer: S1, filament: { material: 'PETG' }, goal: 'dengeli', usage: 'dekoratif' });
  assert.notEqual(get(b, 'support').text, 'Yok');
});

test('küçük tabanlı uzun parça: brim 5 mm (G11, güven Düşük)', () => {
  const r = analyzeRisk(box(0, 0, 0, 8, 8, 60), RP);
  assert.ok(r.base_mm2 < 100);
  const a = advise({ risk: r, dims: { width_mm: 8, depth_mm: 8, height_mm: 60 }, printer: S1, filament: { material: 'PLA' }, goal: 'dengeli', usage: 'standart' });
  const brim = get(a, 'brim');
  assert.equal(brim.text, '5 mm');
  assert.equal(brim.codes, 'G11');
  assert.equal(brim.confidence, 'Düşük');
});

test('eSUN PETG + Fonksiyonel: duvar 3–4, dolgu %20–30, tabla eSUN aralığında', () => {
  const a = advise({ risk: PLAIN, dims: DIMS, printer: S1, filament: { name: 'eSUN PETG Siyah', brand: 'eSUN', material: 'PETG' }, goal: 'dengeli', usage: 'fonksiyonel' });
  assert.equal(get(a, 'walls').text, '3–4');
  assert.match(get(a, 'infill').text, /^%20–30/);
  const bed = get(a, 'bed');
  assert.ok(num(bed.text) >= 75 && num(bed.text) <= 91, bed.text);
  assert.match(bed.reason, /marka\/seri tablosu/);
  assert.equal(bed.confidence, 'Orta');
  const noz = num(get(a, 'nozzle').text);
  assert.ok(noz >= 230 && noz <= 260);
});

test('ABS + ACE Pro (çok renkli): A1 kurutma uyarısı var, kasa uyarısı yok (S1 kapalı)', () => {
  const a = advise({ risk: PLAIN, dims: DIMS, printer: S1, filament: { brand: 'eSUN', material: 'ABS+' }, goal: 'dengeli', usage: 'standart', multicolor: true });
  assert.ok(codes(a).includes('A1'));
  assert.match(a.warnings.find((w) => w.code === 'A1').text, /55 °C/);
  assert.ok(!a.warnings.some((w) => w.code === 'M1' && /kapalı kasa ister/.test(w.text)));
  // eSUN ABS+ tabla 95–111 (güncel bilgi bankası)
  const bed = num(get(a, 'bed').text);
  assert.ok(bed >= 95 && bed <= 111, `tabla ${bed}`);
  // Açık kasalı yazıcıda kasa uyarısı çıkar
  const open = advise({ risk: PLAIN, dims: DIMS, printer: { ...S1, enclosure: 'Açık' }, filament: { material: 'ABS' } });
  assert.ok(open.warnings.some((w) => w.code === 'M1' && w.level === 'bad'));
});

test('TPU 95A + çok renkli: dış makaradan besle uyarısı (A2/Y2); sıcaklık uydurulmaz', () => {
  const a = advise({ risk: PLAIN, dims: DIMS, printer: S1, filament: { name: 'Filamix TPU 95A', brand: 'Filamix', material: 'TPU' }, goal: 'dengeli', usage: 'esnek', multicolor: true });
  const w = a.warnings.find((x) => x.code === 'A2 · Y2');
  assert.ok(w);
  assert.match(w.text, /dış makaradan/);
  assert.equal(get(a, 'nozzle').text, '—');
  assert.ok(codes(a).includes('F1'));
});

test('sıcaklık kaynağı ve güveni: genel aralık Düşük, etiket Orta, kalibre Yüksek', () => {
  const base = { risk: PLAIN, dims: DIMS, printer: S1, goal: 'dengeli', usage: 'standart' };
  const gen = get(advise({ ...base, filament: { material: 'PETG' } }), 'nozzle');
  assert.equal(gen.confidence, 'Düşük');
  assert.match(gen.reason, /malzeme genel aralığı/);
  assert.equal(num(gen.text), 240);
  const label = get(advise({ ...base, filament: { material: 'PETG', nozzle_min_c: 235, nozzle_max_c: 245 } }), 'nozzle');
  assert.equal(label.confidence, 'Orta');
  assert.match(label.reason, /makara etiketi/);
  assert.equal(num(label.text), 240);
  const cal = get(advise({ ...base, filament: { material: 'PETG', nozzle_min_c: 235, nozzle_max_c: 245, calibrated: 1 } }), 'nozzle');
  assert.equal(cal.confidence, 'Yüksek');
  assert.match(cal.reason, /kalibre edilmiş/);
});

test('önerilen sıcaklık yazıcı sınırını asla aşmaz', () => {
  const lowP = { ...S1, max_nozzle_c: 260, max_bed_c: 90 };
  for (const goal of ['kalite', 'dengeli', 'hiz', 'dayanim', 'seri']) {
    for (const material of ['PLA', 'PETG', 'ABS', 'ASA']) {
      const a = advise({ risk: PLAIN, dims: DIMS, printer: lowP, filament: { material }, goal, usage: 'standart' });
      assert.ok(num(get(a, 'nozzle').text) <= 260, `${goal} ${material}`);
      assert.ok(num(get(a, 'bed').text) <= 90, `${goal} ${material}`);
    }
  }
  // ASA en az 255 °C ister; 240 °C sınırlı yazıcıda "basamayabilir" uyarısı
  const a = advise({ risk: PLAIN, dims: DIMS, printer: { ...S1, max_nozzle_c: 240 }, filament: { material: 'ASA' } });
  assert.equal(num(get(a, 'nozzle').text), 240);
  assert.ok(a.warnings.some((w) => w.code === 'SINIR'));
});

test('yüzen ada açıdan bağımsız destek ister (G14); dağınık sarkma ağaç destek (G3)', () => {
  const a = advise({ risk: { ...PLAIN, islands: 2 }, dims: DIMS, printer: S1, filament: { material: 'PLA' } });
  assert.match(get(a, 'support').codes, /G14/);
  assert.equal(get(a, 'support').confidence, 'Yüksek');
  const hist = new Array(18).fill(0); hist[13] = 6;
  const b = advise({ risk: { ...PLAIN, overhang_groups: 7, overhang_hist_cm2: hist }, dims: DIMS, printer: S1, filament: { material: 'PLA' } });
  assert.match(get(b, 'support').text, /Ağaç/);
  assert.match(get(b, 'support').codes, /G3/);
});

test('kopyalanacak düz metin ayarları ve uyarıları içerir', () => {
  const a = advise({ risk: PLAIN, dims: DIMS, printer: S1, filament: { material: 'ABS' }, multicolor: true });
  assert.match(a.text, /Katman yüksekliği: /);
  assert.match(a.text, /Uyarılar:/);
  assert.match(a.text, /\[A1\]/);
  assert.doesNotMatch(a.text, /<[a-z]/);
});

test('filament kartı: baskı değerleri isteğe bağlı, kaydedilir ve doğrulanır (v11)', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const a = api['filaments.save']({ name: 'PLA', material: 'PLA', price_kg_kurus: 45000, initial_g: 0, min_g: 0 });
  assert.equal(a.nozzle_min_c, null);
  assert.equal(a.calibrated, 0);
  const b = api['filaments.save']({ ...a, nozzle_min_c: 200, nozzle_max_c: '220', bed_min_c: 55, bed_max_c: 60, dry_c: 50, dry_h: 6, calibrated: 1 });
  assert.deepEqual([b.nozzle_min_c, b.nozzle_max_c, b.bed_min_c, b.bed_max_c, b.dry_c, b.dry_h, b.calibrated], [200, 220, 55, 60, 50, 6, 1]);
  assert.throws(() => api['filaments.save']({ ...b, nozzle_min_c: 240, nozzle_max_c: 200 }), /en düşük/);
  assert.throws(() => api['filaments.save']({ ...b, bed_max_c: 400 }), /0–150/);
});
