'use strict';
// Baskı riski ölçümleri: bilinen sonuçlu yapay modeller (değerler elle hesaplandı).
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeRisk } = require('../src/main/printrisk');
const { analyze } = require('../src/main/stl');

// Dolu küplerden (voksel) kapalı yüzey üretir: yalnızca boş komşuya bakan yüzler, normaller dışa doğru.
// boxes: [x0,y0,z0,x1,y1,z1] (voksel birimi, dolu), holes: aynı biçimde boşaltılacak kutular.
// s: voksel ölçüsü mm olarak [sx, sy, sz].
function voxels(boxes, { holes = [], s = [1, 1, 1] } = {}) {
  const set = new Set();
  const K = (x, y, z) => `${x},${y},${z}`;
  for (const [x0, y0, z0, x1, y1, z1] of boxes) for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) set.add(K(x, y, z));
  for (const [x0, y0, z0, x1, y1, z1] of holes) for (let x = x0; x < x1; x++) for (let y = y0; y < y1; y++) for (let z = z0; z < z1; z++) set.delete(K(x, y, z));
  const out = [];
  const P = (x, y, z) => [x * s[0], y * s[1], z * s[2]];
  const quad = (a, b, c, d) => { out.push(...a, ...b, ...c, ...a, ...c, ...d); };
  for (const k of set) {
    const [x, y, z] = k.split(',').map(Number);
    if (!set.has(K(x, y, z - 1))) quad(P(x, y, z), P(x, y + 1, z), P(x + 1, y + 1, z), P(x + 1, y, z));
    if (!set.has(K(x, y, z + 1))) quad(P(x, y, z + 1), P(x + 1, y, z + 1), P(x + 1, y + 1, z + 1), P(x, y + 1, z + 1));
    if (!set.has(K(x - 1, y, z))) quad(P(x, y, z), P(x, y, z + 1), P(x, y + 1, z + 1), P(x, y + 1, z));
    if (!set.has(K(x + 1, y, z))) quad(P(x + 1, y, z), P(x + 1, y + 1, z), P(x + 1, y + 1, z + 1), P(x + 1, y, z + 1));
    if (!set.has(K(x, y - 1, z))) quad(P(x, y, z), P(x + 1, y, z), P(x + 1, y, z + 1), P(x, y, z + 1));
    if (!set.has(K(x, y + 1, z))) quad(P(x, y + 1, z), P(x, y + 1, z + 1), P(x + 1, y + 1, z + 1), P(x + 1, y + 1, z));
  }
  return { pos: new Float32Array(out), triangles: out.length / 9 };
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≉ ${b} (±${tol})`);
const has = (r, code) => r.warnings.some((w) => w.code === code);

test('Risk: 1 mm duvarlı içi boş kapalı kutu → en ince duvar ≈ 1,0 mm', () => {
  const m = voxels([[0, 0, 0, 20, 20, 20]], { holes: [[1, 1, 1, 19, 19, 19]] });
  const r = analyzeRisk(m);
  near(r.min_wall_mm, 1.0, 0.05, 'en ince duvar');
  assert.ok(has(r, 'wall_load'), '1,2 mm altı: taşıyıcı duvar uyarısı');
  assert.ok(!has(r, 'wall_print'), '0,84 mm üstü: "basılmayabilir" uyarısı olmamalı');
  near(r.base_mm2, 400, 0.5, 'taban alanı');
  assert.equal(r.islands, 0);
});

test('Risk: ince duvar kademeleri — nozul altı kırmızı, 2 × çizgi altı sarı, 1,2 mm altı sarı', () => {
  const hollow = (w) => voxels([[0, 0, 0, 40, 40, 40]], { holes: [[1, 1, 1, 39, 39, 39]], s: [w, w, w] });
  const codes = (r) => r.warnings.filter((x) => x.code.startsWith('wall')).map((x) => x.code + ':' + x.level);
  // 0,3 mm < 0,4 mm nozul → basılmayabilir (kırmızı)
  const r3 = analyzeRisk(hollow(0.3));
  near(r3.min_wall_mm, 0.3, 0.03, '0,3 mm duvar');
  assert.deepEqual(codes(r3), ['wall_print:bad']);
  // 0,5 mm: nozul (0,4) ile 2 × 0,42 = 0,84 arası → dilimleyicide kontrol (sarı)
  const r5 = analyzeRisk(hollow(0.5));
  near(r5.min_wall_mm, 0.5, 0.05, '0,5 mm duvar');
  assert.deepEqual(codes(r5), ['wall_thin:warn']);
  // Nozul ayarı dikkate alınır: 0,6 mm nozulda 0,5 mm duvar basılmayabilir
  assert.deepEqual(codes(analyzeRisk(hollow(0.5), { nozzle_mm: 0.6 })), ['wall_print:bad']);
  // 1 mm: taşıyıcı duvar için ince (sarı)
  assert.deepEqual(codes(analyzeRisk(hollow(1))), ['wall_load:warn']);
});

test('Risk: Ayarlardaki destek eşiği (sarkma açısı) risk ve yön hesaplarında kullanılır', () => {
  // 50° eğimli çatı: tabla üstünde kutu + bir yana taşan, alt yüzü 50° (dikeyden 40°) eğik kanat
  const tris = [];
  const add = (...p) => tris.push(...p.flat());
  const q = (a, b, c, d) => { add(a, b, c); add(a, c, d); };
  // Kama: x 0–20, y 0–10; tabanı x 0–5 (tabla), üstü z=20; sağ alt yüz (5,0)→(20,~12,6) eğik
  const A = [0, 0, 0], B = [5, 0, 0], C = [20, 0, 12.6], D = [20, 0, 20], E = [0, 0, 20];
  const Y = (p) => [p[0], 10, p[2]];
  // ön (y=0, normal −y) ve arka (y=10, normal +y) beşgenler
  add(A, E, D); add(A, D, C); add(A, C, B);
  add(Y(A), Y(B), Y(C)); add(Y(A), Y(C), Y(D)); add(Y(A), Y(D), Y(E));
  q(A, B, Y(B), Y(A)); // taban
  q(B, C, Y(C), Y(B)); // eğik alt yüz (dikeyden ~40°)
  q(C, D, Y(D), Y(C)); // sağ dik yüz
  q(D, E, Y(E), Y(D)); // üst
  q(E, A, Y(A), Y(E)); // sol
  const m = { pos: new Float32Array(tris) };
  const r30 = analyzeRisk(m, { overhang_deg: 30 });
  const r60 = analyzeRisk(m, { overhang_deg: 60 });
  assert.equal(r30.params.overhang_deg, 30);
  assert.ok(r30.overhang_groups >= 1, '30° eşikte eğik yüz sarkma sayılır');
  assert.equal(r60.overhang_groups, 0, '60° eşikte sayılmaz');
  const none = (r) => r.orientations.find((o) => o.rotate === 'none');
  assert.ok(none(r30).overhang_cm2 > 0);
  assert.equal(none(r60).overhang_cm2, 0);
});

test('Risk: 20 mm açıklıklı köprü → köprü ≈ 20 mm (iki ucu dayalı), konsol yok, ada yok', () => {
  // İki sütun (x 0–5 ve 25–30, 10 mm yüksek) ve üstlerinde 3 mm kalınlıkta tabla
  const m = voxels([[0, 0, 0, 5, 10, 10], [25, 0, 0, 30, 10, 10], [0, 0, 10, 30, 10, 13]]);
  const r = analyzeRisk(m);
  near(r.bridge_mm, 20, 0.4, 'köprü açıklığı');
  assert.equal(r.cantilever_mm, 0);
  assert.equal(r.islands, 0);
  assert.ok(has(r, 'bridge'));
});

test('Risk: tek ucu dayalı kol (Γ) → konsol ≈ 15 mm, köprü yok', () => {
  const m = voxels([[0, 0, 0, 5, 10, 13], [5, 0, 10, 20, 10, 13]]);
  const r = analyzeRisk(m);
  near(r.cantilever_mm, 15, 0.4, 'konsol');
  assert.equal(r.bridge_mm, 0);
  assert.equal(r.islands, 0);
  assert.ok(has(r, 'cantilever'));
});

test('Risk: kolun ucundan aşağı sarkan uç → yüzen ada ≥ 1', () => {
  const m = voxels([[0, 0, 0, 5, 10, 13], [5, 0, 10, 20, 10, 13], [17, 0, 6, 20, 10, 10]]);
  const r = analyzeRisk(m);
  assert.ok(r.islands >= 1, `ada: ${r.islands}`);
  assert.ok(has(r, 'island'));
});

test('Risk: mantar şekli → sarkma ve büyük düz alt yüzey var, yüzen ada yok', () => {
  const m = voxels([[8, 8, 0, 12, 12, 10], [0, 0, 10, 20, 20, 14]]);
  const r = analyzeRisk(m);
  assert.equal(r.islands, 0);
  assert.equal(r.overhang_groups, 1);
  near(r.largest_overhang_cm2, 3.84, 0.01, 'sarkma alanı (400 − 16 mm²)');
  assert.ok(has(r, 'flat'));
});

test('Risk: 5×5×40 mm sütun → yüksek oran ve küçük taban uyarısı', () => {
  const r = analyzeRisk(voxels([[0, 0, 0, 5, 5, 40]]));
  near(r.aspect_ratio, 8, 0.01, 'oran');
  near(r.base_mm2, 25, 0.01, 'taban');
  near(r.cog_height_mm, 20, 0.01, 'ağırlık merkezi');
  assert.ok(has(r, 'tip'));
  // Karşılaştırma: 20 mm küpte devrilme uyarısı yok
  assert.ok(!has(analyzeRisk(voxels([[0, 0, 0, 20, 20, 20]])), 'tip'));
});

test('Risk: 0,6 mm basamak → en küçük dikey detay ≈ 0,6 mm', () => {
  // 0,6 mm yüksek vokseller: 10 kat taban (6 mm), yarısında 1 kat basamak
  const m = voxels([[0, 0, 0, 20, 10, 10], [0, 0, 10, 10, 10, 11]], { s: [1, 1, 0.6] });
  const r = analyzeRisk(m);
  near(r.min_detail_mm, 0.6, 0.01, 'dikey detay');
});

test('Risk: L şekli → yatık yön, dik yönden daha yüksek puan alır', () => {
  // Dik L: 5 mm kalın, 40 mm yüksek kol + 30 mm ayak; 10 mm derin
  const m = voxels([[0, 0, 0, 5, 10, 40], [5, 0, 0, 30, 10, 5]]);
  const r = analyzeRisk(m);
  const score = (k) => r.orientations.find((o) => o.rotate === k).score;
  assert.equal(r.orientations.length, 6);
  assert.ok(score('x90') > score('none'), `yatık ${score('x90')} > dik ${score('none')}`);
  assert.ok(score('x-90') > score('none'));
  assert.ok(score('none') > score('x180'), 'ters çevrilmiş (çıkıntılı) yön en kötülerden');
  assert.equal(r.orientations.filter((o) => o.recommended).length, 1);
  assert.ok(['x90', 'x-90'].includes(r.orientations[0].rotate));
  assert.equal(r.orientations.find((o) => o.current).rotate, 'none');
});

test('Risk: mevcut analyze() sonucu değişmez; risk seçili yöne göre hesaplanır', () => {
  const m = voxels([[0, 0, 0, 5, 10, 13], [5, 0, 10, 20, 10, 13]]);
  const before = JSON.stringify(analyze(m));
  analyzeRisk(m, { rotate: 'x180' });
  assert.equal(JSON.stringify(analyze(m)), before);
  const r = analyzeRisk(m, { rotate: 'x180' });
  assert.equal(r.rotate, 'x180');
  assert.equal(r.cantilever_mm, 0, 'ters çevrilince kol tablaya oturur');
});

test('Risk: büyük model (≈500 bin üçgen) 3 saniyenin altında', () => {
  // Torus: R=30, r=8 mm
  const U = 500, V = 500, out = [];
  const p = (i, j) => { const u = (i / U) * 2 * Math.PI, v = (j / V) * 2 * Math.PI; return [(30 + 8 * Math.cos(v)) * Math.cos(u), (30 + 8 * Math.cos(v)) * Math.sin(u), 8 + 8 * Math.sin(v)]; };
  for (let i = 0; i < U; i++) for (let j = 0; j < V; j++) { const a = p(i, j), b = p(i + 1, j), c = p(i + 1, j + 1), d = p(i, j + 1); out.push(...a, ...b, ...c, ...a, ...c, ...d); }
  const m = { pos: new Float32Array(out), triangles: out.length / 9 };
  const t0 = Date.now();
  const r = analyzeRisk(m);
  const ms = Date.now() - t0;
  assert.ok(ms < 3000, `süre ${ms} ms`);
  near(r.min_wall_mm, 16, 0.5, 'torus kesit çapı');
  assert.equal(r.islands, 0);
});

test('Risk: ince duvarlı yivli vazo (>200 bin üçgen) — yön tablosu analyze() ile ±%15, 3 sn altı', () => {
  // 0.15.0'da köşe kümeleme (simplify) ince duvarları bozup sahte destek üretiyordu (gerçek vazoda 178,7 g ↔ 9,2 g).
  const vase = require('./vase-model');
  const m = vase();
  assert.ok(m.triangles > 200000);
  const t0 = Date.now();
  const r = analyzeRisk(m);
  const ms = Date.now() - t0;
  assert.ok(ms < 3000, `süre ${ms} ms`);
  assert.equal(r.orientations_sampled, true);
  for (const o of r.orientations) {
    const a = analyze(m, { rotate: o.rotate });
    const tol = (v) => Math.max(0.15 * v, 0.2);
    assert.ok(Math.abs(o.support_g - a.support_g) <= tol(a.support_g), `${o.rotate} destek: ${o.support_g} ↔ analyze ${a.support_g}`);
    assert.ok(Math.abs(o.overhang_cm2 - a.overhang_cm2) <= tol(a.overhang_cm2), `${o.rotate} sarkma: ${o.overhang_cm2} ↔ analyze ${a.overhang_cm2}`);
  }
  // İnce (1,2 mm) yivli duvar: yiv yanlarında dik kesit daha incedir; nozuldan kalın olmalı
  assert.ok(r.min_wall_mm > 0.4 && r.min_wall_mm < 1.25, `duvar ${r.min_wall_mm}`);
});
