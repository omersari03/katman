'use strict';
// Yalnızca ekranda gösterim için model sadeleştirme (köşe kümeleme). Hesaplar her zaman tam modelle yapılır.
// Üçgen atlamak yüzeyde delik bırakır; burada ise birbirine yakın köşeler tek noktada birleşir,
// yok olan (tek çizgiye inen) ve tekrarlanan üçgenler çıkarılır, yüzey bütün kalır.

function cluster(pos, res, b) {
  const m = pos.length / 3, n = m / 3;
  const span = Math.max(b[3] - b[0], b[4] - b[1], b[5] - b[2], 1e-9);
  const cell = span / res;
  const nx = Math.floor((b[3] - b[0]) / cell) + 1, ny = Math.floor((b[4] - b[1]) / cell) + 1;
  let size = 1 << 16;
  while (size < Math.min(m * 2, res * res * 16)) size <<= 1;
  let key = new Float64Array(size).fill(-1), val = new Int32Array(size);
  const id = new Int32Array(m);
  let count = 0;
  const hash = (k, mask) => { const l = k >>> 0, h = (k / 4294967296) >>> 0; let x = Math.imul(l ^ Math.imul(h, 0x9e3779b1), 0x85ebca6b); x ^= x >>> 15; return x & mask; };
  for (let i = 0; i < m; i++) {
    const k = (Math.floor((pos[i * 3 + 2] - b[2]) / cell) * ny + Math.floor((pos[i * 3 + 1] - b[1]) / cell)) * nx + Math.floor((pos[i * 3] - b[0]) / cell);
    let h = hash(k, size - 1);
    while (key[h] !== -1 && key[h] !== k) h = (h + 1) & (size - 1);
    if (key[h] === -1) {
      key[h] = k; val[h] = count++;
      id[i] = val[h];
      if (count * 2 > size) { // tabloyu büyüt
        const ok = key, ov = val, os = size;
        size *= 2; key = new Float64Array(size).fill(-1); val = new Int32Array(size);
        for (let q = 0; q < os; q++) if (ok[q] !== -1) { let g = hash(ok[q], size - 1); while (key[g] !== -1) g = (g + 1) & (size - 1); key[g] = ok[q]; val[g] = ov[q]; }
      }
    } else id[i] = val[h];
  }
  // Küme temsilcisi: kümedeki köşelerin ortalaması
  const sum = new Float64Array(count * 3), cnt = new Int32Array(count);
  for (let i = 0; i < m; i++) { const c = id[i] * 3; sum[c] += pos[i * 3]; sum[c + 1] += pos[i * 3 + 1]; sum[c + 2] += pos[i * 3 + 2]; cnt[id[i]]++; }
  // Kalan üçgenler (yönü korunarak tekrarlananlar atılır)
  const keep = new Int32Array(n);
  let nk = 0, ts = 1;
  while (ts < n * 2) ts <<= 1;
  const seen = new Int32Array(ts).fill(-1);
  for (let t = 0; t < n; t++) {
    let a = id[t * 3], c1 = id[t * 3 + 1], c2 = id[t * 3 + 2];
    if (a === c1 || c1 === c2 || a === c2) continue;
    while (a > c1 || a > c2) { const x = a; a = c1; c1 = c2; c2 = x; } // en küçük numara başa (sıra korunur)
    let h = Math.imul(Math.imul(a, 0x9e3779b1) ^ c1, 0x85ebca6b) ^ Math.imul(c2, 0xc2b2ae35);
    h = (h ^ (h >>> 15)) & (ts - 1);
    let dup = false;
    while (seen[h] !== -1) { const o = seen[h] * 3; if (id[o] === a && id[o + 1] === c1 && id[o + 2] === c2) { dup = true; break; } h = (h + 1) & (ts - 1); }
    if (dup) continue;
    id[t * 3] = a; id[t * 3 + 1] = c1; id[t * 3 + 2] = c2;
    seen[h] = t; keep[nk++] = t;
  }
  const build = () => {
    const out = new Float32Array(nk * 9);
    for (let q = 0; q < nk; q++) for (let k = 0; k < 3; k++) { const c = id[keep[q] * 3 + k]; for (let d = 0; d < 3; d++) out[q * 9 + k * 3 + d] = sum[c * 3 + d] / cnt[c]; }
    return out;
  };
  return { count: nk, build };
}

// En çok `max` üçgenlik, deliksiz gösterim kopyası. Küçük modelde aynı üçgenlerin kopyası döner.
function simplify(pos, max) {
  const n = pos.length / 9;
  if (n <= max) return Float32Array.from(pos);
  const b = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) { const d = i % 3, v = pos[i]; if (v < b[d]) b[d] = v; if (v > b[d + 3]) b[d + 3] = v; }
  // Üçgen sayısı çözünürlüğün karesiyle artar: birkaç denemede hedefin hemen altına inilir
  let res = Math.max(8, Math.sqrt(max / 3)), best = null;
  for (let i = 0; i < 5; i++) {
    const r = cluster(pos, res, b);
    if (r.count <= max && (!best || r.count > best.count)) best = r;
    if (r.count <= max && r.count > max * 0.7) break;
    const next = res * Math.sqrt((max * 0.88) / Math.max(1, r.count));
    if (best && (next > res * 3 || Math.abs(next - res) < 1 || res > 4000)) break;
    res = Math.max(4, Math.min(4000, next));
  }
  while (!best) { res /= 2; const r = cluster(pos, res, b); if (r.count <= max || res < 2) best = r; }
  return best.build();
}

module.exports = { simplify };
