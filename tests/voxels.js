'use strict';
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
module.exports = voxels;
