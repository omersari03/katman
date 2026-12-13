'use strict';
// Büyük model regresyonları (0.19.1): 2,6 milyon üçgenli 3MF'te pencere "Yanıt Vermiyor" oluyordu.
// Modeller burada üretilir; gerçek model dosyası kullanılmaz.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const stl = require('../src/main/stl');
const { analyzeRisk } = require('../src/main/printrisk');
const { parseSliced } = require('../src/main/gcode');
const { zAt, columnGrid, weld } = require('../src/main/meshgrid');
const { simplify } = require('../src/main/meshsimplify');
const { createModelService } = require('../src/main/modelservice');
const vase = require('./vase-model');

const ROOT = path.join(__dirname, '..');
const FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
// Üst üste ve yan yana ayrık küpler: aynı sütunda çok yüzey, on binlerce küçük düz alt bölge (dokulu abajur gibi)
function lattice(N, K) {
  const pos = new Float32Array(N * N * K * 108);
  let o = 0;
  for (let k = 0; k < K; k++) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * 1.5, y = j * 1.5, z = k * 2;
    const v = [[x, y, z], [x + 1, y, z], [x + 1, y + 1, z], [x, y + 1, z], [x, y, z + 1], [x + 1, y, z + 1], [x + 1, y + 1, z + 1], [x, y + 1, z + 1]];
    for (const f of FACES) for (const q of f) { pos[o++] = v[q][0]; pos[o++] = v[q][1]; pos[o++] = v[q][2]; }
  }
  return { triangles: pos.length / 9, pos };
}
const binaryStl = (pos) => {
  const n = pos.length / 9, b = Buffer.alloc(84 + n * 50);
  b.writeUInt32LE(n, 80);
  for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) b.writeFloatLE(pos[t * 9 + k], 84 + t * 50 + 12 + k * 4);
  return b;
};
const withService = async (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-model-'));
  const modelsDir = path.join(dir, 'modeller');
  fs.mkdirSync(modelsDir);
  const logs = [];
  try { await fn({ dir, modelsDir, logs, svc: createModelService({ modelsDir: () => modelsDir, thumbsDir: () => path.join(dir, 'onizleme'), log: (...a) => logs.push(a) }) }); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};

test('sütun araması kaba kuvvetle aynı sonucu verir', () => {
  const { pos } = vase({ U: 48, V: 12 });
  const n = pos.length / 9;
  const b = { minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity };
  const nz = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const p = pos.slice(t * 9, t * 9 + 9);
    for (let k = 0; k < 9; k += 3) { b.minX = Math.min(b.minX, p[k]); b.maxX = Math.max(b.maxX, p[k]); b.minY = Math.min(b.minY, p[k + 1]); b.maxY = Math.max(b.maxY, p[k + 1]); b.minZ = Math.min(b.minZ, p[k + 2]); b.maxZ = Math.max(b.maxZ, p[k + 2]); }
    const u = [p[3] - p[0], p[4] - p[1], p[5] - p[2]], v = [p[6] - p[0], p[7] - p[1], p[8] - p[2]];
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    nz[t] = c[2] / Math.hypot(...c);
  }
  const g = columnGrid(pos, n, (t) => nz[t], (v) => Math.abs(v) > 1e-3, b);
  let hits = 0;
  for (let s = 0; s < 1500; s++) {
    const r = (a) => { const v = Math.sin(s * a) * 43758.5453; return v - Math.floor(v); };
    const x = b.minX + r(12.9898) * (b.maxX - b.minX), y = b.minY + r(78.233) * (b.maxY - b.minY), z = b.minZ + r(37.719) * (b.maxZ - b.minZ);
    let best = null, w = 0;
    for (let t = 0; t < n; t++) {
      if (Math.abs(nz[t]) <= 1e-3) continue;
      const h = zAt(pos, t * 9, x, y);
      if (h === null) continue;
      if (nz[t] > 0.02 && h <= z && (best === null || h > best)) best = h;
      if (h > z) w += nz[t] > 0 ? 1 : -1;
    }
    if (best !== null) hits++;
    assert.equal(g.highestUpBelow(x, y, z), best);
    assert.equal(g.windingAbove(x, y, z), w);
  }
  assert.ok(hits > 300, 'örnek noktaların bir kısmı modelin üstünde olmalı');
});

