'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStep } = require('../src/main/step');
const { parseModelAsync, analyze } = require('../src/main/stl');
const { safeName } = require('../src/main/stlstore');

// Test için gerçek bir STEP katı modeli (s mm küp, B-rep) üretir.
function stepCube(s, unit = '.MILLI.') {
  const L = [];
  let id = 0;
  const e = (txt) => { id++; L.push(`#${id}=${txt};`); return `#${id}`; };
  const pt = (p) => e(`CARTESIAN_POINT('',(${p.map((x) => x.toFixed(4)).join(',')}))`);
  const dir = (d) => e(`DIRECTION('',(${d.map((x) => x.toFixed(4)).join(',')}))`);
  const app = e("APPLICATION_CONTEXT('automotive design')");
  e(`APPLICATION_PROTOCOL_DEFINITION('international standard','automotive_design',2000,${app})`);
  const pc = e(`PRODUCT_CONTEXT('',${app},'mechanical')`);
  const prod = e(`PRODUCT('kup','kup','',(${pc}))`);
  const pdf = e(`PRODUCT_DEFINITION_FORMATION('','',${prod})`);
  const pdc = e(`PRODUCT_DEFINITION_CONTEXT('part definition',${app},'design')`);
  const pd = e(`PRODUCT_DEFINITION('design','',${pdf},${pdc})`);
  const pds = e(`PRODUCT_DEFINITION_SHAPE('','',${pd})`);
  const lu = e(`(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(${unit},.METRE.))`);
  const au = e('(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.))');
  const su = e('(NAMED_UNIT(*) SI_UNIT($,.STERADIAN.) SOLID_ANGLE_UNIT())');
  const unc = e(`UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-07),${lu},'distance_accuracy_value','')`);
  const ctx = e(`(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((${unc})) GLOBAL_UNIT_ASSIGNED_CONTEXT((${lu},${au},${su})) REPRESENTATION_CONTEXT('',''))`);
  const V = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]];
  const vp = V.map((p) => e(`VERTEX_POINT('',${pt(p)})`));
  const edges = new Map();
  const edge = (a, b) => {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (!edges.has(k)) {
      const [p, q] = a < b ? [a, b] : [b, a];
      const d = V[q].map((x, i) => x - V[p][i]);
      const len = Math.hypot(...d);
      const line = e(`LINE('',${pt(V[p])},${e(`VECTOR('',${dir(d.map((x) => x / len))},${len.toFixed(4)})`)})`);
      edges.set(k, { id: e(`EDGE_CURVE('',${vp[p]},${vp[q]},${line},.T.)`), from: p });
    }
    const ec = edges.get(k);
    return e(`ORIENTED_EDGE('',*,*,${ec.id},${ec.from === a ? '.T.' : '.F.'})`);
  };
  // Dışarıdan bakınca saat yönünün tersine köşeler, dış normal, referans yön
  const F = [
    [[0, 3, 2, 1], [0, 0, -1], [1, 0, 0]], [[4, 5, 6, 7], [0, 0, 1], [1, 0, 0]],
    [[0, 1, 5, 4], [0, -1, 0], [1, 0, 0]], [[1, 2, 6, 5], [1, 0, 0], [0, 1, 0]],
    [[2, 3, 7, 6], [0, 1, 0], [1, 0, 0]], [[3, 0, 4, 7], [-1, 0, 0], [0, 1, 0]],
  ];
  const faces = F.map(([q, n, r]) => {
    const oes = q.map((a, i) => edge(a, q[(i + 1) % 4]));
    const loop = e(`EDGE_LOOP('',(${oes.join(',')}))`);
    const bound = e(`FACE_OUTER_BOUND('',${loop},.T.)`);
    const plane = e(`PLANE('',${e(`AXIS2_PLACEMENT_3D('',${pt(V[q[0]])},${dir(n)},${dir(r)})`)})`);
    return e(`ADVANCED_FACE('',(${bound}),${plane},.T.)`);
  });
  const shell = e(`CLOSED_SHELL('',(${faces.join(',')}))`);
  const brep = e(`MANIFOLD_SOLID_BREP('kup',${shell})`);
  const ax = e(`AXIS2_PLACEMENT_3D('',${pt([0, 0, 0])},${dir([0, 0, 1])},${dir([1, 0, 0])})`);
  const rep = e(`ADVANCED_BREP_SHAPE_REPRESENTATION('',(${ax},${brep}),${ctx})`);
  e(`SHAPE_DEFINITION_REPRESENTATION(${pds},${rep})`);
  return Buffer.from(`ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('kup.step','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
${L.join('\n')}
ENDSEC;
END-ISO-10303-21;
`, 'latin1');
}
const bbox = (pos) => {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
  return mx.map((x, k) => Math.round((x - mn[k]) * 1000) / 1000);
};

test('STEP: katı küp üçgenlere çevrilir, ölçü ve hacim doğru (10 mm küp = 1 cm³)', async () => {
  const m = await parseModelAsync(stepCube(10), 'kup.step');
  assert.ok(m.triangles >= 12, `üçgen ${m.triangles}`);
  assert.deepEqual(bbox(m.pos), [10, 10, 10]);
  const a = analyze(m, {});
  assert.ok(Math.abs(a.volume_cm3 - 1) < 0.01, `hacim ${a.volume_cm3}`);
  assert.equal(a.warnings.filter((w) => /kapalı değil/.test(w)).length, 0);
});

test('STEP: santimetre birimli dosya milimetreye çevrilir; .stp uzantısı da okunur', async () => {
  const m = await parseModelAsync(stepCube(2, '.CENTI.'), 'kup.STP');
  assert.deepEqual(bbox(m.pos), [20, 20, 20]);
});

test('STEP: bozuk, boş veya STEP olmayan dosya anlaşılır hata verir', async () => {
  await assert.rejects(parseStep(Buffer.from('solid kup\nendsolid')), /STEP değil/);
  await assert.rejects(parseStep(Buffer.alloc(5)), /STEP değil veya boş/);
  const empty = Buffer.from("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION((''),'2;1');\nFILE_NAME('','',(''),(''),'','','');\nFILE_SCHEMA(('AUTOMOTIVE_DESIGN'));\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n");
  await assert.rejects(parseStep(empty), /katı model bulunamadı|okunamadı/);
  assert.equal(safeName('dirsek', '.step'), 'dirsek.step');
  assert.equal(safeName('dirsek.stp', '.stp'), 'dirsek.stp');
});
