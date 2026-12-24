'use strict';
// STL okuma ve baskı tahmini. Dilimleyici değildir: hacim, yüzey ve çıkıntı analizinden
// gramaj, destek ve süreyi tahmin eder. Kullanıcı dilimleyici sonucuyla kalibre edebilir.
const { columnGrid, weld, isClosed } = require('./meshgrid');

const DENSITY = { // g/cm³
  PLA: 1.24, 'PLA+': 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, PA: 1.14, NAYLON: 1.14, NYLON: 1.14, PC: 1.2, HIPS: 1.04, PVA: 1.23,
};
function densityFor(material) {
  const m = String(material || 'PLA').toUpperCase().replace(/İ/g, 'I');
  if (DENSITY[m]) return DENSITY[m];
  for (const k of Object.keys(DENSITY)) if (m.includes(k)) return DENSITY[k];
  return 1.24;
}

const DEFAULT_PARAMS = {
  layer_mm: 0.2, walls: 2, line_mm: 0.42, top_bottom_layers: 4, infill_pct: 15,
  overhang_deg: 45, support_density_pct: 15, flow_mm3s: 12, layer_change_s: 9,
  weight_factor: 1, time_factor: 1, density: 1.24,
};

// ------------------------------------------------------------------ okuma
// Uzantıya göre STL veya 3MF okur (dosya adı veya ".stl"/".3mf" verilebilir).
function parseModel(buf, nameOrExt) {
  if (/\.3mf$/i.test(String(nameOrExt || ''))) return require('./threemf').parse3mf(buf, { colors: true, plates: true });
  if (/\.(step|stp)$/i.test(String(nameOrExt || ''))) throw new Error('STEP dosyası için parseModelAsync kullanılmalı.');
  return parseStl(buf);
}
// STL, 3MF ve STEP (STEP okuyucu asenkron yüklenir)
async function parseModelAsync(buf, nameOrExt) {
  if (/\.(step|stp)$/i.test(String(nameOrExt || ''))) return require('./step').parseStep(buf);
  return parseModel(buf, nameOrExt);
}
const MODEL_EXTS = ['.stl', '.3mf', '.step', '.stp'];
function parseStl(buf) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 15) throw new Error('Dosya STL değil veya boş.');
  if (buf.length >= 84) {
    const n = buf.readUInt32LE(80);
    if (n > 0 && 84 + n * 50 === buf.length) return parseBinary(buf, n);
  }
  const head = buf.subarray(0, Math.min(buf.length, 1024)).toString('latin1');
  if (/^\s*solid/i.test(head) && /facet|endsolid/i.test(buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1'))) return parseAscii(buf.toString('latin1'));
  if (buf.length >= 84) {
    const n = buf.readUInt32LE(80);
    if (n > 0 && 84 + n * 50 <= buf.length) return parseBinary(buf, n);
  }
  throw new Error('STL dosyası okunamadı (bozuk veya desteklenmeyen biçim).');
}
function parseBinary(buf, n) {
  const pos = new Float32Array(n * 9);
  let o = 84;
  for (let i = 0; i < n; i++) {
    o += 12; // dosyadaki normal yok sayılır, köşelerden hesaplanır
    for (let k = 0; k < 9; k++) { pos[i * 9 + k] = buf.readFloatLE(o); o += 4; }
    o += 2;
  }
  return { triangles: n, pos };
}
function parseAscii(text) {
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  const vals = [];
  let m;
  while ((m = re.exec(text))) vals.push(+m[1], +m[2], +m[3]);
  const n = Math.floor(vals.length / 9);
  if (!n) throw new Error('STL dosyasında üçgen bulunamadı.');
  return { triangles: n, pos: Float32Array.from(vals.slice(0, n * 9)) };
}

// ------------------------------------------------------------------ döndürme
const ROTATIONS = {
  none: (x, y, z) => [x, y, z],
  x90: (x, y, z) => [x, -z, y],
  'x-90': (x, y, z) => [x, z, -y],
  x180: (x, y, z) => [x, -y, -z],
  y90: (x, y, z) => [z, y, -x],
  'y-90': (x, y, z) => [-z, y, x],
};
function rotate(pos, key) {
  const f = ROTATIONS[key];
  if (!f || key === 'none') return pos;
  const a = f(1, 0, 0), b = f(0, 1, 0), c = f(0, 0, 1);
  const out = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    out[i] = a[0] * x + b[0] * y + c[0] * z;
    out[i + 1] = a[1] * x + b[1] * y + c[1] * z;
    out[i + 2] = a[2] * x + b[2] * y + c[2] * z;
  }
  return out;
}

