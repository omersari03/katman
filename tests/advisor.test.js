'use strict';
// Sürüm 0.16 — Baskı Danışmanı (kurallar motoru). Beklenen değerler bilgi bankasından elle çıkarıldı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { advise, RULES } = require('../src/main/advisor');
const { analyzeRisk } = require('../src/main/printrisk');
const voxels = require('./voxels');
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
  const cal = get(advise({ ...base, filament: { material: 'PETG', nozzle_min_c: 235, nozzle_max_c: 245, calibrated: 1, calib_nozzle_c: 238, calib_printer_id: 1 } }), 'nozzle'); // 0.17.0: kalibrasyon yazıcıya özel
  assert.equal(cal.confidence, 'Yüksek');
  assert.equal(cal.text, '238 °C');
  assert.match(cal.reason, /Filament kartı \(kalibre\)/);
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
  const hist = new Array(18).fill(0); hist[15] = 6; // 75–80°: G15 sınırının (70°) üstü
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
  const b = api['filaments.save']({ ...a, nozzle_min_c: 200, nozzle_max_c: '220', bed_min_c: 55, bed_max_c: 60, dry_c: 50, dry_h: 6, calibrated: 1, calib_nozzle_c: 215 });
  assert.deepEqual([b.nozzle_min_c, b.nozzle_max_c, b.bed_min_c, b.bed_max_c, b.dry_c, b.dry_h, b.calibrated], [200, 220, 55, 60, 50, 6, 1]);
  assert.throws(() => api['filaments.save']({ ...b, nozzle_min_c: 240, nozzle_max_c: 200 }), /en düşük/);
  assert.throws(() => api['filaments.save']({ ...b, bed_max_c: 400 }), /0–150/);
});

// ---------------------------------------------------------------- 0.16.1
test('G15: ağzı 55–70° sarkan PLA+ vazo → "Desteksiz denenebilir" (Orta), destekli ikinci seçenek', () => {
  const r = analyzeRisk(require('./vase-model')({ U: 240, V: 60, flare: 2 }), RP);
  const h = r.overhang_hist_cm2, sum = (a, b) => h.slice(a / 5, b / 5).reduce((s, v) => s + v, 0);
  assert.ok(sum(55, 70) > 50, `55–70° ${sum(55, 70)} cm²`); // gerçek vazodaki gibi büyük, sınırdaki sarkma
  assert.ok(sum(70, 90) < 1);
  const a = advise({ risk: r, dims: { width_mm: 100, depth_mm: 100, height_mm: 178 }, printer: S1, filament: { name: 'Filamix PLA+', brand: 'Filamix', material: 'PLA+' }, goal: 'dengeli', usage: 'dekoratif' });
  const s = get(a, 'support');
  assert.equal(s.text, 'Desteksiz denenebilir');
  assert.equal(s.confidence, 'Orta');
  assert.match(s.codes, /^G15/);
  assert.match(s.alt, /^Destekli: .*eşik 55°/);
  assert.match(a.text, /İkinci seçenek: Destekli/);
});

test('G15 uygulanmaz: 70° üstü büyük sarkma, yüzen ada veya büyük düz alt yüzey varsa destek önerisi kalır', () => {
  const r = analyzeRisk(require('./vase-model')({ U: 240, V: 60, flare: 5 }), RP);
  assert.ok(r.overhang_hist_cm2.slice(14).reduce((s, v) => s + v, 0) > 100);
  const fil = { brand: 'Filamix', material: 'PLA+' };
  const big = get(advise({ risk: r, dims: {}, printer: S1, filament: fil }), 'support');
  assert.match(big.text, /eşik 55°/);
  assert.ok(!big.alt);
  // Sınırdaki sarkma + yüzen ada → G14 ile destek
  const hist = new Array(18).fill(0); hist[12] = 40;
  const isl = get(advise({ risk: { ...PLAIN, islands: 1, overhang_groups: 1, overhang_hist_cm2: hist }, dims: DIMS, printer: S1, filament: fil }), 'support');
  assert.match(isl.codes, /G14/);
  assert.notEqual(isl.text, 'Desteksiz denenebilir');
  // Sınırdaki sarkma + büyük düz alt yüzey → normal destek (G4)
  const flat = get(advise({ risk: { ...PLAIN, overhang_groups: 1, largest_flat_overhang_cm2: 5, overhang_hist_cm2: hist }, dims: DIMS, printer: S1, filament: fil }), 'support');
  assert.match(flat.text, /^Normal/);
  assert.match(flat.codes, /G4/);
});

