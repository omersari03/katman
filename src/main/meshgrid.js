'use strict';
// Büyük modellerde (milyonlarca üçgen) hızlı geometri sorguları: köşe birleştirme ve dikey sütun araması.
// stl.js (analiz) ve printrisk.js (baskı riskleri) ortak kullanır. Sonuçlar ızgara çözünürlüğüne bağlı
// değildir; ızgara yalnızca hangi üçgenlere bakılacağını daraltır.

// Üçgenin (x, y) noktasındaki yüksekliği; nokta üçgenin izdüşümünde değilse null
function zAt(p, o, x, y, eps = 1e-7) {
  const x1 = p[o], y1 = p[o + 1], x2 = p[o + 3], y2 = p[o + 4], x3 = p[o + 6], y3 = p[o + 7];
  const d = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
  if (Math.abs(d) < 1e-12) return null;
  const a = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / d;
  const b = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / d;
  const c = 1 - a - b;
  if (a < -eps || b < -eps || c < -eps) return null;
  return a * p[o + 2] + b * p[o + 5] + c * p[o + 8];
}

const MIN_CELLS = 1024, MAX_CELLS = 4e6, MAX_ITEMS = 24e6;
const LEVELS = 65535;

// Seçilen üçgenleri tepeden bakışta (XY) hücrelere dağıtır. Hücre sayısı üçgen sayısına göre seçilir:
// sabit kaba ızgarada dik duvarlı büyük modellerde hücre başına binlerce üçgen birikiyor ve analiz
// dakikalar sürüyordu. Her hücrede üçgenler üst yüksekliğe göre büyükten küçüğe sıralıdır; böylece
// arama, daha iyi sonuç kalmadığında durur.
// nzOf(t): üçgenin birim normalinin z bileşeni. keep(nz): ızgaraya girecek üçgenler.
function columnGrid(pos, n, nzOf, keep, { minX, minY, minZ, maxX, maxY, maxZ }, eps = 1e-7) {
  const w = Math.max(maxX - minX, 1e-6), h = Math.max(maxY - minY, 1e-6);
  const zStep = Math.max((maxZ - minZ) / LEVELS, 1e-9);
  // 1) Seçim ve üst yüksekliğe göre sıralama (sayarak sıralama; 65536 basamak)
  const level = (t) => {
    const o = t * 9;
    const top = Math.max(pos[o + 2], pos[o + 5], pos[o + 8]);
    return Math.max(0, Math.min(LEVELS, Math.ceil((top - minZ) / zStep)));
  };
  const at = new Int32Array(LEVELS + 2);
  let m = 0;
  for (let t = 0; t < n; t++) if (keep(nzOf(t))) { at[LEVELS - level(t) + 1]++; m++; }
  for (let i = 0; i <= LEVELS; i++) at[i + 1] += at[i];
  const order = new Int32Array(m);
  for (let t = 0; t < n; t++) if (keep(nzOf(t))) order[at[LEVELS - level(t)]++] = t;

  // 2) Hücre boyu: üçgen başına yaklaşık bir hücre; büyük üçgenler çok hücre kaplıyorsa kabalaştırılır
  const box = new Int32Array(m * 4);
  let cell = Math.max(Math.sqrt((w * h) / Math.max(MIN_CELLS, Math.min(MAX_CELLS, m))), Math.max(w, h) / 8192, 1e-6);
  let gw, gh;
  for (;;) {
    gw = Math.floor(w / cell) + 1; gh = Math.floor(h / cell) + 1;
    const pad = cell * 1e-4; // hücre sınırındaki yuvarlama payı
    let total = 0;
    for (let q = 0; q < m; q++) {
      const o = order[q] * 9, b = q * 4;
      const ax = pos[o], bx = pos[o + 3], cx = pos[o + 6], ay = pos[o + 1], by = pos[o + 4], cy = pos[o + 7];
      box[b] = Math.max(0, Math.floor((Math.min(ax, bx, cx) - pad - minX) / cell));
      box[b + 1] = Math.min(gw - 1, Math.floor((Math.max(ax, bx, cx) + pad - minX) / cell));
      box[b + 2] = Math.max(0, Math.floor((Math.min(ay, by, cy) - pad - minY) / cell));
      box[b + 3] = Math.min(gh - 1, Math.floor((Math.max(ay, by, cy) + pad - minY) / cell));
      total += (box[b + 1] - box[b] + 1) * (box[b + 3] - box[b + 2] + 1);
    }
    if (total <= Math.max(MAX_ITEMS, m * 4) || gw * gh <= MIN_CELLS) break;
    cell *= 1.6;
  }

  // 3) Hücre listeleri (CSR). order sıralı olduğundan her hücre de kendiliğinden sıralıdır.
  const start = new Int32Array(gw * gh + 1);
  const each = (cb) => {
    for (let q = 0; q < m; q++) {
      const b = q * 4;
      for (let j = box[b + 2]; j <= box[b + 3]; j++) for (let i = box[b]; i <= box[b + 1]; i++) cb(j * gw + i, q);
    }
  };
  each((k) => { start[k + 1]++; });
  for (let k = 0; k < gw * gh; k++) start[k + 1] += start[k];
  const items = new Int32Array(start[gw * gh]);
  const fill = start.slice(0, gw * gh);
  each((k, q) => { items[fill[k]++] = q; });
  // Üçgen başına (sıra numarasıyla) alt ve üst yükseklik ve yukarı bakma bilgisi
  const lo = new Float32Array(m), hi = new Float32Array(m), up = new Uint8Array(m);
  for (let q = 0; q < m; q++) {
    const t = order[q], o = t * 9, nz = nzOf(t);
    lo[q] = Math.min(pos[o + 2], pos[o + 5], pos[o + 8]); hi[q] = Math.max(pos[o + 2], pos[o + 5], pos[o + 8]);
    up[q] = nz > 0.02 ? 2 : nz > 0 ? 1 : 0;
  }
  const slack = zStep * 2 + 1e-5; // sıralama basamağı ve kenar toleransı payı
  const cellOf = (x, y) => {
    const i = Math.floor((x - minX) / cell), j = Math.floor((y - minY) / cell);
    return i < 0 || j < 0 || i >= gw || j >= gh ? -1 : j * gw + i;
  };
  return {
    cell, items: items.length,
    // zMax'ın altındaki (veya eşit) en yüksek yukarı bakan yüzey; yoksa null
    highestUpBelow(x, y, zMax) {
      const k = cellOf(x, y);
      if (k < 0) return null;
      let best = null;
      for (let s = start[k], e = start[k + 1]; s < e; s++) {
        const q = items[s];
        if (best !== null && hi[q] + slack < best) break;
        if (up[q] !== 2 || lo[q] - slack > zMax) continue;
        const z = zAt(pos, order[q] * 9, x, y, eps);
        if (z !== null && z <= zMax && (best === null || z > best)) best = z;
      }
      return best;
    },
    // Yukarı doğru ışının sarım sayısı: çıkılan yüzey +1, girilen −1
    windingAbove(x, y, z) {
      const k = cellOf(x, y);
      if (k < 0) return 0;
      let w2 = 0;
      for (let s = start[k], e = start[k + 1]; s < e; s++) {
        const q = items[s];
        if (hi[q] + slack < z) break;
        const zt = zAt(pos, order[q] * 9, x, y, eps);
        if (zt !== null && zt > z) w2 += up[q] ? 1 : -1;
      }
      return w2;
    },
  };
}