test('çok yüzeyli ayrıntılı modelde analiz ve risk ölçümü makul sürede biter', () => {
  const m = lattice(24, 40); // 276 bin üçgen; 0.19.0'da risk ölçümü aynı bilgisayarda 83 saniyeydi
  const t0 = performance.now();
  const a = stl.analyze(m, {});
  const r = analyzeRisk(m, {});
  const sec = (performance.now() - t0) / 1000;
  assert.equal(a.support_g, 4.2);
  assert.equal(r.overhang_hist_cm2[17], 224.64); // 39 kat × 576 küp × 1 mm²
  assert.ok(sec < 25, `${sec.toFixed(1)} sn sürdü`);
});

test('kapalılık 400 binden büyük modelde de denetlenir', () => {
  const m = vase({ U: 720, V: 150 });
  assert.ok(m.pos.length / 9 > 400000);
  assert.equal(stl.analyze(m, {}).watertight, true);
  const open = stl.analyze({ pos: m.pos.slice(9) }, {});
  assert.equal(open.watertight, false);
  assert.ok(open.warnings.some((w) => /kapalı değil/.test(w)));
});

test('önizleme sadeleştirmesi yüzeyde delik açmaz, ölçüyü korur', () => {
  const { pos } = vase({ U: 720, V: 150 });
  const s = simplify(pos, 60000);
  const n = s.length / 9;
  assert.ok(n <= 60000 && n > 25000, `${n} üçgen`);
  // Delik = tek üçgende kalan kenar. Tekrarlanan üçgenler atıldığı için kenar sayısı tek olabilir ama 1 olamaz.
  const { vid } = weld(s);
  const edges = new Map();
  for (let e = 0; e < vid.length; e++) {
    const a = vid[e], b = vid[e % 3 === 2 ? e - 2 : e + 1], k = Math.min(a, b) * 1e7 + Math.max(a, b);
    edges.set(k, (edges.get(k) || 0) + 1);
  }
  assert.equal([...edges.values()].filter((c) => c === 1).length, 0, 'açık kenar kalmamalı');
  const size = (p, k) => { let a = Infinity, b = -Infinity; for (let i = k; i < p.length; i += 3) { a = Math.min(a, p[i]); b = Math.max(b, p[i]); } return b - a; };
  for (const k of [0, 1, 2]) assert.ok(Math.abs(size(s, k) - size(pos, k)) < 2, `eksen ${k}`);
  // Küçük model olduğu gibi kalır ama ayrı bir kopyadır (paylaşımlı bellek arayüze gönderilemez)
  const small = new Float32Array(new SharedArrayBuffer(36));
  const c = simplify(small, 10);
  assert.equal(c.length, 9);
  assert.ok(c.buffer instanceof ArrayBuffer);
});

test('yön karşılaştırması yeniden kullanılınca aynı sonucu verir', () => {
  const m = vase({ U: 60, V: 20 });
  const first = analyzeRisk(m, { rotate: 'none' });
  const full = analyzeRisk(m, { rotate: 'x90' });
  const reused = analyzeRisk(m, { rotate: 'x90' }, first.orientations);
  delete full.elapsed_ms; delete reused.elapsed_ms;
  assert.deepEqual(reused, full);
});

test('model hizmeti: hesap sürerken ana süreç yanıt verir, sonuç doğrudan hesapla aynıdır', () => withService(async ({ dir, modelsDir, svc, logs }) => {
  const mesh = lattice(24, 40);
  const src = path.join(dir, 'kafes.stl');
  fs.writeFileSync(src, binaryStl(mesh.pos));
  let last = performance.now(), gap = 0;
  const beat = setInterval(() => { const t = performance.now(); gap = Math.max(gap, t - last); last = t; }, 20);
  const r = await svc.importFile(src, { rotate: 'none' }, 'is-1');
  const risk = await svc.risk(r.file, { rotate: 'none' }, 'is-2');
  clearInterval(beat);
  assert.ok(gap < 700, `ana süreç ${Math.round(gap)} ms durdu`);
  assert.deepEqual(r.analysis, stl.analyze(mesh, { rotate: 'none' }));
  assert.equal(risk.overhang_hist_cm2[17], 224.64);
  assert.deepEqual(fs.readdirSync(modelsDir), [r.file]); // yarım kopya kalmaz
  assert.equal(r.name, 'kafes.stl');
  assert.ok(r.mesh.buffer instanceof ArrayBuffer && r.light.length <= r.mesh.length);
  assert.equal(await svc.risk(r.file, { rotate: 'none' }), risk); // ikinci istek bellekten
  const x = await svc.analyze(r.file, { rotate: 'x90' });
  assert.equal(x.analysis.depth_mm, r.analysis.height_mm);
  const t = await svc.thumb(r.file, 'none');
  assert.ok(t.length > 9 && t.length <= 60000 * 9);
  assert.deepEqual(logs, []);
}));