test('test edilmiş sarkma açısı G2/G15 yerine geçer (güven Yüksek, "sarkma testinizle")', () => {
  const hist = new Array(18).fill(0); hist[12] = 40; // 60–65° arası 40 cm²
  const risk = { ...PLAIN, overhang_groups: 1, overhang_hist_cm2: hist };
  const fil = { material: 'PLA' };
  // Test açısı 65° → eşiği aşan sarkma yok → destek yok
  const ok = get(advise({ risk, dims: DIMS, printer: { ...S1, overhang_tests: '{"PLA":65}' }, filament: fil }), 'support');
  assert.equal(ok.text, 'Yok');
  assert.equal(ok.confidence, 'Yüksek');
  assert.match(ok.reason, /sarkma testinizle belirlendi/);
  assert.equal(ok.codes, 'Test');
  // Test açısı 50° → G15 uygulanmaz, destek önerilir
  const a = advise({ risk, dims: DIMS, printer: { ...S1, overhang_tests: { PLA: 50 } }, filament: fil });
  assert.match(get(a, 'support').text, /eşik 50°/);
  assert.match(get(a, 'support_slicer').text, /^40°/);
  // Başka malzemenin testi PLA'yı etkilemez
  const other = get(advise({ risk, dims: DIMS, printer: { ...S1, overhang_tests: { PETG: 70 } }, filament: fil }), 'support');
  assert.equal(other.text, 'Desteksiz denenebilir');
});

test('çok renk birimi: yazıcıdaki alan marka tahmininin yerine geçer; boşsa tahmin', () => {
  const abs = { material: 'ABS' }, tpu = { material: 'TPU' };
  const base = { risk: PLAIN, dims: DIMS, multicolor: true };
  // ACE 2 Pro 65 °C kurutur → ABS için A1 yok; TPU uyumu bilinmiyor → yumuşak uyarı
  const ace2 = advise({ ...base, printer: { ...S1, multi_unit: 'ACE 2 Pro' }, filament: abs });
  assert.ok(!codes(ace2).includes('A1'));
  const t2 = advise({ ...base, printer: { ...S1, multi_unit: 'ACE 2 Pro' }, filament: tpu }).warnings.find((w) => w.code === 'A2 · Y2');
  assert.equal(t2.level, 'warn');
  // CFS (Anycubic yazıcıda bile) → TPU beslenemez
  const cfs = advise({ ...base, printer: { ...S1, multi_unit: 'CFS' }, filament: tpu }).warnings.find((w) => w.code === 'A2 · Y2');
  assert.equal(cfs.level, 'bad');
  assert.match(cfs.text, /CFS/);
  // "Yok" → birim uyarıları yok, bilgi notu var
  const none = advise({ ...base, printer: { ...S1, multi_unit: 'Yok' }, filament: abs });
  assert.ok(!codes(none).includes('A1'));
  assert.ok(codes(none).includes('Birim'));
  // Boş → markadan tahmin (Anycubic → ACE Pro)
  assert.ok(codes(advise({ ...base, printer: S1, filament: abs })).includes('A1'));
});

