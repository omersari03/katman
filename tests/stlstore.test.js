'use strict';
// STL indirme: dosya bulma sırası (modeller → yedek arşivi), içerik kontrolü, kaynak dosyanın korunması.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { safeName, locateStl, exportStl } = require('../src/main/stlstore');

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-stl-'));
  const dirs = { modelsDir: path.join(root, 'modeller'), archiveDirs: [path.join(root, 'yedekler', 'modeller-arsivi')] };
  fs.mkdirSync(dirs.modelsDir, { recursive: true });
  fs.mkdirSync(dirs.archiveDirs[0], { recursive: true });
  const content = Buffer.concat([Buffer.alloc(80, 1), Buffer.from([0, 0, 0, 0])]); // geçerli boş ikili STL başlığı
  const file = crypto.createHash('sha256').update(content).digest('hex') + '.stl';
  const out = path.join(root, 'indirilenler');
  fs.mkdirSync(out);
  return { root, dirs, content, file, out };
}

test('STL indir: modeller klasöründeki dosya orijinal adla kopyalanır, programdaki dosya kalır', () => {
  const { dirs, content, file, out } = setup();
  const src = path.join(dirs.modelsDir, file);
  fs.writeFileSync(src, content);
  const dest = path.join(out, safeName('mantar-lamba.stl'));
  const r = exportStl(file, dest, dirs);
  assert.equal(r.source, 'modeller');
  assert.deepEqual(fs.readFileSync(dest), content);
  assert.equal(path.basename(dest), 'mantar-lamba.stl');
  assert.ok(fs.existsSync(src), 'programdaki kopya silinmemeli');
  assert.deepEqual(fs.readFileSync(src), content);
});

test('STL indir: modeller klasöründe yoksa yedek arşivinden alınır', () => {
  const { dirs, content, file, out } = setup();
  const arch = path.join(dirs.archiveDirs[0], file);
  fs.writeFileSync(arch, content);
  const r = exportStl(file, path.join(out, 'a.stl'), dirs);
  assert.equal(r.source, 'arsiv');
  assert.deepEqual(fs.readFileSync(path.join(out, 'a.stl')), content);
  assert.ok(fs.existsSync(arch), 'arşivdeki kopya silinmemeli');
  assert.equal(fs.existsSync(path.join(dirs.modelsDir, file)), false); // istenmeyen geri yükleme yapılmaz
});

test('STL indir: hiçbir yerde yoksa açıkça söylenir, dosya oluşturulmaz', () => {
  const { dirs, file, out } = setup();
  const dest = path.join(out, 'yok.stl');
  assert.throws(() => exportStl(file, dest, dirs), /ne program klasöründe .* ne de yedek arşivinde/);
  assert.equal(fs.existsSync(dest), false);
});

test('STL indir: içeriği bozulmuş kopya verilmez; sağlam arşiv kopyası varsa o kullanılır', () => {
  const { dirs, content, file, out } = setup();
  fs.writeFileSync(path.join(dirs.modelsDir, file), Buffer.from('bozuk'));
  const dest = path.join(out, 'b.stl');
  assert.throws(() => exportStl(file, dest, dirs), /bozulmuş veya değiştirilmiş/);
  assert.equal(fs.existsSync(dest), false);
  fs.writeFileSync(path.join(dirs.archiveDirs[0], file), content);
  assert.equal(exportStl(file, dest, dirs).source, 'arsiv');
  assert.deepEqual(fs.readFileSync(dest), content);
});

test('STL indir: dosya kaydı dışarıdan yol içeremez; ad güvenli hale getirilir; kaynağın üzerine yazılmaz', () => {
  const { dirs, content, file } = setup();
  assert.throws(() => locateStl('../../lume.db', dirs), /Geçersiz dosya/);
  assert.throws(() => locateStl('a'.repeat(64) + '.exe', dirs), /Geçersiz dosya/);
  assert.equal(safeName('..\\..\\kasa:dosya?.stl'), 'kasa-dosya-.stl');
  assert.equal(safeName('vazo'), 'vazo.stl');
  assert.equal(safeName(''), 'model.stl');
  const src = path.join(dirs.modelsDir, file);
  fs.writeFileSync(src, content);
  assert.throws(() => exportStl(file, src, dirs), /aynı adla kaydedilemez/);
  assert.deepEqual(fs.readFileSync(src), content);
});
