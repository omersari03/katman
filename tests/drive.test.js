'use strict';
// Sürüm 0.27.0 — ürün dosyalarının Drive klasörüne kategori / ürün adıyla yedeklenmesi.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createMirror, planOf, cleanName, findDrive, inDrive } = require('../src/main/drive');

function setup(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-drive-'));
  const dirs = Object.fromEntries(['drive', 'modeller', 'arsiv', 'gorseller'].map((n) => { const d = path.join(base, n); fs.mkdirSync(d); return [n, d]; }));
  const list = []; const o = { dir: dirs.drive };
  const model = (text, ext = '.stl', where = 'modeller') => { const f = crypto.createHash('sha256').update(text).digest('hex') + ext; fs.writeFileSync(path.join(dirs[where], f), text); return f; };
  const make = (more = {}) => createMirror({ ...more, dir: () => o.dir, stateFile: () => path.join(base, 'drive.json'), products: () => list, models: () => [dirs.modeller, dirs.arsiv], images: () => dirs.gorseller, delay: 5 });
  const m = make();
  t.after(async () => { await m.stop(); fs.rmSync(base, { recursive: true, force: true }); });
  const tree = () => { const out = []; const w = (d, b = '') => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? w(path.join(d, e.name), b + e.name + '/') : out.push(b + e.name))); w(dirs.drive); return out.sort(); };
  const text = (p) => fs.readFileSync(path.join(dirs.drive, p), 'utf8');
  const add = (id, name, category, files = [], more = {}) => { const p = { id, code: 'U' + id, name, category, stl_parts: JSON.stringify(files), ...more }; list.push(p); return p; };
  return { ...dirs, base, list, o, model, m, make, tree, text, add };
}

test('Aksesuar kategorisindeki Araba ürününün dosyaları Aksesuar/Araba klasörüne kendi adlarıyla gider', async (t) => {
  const s = setup(t);
  fs.writeFileSync(path.join(s.gorseller, 'g1.png'), 'resim');
  s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('govde'), name: 'gövde.stl' }, { file: s.model('proje', '.3mf'), name: 'araba.3mf' }], { image: 'g1.png', sliced: JSON.stringify({ files: [{ file: s.model('dilim', '.3mf'), name: 'araba.gcode.3mf' }, { file: s.model('g', '.gcode'), name: 'tabla.gcode' }] }) });
  s.add(2, 'Boş ürün', 'Aksesuar');
  await s.m.now();
  assert.deepEqual(s.tree(), ['Aksesuar/Araba/araba.3mf', 'Aksesuar/Araba/araba.gcode.3mf', 'Aksesuar/Araba/gövde.stl', 'Aksesuar/Araba/tabla.gcode', 'Aksesuar/Araba/Ürün görseli.png'].sort());
  assert.equal(s.text('Aksesuar/Araba/gövde.stl'), 'govde');
  const st = s.m.status();
  assert.equal(st.state, 'tamam'); assert.equal(st.total, 5); assert.equal(st.done, 5); assert.deepEqual(st.errors, []);
});

test('ad veya kategori değişince klasör taşınır, kullanıcının oraya koyduğu dosya da gelir; kopya çoğalmaz', async (t) => {
  const s = setup(t);
  const p = s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('a'), name: 'a.stl' }]);
  await s.m.now();
  fs.writeFileSync(path.join(s.drive, 'Aksesuar/Araba/notum.txt'), 'benim');
  p.name = 'Kamyon'; p.category = 'Oyuncak';
  await s.m.now();
  assert.deepEqual(s.tree(), ['Oyuncak/Kamyon/a.stl', 'Oyuncak/Kamyon/notum.txt']);
  assert.equal(fs.existsSync(path.join(s.drive, 'Aksesuar')), false, 'boş kalan kategori klasörü kalkar');
  p.name = 'KAMYON';
  await s.m.now(); await s.m.now();
  assert.deepEqual(s.tree(), ['Oyuncak/KAMYON/a.stl', 'Oyuncak/KAMYON/notum.txt']);
});

test('iki ürün adlarını değiş tokuş edince dosyalar karışmaz', async (t) => {
  const s = setup(t);
  const a = s.add(1, 'Bir', 'K', [{ file: s.model('a'), name: 'a.stl' }]); const b = s.add(2, 'İki', 'K', [{ file: s.model('b'), name: 'b.stl' }]);
  await s.m.now();
  a.name = 'İki'; b.name = 'Bir';
  await s.m.now();
  assert.deepEqual(s.tree(), ['K/Bir/b.stl', 'K/İki/a.stl'].sort());
});

