'use strict';
// Test modeli: ince duvarlı (1,2 mm), 24 yivli, üstte açılan ağızlı kapalı vazo (178 mm).
// U × V çözünürlüğünde; varsayılan ≈ 435 bin üçgen. flare: ağzın mm başına açılımı (1,5 → ağız ≈ 45–55° sarkar).
module.exports = function vase({ U = 720, V = 150, H = 178, wall = 1.2, floor = 2, flare = 1.5 } = {}) {
  const out = [];
  const R = (th, z) => 30 + 8 * Math.sin((Math.PI * z) / H) + 1.5 * Math.sin(24 * th) + (z > H - 18 ? (z - (H - 18)) * flare : 0);
  const P = (i, z, d) => { const th = (i / U) * 2 * Math.PI, r = R(th, z) - d; return [r * Math.cos(th), r * Math.sin(th), z]; };
  const tri = (a, b, c) => out.push(...a, ...b, ...c);
  for (let j = 0; j < V; j++) {
    const z0 = (H * j) / V, z1 = (H * (j + 1)) / V;
    const w0 = floor + ((H - floor) * j) / V, w1 = floor + ((H - floor) * (j + 1)) / V;
    for (let i = 0; i < U; i++) {
      const a = P(i, z0, 0), b = P(i + 1, z0, 0), c = P(i + 1, z1, 0), d = P(i, z1, 0);
      tri(a, b, c); tri(a, c, d); // dış yüzey (dışa bakar)
      const e = P(i, w0, wall), f = P(i + 1, w0, wall), g = P(i + 1, w1, wall), h = P(i, w1, wall);
      tri(e, g, f); tri(e, h, g); // iç yüzey (boşluğa bakar)
    }
  }
  for (let i = 0; i < U; i++) {
    tri([0, 0, 0], P(i + 1, 0, 0), P(i, 0, 0)); // taban (aşağı)
    tri([0, 0, floor], P(i, floor, wall), P(i + 1, floor, wall)); // iç zemin (yukarı)
    const o0 = P(i, H, 0), o1 = P(i + 1, H, 0), n0 = P(i, H, wall), n1 = P(i + 1, H, wall);
    tri(o0, o1, n1); tri(o0, n1, n0); // ağız kenarı (yukarı)
  }
  return { pos: new Float32Array(out), triangles: out.length / 9 };
};