// Köşe noktalarını birleştirir. scale = 0: aynı koordinat = aynı nokta; aksi hâlde koordinatlar
// round(v × scale) ile yuvarlanarak karşılaştırılır. vid: köşe -> nokta no, rep: noktanın ilk geçtiği köşe.
function weld(pos, scale = 0) {
  const m = pos.length / 3;
  let size = 1;
  while (size < m * 2) size <<= 1;
  const table = new Int32Array(size).fill(-1);
  const rep = new Int32Array(m), vid = new Int32Array(m);
  const f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  const q = scale ? (v) => Math.round(v * scale) : (v) => v;
  // Yuvarlak sayıların bit desenlerinin alt bitleri sıfırdır; karıştırma (finalizer) çakışmayı önler.
  const bits = (v) => { if (v === 0) return 0; f64[0] = v; const b = u32[0] ^ u32[1]; return b ^ (b >>> 16); };
  let count = 0;
  for (let i = 0; i < m; i++) {
    const x = q(pos[i * 3]), y = q(pos[i * 3 + 1]), z = q(pos[i * 3 + 2]);
    let h = Math.imul(bits(x), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 15) ^ bits(y), 0xc2b2ae35);
    h = Math.imul(h ^ (h >>> 13) ^ bits(z), 0x27d4eb2f);
    h = (h ^ (h >>> 16)) & (size - 1);
    for (;;) {
      const s = table[h];
      if (s === -1) { table[h] = count; rep[count] = i; vid[i] = count++; break; }
      const r = rep[s] * 3;
      if (q(pos[r]) === x && q(pos[r + 1]) === y && q(pos[r + 2]) === z) { vid[i] = s; break; }
      h = (h + 1) & (size - 1);
    }
  }
  return { vid, count, rep };
}

// Model kapalı mı: her kenar çift sayıda üçgende geçmeli. Kenarlar karma tabloda sayılır.
function isClosed(pos) {
  const { vid } = weld(pos, 1e4);
  const n = vid.length / 3;
  let size = 1;
  while (size < n * 3) size <<= 1;
  const A = new Int32Array(size).fill(-1), B = new Int32Array(size), odd = new Uint8Array(size);
  let open = 0;
  const add = (a, b) => {
    if (a > b) { const c = a; a = b; b = c; }
    let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b);
    h = (h ^ (h >>> 15)) & (size - 1);
    while (A[h] !== -1 && (A[h] !== a || B[h] !== b)) h = (h + 1) & (size - 1);
    if (A[h] === -1) { A[h] = a; B[h] = b; }
    odd[h] ^= 1; open += odd[h] ? 1 : -1;
  };
  for (let t = 0; t < n; t++) {
    const a = vid[t * 3], b = vid[t * 3 + 1], c = vid[t * 3 + 2];
    if (a === b || b === c || c === a) continue; // dejenere (sıfır alanlı) üçgen
    add(a, b); add(b, c); add(c, a);
  }
  return open === 0;
}

module.exports = { zAt, columnGrid, weld, isClosed };