test('hiçbir şey silinmez: değişen dosyanın eskisi saklanır, silinen ürünün klasörü kalır', async (t) => {
  const s = setup(t);
  const p = s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('v1'), name: 'araba.stl' }]);
  s.add(2, 'Vazo', 'Ev', [{ file: s.model('vazo'), name: 'vazo.stl' }]);
  await s.m.now();
  p.stl_parts = JSON.stringify([{ file: s.model('v2'), name: 'araba.stl' }]);
  s.list.pop();
  await s.m.now();
  const tree = s.tree();
  assert.equal(s.text('Aksesuar/Araba/araba.stl'), 'v2');
  const old = tree.find((x) => x.startsWith('Aksesuar/Araba/Eski sürümler/araba ('));
  assert.ok(old, tree.join()); assert.equal(s.text(old), 'v1');
  assert.ok(tree.includes('Ev/Vazo/vazo.stl'));
});

test('kullanıcının Drive\'daki aynı adlı dosyası ezilmez; üründen gelen dosya elle değiştirildiyse üstüne yazılmaz', async (t) => {
  const s = setup(t);
  fs.mkdirSync(path.join(s.drive, 'Aksesuar/Araba'), { recursive: true });
  fs.writeFileSync(path.join(s.drive, 'Aksesuar/Araba/araba.stl'), 'kullanıcının dosyası');
  s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('bizim'), name: 'araba.stl' }]);
  await s.m.now();
  assert.equal(s.text('Aksesuar/Araba/araba.stl'), 'kullanıcının dosyası');
  assert.equal(s.text('Aksesuar/Araba/araba (2).stl'), 'bizim');
  fs.writeFileSync(path.join(s.drive, 'Aksesuar/Araba/araba (2).stl'), 'Bambu Studio\'da düzenlendi');
  await s.m.now();
  assert.equal(s.text('Aksesuar/Araba/araba (2).stl'), 'Bambu Studio\'da düzenlendi');
  assert.equal(s.tree().length, 2);
});

test('elle silinen dosya yerine konur; takip dosyası kaybolursa dosyalar ikinci kez kopyalanmaz', async (t) => {
  const s = setup(t);
  s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('a'), name: 'a.stl' }, { file: s.model('b'), name: 'b.stl' }]);
  await s.m.now();
  fs.rmSync(path.join(s.drive, 'Aksesuar/Araba/a.stl'));
  await s.m.now();
  assert.deepEqual(s.tree(), ['Aksesuar/Araba/a.stl', 'Aksesuar/Araba/b.stl']);
  fs.rmSync(path.join(s.base, 'drive.json'));
  const m2 = s.make();
  await m2.now(); await m2.stop();
  assert.deepEqual(s.tree(), ['Aksesuar/Araba/a.stl', 'Aksesuar/Araba/b.stl']);
});

test('aynı adlı ürünler ve dosyalar ayrılır; kategorisiz ürün ve geçersiz karakterler sorun çıkarmaz', async (t) => {
  const s = setup(t);
  s.add(1, 'Araba', 'Aksesuar', [{ file: s.model('a'), name: 'x.stl' }, { file: s.model('b'), name: 'x.stl' }]);
  s.add(2, 'araba', 'Aksesuar', [{ file: s.model('c'), name: 'x.stl' }]);
  s.add(3, 'Kutu 10/20: "özel"', null, [{ file: s.model('d'), name: '..\\..\\kaçak.stl' }]);
  await s.m.now();
  assert.deepEqual(s.tree(), ['Aksesuar/Araba/x (2).stl', 'Aksesuar/Araba/x.stl', 'Aksesuar/araba (U2)/x.stl', 'Kategorisiz/Kutu 10-20- -özel-/..-..-kaçak.stl'].sort());
  assert.equal(cleanName('CON'), '_CON'); assert.equal(cleanName('..'), 'Adsız'); assert.equal(cleanName('ad. '), 'ad');
  assert.ok(cleanName('u'.repeat(300), '.stl').length <= 84);
});