// ------------------------------------------------------------------ analiz
function analyze(mesh, params = {}) {
  const P = { ...DEFAULT_PARAMS, ...params };
  const pos = rotate(mesh.pos, P.rotate || 'none');
  const n = pos.length / 9;
  if (!n) throw new Error('Modelde üçgen yok.');

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (!Number.isFinite(x + y + z)) throw new Error('STL dosyasında geçersiz koordinat var.');
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  if (Math.min(maxX - minX, maxY - minY, maxZ - minZ) < 0.01) throw new Error('Modelin kalınlığı yok (düz yüzey); basılabilir bir 3B model değil.');

  // Yüzey, hacim (işaretli dörtyüzlü toplamı) ve birim normaller.
  // Hacim modelin merkezine göre hesaplanır: kapalı modelde sonuç aynıdır; açık kenarlı ve
  // orijinden uzakta duran modellerde (ör. Fusion 360 3MF) hata çok daha küçük kalır.
  const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2, oz = (minZ + maxZ) / 2;
  const nz = new Float32Array(n);
  const area = new Float32Array(n);
  let signedVol = 0;
  let totalArea = 0;
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = pos[o] - ox, ay = pos[o + 1] - oy, az = pos[o + 2] - oz;
    const bx = pos[o + 3] - ox, by = pos[o + 4] - oy, bz = pos[o + 5] - oz;
    const cx = pos[o + 6] - ox, cy = pos[o + 7] - oy, cz = pos[o + 8] - oz;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nzz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nzz * nzz);
    area[t] = len / 2;
    nz[t] = len > 0 ? nzz / len : 0;
    totalArea += len / 2;
    signedVol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  const inverted = signedVol < 0;
  if (inverted) for (let t = 0; t < n; t++) nz[t] = -nz[t];
  // mm³ — açık modelde hesap taşabilir; hacim hiçbir zaman sınır kutusunu aşamaz
  const volume = Math.min(Math.abs(signedVol), (maxX - minX) * (maxY - minY) * (maxZ - minZ));

  // skip_watertight: yalnızca yön karşılaştırması (printrisk) için; kapalılık yönden bağımsızdır.
  // mesh.closed: aynı model başka yönde daha önce incelendiyse sonuç yeniden kullanılır.
  const watertight = typeof mesh.closed === 'boolean' ? mesh.closed : P.skip_watertight ? null : isClosed(pos);

  // Kabuk (duvar + üst/alt) ve dolgu hacmi
  const wallTh = P.walls * P.line_mm;
  const tbTh = P.top_bottom_layers * P.layer_mm;
  let shell = 0;
  for (let t = 0; t < n; t++) {
    const z = Math.abs(nz[t]);
    shell += area[t] * (z * tbTh + Math.sqrt(Math.max(0, 1 - z * z)) * wallTh);
  }
  // Köşelerde ve ince yerlerde duvarlar üst üste biner; yüzey × kalınlık bunu iki kez sayar. Üs, 35 gerçek tablanın
  // dilimleyici sonucuyla karşılaştırılarak seçildi (0.23.0): gram sapmasının %90'lık sınırı %31'den %18'e indi.
  shell = volume > 0 ? volume * (1 - (1 - Math.min(1, shell / volume / 1.5)) ** 1.5) : 0;
  const infill = (volume - shell) * (P.infill_pct / 100);
  const partVol = shell + infill;

  // Destek: aşağı bakan, eşikten yatık yüzeyler. Altındaki model yüzeyine (yoksa tablaya) kadar.
  const overhangLimit = -Math.sin((P.overhang_deg * Math.PI) / 180);
  const bedEps = Math.max(P.layer_mm, 0.1);
  const sample = Math.max(Math.max(maxX - minX, maxY - minY, 1) / 128, 0.5); // örnekleme aralığı (mm)
  const grid = columnGrid(pos, n, (t) => nz[t], (v) => v > 0.02, { minX, minY, minZ, maxX, maxY, maxZ }, 1e-6);
  let supportVol = 0;
  let overhangArea = 0;
  for (let t = 0; t < n; t++) {
    if (nz[t] >= overhangLimit) continue;
    const o = t * 9;
    const proj = area[t] * -nz[t];
    // Büyük yüzeyler birden çok noktadan örneklenir (her örnek eşit alan temsil eder).
    const k = Math.max(1, Math.min(12, Math.ceil(Math.sqrt(proj) / sample)));
    const w = proj / (k * k);
    let supported = 0;
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k - i; j++) {
        for (const off of (i + j < k - 1 ? [1 / 3, 2 / 3] : [1 / 3])) {
          const a = (i + off) / k, b = (j + off) / k, c = 1 - a - b;
          const x = a * pos[o] + b * pos[o + 3] + c * pos[o + 6];
          const y = a * pos[o + 1] + b * pos[o + 4] + c * pos[o + 7];
          const z = a * pos[o + 2] + b * pos[o + 5] + c * pos[o + 8];
          if (z - minZ < bedEps) continue; // tablaya oturan bölge
          // Aynı yükseklikte yukarı bakan yüzey varsa (birleşik gövde) destek gerekmez.
          const below = grid.highestUpBelow(x, y, z + 1e-3);
          const h = z - (below === null ? minZ : below);
          if (h < bedEps) continue;
          supported += w;
          supportVol += w * h;
        }
      }
    }
    overhangArea += supported;
  }
  const supportMat = supportVol * (P.support_density_pct / 100);

  const gPerMm3 = P.density / 1000;
  const partG = partVol * gPerMm3 * P.weight_factor;
  const supportG = supportMat * gPerMm3 * P.weight_factor;
  const height = maxZ - minZ;
  const layers = Math.max(1, Math.ceil(height / P.layer_mm));
  // Akış ve katman payı (hızlanma, gezinme, Z hareketi) aynı 35 tablanın dilimleyici sürelerine oturtuldu (0.23.0).
  const seconds = ((shell + infill + supportMat) / P.flow_mm3s + layers * P.layer_change_s) * P.time_factor;

  const warnings = [];
  const maxDim = Math.max(maxX - minX, maxY - minY, height);
  if (maxDim < 2) warnings.push('Model çok küçük görünüyor. Dosya metre veya inç biriminde kaydedilmiş olabilir.');
  if (maxDim > 1000) warnings.push('Model 1 metreden büyük görünüyor. Dosya birimi yanlış olabilir.');
  if (watertight === false) warnings.push('Model kapalı değil (açık kenarlar var). Hacim ve gramaj sapabilir; dilimleyicide onarmanız önerilir.');
  if (inverted) warnings.push('Yüzey normalleri ters çevrilmiş; hesapta düzeltildi.');

  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    triangles: n,
    width_mm: r1(maxX - minX), depth_mm: r1(maxY - minY), height_mm: r1(height),
    volume_cm3: Math.round(volume / 10) / 100,
    area_cm2: Math.round(totalArea / 10) / 10,
    part_g: r1(partG), support_g: supportG >= 0.1 ? r1(supportG) : 0,
    needs_support: supportG >= 0.1,
    overhang_cm2: Math.round(overhangArea / 10) / 10,
    layers, print_minutes: Math.max(1, Math.round(seconds / 60)),
    watertight, inverted, warnings,
    params: { ...P },
  };
}