test('yazıcı kartı: çok renk birimi ve test açıları kaydedilir, doğrulanır, başka kayıtta korunur (v12)', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const p = api['printers.save']({ name: 'S1', multi_unit: 'ACE Pro', overhang_tests: { PLA: '60', PETG: '', ABS: 45 } });
  assert.equal(p.multi_unit, 'ACE Pro');
  assert.deepEqual(JSON.parse(p.overhang_tests), { PLA: 60, ABS: 45 });
  // Alanları göndermeyen kayıt (ör. kullanımdan kaldır) değerleri silmez
  const q = api['printers.save']({ id: p.id, name: 'S1', active: 1 });
  assert.equal(q.multi_unit, 'ACE Pro');
  assert.deepEqual(JSON.parse(q.overhang_tests), { PLA: 60, ABS: 45 });
  const e = api['printers.save']({ id: p.id, name: 'S1', multi_unit: '', overhang_tests: {} });
  assert.equal(e.multi_unit, null);
  assert.equal(e.overhang_tests, null);
  assert.throws(() => api['printers.save']({ name: 'X', multi_unit: 'Uydurma' }), /listede yok/);
  assert.throws(() => api['printers.save']({ name: 'X', overhang_tests: { PLA: 95 } }), /10–89/);
});

// ---------------------------------------------------------------- 0.16.2
test('G15 yalnız PLA/PLA+: aynı sınırdaki vazo PETG ile destek önerisi alır', () => {
  const r = analyzeRisk(require('./vase-model')({ U: 240, V: 60, flare: 2 }), RP);
  const dims = { width_mm: 100, depth_mm: 100, height_mm: 178 };
  const pla = get(advise({ risk: r, dims, printer: S1, filament: { brand: 'Filamix', material: 'PLA+' } }), 'support');
  assert.equal(pla.text, 'Desteksiz denenebilir');
  for (const material of ['PETG', 'ABS', 'ASA', 'TPU']) {
    const s = get(advise({ risk: r, dims, printer: S1, filament: { brand: 'eSUN', material } }), 'support');
    assert.notEqual(s.text, 'Desteksiz denenebilir', material);
    assert.match(s.text, /eşik 45°/, material);
    assert.doesNotMatch(s.codes, /G15/, material);
    assert.ok(!s.alt, material);
  }
  // PETG için test açısı girilmişse o kullanılır
  const t = get(advise({ risk: r, dims, printer: { ...S1, overhang_tests: { PETG: 75 } }, filament: { material: 'PETG' } }), 'support');
  assert.equal(t.text, 'Yok');
  assert.match(t.reason, /sarkma testinizle/);
});

test('Filamix normal PLA+: marka tablosu 210–230 / 60 °C; Hyper PLA+ kendi satırını alır', () => {
  const base = { risk: PLAIN, dims: DIMS, printer: S1, goal: 'dengeli', usage: 'standart' };
  const a = advise({ ...base, filament: { name: 'Filamix PLA+ Beyaz', brand: 'Filamix', material: 'PLA+' } });
  const noz = get(a, 'nozzle'), bed = get(a, 'bed');
  assert.equal(noz.text, '220 °C');
  assert.equal(bed.text, '60 °C');
  for (const s of [noz, bed]) {
    assert.equal(s.confidence, 'Orta');
    assert.match(s.reason, /marka\/seri tablosu: Makara etiketi \(Ömer, 11\.12\.2026\)/);
  }
  const h = advise({ ...base, filament: { name: 'Filamix Hyper PLA+', brand: 'Filamix', material: 'PLA+' } });
  assert.match(get(h, 'bed').reason, /Hyper PLA\+/);
  assert.match(get(h, 'nozzle').reason, /190–230/);
  // Filamix, PLA+ olmayan düz PLA → genel aralık
  assert.match(get(advise({ ...base, filament: { brand: 'Filamix', material: 'PLA' } }), 'nozzle').reason, /genel aralığı/);
});

// 0.16.3 — bilgi bankası ikinci kanıt grubu: yanlış destek alarmları
const PLAP = { name: 'Filamix PLA+', brand: 'Filamix', material: 'PLA+' };
const adv = (r, material) => advise({ risk: r, dims: DIMS, printer: S1, filament: material === 'PLA+' ? PLAP : { material }, goal: 'dengeli', usage: 'dekoratif' });

