'use strict';
// Baskı riski ölçümleri (Sürüm 0.15.0). Ayar önerisi VERMEZ: seçili baskı yönünde geometriyi ölçer
// ve Türkçe uyarı üretir. Sonuçlar ileride "Baskı Danışmanı"na temel olacak.
// Yöntemler bu proje için yazılmıştır (ışın izleme, ızgara, birleşim-bul); dış kaynaktan kod alınmamıştır.
// Büyük modellerde örnekleme ve sınırlı ızgara çözünürlüğü kullanılır; değerler yaklaşıktır.
const stl = require('./stl');

const FLAT = 0.996;   // |nz| bundan büyükse yüzey yatay sayılır (~5°)
const LEVEL = 0.99999; // "tam yatay" yüzey (dikey detay ölçümü için)
const WALL_SAMPLES = 3000;
const BRIDGE_OK_MM = 30;      // PLA/PLA+ için kısa köprü sınırı (G6; bilgi bankası ikinci kanıt grubu)
const ISLAND_BAND = 1;        // küçük ada ölçümü: en alçak noktadan bu yüksekliğe kadar (mm)
const ISLAND_SMALL_MM2 = 150; // küçük ada: bu bantta aşağı bakan bağlı alan bundan az (G14b). Kanıt: BEAN buddy'nin
                              // desteksiz basılan 6 adası 58–108 mm²; 20 × 20 mm düz tabanlı ada 400 mm² ile gerçek ada kalır.

// Tekrarlanabilir sonuç için sabit tohumlu sözde rastgele sayı
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

// ------------------------------------------------------------------ temel geometri
function prep(pos) {
  const n = pos.length / 9;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const ox = (minX + maxX) / 2, oy = (minY + maxY) / 2, oz = (minZ + maxZ) / 2;
  const nrm = new Float32Array(n * 3);
  const area = new Float32Array(n);
  let vol = 0, mx = 0, my = 0, mz = 0, aSum = 0, ax0 = 0, ay0 = 0, az0 = 0;
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ax = pos[o] - ox, ay = pos[o + 1] - oy, az = pos[o + 2] - oz;
    const bx = pos[o + 3] - ox, by = pos[o + 4] - oy, bz = pos[o + 5] - oz;
    const cx = pos[o + 6] - ox, cy = pos[o + 7] - oy, cz = pos[o + 8] - oz;
    const ux = bx - ax, uy = by - ay, uz = bz - az, vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
    area[t] = len / 2;
    if (len > 0) { nrm[t * 3] = nx / len; nrm[t * 3 + 1] = ny / len; nrm[t * 3 + 2] = nz / len; }
    // Dörtyüzlü (merkez, a, b, c): hacim ve ağırlık merkezi momenti
    const v = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    vol += v; mx += v * (ax + bx + cx) / 4; my += v * (ay + by + cy) / 4; mz += v * (az + bz + cz) / 4;
    aSum += len / 2; ax0 += (len / 2) * (ax + bx + cx) / 3; ay0 += (len / 2) * (ay + by + cy) / 3; az0 += (len / 2) * (az + bz + cz) / 3;
  }
  if (vol < 0) for (let i = 0; i < nrm.length; i++) nrm[i] = -nrm[i];
  const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-6);
  let cog;
  if (Math.abs(vol) > 1e-9 * span * span * span) cog = [ox + mx / vol, oy + my / vol, oz + mz / vol];
  else cog = aSum > 0 ? [ox + ax0 / aSum, oy + ay0 / aSum, oz + az0 / aSum] : [ox, oy, oz];
  return { pos, n, nrm, area, minX, minY, minZ, maxX, maxY, maxZ, span, cog, volume: Math.abs(vol) };
}

function zAt(p, o, x, y) {
  const x1 = p[o], y1 = p[o + 1], x2 = p[o + 3], y2 = p[o + 4], x3 = p[o + 6], y3 = p[o + 7];
  const d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
  if (Math.abs(d) < 1e-12) return null;
  const a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / d;
  const b = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / d;
  const c = 1 - a - b;
  if (a < -1e-7 || b < -1e-7 || c < -1e-7) return null;
  return a * p[o + 2] + b * p[o + 5] + c * p[o + 8];
}