test('model hizmeti: vazgeçilen iş durur ve sonrakiler çalışır', () => withService(async ({ dir, svc }) => {
  const src = path.join(dir, 'kafes.stl');
  fs.writeFileSync(src, binaryStl(lattice(24, 40).pos));
  const r = await svc.importFile(src, { rotate: 'none' });
  const p = svc.risk(r.file, { rotate: 'none' }, 'vazgec');
  setTimeout(() => svc.cancel('vazgec'), 250);
  await assert.rejects(p, (e) => e.cancelled === true && /vazgeçildi/.test(e.message));
  await assert.rejects(svc.analyze(r.file, { rotate: 'none' }, 'vazgec'), (e) => e.cancelled === true); // durdurulan işin kalan adımı başlamaz
  assert.equal((await svc.analyze(r.file, { rotate: 'none' }, 'yeni')).analysis.triangles, 276480);
}));

test('model hizmeti: dilimlenmiş dosya arka planda doğrudan okumayla aynı sonucu verir', () => withService(async ({ dir, svc }) => {
  const f = path.join(dir, 'parca.gcode');
  fs.writeFileSync(f, '; generated by OrcaSlicer 2.1.0\nG1 X0 Y0 E1\n; total filament used [g] = 12.34\n; estimated printing time (normal mode) = 1h 30m 0s\n; filament_type = PLA\n');
  const r = await svc.sliced(f, 'parca.gcode');
  assert.deepEqual(r, parseSliced(fs.readFileSync(f), 'parca.gcode'));
  assert.equal(r.plates[0].minutes, 90);
  const bad = path.join(dir, 'model.gcode');
  fs.writeFileSync(bad, 'düz metin');
  await assert.rejects(svc.sliced(bad, 'model.gcode'), (e) => { assert.throws(() => parseSliced(fs.readFileSync(bad), 'model.gcode'), { message: e.message }); return true; });
}));

test('model hizmeti: hatalar dosya adıyla ve anlaşılır döner', () => withService(async ({ dir, modelsDir, svc }) => {
  const bad = path.join(dir, 'bozuk.3mf');
  fs.writeFileSync(bad, Buffer.from('bu bir zip değil, yalnızca deneme metni'));
  await assert.rejects(svc.importFile(bad, {}), /^Error: bozuk\.3mf: Dosya 3MF değil/);
  await assert.rejects(svc.importFile(path.join(dir, 'x.obj'), {}), /yalnızca \.stl, \.3mf/);
  await assert.rejects(svc.importFile(path.join(dir, 'yok.stl'), {}), /yok\.stl: dosya bulunamadı/);
  await assert.rejects(svc.analyze('../lume.db', {}), /Geçersiz model dosyası/);
  await assert.rejects(svc.thumb(`${'a'.repeat(64)}.stl`, 'none'), /bulunamadı/);
  assert.deepEqual(fs.readdirSync(modelsDir), []);
}));

test('kurulum paketi: iş parçacığının kullandığı bütün dosyalar asar dışına açılır', () => {
  const unpack = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).build.asarUnpack;
  const seen = new Set();
  const visit = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/require\('(\.\/[\w-]+)'\)/g)) visit(path.join(path.dirname(f), m[1] + '.js'));
  };
  visit(path.join(ROOT, 'src/main/model-worker.js'));
  assert.ok(seen.size >= 7);
  assert.deepEqual([...seen].map((f) => path.relative(ROOT, f).replace(/\\/g, '/')).filter((f) => !unpack.includes(f)), []);
});

test('akıllı doldurma komşuluğu: kapalı modelde her kenarın karşı üçgeni bulunur', () => {
  const L = { stl: {} };
  new Function('L', fs.readFileSync(path.join(ROOT, 'src/renderer/js/colorpaint.js'), 'utf8'))(L);
  const { pos } = vase({ U: 60, V: 10 });
  const nb = L.paint.adjacency(pos);
  assert.ok(nb.every((v) => v >= 0));
  for (let e = 0; e < nb.length; e++) { const t = Math.floor(e / 3), o = nb[e] * 3; assert.ok([nb[o], nb[o + 1], nb[o + 2]].includes(t)); }
});