test('bozuk veya eksik dosya bildirilir, diğerleri yine kopyalanır; arşivdeki sağlam kopya kullanılır', async (t) => {
  const s = setup(t);
  const bad = s.model('sağlam'); fs.writeFileSync(path.join(s.modeller, bad), 'bozuk');
  const saved = s.model('arşivde'); fs.writeFileSync(path.join(s.modeller, saved), 'bozuk'); s.model('arşivde', '.stl', 'arsiv');
  s.add(1, 'A', 'K', [{ file: bad, name: 'bozuk.stl' }, { file: 'f'.repeat(64) + '.stl', name: 'yok.stl' }, { file: saved, name: 'arşiv.stl' }, { file: s.model('iyi'), name: 'iyi.stl' }]);
  await s.m.now();
  assert.deepEqual(s.tree(), ['K/A/arşiv.stl', 'K/A/iyi.stl']);
  assert.equal(s.text('K/A/arşiv.stl'), 'arşivde');
  const st = s.m.status();
  assert.equal(st.state, 'hata'); assert.equal(st.errors.length, 2);
  assert.match(st.errors[0].error, /bozulmuş/); assert.match(st.errors[1].error, /bulunamadı/);
});

test('Drive klasörüne ulaşılamıyorsa söylenir, klasör uydurulmaz; seçilmediyse hiçbir şey yapılmaz', async (t) => {
  const s = setup(t);
  s.add(1, 'A', 'K', [{ file: s.model('a'), name: 'a.stl' }]);
  s.o.dir = path.join(s.base, 'yok');
  await s.m.now();
  assert.equal(s.m.status().state, 'yok'); assert.equal(fs.existsSync(s.o.dir), false);
  s.o.dir = null;
  await s.m.now();
  assert.equal(s.m.status().state, 'kapali'); assert.deepEqual(s.tree(), []);
  s.o.dir = s.drive;
  s.m.changed();
  for (let i = 0; i < 250 && !s.tree().includes('K/A/a.stl'); i++) await new Promise((r) => { setTimeout(r, 20); }); // süre bilgisayarın yüküne bağlı; önce geçici adla yazılır
  assert.deepEqual(s.tree(), ['K/A/a.stl'], 'kayıt değişince kendiliğinden kopyalanır');
});

test('Google Drive klasörü Türkçe ve İngilizce adıyla bulunur', () => {
  assert.equal(findDrive('C:\\Users\\x', (p) => p === "G:\\Drive'ım"), "G:\\Drive'ım");
  assert.equal(findDrive('C:\\Users\\x', (p) => p === 'H:\\My Drive'), 'H:\\My Drive');
  assert.equal(findDrive('C:\\Users\\x', () => false), null);
  assert.deepEqual(planOf([{ id: 1, name: 'x', stl_parts: 'bozuk json' }]), []);
});

// Google Drive'ın sanal diski (G:\) yazmaya kapalıdır; yalnız içindeki "Drive'ım" klasörü dosya alır (0.27.1)
test('Drive diskinin kendisi seçilirse içindeki Drive\'ım klasörü kullanılır; başka seçimlere dokunulmaz', () => {
  const at = (dir, ...there) => inDrive(dir, (p) => there.includes(p));
  assert.equal(at('G:\\', "G:\\Drive'ım"), "G:\\Drive'ım");
  assert.equal(at('G:\\', 'G:\\My Drive'), 'G:\\My Drive');
  assert.equal(at("G:\\Drive'ım\\Ürünler", "G:\\Drive'ım"), "G:\\Drive'ım\\Ürünler");
  assert.equal(at('E:\\'), 'E:\\'); // harici disk
  assert.equal(at('G:\\'), 'G:\\'); // Drive programı henüz açılmadı: sonraki denemede yeniden bakılır
  assert.equal(at(null), null);
});

test('yazılamayan klasör anlaşılır anlatılır ve kayıt dosyasını doldurmaz', async (t) => {
  const s = setup(t); const lines = [];
  for (let i = 1; i <= 5; i++) s.add(i, 'Ürün ' + i, 'Aksesuar', [{ file: s.model('m' + i), name: 'm.stl' }]);
  const real = fs.promises.mkdir;
  t.after(() => { fs.promises.mkdir = real; });
  fs.promises.mkdir = async () => { throw Object.assign(new Error("EINVAL: invalid argument, mkdir 'G:'"), { code: 'EINVAL' }); };
  const m = s.make({ log: (...a) => lines.push(a) });
  await m.now(); await m.now();
  const st = m.status();
  assert.equal(st.state, 'hata'); assert.equal(st.errors.length, 5);
  assert.match(st.errors[0].error, /klasöre dosya yazılamıyor.*Klasörü değiştir/i);
  assert.equal(lines.length, 1, 'aynı neden bir kez yazılır');
  fs.promises.mkdir = real;
  await m.now();
  assert.equal(m.status().state, 'tamam'); assert.equal(s.tree().length, 5);
  await m.stop();
});