test('PLA+ ile 27 mm köprü: destek yok, köprü ayarı fan %100; PETG ile destek var', () => {
  // iki ayak arası 27 mm, 10 mm genişliğinde düz alt yüzey (2,7 cm²)
  const r = analyzeRisk(voxels([[0, 0, 0, 5, 10, 13], [32, 0, 0, 37, 10, 13], [5, 0, 10, 32, 10, 13]]), RP);
  assert.ok(Math.abs(r.bridge_mm - 27) <= 0.5, `köprü ${r.bridge_mm}`);
  assert.ok(r.largest_flat_overhang_cm2 >= 2.5, `düz ${r.largest_flat_overhang_cm2}`);
  assert.equal(r.largest_flat_open_cm2, 0);
  const a = adv(r, 'PLA+');
  assert.equal(get(a, 'support').text, 'Yok');
  assert.doesNotMatch(get(a, 'support').codes, /G4/);
  assert.equal(get(a, 'bridge').text, 'Köprü ayarı · fan %100');
  assert.ok(!codes(a).includes('G6'), codes(a).join());
  assert.equal(RULES.thresholds.pla_bridge_mm, r.bridge_ok_mm);
  for (const m of ['PETG', 'ABS', 'ASA', 'TPU']) {
    const b = adv(r, m);
    assert.notEqual(get(b, 'support').text, 'Yok', m);
    assert.match(get(b, 'support').codes, /G4/, m);
    assert.ok(codes(b).includes('G6') && !get(b, 'bridge'), m);
  }
});

test('PLA+ ile 35 mm köprü (sınır üstü): destek kalır', () => {
  const r = analyzeRisk(voxels([[0, 0, 0, 5, 10, 13], [40, 0, 0, 45, 10, 13], [5, 0, 10, 40, 10, 13]]), RP);
  const a = adv(r, 'PLA+');
  assert.notEqual(get(a, 'support').text, 'Yok');
  assert.match(get(a, 'support').codes, /G4/);
  assert.ok(codes(a).includes('G6') && !get(a, 'bridge'));
});

test('küçük ada (parmak ucu gibi): PLA+ ile sarı uyarı, destek yok; PETG ile G14', () => {
  const r = analyzeRisk(voxels([[0, 0, 0, 5, 10, 13], [5, 0, 10, 20, 10, 13], [17, 0, 6, 20, 10, 10]]), RP);
  assert.equal(r.kucuk_ada, 1);
  const a = adv(r, 'PLA+');
  const w = a.warnings.find((x) => x.code === 'G14b');
  assert.ok(w && w.level === 'warn', codes(a).join());
  assert.match(w.text, /desteksiz denenebilir/);
  assert.ok(!codes(a).includes('G14'));
  assert.doesNotMatch(get(a, 'support').codes, /G14/);
  const b = adv(r, 'PETG');
  assert.ok(codes(b).includes('G14') && !codes(b).includes('G14b'));
  assert.match(get(b, 'support').codes, /G14/);
});

test('büyük gerçek ada: PLA+ ile de G14 zorunlu destek', () => {
  const r = analyzeRisk(voxels([[0, 0, 0, 5, 20, 30], [5, 0, 25, 30, 20, 30], [10, 0, 10, 30, 20, 25]]), RP);
  assert.equal(r.islands, 1);
  const a = adv(r, 'PLA+');
  assert.ok(codes(a).includes('G14'));
  assert.match(get(a, 'support').codes, /G14/);
  assert.notEqual(get(a, 'support').text, 'Yok');
  assert.notEqual(get(a, 'support').text, 'Desteksiz denenebilir');
});

test('0,4 mm boşluklu eklem: ada yok, bilgi uyarısı, destek istemez', () => {
  const r = analyzeRisk(voxels([[0, 0, 0, 25, 10, 5], [0, 0, 5, 5, 10, 65], [5, 0, 50, 20, 10, 65], [15, 0, 7, 20, 10, 50]], { s: [1, 1, 0.2] }), RP);
  assert.equal(r.islands, 0);
  const a = adv(r, 'PLA+');
  const w = a.warnings.find((x) => x.code === 'G14a');
  assert.ok(w && w.level === 'info');
  assert.match(w.text, /eklem \/ dar boşluk/);
  assert.ok(!codes(a).includes('G14'));
  assert.doesNotMatch(get(a, 'support').codes, /G14/);
});