// ------------------------------------------------------------------ renklendirme verisi
// Gövdeler: 3MF'te nesne/parça; STL ve STEP'te birbirine değmeyen kapalı parçalar (bağlı bileşenler).
// En fazla MAX_BODIES gövde; fazlası (ör. yüzlerce harf) "Diğer küçük parçalar" olarak birleşir.
const MAX_BODIES = 200;
function connectedBodies(pos) {
  const n = pos.length / 9;
  const { vid, count } = weld(pos, 1e3);
  const parent = new Int32Array(count);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent[a] = b; };
  for (let t = 0; t < n; t++) { union(vid[t * 3], vid[t * 3 + 1]); union(vid[t * 3], vid[t * 3 + 2]); }
  const rootIdx = new Map();
  const label = new Int32Array(n);
  for (let t = 0; t < n; t++) {
    const r = find(vid[t * 3]);
    let b = rootIdx.get(r);
    if (b === undefined) { b = rootIdx.size; rootIdx.set(r, b); }
    label[t] = b;
  }
  return { label, count: rootIdx.size };
}
function colorData(mesh) {
  const pos = mesh.pos;
  const n = pos.length / 9;
  let raw, count, names = [], exts = [];
  if (mesh.colors) {
    raw = Int32Array.from(mesh.colors.bodyOf);
    count = mesh.colors.bodies.length;
    names = mesh.colors.bodies.map((b) => b.name);
    exts = mesh.colors.bodies.map((b) => b.ext || 0);
  } else {
    const c = connectedBodies(pos);
    raw = c.label; count = c.count;
  }
  // Gövde hacmi (işaretli dörtyüzlü, model merkezine göre) ve yüzey alanı
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    minX = Math.min(minX, pos[i]); maxX = Math.max(maxX, pos[i]);
    minY = Math.min(minY, pos[i + 1]); maxY = Math.max(maxY, pos[i + 1]);
    minZ = Math.min(minZ, pos[i + 2]); maxZ = Math.max(maxZ, pos[i + 2]);
  }
  const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2, oz = (minZ + maxZ) / 2;
  const vol = new Float64Array(count), area = new Float64Array(count), tris = new Int32Array(count);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = pos[o] - ox, ay = pos[o + 1] - oy, az = pos[o + 2] - oz;
    const bx = pos[o + 3] - ox, by = pos[o + 4] - oy, bz = pos[o + 5] - oz;
    const cx = pos[o + 6] - ox, cy = pos[o + 7] - oy, cz = pos[o + 8] - oz;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const b = raw[t];
    area[b] += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    vol[b] += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    tris[b]++;
  }
  // Sıralama: büyükten küçüğe; MAX_BODIES'i aşanlar son gövdede birleşir
  const order = [...Array(count).keys()].sort((a, b) => Math.abs(vol[b]) - Math.abs(vol[a]) || area[b] - area[a]);
  const map = new Int32Array(count);
  const bodies = [];
  order.forEach((old, i) => {
    const k = Math.min(i, MAX_BODIES - 1);
    map[old] = k;
    if (!bodies[k]) bodies[k] = { name: names[old] || (k === MAX_BODIES - 1 && count > MAX_BODIES ? 'Diğer küçük parçalar' : `Parça ${k + 1}`), vol_mm3: 0, area_mm2: 0, tris: 0, ext: exts[old] || 0 };
    bodies[k].vol_mm3 += Math.abs(vol[old]); bodies[k].area_mm2 += area[old]; bodies[k].tris += tris[old];
  });
  const labels = new Uint8Array(n);
  for (let t = 0; t < n; t++) labels[t] = map[raw[t]];
  // Boyama: üçgen no, baskın durum ve alan oranları
  const paint = mesh.colors ? mesh.colors.paint.map(([t, m]) => [t, [...m.entries()]]) : [];
  return { labels, bodies, paint, filamentColors: mesh.colors ? mesh.colors.filamentColors : [] };
}
module.exports = { colorData, connectedBodies, MAX_BODIES, parseStl, parseModel, parseModelAsync, MODEL_EXTS, analyze, rotate, densityFor, DEFAULT_PARAMS, ROTATIONS };