// Tepeden bakışta (XY) ızgara: hücre başına üçgen listesi (CSR düzeni, hızlı ve az bellek).
function grid2d(G, keep, cell) {
  const { pos, n, minX, minY, maxX, maxY } = G;
  const gw = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const gh = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const count = new Int32Array(gw * gh + 1);
  const sel = new Int32Array(n);
  const box = new Int32Array(n * 4);
  let ns = 0;
  for (let t = 0; t < n; t++) {
    if (!keep(t)) continue;
    const o = t * 9;
    const i0 = Math.max(0, Math.floor((Math.min(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell));
    const i1 = Math.min(gw - 1, Math.floor((Math.max(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell));
    const j0 = Math.max(0, Math.floor((Math.min(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell));
    const j1 = Math.min(gh - 1, Math.floor((Math.max(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell));
    sel[ns] = t; box[ns * 4] = i0; box[ns * 4 + 1] = i1; box[ns * 4 + 2] = j0; box[ns * 4 + 3] = j1; ns++;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) count[j * gw + i + 1]++;
  }
  for (let k = 0; k < gw * gh; k++) count[k + 1] += count[k];
  const items = new Int32Array(count[gw * gh]);
  const fill = count.slice();
  for (let q = 0; q < ns; q++) {
    const t = sel[q], b = q * 4;
    for (let j = box[b + 2]; j <= box[b + 3]; j++) for (let i = box[b]; i <= box[b + 1]; i++) items[fill[j * gw + i]++] = t;
  }
  const cellOf = (x, y) => {
    const i = Math.floor((x - minX) / cell), j = Math.floor((y - minY) / cell);
    return i < 0 || j < 0 || i >= gw || j >= gh ? -1 : j * gw + i;
  };
  return { cell, gw, gh, start: count, items, cellOf };
}

// Yardımcı sorgular: noktanın altındaki en yüksek yukarı bakan yüzey ve "model içinde mi" testi.
// İç/dış testi sarım sayısıyla yapılır (yukarı doğru ışın: çıkılan yüzey +1, girilen −1);
// üst üste binen gövdelerde (3MF montajları) de doğru çalışır.
function queries(G) {
  const { pos, nrm } = G;
  const g = grid2d(G, (t) => Math.abs(nrm[t * 3 + 2]) > 1e-3, Math.max(G.span / 160, 0.2));
  const jit = g.cell * 1.37e-4; // kenar üstüne denk gelmemek için çok küçük kaydırma
  return {
    highestUpBelow(x, y, zMax) {
      const k = g.cellOf(x, y);
      if (k < 0) return null;
      let best = null;
      for (let s = g.start[k], e = g.start[k + 1]; s < e; s++) {
        const t = g.items[s];
        if (nrm[t * 3 + 2] <= 0.02) continue;
        const z = zAt(pos, t * 9, x, y);
        if (z !== null && z <= zMax && (best === null || z > best)) best = z;
      }
      return best;
    },
    inside(x, y, z) {
      x += jit; y += jit * 0.61;
      const k = g.cellOf(x, y);
      if (k < 0) return false;
      let w = 0;
      for (let s = g.start[k], e = g.start[k + 1]; s < e; s++) {
        const t = g.items[s];
        const zt = zAt(pos, t * 9, x, y);
        if (zt !== null && zt > z) w += nrm[t * 3 + 2] > 0 ? 1 : -1;
      }
      return w > 0;
    },
  };
}

// Köşe noktalarını birleştirir (aynı koordinat = aynı nokta). Sayısal anahtar, karma tablo.
function weld(pos) {
  const m = pos.length / 3;
  let size = 1;
  while (size < m * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const rep = new Int32Array(m); // birleşik noktanın ilk geçtiği yer
  const vid = new Int32Array(m);
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const bits = (v) => { if (v === 0) return 0; f32[0] = v; return u32[0]; };
  let count = 0;
  for (let i = 0; i < m; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    // Yuvarlak sayıların bit desenlerinin alt bitleri sıfırdır; karıştırma (finalizer) çakışmayı önler.
    let h = Math.imul(bits(x) ^ (bits(x) >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ bits(y) ^ (bits(y) >>> 15), 0xc2b2ae35);
    h = Math.imul(h ^ bits(z) ^ (bits(z) >>> 13), 0x27d4eb2f);
    h = (h ^ (h >>> 16)) & (size - 1);
    for (;;) {
      const s = table[h];
      if (s === -1) { table[h] = count; rep[count] = i; vid[i] = count++; break; }
      const r = rep[s] * 3;
      if (pos[r] === x && pos[r + 1] === y && pos[r + 2] === z) { vid[i] = s; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return { vid, count, rep };
}

function unionFind(size) {
  const parent = new Int32Array(size);
  for (let i = 0; i < size; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  return { find, union(a, b) { a = find(a); b = find(b); if (a !== b) parent[a] = b; } };
}

// ------------------------------------------------------------------ 1–2: taban, oran, ağırlık merkezi
function baseStats(G, tol) {
  const { pos, n, nrm, area, minZ } = G;
  let baseArea = 0, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let t = 0; t < n; t++) {
    if (nrm[t * 3 + 2] > -FLAT) continue;
    const o = t * 9;
    if (Math.max(pos[o + 2], pos[o + 5], pos[o + 8]) - minZ > tol) continue;
    baseArea += area[t];
    for (let k = 0; k < 9; k += 3) {
      const x = pos[o + k], y = pos[o + k + 1];
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
  }
  const short = baseArea > 0 ? Math.min(bx1 - bx0, by1 - by0) : 0;
  return { baseArea, short, box: baseArea > 0 ? [bx0, by0, bx1, by1] : null };
}

// ------------------------------------------------------------------ 3: en ince duvar (ışın izleme)
function grid3d(G) {
  const { pos, n, minX, minY, minZ, maxX, maxY, maxZ } = G;
  const R = Math.max(6, Math.min(80, Math.round(Math.cbrt(n) * 1.2)));
  const cell = Math.max(G.span / R, 1e-3);
  const nx = Math.max(1, Math.ceil((maxX - minX) / cell) + 1), ny = Math.max(1, Math.ceil((maxY - minY) / cell) + 1), nz = Math.max(1, Math.ceil((maxZ - minZ) / cell) + 1);
  const total = nx * ny * nz;
  const count = new Int32Array(total + 1);
  const range = (t, cb) => {
    const o = t * 9;
    const c = (a, mn, lim) => Math.max(0, Math.min(lim - 1, Math.floor((a - mn) / cell)));
    const i0 = c(Math.min(pos[o], pos[o + 3], pos[o + 6]), minX, nx), i1 = c(Math.max(pos[o], pos[o + 3], pos[o + 6]), minX, nx);
    const j0 = c(Math.min(pos[o + 1], pos[o + 4], pos[o + 7]), minY, ny), j1 = c(Math.max(pos[o + 1], pos[o + 4], pos[o + 7]), minY, ny);
    const k0 = c(Math.min(pos[o + 2], pos[o + 5], pos[o + 8]), minZ, nz), k1 = c(Math.max(pos[o + 2], pos[o + 5], pos[o + 8]), minZ, nz);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cb((k * ny + j) * nx + i);
  };
  for (let t = 0; t < n; t++) range(t, (q) => { count[q + 1]++; });
  for (let q = 0; q < total; q++) count[q + 1] += count[q];
  const items = new Int32Array(count[total]);
  const fill = count.slice();
  for (let t = 0; t < n; t++) range(t, (q) => { items[fill[q]++] = t; });
  return { cell, nx, ny, nz, start: count, items };
}

// Möller–Trumbore ışın-üçgen kesişimi (standart yöntem). Işın parametresi t veya -1.
function hit(p, o, ox, oy, oz, dx, dy, dz) {
  const e1x = p[o + 3] - p[o], e1y = p[o + 4] - p[o + 1], e1z = p[o + 5] - p[o + 2];
  const e2x = p[o + 6] - p[o], e2y = p[o + 7] - p[o + 1], e2z = p[o + 8] - p[o + 2];
  const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - p[o], ty = oy - p[o + 1], tz = oz - p[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < -1e-9 || u > 1 + 1e-9) return -1;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < -1e-9 || u + v > 1 + 1e-9) return -1;
  return (e2x * qx + e2y * qy + e2z * qz) * inv;
}

// Izgarada hücre hücre ilerleyen ışın (3B DDA). En yakın kesişim: { t, tri } veya null.
function castRay(G, g3, ox, oy, oz, dx, dy, dz, skip) {
  const { pos } = G;
  const c = g3.cell;
  const lim = [g3.nx, g3.ny, g3.nz];
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [G.minX, G.minY, G.minZ];
  const idx = [0, 0, 0], step = [0, 0, 0], tMax = [0, 0, 0], tDelta = [0, 0, 0];
  for (let a = 0; a < 3; a++) {
    idx[a] = Math.max(0, Math.min(lim[a] - 1, Math.floor((o[a] - mn[a]) / c)));
    if (d[a] > 0) { step[a] = 1; tMax[a] = (mn[a] + (idx[a] + 1) * c - o[a]) / d[a]; tDelta[a] = c / d[a]; }
    else if (d[a] < 0) { step[a] = -1; tMax[a] = (mn[a] + idx[a] * c - o[a]) / d[a]; tDelta[a] = -c / d[a]; }
    else { tMax[a] = Infinity; tDelta[a] = Infinity; }
  }
  let best = Infinity, bestTri = -1;
  for (let guard = 0; guard < 4096; guard++) {
    const q = (idx[2] * g3.ny + idx[1]) * g3.nx + idx[0];
    for (let s = g3.start[q], e = g3.start[q + 1]; s < e; s++) {
      const t = g3.items[s];
      if (t === skip) continue;
      const h = hit(pos, t * 9, ox, oy, oz, dx, dy, dz);
      if (h > 1e-6 && h < best) { best = h; bestTri = t; }
    }
    const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : (tMax[1] < tMax[2] ? 1 : 2);
    if (best <= tMax[a]) break;
    idx[a] += step[a];
    if (idx[a] < 0 || idx[a] >= lim[a]) break;
    tMax[a] += tDelta[a];
  }
  return bestTri < 0 ? null : { t: best, tri: bestTri };
}

function wallThickness(G, line) {
  const { pos, n, nrm, area } = G;
  const g3 = grid3d(G);
  const cum = new Float64Array(n);
  let acc = 0;
  for (let t = 0; t < n; t++) { acc += area[t]; cum[t] = acc; }
  if (!(acc > 0)) return null;
  const rnd = rng(12345);
  const vals = [];
  const eps = Math.max(G.span * 1e-7, 1e-6);
  for (let s = 0; s < WALL_SAMPLES; s++) {
    const target = rnd() * acc;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
    const t = lo, o = t * 9;
    let r1 = rnd(), r2 = rnd();
    if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
    const r0 = 1 - r1 - r2;
    const dx = -nrm[t * 3], dy = -nrm[t * 3 + 1], dz = -nrm[t * 3 + 2];
    if (dx === 0 && dy === 0 && dz === 0) continue;
    const px = r0 * pos[o] + r1 * pos[o + 3] + r2 * pos[o + 6] + dx * eps;
    const py = r0 * pos[o + 1] + r1 * pos[o + 4] + r2 * pos[o + 7] + dy * eps;
    const pz = r0 * pos[o + 2] + r1 * pos[o + 5] + r2 * pos[o + 8] + dz * eps;
    const h = castRay(G, g3, px, py, pz, dx, dy, dz, t);
    if (!h) continue;
    // Karşı yüzden çıkıyor olmalı (yüzey normali ışınla aynı yöne bakar); değilse iç içe kabuk vardır, sayılmaz.
    const ht = h.tri * 3;
    if (nrm[ht] * dx + nrm[ht + 1] * dy + nrm[ht + 2] * dz <= 0.05) continue;
    vals.push(h.t + eps);
  }
  if (vals.length < 10) return null;
  vals.sort((a, b) => a - b);
  // Tek tük köşe ölçümlerinin sonucu bozmaması için en küçük değer yerine %1'lik dilim kullanılır.
  const p1 = vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.01))];
  const thin = vals.filter((v) => v < 2 * line).length / vals.length;
  return { min: p1, thinShare: thin, samples: vals.length };
}

// ------------------------------------------------------------------ 4–7: köprü, sarkma, ada, dikey detay
function bottomAnalysis(G, Q, P, bedEps) {
  const { pos, n, nrm, area, minX, minY, minZ } = G;
  const below = Math.max(P.layer_mm * 0.5, 0.05);
  // Bu noktanın hemen altında model veya tabla var mı?
  const resting = (x, y, z) => {
    if (z - minZ < bedEps) return true;
    const hb = Q.highestUpBelow(x, y, z + 1e-3);
    if (hb !== null && z - hb < bedEps) return true;
    return Q.inside(x, y, z - below);
  };

  // --- Köprü / konsol: altı boş, yatay alt yüzeyler XY ızgarasına işlenir
  const cell = Math.max(0.2, Math.min(2, G.span / 200));
  const gw = Math.ceil((G.maxX - minX) / cell) + 2, gh = Math.ceil((G.maxY - minY) / cell) + 2;
  const ent = []; // [i, j, z]
  const cellLimit = 600000;
  for (let t = 0; t < n && ent.length < cellLimit; t++) {
    if (nrm[t * 3 + 2] > -FLAT) continue;
    const o = t * 9;
    const zc = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
    if (zc - minZ < bedEps) continue;
    const i0 = Math.ceil((Math.min(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell - 0.5), i1 = Math.floor((Math.max(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell - 0.5);
    const j0 = Math.ceil((Math.min(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell - 0.5), j1 = Math.floor((Math.max(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell - 0.5);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = minX + (i + 0.5) * cell, y = minY + (j + 0.5) * cell;
      const z = zAt(pos, o, x, y);
      if (z === null || resting(x, y, z)) continue;
      ent.push([i, j, z]);
    }
  }
  ent.sort((a, b) => a[2] - b[2]);
  let bridge = 0, cant = 0;
  const anchored = (i, j, z) => resting(minX + (i + 0.5) * cell, minY + (j + 0.5) * cell, z);
  for (let s = 0; s < ent.length;) {
    let e = s + 1;
    while (e < ent.length && ent[e][2] - ent[e - 1][2] < 0.05) e++;
    const lvl = ent.slice(s, e);
    s = e;
    const z = lvl[0][2];
    const key = new Set(lvl.map((c) => c[1] * gw + c[0]));
    // Her hücre için X ve Y yönündeki kesintisiz açıklık ve uçlarının dayalı olup olmadığı
    const perCell = new Map();
    for (const dir of [[1, 0], [0, 1]]) {
      const seen = new Set();
      for (const [i, j] of lvl) {
        const k0 = j * gw + i;
        if (seen.has(k0)) continue;
        let a = 0, b = 0;
        while (key.has((j - dir[1] * (a + 1)) * gw + (i - dir[0] * (a + 1)))) a++;
        while (key.has((j + dir[1] * (b + 1)) * gw + (i + dir[0] * (b + 1)))) b++;
        const ends = (anchored(i - dir[0] * (a + 1), j - dir[1] * (a + 1), z) ? 1 : 0) + (anchored(i + dir[0] * (b + 1), j + dir[1] * (b + 1), z) ? 1 : 0);
        const len = (a + b + 1) * cell;
        for (let m = -a; m <= b; m++) {
          const k = (j + dir[1] * m) * gw + (i + dir[0] * m);
          seen.add(k);
          const r = perCell.get(k) || { br: Infinity, ca: Infinity };
          if (ends === 2) r.br = Math.min(r.br, len);
          else if (ends === 1) r.ca = Math.min(r.ca, len);
          perCell.set(k, r);
        }
      }
    }
    for (const r of perCell.values()) {
      if (r.br < Infinity) bridge = Math.max(bridge, r.br);
      else if (r.ca < Infinity) cant = Math.max(cant, r.ca);
    }
  }

  // --- Sarkma bölgeleri: destek isteyen üçgenler komşuluğa göre gruplanır
  const W = weld(pos);
  const limit = -Math.sin((P.overhang_deg * Math.PI) / 180);
  const uf = unionFind(W.count);
  // Aday: eşikten yatık, tablaya oturmayan alt yüzeyler. Önce komşuluğa göre gruplanır; sonra her
  // grupta "altı boş mu" testi en çok GROUP_SAMPLES üçgende yapılır (tabakalı örnekleme, ağırlıklı).
  const GROUP_SAMPLES = 300;
  const cand = new Int32Array(n);
  let nc = 0;
  for (let t = 0; t < n; t++) {
    if (nrm[t * 3 + 2] >= limit) continue;
    const o = t * 9;
    if ((pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3 - minZ < bedEps) continue;
    cand[nc++] = t;
    uf.union(W.vid[t * 3], W.vid[t * 3 + 1]); uf.union(W.vid[t * 3], W.vid[t * 3 + 2]);
  }
  const members = new Map();
  for (let q = 0; q < nc; q++) {
    const t = cand[q];
    const r = uf.find(W.vid[t * 3]);
    let l = members.get(r);
    if (!l) { l = []; members.set(r, l); }
    l.push(t);
  }
  const grnd = rng(4242);
  const groups = [];
  for (const l of members.values()) {
    const m = Math.max(1, Math.ceil(l.length / GROUP_SAMPLES));
    const g = { proj: 0, flat: 0 };
    for (let s0 = 0; s0 < l.length; s0 += m) {
      const blk = Math.min(m, l.length - s0);
      const t = l[s0 + Math.floor(grnd() * blk)];
      const o = t * 9;
      if (resting((pos[o] + pos[o + 3] + pos[o + 6]) / 3, (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3)) continue;
      // Örneklenmeyen kardeşleri temsilen: bloğun toplam izdüşüm alanı
      let pa = 0, fa = 0;
      for (let u = s0; u < s0 + blk; u++) {
        const v = l[u], p = area[v] * -nrm[v * 3 + 2];
        pa += p;
        if (nrm[v * 3 + 2] < -FLAT) fa += p;
      }
      g.proj += pa; g.flat += fa;
    }
    groups.push(g);
  }
  let groupCount = 0, largest = 0, largestFlat = 0;
  for (const g of groups) {
    if (g.proj < 1) continue; // 1 mm²'den küçük kırıntılar sayılmaz
    groupCount++;
    largest = Math.max(largest, g.proj);
    largestFlat = Math.max(largestFlat, g.flat);
  }

  // --- Yüzen ada: altında model ya da tabla olmadan başlayan bölge = yerel en alçak nokta veya düzlük
  const V = W.count;
  const vz = new Float64Array(V);
  for (let v = 0; v < V; v++) vz[v] = pos[W.rep[v] * 3 + 2];
  const minNb = new Float64Array(V).fill(Infinity);
  const tolZ = 1e-3;
  const pl = unionFind(V);
  for (let t = 0; t < n; t++) {
    const a = W.vid[t * 3], b = W.vid[t * 3 + 1], c = W.vid[t * 3 + 2];
    if (a === b || b === c || a === c) continue;
    minNb[a] = Math.min(minNb[a], vz[b], vz[c]);
    minNb[b] = Math.min(minNb[b], vz[a], vz[c]);
    minNb[c] = Math.min(minNb[c], vz[a], vz[b]);
    if (Math.abs(vz[a] - vz[b]) < tolZ) pl.union(a, b);
    if (Math.abs(vz[b] - vz[c]) < tolZ) pl.union(b, c);
    if (Math.abs(vz[a] - vz[c]) < tolZ) pl.union(a, c);
  }
  const notMin = new Uint8Array(V);
  for (let v = 0; v < V; v++) if (minNb[v] < vz[v] - tolZ) notMin[pl.find(v)] = 1;
  const islandPts = new Map(); // kök -> [x, y, z]
  for (let t = 0; t < n; t++) {
    const a = W.vid[t * 3];
    const r = pl.find(a);
    if (notMin[r] || islandPts.has(r) && islandPts.get(r).full) continue;
    const o = t * 9;
    const full = pl.find(W.vid[t * 3 + 1]) === r && pl.find(W.vid[t * 3 + 2]) === r;
    if (full) islandPts.set(r, { root: r, x: (pos[o] + pos[o + 3] + pos[o + 6]) / 3, y: (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3, z: vz[a], full: true });
    else if (!islandPts.has(r)) islandPts.set(r, { root: r, x: pos[o], y: pos[o + 1], z: vz[a], full: false });
  }
  // Ada sınıflandırması (0.16.3, bilgi bankası G14a/G14b):
  //  - eklem boşluğu: altındaki yüzeye (model veya tabla) uzaklık ≤ 2 × katman → dilimleyici hemen üstüne basar
  //  - küçük ada: en alçak noktanın çevresindeki aşağı bakan izdüşüm alanı küçük (parmak ucu gibi)
  //  - kalanlar gerçek yüzen ada
  const jointGap = 2 * P.layer_mm;
  const pts = [];
  for (const p of islandPts.values()) {
    if (p.z - minZ < bedEps) continue;
    if (resting(p.x, p.y, p.z)) continue;
    const hb = Q.highestUpBelow(p.x, p.y, p.z + 1e-3);
    p.gap = p.z - (hb === null ? minZ : Math.max(hb, minZ));
    pts.push(p);
  }
  // Küçük ada ölçümü: adanın en alçak noktasından ISLAND_BAND mm yüksekliğe kadar uzanan, aşağı bakan
  // ve birbirine bağlı yüzeylerin izdüşüm alanı (ilk katmanlarda havada basılacak alan). Parmak ucu gibi
  // sivri uçlarda küçük, altı düz büyük adalarda büyük çıkar.
  if (pts.length && pts.length <= 2000) {
    const DOWN = -0.05;
    const deg = new Int32Array(V + 1);
    for (let t = 0; t < n; t++) if (nrm[t * 3 + 2] < DOWN) for (let k = 0; k < 3; k++) deg[W.vid[t * 3 + k] + 1]++;
    for (let v = 0; v < V; v++) deg[v + 1] += deg[v];
    const adj = new Int32Array(deg[V]);
    const fillAt = deg.slice(0, V);
    for (let t = 0; t < n; t++) if (nrm[t * 3 + 2] < DOWN) for (let k = 0; k < 3; k++) adj[fillAt[W.vid[t * 3 + k]]++] = t;
    const byRoot = new Map(pts.map((p) => [p.root, []]));
    for (let v = 0; v < V; v++) { const l = byRoot.get(pl.find(v)); if (l) l.push(v); }
    const stamp = new Int32Array(n).fill(-1), vstamp = new Int32Array(V).fill(-1);
    pts.forEach((p, idx) => {
      const top = p.z + ISLAND_BAND, cap = ISLAND_SMALL_MM2 * 40;
      const queue = byRoot.get(p.root).slice();
      for (const v of queue) vstamp[v] = idx;
      let a = 0;
      for (let qi = 0; qi < queue.length && a < cap; qi++) {
        const v = queue[qi];
        for (let s0 = deg[v], e0 = deg[v + 1]; s0 < e0; s0++) {
          const t = adj[s0];
          if (stamp[t] === idx) continue;
          stamp[t] = idx;
          const o = t * 9;
          const z0 = Math.min(pos[o + 2], pos[o + 5], pos[o + 8]), z1 = Math.max(pos[o + 2], pos[o + 5], pos[o + 8]);
          if (z0 > top || z0 < p.z - 1e-3) continue; // bandın üstü veya adanın altına inen yüzey (tabla, gövde) sayılmaz
          const frac = z1 - z0 < 1e-9 ? 1 : Math.min(1, (top - z0) / (z1 - z0));
          a += area[t] * -nrm[t * 3 + 2] * frac;
          for (let k = 0; k < 3; k++) { const w = W.vid[t * 3 + k]; if (vstamp[w] !== idx) { vstamp[w] = idx; queue.push(w); } }
        }
      }
      p.band = a;
    });
  }
  let islands = 0, jointGaps = 0, smallIslands = 0;
  const islandInfo = [];
  for (const p of pts) {
    let kind;
    if (p.gap <= jointGap + 1e-6) { kind = 'eklem'; jointGaps++; }
    else if (p.band !== undefined && p.band < ISLAND_SMALL_MM2) { kind = 'kucuk'; smallIslands++; }
    else { kind = 'ada'; islands++; }
    islandInfo.push({ kind, z_mm: Math.round((p.z - minZ) * 100) / 100, gap_mm: Math.round(p.gap * 100) / 100, area_mm2: p.band === undefined ? null : Math.round(p.band * 10) / 10 });
  }

  // --- En küçük dikey detay: yan yana (3×3 hücre) duran tam yatay yüzeyler arasındaki en kısa Z farkı
  const levels = new Map(); // hücre -> z listesi
  for (let t = 0; t < n; t++) {
    if (Math.abs(nrm[t * 3 + 2]) < LEVEL) continue;
    const o = t * 9;
    const z = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
    const i0 = Math.ceil((Math.min(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell - 0.5), i1 = Math.floor((Math.max(pos[o], pos[o + 3], pos[o + 6]) - minX) / cell - 0.5);
    const j0 = Math.ceil((Math.min(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell - 0.5), j1 = Math.floor((Math.max(pos[o + 1], pos[o + 4], pos[o + 7]) - minY) / cell - 0.5);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (zAt(pos, o, minX + (i + 0.5) * cell, minY + (j + 0.5) * cell) === null) continue;
      const k = j * gw + i;
      const l = levels.get(k);
      if (!l) levels.set(k, [z]);
      else if (!l.some((q) => Math.abs(q - z) < 0.02)) l.push(z);
    }
  }
  let minDetail = Infinity;
  for (const [k, l] of levels) {
    const i = k % gw, j = (k - i) / gw;
    const all = [];
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const q = levels.get((j + dj) * gw + i + di);
      if (q && i + di >= 0 && i + di < gw) all.push(...q);
    }
    if (all.length < 2 || all.length === l.length && l.length < 2) continue;
    all.sort((a, b) => a - b);
    for (let m = 1; m < all.length; m++) {
      const d = all[m] - all[m - 1];
      if (d >= 0.02 && d < minDetail) minDetail = d;
    }
  }

  return {
    bridge_mm: bridge, cantilever_mm: cant,
    overhang_groups: groupCount, largest_overhang_mm2: largest, largest_flat_mm2: largestFlat,
    islands, joint_gaps: jointGaps, small_islands: smallIslands, island_info: islandInfo, min_detail_mm: Number.isFinite(minDetail) ? minDetail : null,
  };
}

// ------------------------------------------------------------------ 7b: sarkmanın taşınıp taşınmadığı (0.16.3)
// Aşağı bakan (tablaya oturmayan) üçgenler tabakalı örneklenir; her örnek için:
//  - yakın: hemen altında (≤ 2 × katman) model yüzeyi var veya model içinde → sarkma sayılmaz (eklem, G14a)
//  - köprü: dikeyden ≥ 45° ve aynı yükseklikte bir yönde (8 yön) iki yanda gövde var, açıklık ≤ BRIDGE_OK_MM
//    → PLA/PLA+ için kısa köprü (G6/G4); danışman yalnız bu malzemelerde düşer
// Sonuç, sarkma açı dağılımıyla aynı 5°'lik dilimlerde alan olarak döner.
const BIN_SAMPLES = 300; // her 5°'lik dilimde alana göre ağırlıklı örnek sayısı
// Köprü yönleri: dilimleyici köprü yönünü kendisi seçer; 22,5° aralıkla 8 yön denenir
const BRIDGE_DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)]);
function overhangSupport(G, Q, P, bedEps, okSpan) {
  const { pos, n, nrm, area, minZ } = G;
  const near = new Float64Array(18), bridged = new Float64Array(18);
  const below = Math.max(P.layer_mm * 0.5, 0.05), gap = 2 * P.layer_mm;
  // Dilimlere ayır (izdüşüm alanıyla)
  const lists = Array.from({ length: 18 }, () => []);
  for (let t = 0; t < n; t++) {
    const nzt = nrm[t * 3 + 2];
    if (nzt >= 0) continue;
    const o = t * 9;
    if ((pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3 - minZ < bedEps) continue;
    lists[Math.min(17, Math.floor((Math.asin(Math.min(1, -nzt)) * 180) / Math.PI / 5))].push(t);
  }
  const step = 1;
  const solid = (x, y, z) => Q.inside(x, y, z);
  // İlk gövde noktasına uzaklık: 1 mm adımla bulunur, son aralık ikiye bölmeyle ≈ 0,12 mm'ye inceltilir
  const reach = (x, y, z, dx, dy, limit) => {
    for (let k = 1; k <= limit; k++) {
      if (!solid(x + dx * k * step, y + dy * k * step, z)) continue;
      let lo = (k - 1) * step, hi = k * step;
      for (let r = 0; r < 3; r++) { const mid = (lo + hi) / 2; if (solid(x + dx * mid, y + dy * mid, z)) hi = mid; else lo = mid; }
      return hi;
    }
    return null;
  };
  // Bir noktadan geçen en kısa köprü açıklığı (8 yön); limit içinde bulunamazsa Infinity
  const spanAt = (x, y, zq, limit) => {
    let best = Infinity;
    for (const [dx, dy] of BRIDGE_DIRS) {
      const a = reach(x, y, zq, -dx, -dy, Math.ceil(Math.min(limit, best) / step));
      if (a === null) continue;
      const c = reach(x, y, zq, dx, dy, Math.ceil((Math.min(limit, best) - a) / step));
      if (c !== null && a + c < best) best = a + c;
    }
    return best;
  };
  const pick = (t, out) => {
    const o = t * 9;
    let r1 = rnd(), r2 = rnd();
    if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
    const r0 = 1 - r1 - r2;
    out[0] = r0 * pos[o] + r1 * pos[o + 3] + r2 * pos[o + 6]; out[1] = r0 * pos[o + 1] + r1 * pos[o + 4] + r2 * pos[o + 7]; out[2] = r0 * pos[o + 2] + r1 * pos[o + 5] + r2 * pos[o + 8];
    return out;
  };
  const isNear = (x, y, z) => { const hb = Q.highestUpBelow(x, y, z + 1e-3); return (hb !== null && z - hb <= gap + 1e-6) || Q.inside(x, y, z - below); };
  const rnd = rng(9090);
  const pt = [0, 0, 0];
  // Düz alt yüzeyler (≥ 85°) bölge bölge: dilimleyici köprüyü bölge olarak basar. Bölgedeki noktaların
  // ortanca köprü açıklığı ≤ sınır ise bölgenin tamamı kısa köprü sayılır (G4: "düz yüzey köprüyse").
  const flatL = lists[17];
  lists[17] = [];
  if (flatL.length) {
    const key = new Map();
    const uf = unionFind(flatL.length * 3);
    const vk = (i) => { const x = pos[i], y = pos[i + 1], z = pos[i + 2]; return `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`; };
    flatL.forEach((t, q) => {
      for (let k = 0; k < 3; k++) {
        const kk = vk(t * 9 + k * 3);
        const prev = key.get(kk);
        if (prev === undefined) key.set(kk, q * 3 + k); else uf.union(prev, q * 3 + k);
        uf.union(q * 3, q * 3 + k);
      }
    });
    const groups = new Map();
    flatL.forEach((t, q) => { const r = uf.find(q * 3); let g = groups.get(r); if (!g) groups.set(r, (g = [])); g.push(t); });
    for (const g of groups.values()) {
      let acc = 0;
      const cum = new Float64Array(g.length);
      for (let i = 0; i < g.length; i++) { acc += area[g[i]] * -nrm[g[i] * 3 + 2]; cum[i] = acc; }
      if (!(acc > 0)) continue;
      const N = Math.min(60, g.length * 3), w = acc / N;
      const spans = [];
      let nearW = 0;
      for (let k = 0; k < N; k++) {
        const target = ((k + rnd()) / N) * acc;
        let lo = 0, hi = g.length - 1;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
        const [x, y, z] = pick(g[lo], pt);
        if (isNear(x, y, z)) { nearW += w; continue; }
        spans.push(spanAt(x, y, z - below, okSpan * 1.5));
      }
      near[17] += nearW;
      if (!spans.length) continue;
      spans.sort((p, q) => p - q);
      const med = spans[Math.floor(spans.length / 2)];
      if (med <= okSpan + 1e-6) bridged[17] += acc - nearW;
      else bridged[17] += spans.filter((v) => v <= okSpan + 1e-6).length * w;
    }
  }
  lists.forEach((l, b) => {
    if (!l.length) return;
    const cum = new Float64Array(l.length);
    let acc = 0;
    for (let i = 0; i < l.length; i++) { acc += area[l[i]] * -nrm[l[i] * 3 + 2]; cum[i] = acc; }
    if (!(acc > 0)) return;
    const N = Math.min(BIN_SAMPLES, l.length), w = acc / N;
    for (let k = 0; k < N; k++) {
      // Tabakalı, alana göre ağırlıklı seçim
      const target = ((k + rnd()) / N) * acc;
      let lo = 0, hi = l.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
      const [x, y, z] = pick(l[lo], pt);
      if (isNear(x, y, z)) { near[b] += w; continue; }
      if (b < 9) continue; // köprü yalnız dikeyden ≥ 45° yüzeylerde aranır
      if (spanAt(x, y, z - below, okSpan) <= okSpan + 1e-6) bridged[b] += w;
    }
  });
  return { near, bridged };
}

// ------------------------------------------------------------------ 8: yön puanlama
// Her yön için mevcut analyze() ile destek/çıkıntı/süre, ayrıca taban alanı ve devrilme riski.
// Puan 0–100 (yüksek = iyi). Ağırlıklar: destek %40, çıkıntı %20, yükseklik %15, taban %15, devrilme %10.
function quickBase(pos, tol) {
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 2; i < pos.length; i += 3) { if (pos[i] < minZ) minZ = pos[i]; if (pos[i] > maxZ) maxZ = pos[i]; }
  let baseArea = 0, bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (let o = 0; o < pos.length; o += 9) {
    if (pos[o + 2] - minZ > tol || pos[o + 5] - minZ > tol || pos[o + 8] - minZ > tol) continue;
    baseArea += Math.abs((pos[o + 3] - pos[o]) * (pos[o + 7] - pos[o + 1]) - (pos[o + 4] - pos[o + 1]) * (pos[o + 6] - pos[o])) / 2;
    for (let k = 0; k < 9; k += 3) {
      const x = pos[o + k], y = pos[o + k + 1];
      if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
    }
  }
  return { baseArea, short: baseArea > 0 ? Math.min(bx1 - bx0, by1 - by0) : 0, height: maxZ - minZ };
}

// Büyük modellerde (FULL_LIMIT üstü) altı yönün her biri için analyze() çalıştırmak yavaştır.
// Bunun yerine destek ve çıkıntı TAM model üzerinde, analyze() ile aynı yöntemle tahmin edilir:
// aynı eşik açısı, tabla payı, ızgara ve "altındaki en yüksek yukarı bakan yüzey" araması.
// Fark yalnızca örneklemededir: sarkan üçgenlerin her biri yerine eşit gruplardan rastgele biri
// ölçülür ve grup büyüklüğüyle çarpılır (tabakalı örnekleme). Geometri sadeleştirilmez; ince
// duvarlar bozulmadığı için sahte sarkma oluşmaz. (0.15.0'daki köşe kümeleme bunu bozuyordu.)
const FULL_LIMIT = 200000;
const SUPPORT_SAMPLES = 40000;
function signedVolume(pos) {
  let v = 0;
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < 9; i += 3) { cx += pos[i] / 3; cy += pos[i + 1] / 3; cz += pos[i + 2] / 3; }
  for (let o = 0; o < pos.length; o += 9) {
    const ax = pos[o] - cx, ay = pos[o + 1] - cy, az = pos[o + 2] - cz;
    const bx = pos[o + 3] - cx, by = pos[o + 4] - cy, bz = pos[o + 5] - cz;
    const qx = pos[o + 6] - cx, qy = pos[o + 7] - cy, qz = pos[o + 8] - cz;
    v += (ax * (by * qz - bz * qy) - ay * (bx * qz - bz * qx) + az * (bx * qy - by * qx)) / 6;
  }
  return v;
}
// Normaller ve alanlar yöne göre değişmez; ROTATIONS eksen değiştirir, yeni z bileşeni = eski bileşenlerden biri (±).
function normalsOf(pos, sign) {
  const n = pos.length / 9;
  const N = new Float32Array(n * 3), area = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const len = Math.sqrt(cx * cx + cy * cy + cz * cz);
    area[t] = len / 2;
    if (len > 0) { N[t * 3] = (sign * cx) / len; N[t * 3 + 1] = (sign * cy) / len; N[t * 3 + 2] = (sign * cz) / len; }
  }
  return { N, area };
}
function rotateFast(pos, key) {
  if (key === 'none') return pos;
  const f = stl.ROTATIONS[key];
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
function rotatedNz(nrm, key) {
  const f = stl.ROTATIONS[key];
  const c = [f(1, 0, 0)[2], f(0, 1, 0)[2], f(0, 0, 1)[2]];
  const n = nrm.N.length / 3, nz = new Float32Array(n);
  for (let t = 0; t < n; t++) nz[t] = c[0] * nrm.N[t * 3] + c[1] * nrm.N[t * 3 + 1] + c[2] * nrm.N[t * 3 + 2];
  return nz;
}
function supportEstimate(pos, P, nz, area) {
  const n = pos.length / 9;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < minX) minX = pos[i]; if (pos[i] > maxX) maxX = pos[i];
    if (pos[i + 1] < minY) minY = pos[i + 1]; if (pos[i + 1] > maxY) maxY = pos[i + 1];
    if (pos[i + 2] < minZ) minZ = pos[i + 2];
  }
  // analyze() ile aynı ızgara: yukarı bakan üçgenler, hücre = max(XY açıklığı/128, 0,5 mm)
  const cell = Math.max(Math.max(maxX - minX, maxY - minY, 1) / 128, 0.5);
  const g = grid2d({ pos, n, minX, minY, maxX, maxY }, (t) => nz[t] > 0.02, cell);
  const highestBelow = (x, y, zMax) => {
    const k = g.cellOf(x, y);
    if (k < 0) return null;
    let best = null;
    for (let s = g.start[k], e = g.start[k + 1]; s < e; s++) {
      const z = zAt(pos, g.items[s] * 9, x, y);
      if (z !== null && z <= zMax && (best === null || z > best)) best = z;
    }
    return best;
  };
  const limit = -Math.sin((P.overhang_deg * Math.PI) / 180);
  const bedEps = Math.max(P.layer_mm, 0.1);
  let nc = 0;
  const cand = new Int32Array(n);
  for (let t = 0; t < n; t++) if (nz[t] < limit) cand[nc++] = t;
  const m = Math.max(1, Math.ceil(nc / SUPPORT_SAMPLES));
  const rnd = rng(777);
  let vol = 0, ovh = 0;
  const OFF2 = [1 / 3, 2 / 3], OFF1 = [1 / 3];
  for (let s = 0; s < nc; s += m) {
    const blk = Math.min(m, nc - s);
    const t = cand[s + Math.floor(rnd() * blk)];
    const o = t * 9;
    const proj = area[t] * -nz[t];
    const k = Math.max(1, Math.min(12, Math.ceil(Math.sqrt(proj) / cell)));
    const w = (proj / (k * k)) * blk;
    for (let i = 0; i < k; i++) for (let j = 0; j < k - i; j++) {
      for (const off of (i + j < k - 1 ? OFF2 : OFF1)) {
        const p = (i + off) / k, q = (j + off) / k, r = 1 - p - q;
        const x = p * pos[o] + q * pos[o + 3] + r * pos[o + 6];
        const y = p * pos[o + 1] + q * pos[o + 4] + r * pos[o + 7];
        const z = p * pos[o + 2] + q * pos[o + 5] + r * pos[o + 8];
        if (z - minZ < bedEps) continue;
        const below = highestBelow(x, y, z + 1e-3);
        const h = z - (below === null ? minZ : below);
        if (h < bedEps) continue;
        ovh += w;
        vol += w * h;
      }
    }
  }
  const g1 = vol * (P.support_density_pct / 100) * (P.density / 1000) * P.weight_factor;
  return { support_g: g1 >= 0.1 ? r1(g1) : 0, overhang_cm2: Math.round(ovh / 10) / 10 };
}

function orientationScores(mesh, P, current) {
  const rows = [];
  const big = mesh.pos.length / 9 > FULL_LIMIT;
  const nrm = big ? normalsOf(mesh.pos, signedVolume(mesh.pos) < 0 ? -1 : 1) : null; // döndürme normal yönünü değiştirmez
  for (const key of Object.keys(stl.ROTATIONS)) {
    // Döndürülmüş kopya bir kez üretilir; analyze() aynı sonucu "döndürme yok" ile verir.
    const rp = rotateFast(mesh.pos, key);
    const a = big ? supportEstimate(rp, P, rotatedNz(nrm, key), nrm.area) : stl.analyze({ pos: rp }, { ...P, rotate: 'none', skip_watertight: true });
    const b = quickBase(rp, Math.max(P.layer_mm * 0.5, 0.05));
    const height = b.height;
    const ratio = b.short > 0.5 ? height / b.short : null;
    const tip = b.baseArea < 100 || ratio === null || ratio > 3;
    rows.push({ rotate: key, support_g: a.support_g, overhang_cm2: a.overhang_cm2, height_mm: r1(height), base_mm2: Math.round(b.baseArea), tip_risk: tip });
  }
  const max = (k) => Math.max(...rows.map((r) => r[k]), 0);
  const norm = (v, m) => (m > 0 ? v / m : 0);
  const mS = max('support_g'), mO = max('overhang_cm2'), mH = max('height_mm'), mB = max('base_mm2');
  for (const r of rows) {
    const bad = 0.4 * norm(r.support_g, mS) + 0.2 * norm(r.overhang_cm2, mO) + 0.15 * norm(r.height_mm, mH) + 0.15 * (1 - norm(r.base_mm2, mB)) + (r.tip_risk ? 0.1 : 0);
    r.score = Math.round((1 - bad) * 100);
  }
  // Eşit puanda mevcut yön öne alınır (gereksiz değişiklik önerilmesin)
  rows.sort((a, b) => b.score - a.score || (b.rotate === current) - (a.rotate === current));
  rows.forEach((r, i) => { r.recommended = i === 0; r.current = r.rotate === current; });
  return rows;
}

const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;
const tr = (v, d = 1) => v.toFixed(d).replace('.', ',');

// ------------------------------------------------------------------ ana giriş
function analyzeRisk(mesh, params = {}) {
  const t0 = Date.now();
  const P = { ...stl.DEFAULT_PARAMS, ...params };
  const rot = P.rotate || 'none';
  if (!mesh || !mesh.pos || !mesh.pos.length) throw new Error('Modelde üçgen yok.');
  const G = prep(rotateFast(mesh.pos, rot));
  const Q = queries(G);
  const bedEps = Math.max(P.layer_mm, 0.1);
  const line = P.line_mm;
  const nozzle = Number(P.nozzle_mm) > 0 ? Number(P.nozzle_mm) : 0.4;

  const base = baseStats(G, Math.max(P.layer_mm * 0.5, 0.05));
  const height = G.maxZ - G.minZ;
  const ratio = base.short > 0.5 ? height / base.short : null;
  const cogZ = G.cog[2] - G.minZ;
  const cogOut = base.box ? (G.cog[0] < base.box[0] || G.cog[0] > base.box[2] || G.cog[1] < base.box[1] || G.cog[1] > base.box[3]) : false;
  const wall = wallThickness(G, line);
  const B = bottomAnalysis(G, Q, P, bedEps);
  const orientations = orientationScores(mesh, P, rot);
  // Sarkma açı dağılımı (Baskı Danışmanı için): aşağı bakan, tablaya oturmayan yüzeylerin izdüşüm
  // alanı 5°'lik dilimlerde (dikeyden 0–90°). Danışman malzemeye göre eşiği (G2) buradan değerlendirir.
  const hist = new Float64Array(18);
  for (let t = 0; t < G.n; t++) {
    const nzt = G.nrm[t * 3 + 2];
    if (nzt >= 0) continue;
    const o = t * 9;
    if ((G.pos[o + 2] + G.pos[o + 5] + G.pos[o + 8]) / 3 - G.minZ < bedEps) continue;
    const deg = (Math.asin(Math.min(1, -nzt)) * 180) / Math.PI;
    hist[Math.min(17, Math.floor(deg / 5))] += G.area[t] * -nzt;
  }
  const okSpan = P.bridge_ok_mm > 0 ? P.bridge_ok_mm : BRIDGE_OK_MM;
  const OS = overhangSupport(G, Q, P, bedEps, okSpan);
  const flatBridged = OS.bridged[17], flatNear = OS.near[17];
  const flatOpen = Math.max(0, B.largest_flat_mm2 - flatBridged - flatNear);

  const warnings = [];
  if (base.baseArea < 100 || (ratio !== null && ratio > 3) || ratio === null) {
    const why = [];
    if (base.baseArea < 100) why.push(`tabana oturan alan ${tr(base.baseArea, 0)} mm²`);
    if (ratio === null) why.push('tablaya düz oturan yüzey yok');
    else if (ratio > 3) why.push(`yükseklik tabanın kısa kenarının ${tr(ratio)} katı`);
    warnings.push({ level: 'warn', code: 'tip', text: `Devrilme / tabladan kalkma riski (${why.join(', ')}). Brim önerilir.` });
  }
  if (cogOut) warnings.push({ level: 'warn', code: 'cog', text: 'Ağırlık merkezi tabanın dışında kalıyor; baskı sırasında devrilebilir.' });
  if (wall) {
    // Kademeler: nozul çapı altı basılmayabilir (kırmızı); nozul – 2 × çizgi genişliği arası kontrol
    // edilmeli (sarı); 1,2 mm altı taşıyıcı duvar için ince (sarı). En ağır kademe gösterilir.
    if (wall.min < nozzle) warnings.push({ level: 'bad', code: 'wall_print', text: `En ince duvar ${tr(wall.min, 2)} mm: nozul çapından (${tr(nozzle, 2)} mm) ince yerler basılmayabilir.` });
    else if (wall.min < 2 * line) warnings.push({ level: 'warn', code: 'wall_thin', text: `En ince duvar ${tr(wall.min, 2)} mm (${tr(2 * line, 2)} mm = 2 × çizgi genişliği altı): ince bölge, dilimleyici önizlemesinde kontrol edin.` });
    else if (wall.min < 1.2) warnings.push({ level: 'warn', code: 'wall_load', text: `En ince duvar ${tr(wall.min, 2)} mm: taşıyıcı bir duvar için ince (1,2 mm altı).` });
  }
  if (B.bridge_mm > 5) warnings.push({ level: 'warn', code: 'bridge', text: `Yaklaşık ${tr(B.bridge_mm)} mm köprü (iki ucu dayalı, altı boş): sarkma riski.` });
  if (B.cantilever_mm > 5) warnings.push({ level: 'warn', code: 'cantilever', text: `Yaklaşık ${tr(B.cantilever_mm)} mm konsol (tek ucu dayalı, altı boş): destek olmadan sarkar.` });
  if (B.largest_flat_mm2 >= 100) {
    if (flatOpen < 100) warnings.push({ level: 'warn', code: 'flat', text: `Altı boş düz alt yüzey (${tr(B.largest_flat_mm2 / 100)} cm²) iki yanı gövdeye dayalı kısa köprü (≤ ${tr(okSpan)} mm): PLA/PLA+ köprü ayarıyla desteksiz basılabilir; diğer malzemelerde destek gerekir.` });
    else warnings.push({ level: 'warn', code: 'flat', text: `Altı boş, büyük ve düz bir alt yüzey var (${tr(B.largest_flat_mm2 / 100)} cm²): destek gerekir, alt yüzey pürüzlü çıkar.` });
  }
  if (B.islands > 0) warnings.push({ level: 'bad', code: 'island', text: `${B.islands} yüzen ada: altında model ya da tabla olmadan başlayan bölge var. Açıdan bağımsız olarak destek ister.` });
  if (B.small_islands > 0) warnings.push({ level: 'warn', code: 'small_island', text: `${B.small_islands} küçük ada (ilk 1 mm'de ${tr(ISLAND_SMALL_MM2)} mm²'den az alan): küçük ada, desteksiz denenebilir (PLA/PLA+).` });
  if (B.joint_gaps > 0) warnings.push({ level: 'info', code: 'joint', text: `${B.joint_gaps} baskı içi eklem / dar boşluk (altındaki yüzeye ${tr(2 * P.layer_mm, 2)} mm veya daha az): yüzen ada sayılmadı.` });
  if (B.min_detail_mm !== null && B.min_detail_mm < 2 * P.layer_mm) warnings.push({ level: 'info', code: 'detail', text: `En küçük dikey detay ${tr(B.min_detail_mm, 2)} mm, katman yüksekliğinin (${tr(P.layer_mm, 2)} mm) 2 katından az; bu detay belirsiz çıkabilir.` });

  return {
    rotate: rot,
    base_mm2: r1(base.baseArea),
    base_short_mm: r1(base.short),
    height_mm: r1(height),
    aspect_ratio: ratio === null ? null : r2(ratio),
    cog_height_mm: r1(cogZ),
    min_wall_mm: wall ? r2(wall.min) : null,
    thin_wall_pct: wall ? Math.round(wall.thinShare * 1000) / 10 : null,
    bridge_mm: r1(B.bridge_mm),
    cantilever_mm: r1(B.cantilever_mm),
    overhang_groups: B.overhang_groups,
    largest_overhang_cm2: r2(B.largest_overhang_mm2 / 100),
    largest_flat_overhang_cm2: r2(B.largest_flat_mm2 / 100),
    bridge_ok_mm: okSpan,
    largest_flat_open_cm2: r2(flatOpen / 100),
    islands: B.islands,
    eklem_boslugu: B.joint_gaps,
    kucuk_ada: B.small_islands,
    joint_gaps: B.joint_gaps,
    small_islands: B.small_islands,
    island_info: B.island_info.slice(0, 50),
    min_detail_mm: B.min_detail_mm === null ? null : r2(B.min_detail_mm),
    orientations,
    overhang_hist_cm2: Array.from(hist, (v) => Math.round(v) / 100),
    overhang_near_cm2: Array.from(OS.near, (v) => Math.round(v) / 100),
    overhang_bridged_cm2: Array.from(OS.bridged, (v) => Math.round(v) / 100),
    orientations_sampled: mesh.pos.length / 9 > FULL_LIMIT,
    warnings,
    params: { layer_mm: P.layer_mm, line_mm: P.line_mm, overhang_deg: P.overhang_deg, nozzle_mm: nozzle },
    elapsed_ms: Date.now() - t0,
  };
}

module.exports = { analyzeRisk };
