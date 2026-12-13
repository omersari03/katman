'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('zlib');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { parse3mf } = require('../src/main/threemf');
const { parseModel, analyze } = require('../src/main/stl');
const { safeName, locateStl } = require('../src/main/stlstore');

// Test için küçük ZIP yazıcı (deflate)
function zip(files) {
  const locals = [], centrals = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const data = zlib.deflateRawSync(raw);
    const nb = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, data); centrals.push(ch, nb);
    off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
// s mm kenarlı küp
const cubeMesh = (s) => {
  const v = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]];
  const t = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return `<mesh><vertices>${v.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('')}</vertices>
    <triangles>${t.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('')}</triangles></mesh>`;
};
const RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>';
const bbox = (pos) => {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
  return mx.map((x, k) => Math.round((x - mn[k]) * 1000) / 1000);
};

test('3MF: tek nesne, yerleşim dönüşümü ve analiz (10 mm küp = 1 cm³)', () => {
  const buf = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
      <resources><object id="1" type="model">${cubeMesh(10)}</object></resources>
      <build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 50 60 0"/></build></model>`,
  });
  const m = parseModel(buf, 'kup.3mf');
  assert.equal(m.triangles, 12);
  assert.deepEqual(bbox(m.pos), [10, 10, 10]);
  assert.equal(m.pos[0], 50); // yerleşim uygulandı
  const a = analyze(m, {});
  assert.ok(Math.abs(a.volume_cm3 - 1) < 0.01, `hacim ${a.volume_cm3}`);
});

test('3MF: Bambu/Orca biçimi — bileşen başka .model dosyasında, ölçek ve iki kopya', () => {
  const buf = zip({
    '_rels/.rels': RELS,
    '3D/3dmodel.model': `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
      <resources><object id="2" p:UUID="x" type="model"><components>
        <component p:path="/3D/Objects/object_1.model" objectid="1" transform="2 0 0 0 2 0 0 0 2 0 0 0"/>
      </components></object></resources>
      <build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 10 10 0" printable="1"/><item objectid="2" transform="1 0 0 0 1 0 0 0 1 100 10 0"/></build></model>`,
    '3D/Objects/object_1.model': `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><object id="1" type="model">${cubeMesh(5)}</object></resources></model>`,
  });
  const m = parse3mf(buf);
  assert.equal(m.triangles, 24); // iki kopya
  const a = analyze(m, {});
  assert.ok(Math.abs(a.volume_cm3 - 2) < 0.01, `hacim ${a.volume_cm3}`); // (5 mm × 2)³ = 1 cm³, iki kopya
});

test('3MF: birim (santimetre) ve build olmayan dosya', () => {
  const buf = zip({ '3D/3dmodel.model': `<model unit="centimeter"><resources><object id="7">${cubeMesh(1)}</object></resources></model>` });
  const m = parse3mf(buf);
  assert.deepEqual(bbox(m.pos), [10, 10, 10]);
});

test('3MF: bozuk veya model içermeyen dosya anlaşılır hata verir', () => {
  assert.throws(() => parse3mf(Buffer.from('bu bir zip degil, sadece yazi')), /3MF değil/);
  assert.throws(() => parse3mf(zip({ 'readme.txt': 'merhaba' })), /3B model bulunamadı/);
  assert.throws(() => parse3mf(zip({ '3D/3dmodel.model': '<model><resources><object id="1"><mesh><vertices/><triangles/></mesh></object></resources><build><item objectid="1"/></build></model>' })), /üçgen bulunamadı/);
  assert.throws(() => parse3mf(zip({ '3D/3dmodel.model': '<model><resources></resources><build><item objectid="9"/></build></model>' })), /nesne bulunamadı/);
});

test('3MF dosyası kendi uzantısıyla saklanır ve indirilebilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-3mf-'));
  const content = zip({ '3D/3dmodel.model': `<model><resources><object id="1">${cubeMesh(3)}</object></resources></model>` });
  const file = crypto.createHash('sha256').update(content).digest('hex') + '.3mf';
  fs.writeFileSync(path.join(dir, file), content);
  assert.equal(locateStl(file, { modelsDir: dir }).source, 'modeller');
  assert.equal(safeName('saksı seti.3mf', '.3mf'), 'saksı seti.3mf');
  assert.equal(safeName('saksı', '.3mf'), 'saksı.3mf');
  assert.equal(safeName('', '.3mf'), 'model.3mf');
  assert.throws(() => locateStl('x'.repeat(64) + '.obj', { modelsDir: dir }), /Geçersiz/);
});

test('Açık kenarlı ve orijinden uzak model: hacim sınır kutusunu aşmaz, kapalı modelde konum sonucu değiştirmez', () => {
  const tri = (...p) => p.flat();
  const cube = (s, d) => {
    const v = [[0, 0, 0], [s, 0, 0], [s, s, 0], [0, s, 0], [0, 0, s], [s, 0, s], [s, s, s], [0, s, s]].map(([x, y, z]) => [x + d, y + d, z + d]);
    const t = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
    return t.map(([a, b, c]) => tri(v[a], v[b], v[c]));
  };
  const near = analyze({ pos: Float32Array.from(cube(10, 0).flat()) }, {});
  const far = analyze({ pos: Float32Array.from(cube(10, 5000).flat()) }, {});
  assert.ok(Math.abs(near.volume_cm3 - 1) < 0.001 && Math.abs(far.volume_cm3 - 1) < 0.01);
  const open = analyze({ pos: Float32Array.from(cube(10, 5000).slice(2).flat()) }, {}); // üst yüz yok
  assert.ok(open.volume_cm3 <= 1.0001, `açık model hacmi ${open.volume_cm3}`);
});

// 0.19.1: ağ bölümü metne çevrilmeden baytlardan okunur; yazım farkları ve sayı biçimleri aynı sonucu vermeli
test('3MF: öznitelik sırası, tırnak, ad alanı, boşluk ve üstel sayılar doğru okunur', () => {
  const num = ['1.5', '-2.25e1', '+3', '0.1', '12345.678901234567', '-.5', '7E-3', '100.000001', '0'];
  const xml = `<?xml version="1.0"?><!-- mesh açıklaması --><m:model unit="millimeter" xmlns:m="x"><m:metadata name="Title">mesh deneme</m:metadata><m:resources>
    <m:object id="1" name="örgü mesh"><m:mesh >
      <m:vertices><m:vertex z='${num[2]}' x = "${num[0]}"
 y="${num[1]}" /><m:vertex x="${num[3]}" y="${num[4]}" z="${num[5]}"></m:vertex><m:vertex extra="9" x="${num[6]}" y="${num[7]}" z="${num[8]}"/></m:vertices>
      <m:triangles><m:triangle pid="1" v3="2" v1="0" v2="1" p1="0"/></m:triangles>
    </m:mesh ></m:object><m:object id="2"><m:mesh/></m:object></m:resources><m:build><m:item objectid="1"/><m:item objectid="2"/></m:build></m:model>`;
  const r = parse3mf(zip({ '3D/3dmodel.model': xml }), { colors: true });
  assert.equal(r.triangles, 1);
  assert.deepEqual([...r.pos], [...Float32Array.from(num.map(Number))]);
  assert.equal(r.colors.bodies[0].name, 'örgü mesh');
  assert.throws(() => parse3mf(zip({ '3D/3dmodel.model': '<model><resources><object id="1"><mesh><vertices>' })), /yarım kalmış/);
});
