'use strict';
// Bambu Studio'da açma ve orada kaydedilen projeyi ürüne alma (0.30.0).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const zlib = require('zlib');
const crypto = require('crypto');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { createSlicerView, samePlates } = require('../src/main/slicerview');
const { locateStl } = require('../src/main/stlstore');
const { clean } = require('../src/main/sliced');

const JS = path.join(__dirname, '../src/renderer/js');
const FILE = (c, ext = '3mf') => `${c.repeat(64)}.${ext}`;
const plain = (x) => JSON.parse(JSON.stringify(x));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function zip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content, 'utf8'); const data = zlib.deflateRawSync(raw); const nb = Buffer.from(name, 'utf8');
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nb.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, nb, data); centrals.push(ch, nb); off += 30 + nb.length + data.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(centrals.length / 2, 8); end.writeUInt16LE(centrals.length / 2, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
// plates: tabla adları; boş ad = nesnenin adı da yok
const project = (plates, note = '') => zip({
  'Metadata/model_settings.config': `<config>${plates.map((n, i) => `<plate><metadata key="plater_id" value="${i + 1}"/><metadata key="plater_name" value="${n || ''}"/><model_instance><metadata key="object_id" value="${i + 1}"/><metadata key="instance_id" value="0"/></model_instance></plate>`).join('')}</config>`,
  'Metadata/not.txt': note,
});

// Gerçek dosya düzeni, sahte Bambu Studio: çalıştırılan komut kaydedilir, pencere açılmaz
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-bambu-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const modelsDir = path.join(root, 'modeller'); fs.mkdirSync(modelsDir);
  const put = (buf, ext) => { const f = `${sha(buf)}.${ext}`; fs.writeFileSync(path.join(modelsDir, f), buf); return f; };
  const runs = []; const clock = { t: Date.now() };
  const make = (more = {}) => createSlicerView({ dir: path.join(root, 'bambu'), locate: (f) => locateStl(f, { modelsDir }), exe: () => 'C:/Bambu/bambu-studio.exe', run: async (exe, files) => { runs.push({ exe, files }); }, now: () => clock.t, wait: 5, ...more });
  return { root, modelsDir, put, runs, clock, make };
}
const save = (p, buf) => { fs.writeFileSync(p, buf); const s = fs.statSync(p); fs.utimesSync(p, s.atime, new Date(s.mtimeMs + 2000)); }; // saat aynı kalmasın

test('açma: programdaki dosya değil, kendi adıyla bir kopyası açılır; birden çok model tek pencereye gider', async (t) => {
  const { put, runs, make, modelsDir } = setup(t);
  const a = put(Buffer.from('küp'), 'stl'); const b = put(Buffer.from('kapak'), 'stl');
  assert.deepEqual(await make().open({ files: [{ file: a, name: 'Küp: Kırmızı.stl' }, { file: b, name: 'Kapak.STL' }], product_id: 3 }), { count: 2, heavy_mb: null });
  assert.equal(runs.length, 1);
  assert.deepEqual(runs[0].files.map((f) => path.basename(f)), ['Küp- Kırmızı.stl', 'Kapak.STL']);
  assert.ok(runs[0].files.every((f) => !f.startsWith(modelsDir)));
  assert.equal(fs.readFileSync(runs[0].files[0], 'utf8'), 'küp');
  save(runs[0].files[0], 'bozuldu');
  assert.equal(fs.readFileSync(path.join(modelsDir, a), 'utf8'), 'küp', 'saklanan dosya değişmez');
});

test('açma: Bambu Studio yoksa, dosya bozuksa veya istek geçersizse nedeni söylenir ve hiçbir şey açılmaz', async (t) => {
  const { put, runs, make, modelsDir } = setup(t);
  const a = put(Buffer.from('küp'), 'stl');
  await assert.rejects(make({ exe: () => null }).open({ files: [{ file: a, name: 'a.stl' }] }), /Bambu Studio bulunamadı/);
  await assert.rejects(make().open({ files: [] }), /arasında dosya/);
  await assert.rejects(make().open({ files: [{ file: '../../gizli.stl', name: 'a.stl' }] }), /Geçersiz dosya/);
  await assert.rejects(make({ run: async () => { throw new Error('EACCES'); } }).open({ files: [{ file: a, name: 'a.stl' }] }), /açılamadı: EACCES/);
  fs.writeFileSync(path.join(modelsDir, a), 'bozuk');
  await assert.rejects(make().open({ files: [{ file: a, name: 'b.stl' }], product_id: 9 }), /içeriği bozulmuş/);
  assert.equal(runs.length, 0);
});

test('kaydedilen proje fark edilir, bir kez sorulur; sonraki kaydetme yeniden sorulur; program kapanıp açılsa da unutulmaz', async (t) => {
  const { put, runs, make } = setup(t);
  const v1 = project(['Gövde', 'Kapak']); const file = put(v1, '3mf');
  const view = make();
  await view.open({ files: [{ file, name: 'Araba.3mf' }], product_id: 5 });
  const copy = runs[0].files[0];
  assert.deepEqual(await view.changes(), [], 'değişmeyen dosya sorulmaz');
  save(copy, v1);
  assert.deepEqual(await view.changes(), [], 'değişiklik yapmadan kaydetmek sorulmaz');

  const v2 = project(['Gövde', 'Kapak'], 'dolgu 40'); save(copy, v2);
  const [c] = await make().changes(); // program yeniden açılmış
  assert.deepEqual({ ...c, id: 0 }, { id: 0, name: 'Araba.3mf', hash: sha(v2), path: copy, product_id: 5, files: [file], own: true, plates: [{ index: 1, was: 'Gövde', name: 'Gövde' }, { index: 2, was: 'Kapak', name: 'Kapak' }] });

  const [d] = await view.changes();
  assert.equal(view.settle({ ...d, accept: false }), true);
  assert.deepEqual(await view.changes(), []);
  assert.deepEqual(await make().changes(), [], 'Hayır yanıtı da saklanır');

  const v3 = project(['Gövde', 'Kapak'], 'dolgu 60'); save(copy, v3);
  const [e] = await view.changes();
  assert.equal(e.hash, sha(v3));
  view.settle({ ...e, accept: true });
  assert.deepEqual(await view.changes(), []);
  const v4 = project(['Gövde'], 'kapak silindi'); save(copy, v4);
  const [f] = await view.changes();
  assert.deepEqual([f.files, f.plates], [[file, `${sha(v3)}.3mf`], null], 'ürünün bütün sürümleri bilinir; silinen tabla kendiliğinden eşlenmez');
});

test('soru sorulurken yeniden kaydedilirse eski yanıt yeni kaydı kapatmaz', async (t) => {
  const { put, runs, make } = setup(t);
  const file = put(project(['A']), '3mf'); const view = make();
  await view.open({ files: [{ file, name: 'a.3mf' }], product_id: 1 });
  save(runs[0].files[0], project(['A'], 'bir'));
  const [c] = await view.changes();
  save(runs[0].files[0], project(['A'], 'iki, daha uzun'));
  const [d] = await view.changes();
  view.settle({ ...c, accept: true });
  assert.deepEqual((await view.changes()).map((x) => x.hash), [d.hash]);
});

test('STL açılıp yanına proje kaydedilirse yeni proje olarak gelir; dilimlenmiş .gcode.3mf sorulmaz', async (t) => {
  const { put, runs, make } = setup(t);
  const view = make();
  await view.open({ files: [{ file: put(Buffer.from('küp'), 'stl'), name: 'Küp.stl' }], product_id: 2 });
  const dir = path.dirname(runs[0].files[0]);
  save(path.join(dir, 'Küp.gcode.3mf'), 'dilim');
  assert.deepEqual(await view.changes(), []);
  save(path.join(dir, 'Küp.3mf'), project(['Küp']));
  const [c] = await view.changes();
  assert.deepEqual([c.name, c.own, c.plates, c.product_id], ['Küp.3mf', false, null, 2]);
  view.settle({ ...c, accept: true });
  assert.deepEqual(await view.changes(), []);
});

test('kopyalar: değişmemiş kopya yeniden kullanılır, değişmişin üstüne yazılmaz; bir ay sonra yalnız programın koyduğu dosya silinir', async (t) => {
  const { put, runs, clock, make } = setup(t);
  const file = put(project(['A']), '3mf'); const stl = put(Buffer.from('küp'), 'stl');
  const view = make(); const open = (f, name) => view.open({ files: [{ file: f, name }], product_id: 1 });
  await open(file, 'a.3mf'); await open(file, 'a.3mf');
  assert.equal(runs[0].files[0], runs[1].files[0]);
  save(runs[0].files[0], project(['A'], 'emek'));
  await open(file, 'a.3mf');
  assert.notEqual(runs[2].files[0], runs[0].files[0]);
  assert.deepEqual([sha(fs.readFileSync(runs[0].files[0])), sha(fs.readFileSync(runs[2].files[0]))], [sha(project(['A'], 'emek')), file.slice(0, 64)]);
  await open(stl, 'k.stl');
  const mine = path.join(path.dirname(runs[3].files[0]), 'k.3mf'); save(mine, project(['K']));
  clock.t += 31 * 24 * 3600 * 1000;
  await view.open({ files: [{ file: put(Buffer.from('yeni'), 'stl'), name: 'y.stl' }], product_id: 1 });
  assert.deepEqual(runs.slice(0, 5).map((r) => fs.existsSync(r.files[0])), [true, true, false, false, true], 'değişmiş kopya ve yeni açılan kalır');
  assert.ok(fs.existsSync(mine), 'kullanıcının kaydettiği proje silinmez');
});

test('tabla karşılaştırması: ad değişikliği aynı tabladır; eklenen, silinen veya yeri değişen tabla kullanıcıya bırakılır', () => {
  const p = (...names) => names.map((name, i) => ({ index: i + 1, name }));
  assert.deepEqual(samePlates(p('A', 'B'), p('A', 'C')), [{ index: 1, was: 'A', name: 'A' }, { index: 2, was: 'B', name: 'C' }]);
  assert.ok(samePlates(p(null, null), p(null, null)));
  assert.ok(samePlates(p('Vazo', 'Vazo'), p('Vazo', 'Vazo')));
  assert.equal(samePlates(p('A', 'B'), p('B', 'A')), null);
  assert.equal(samePlates(p('A', 'B', 'C'), p('A', 'C', 'D')), null, 'ortadaki silinip sona yeni tabla eklenmiş');
  assert.equal(samePlates(p('A'), p('A', 'B')), null);
  assert.equal(samePlates([], []), null);
});

// ------------------------------------------------------------------ ekran kodu
function load({ sys = async () => ({ ok: true, data: null }), api = async () => ({ ok: true, data: null }) } = {}) {
  const el = () => ({ textContent: '', innerHTML: '', classList: { toggle() {}, add() {}, remove() {} }, parentNode: null, appendChild(x) { x.parentNode = this; }, remove() { this.parentNode = null; }, querySelector: () => el(), querySelectorAll: () => [], addEventListener() {} });
  const document = { ...el(), body: el(), addEventListener() {}, createElement: el, getElementById: el, activeElement: null };
  const win = { addEventListener() {}, lume: { sys, api } };
  const ctx = vm.createContext({ window: win, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Intl, Date, document, location: { hash: '' }, crypto: { randomUUID: () => String(Math.random()) }, localStorage: { getItem: () => null, setItem() {} }, HTMLImageElement: class {}, matchMedia: () => ({ matches: false, addEventListener() {} }) });
  ctx.L = win.L;
  for (const f of ['core.js', 'calc.js', 'bambu.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  win.L.toast = () => {};
  return win.L;
}
const an = (g, minutes, more = {}) => ({ part_g: g, support_g: 0, print_minutes: minutes, width_mm: 50, depth_mm: 40, height_mm: 30, volume_cm3: 5, params: { rotate: 'none', layer_mm: 0.2, material: 'PLA' }, warnings: [], ...more });
const part = (file, more = {}) => ({ file, name: `${file[0]}.3mf`, qty: 1, no_support: false, color: null, analysis: an(10, 20), ...more });
const fil = (index, grams, color, name = 'PLA Basic') => ({ index, grams, grams0: grams, type: 'PLA', name, vendor: null, color, support: false });
const plate = (index, name, filaments, minutes, more = {}) => ({ index, name, minutes, minutes0: minutes, total_g: filaments.reduce((a, f) => a + f.grams, 0), total0: filaments.reduce((a, f) => a + f.grams, 0), qty: 1, settings: {}, source: 'program', image: `t${index}.png`, filaments, ...more });
const stock = [{ id: 1, name: 'Siyah', material: 'PLA', color: 'Siyah', color_hex: '#111111', stock_g: 500, active: 1 }, { id: 2, name: 'Kırmızı', material: 'PLA', color: 'Kırmızı', color_hex: '#ff0000', stock_g: 500, active: 1 }, { id: 3, name: 'Gri', material: 'PLA', color: 'Gri', color_hex: '#888888', stock_g: 500, active: 1 }];
const read = (file, plates, more = {}) => ({ name: 'yeni.3mf', sliced: null, model: { file, project: true, analysis: an(99, 99), plate_list: plates.map((name, i) => ({ index: i + 1, name, objects: 2, copies: 2, thumbnail: 'data:image/png;base64,AA', analysis: an(7, 8) })) }, ...more });
const asIs = (...names) => names.map((n, i) => ({ index: i + 1, was: n, name: n }));
const done = (file, plates) => ({ file, project: true, result: { ok: true, plates } });

test('dosya değişimi: fiyat, adet, ad ve filament seçimi korunur; gram ve süre yeni dosyadan gelir, aynı renk seçilmiş filamentte kalır', () => {
  const L = load();
  // Kullanıcı siyahı stoktaki Gri'ye eşlemiş, ikinci tablanın adını değiştirmiş
  const sliced = { mode: 'ayri', file: 'a.3mf', files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1, 2], qty: 1, img: 1, map: [{ index: 1, filament_id: 3, role: 'ana' }, { index: 2, filament_id: 2, role: 'renk' }],
    plates: [plate(1, 'Kedi', [fil(1, 10, '#101010'), fil(2, 2, '#fe0000')], 60, { qty: 4 }), plate(2, 'Benim köpeğim', [fil(1, 5, '#101010')], 30)] };
  const p = { id: 1, name: 'Set', filament_id: 3, weight_g: 17, support_g: 0, waste_g: 0, print_minutes: 90, stl_parts: [part(FILE('a'))], sliced, materials: [{ filament_id: 2, grams: 2, role: 'renk' }] };
  const before = JSON.stringify(p);
  const n = L.fileSwap(p, { files: [FILE('a')], plates: asIs('Kedi', 'Köpek') }, read(FILE('b'), ['Kedi', 'Köpek']), stock);
  assert.equal(JSON.stringify(p), before, 'verilen ürün değişmez');
  assert.deepEqual(plain(n.sliced.plates.map((x) => [x.index, x.name, x.qty, x.source, x.total_g, x.minutes, x.calc, x.image, !!x.thumbnail])),
    [[1, 'Kedi', 4, 'tahmin', 12, 60, { file: FILE('b'), plate: 1, n: 1 }, null, true], [2, 'Benim köpeğim', 1, 'tahmin', 5, 30, { file: FILE('b'), plate: 2, n: 1 }, null, true]]);
  assert.deepEqual(plain([n.sliced.files, n.stl_parts.map((x) => [x.file, x.name, x.analysis.part_g]), n.sliced.map, n.sliced.mode]), [[{ name: 'a.3mf', file: FILE('b') }], [[FILE('b'), 'a.3mf', 99]], sliced.map, 'ayri']);
  assert.deepEqual(plain(n.job), { file: FILE('b'), name: 'a.3mf', project: true, plates: [1, 2], size: 90, filament_id: 3 });

  const q = { ...p, ...n.fields, sliced: clean(plain(n.sliced)), stl_parts: n.stl_parts };
  const r = L.productCalc(q, done(FILE('b'), [{ index: 1, minutes: 90, filaments: [fil(1, 14, '#101010'), fil(2, 3, '#fe0000')] }, { index: 2, minutes: 45, filaments: [fil(1, 8, '#101010')] }]), stock);
  assert.deepEqual(plain(r.sliced.map), sliced.map, 'filament seçimleri ve rolleri aynı');
  assert.deepEqual(plain(r.fields), { weight_g: 25, support_g: 0, waste_g: 0, print_minutes: 135, materials: [{ filament_id: 2, grams: 3, role: 'renk' }], filament_id: 3 });
});

test('dosya değişimi: yeni renk stoktan eşlenir; elle yazılmış gram ve süreye dokunulmaz, ölçü yenilenir', () => {
  const L = load();
  const sliced = { mode: null, files: [], picked: [1], qty: 1, map: [{ index: 1, filament_id: 3, role: 'ana' }], plates: [plate(1, null, [fil(1, 10, '#101010')], 60)] };
  const p = { id: 1, filament_id: 3, weight_g: 25, support_g: 0, waste_g: 0, print_minutes: 60, width_mm: 50, depth_mm: 40, height_mm: 31, stl_parts: [part(FILE('a'))], sliced };
  const r = read(FILE('b'), [null]); r.model.analysis = an(20, 30, { width_mm: 100, depth_mm: 80, height_mm: 60 });
  const n = L.fileSwap(p, { files: [FILE('a')], plates: asIs(null) }, r, stock);
  assert.deepEqual(plain(n.fields), { width_mm: 100, depth_mm: 80 }, 'elle yazılan gram ve yükseklik kalır');
  assert.deepEqual(plain(n.sliced.files), [{ name: 'a.3mf', file: FILE('b') }]);
  const c = L.productCalc({ ...p, sliced: n.sliced, stl_parts: n.stl_parts }, done(FILE('b'), [{ index: 1, minutes: 10, filaments: [fil(1, 4, '#fd0101')] }]), stock);
  assert.deepEqual(plain([c.fields, c.sliced.map.map((m) => [m.filament_id, m.role])]), [{}, [[2, 'ana']]]);
});

test('dosya değişimi: Bambu Studio\'da dilimlenip kaydedildiyse sonuç dosyadan alınır, yalnız kalan tabla hesaplanır', () => {
  const L = load();
  const sliced = { mode: 'parca', files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }], plates: [plate(1, 'A', [fil(1, 10, '#101010')], 60), plate(2, 'B', [fil(1, 10, '#101010')], 60)] };
  const p = { id: 1, filament_id: 1, weight_g: 20, support_g: 0, waste_g: 0, print_minutes: 120, stl_parts: [], sliced };
  const swap = (plates) => L.fileSwap(p, { files: [FILE('a')], plates: asIs('A', 'B') }, read(FILE('b'), ['A', 'B'], { sliced: { plates } }), stock);
  const one = { index: 1, minutes: 50, filaments: [fil(1, 8, '#101010')] };
  const n = swap([one]);
  assert.deepEqual(plain([n.sliced.plates.map((x) => [x.total_g, x.minutes, x.source]), n.fields.weight_g, n.fields.print_minutes, n.job.plates]), [[[8, 50, 'program'], [10, 60, 'tahmin']], 18, 110, [2]]);
  assert.equal(swap([one, { ...one, index: 2 }]).job, null);
});

test('dosya değişimi: tabla kaydı olmayan ürün, dosya yeniden eklenmiş gibi tablalarıyla gelir; öbür modeller kalır', () => {
  const L = load();
  const stl = part(FILE('c', 'stl'), { name: 'halka.stl', qty: 2 });
  const p = { id: 1, filament_id: 1, weight_g: 30, support_g: 0, waste_g: 0, print_minutes: 60, sliced: null, materials: [], stl_parts: [part(FILE('a')), stl] };
  const n = L.fileSwap(p, { files: [FILE('a')], plates: asIs(null) }, read(FILE('b'), ['Gövde']), stock);
  assert.deepEqual(plain(n.sliced.plates.map((x) => [x.index, x.name, x.model || null, x.total_g, x.minutes, x.calc.plate])), [[1, 'Gövde', null, 7, 8, 1], [2, 'halka', FILE('c', 'stl'), 20, 40, null]]);
  assert.deepEqual(plain([n.sliced.mode, n.fields.weight_g, n.fields.print_minutes, n.stl_parts.map((x) => x.file), n.job.plates]), ['parca', 27, 48, [FILE('b'), FILE('c', 'stl')], [1]]);
  assert.ok(clean(plain(n.sliced)));
});

test('dosya değişimi: sonradan eklenen dosyanın kaymış tablaları doğru eşlenir', () => {
  const L = load();
  const sliced = { mode: 'parca', files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1, 2, 3], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }],
    plates: [plate(1, 'halka', [fil(1, 5, '#111111')], 10, { model: FILE('c', 'stl') }), plate(2, 'A', [fil(1, 10, '#101010')], 60), plate(3, 'B', [fil(1, 10, '#101010')], 60)] };
  const p = { id: 1, filament_id: 1, weight_g: 25, support_g: 0, waste_g: 0, print_minutes: 130, stl_parts: [part(FILE('c', 'stl')), part(FILE('a'))], sliced };
  const n = L.fileSwap(p, { files: [FILE('a')], plates: asIs('A', 'B') }, read(FILE('b'), ['A', 'B']), stock);
  assert.deepEqual(plain(n.sliced.plates.map((x) => [x.index, x.source, x.calc ? x.calc.plate : null])), [[1, 'program', null], [2, 'tahmin', 1], [3, 'tahmin', 2]]);
});

test('dosya değişimi: silinen tablanın yerine geçmiş kopya, dosyanın o tablasıyla eşlenmez', () => {
  const L = load();
  const go = (second, names = ['Kedi', 'Köpek']) => L.fileSwap({ id: 1, filament_id: 1, weight_g: 20, support_g: 0, waste_g: 0, print_minutes: 120, stl_parts: [part(FILE('a'))],
    sliced: { mode: 'parca', files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }], plates: [plate(1, names[0], [fil(1, 10, '#101010')], 60), plate(2, second.name, [fil(1, 10, '#101010')], 60, second)] } },
  { files: [FILE('a')], plates: asIs(...names) }, read(FILE('b'), names), stock);
  assert.equal(go({ name: 'Kedi' }), null, 'adı dosyanın başka tablasının adı');
  assert.equal(go({ name: 'Yeni ad', image: 't1.png' }), null, 'resmi başka tablanın resmi');
  assert.ok(go({ name: 'Köpek' }));
  assert.ok(go({ name: 'Benim adım' }), 'yalnız adı değişen tabla');
  assert.ok(go({ name: 'Vazo' }, ['Vazo', 'Vazo']), 'dosyada aynı adlı iki tabla');
});

test('dosya değişimi: ürünün öbür saklanan dosyası listeden düşmez', () => {
  const L = load();
  // Düz 3MF model olarak eklenmiş, yanında ayrıca dilimlenmiş dosya var
  const sliced = { mode: 'parca', files: [{ name: 'x.gcode', file: FILE('e', 'gcode') }], picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }], plates: [plate(1, 'A', [fil(1, 10, '#101010')], 60, { model: FILE('a') }), plate(2, 'x', [fil(1, 4, '#101010')], 20)] };
  const p = { id: 1, filament_id: 1, weight_g: 14, support_g: 0, waste_g: 0, print_minutes: 80, stl_parts: [part(FILE('a'))], sliced };
  const n = L.fileSwap(p, { files: [FILE('a')], plates: asIs('A') }, read(FILE('b'), ['A']), stock);
  assert.deepEqual(plain(n.sliced.files.map((f) => f.file)), [FILE('e', 'gcode'), FILE('b')]);
  assert.deepEqual(plain(n.sliced.plates.map((x) => [x.source, x.calc && x.calc.plate])), [['tahmin', 1], ['program', null]]);
});

test('dosya değişimi: belirsiz durumda ürüne kendiliğinden yazılmaz', () => {
  const L = load();
  const sliced = (more) => ({ mode: 'parca', files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1], qty: 1, map: [], plates: [plate(1, 'A', [fil(1, 10, '#101010')], 60)], ...more });
  const base = { id: 1, filament_id: 1, weight_g: 10, support_g: 0, waste_g: 0, print_minutes: 60, stl_parts: [part(FILE('a'))], sliced: sliced(), materials: [] };
  const go = (p, c = {}, r = read(FILE('b'), ['A'])) => L.fileSwap({ ...base, ...p }, { files: [FILE('a')], plates: asIs('A'), ...c }, r, stock);
  assert.ok(go({}));
  assert.equal(go({}, { plates: null }), null, 'tablalar değişmiş');
  assert.equal(go({}, { files: [FILE('d')] }), null, 'üründe artık başka dosya var');
  assert.equal(go({ stl_parts: [part(FILE('a'), { color: { slots: [] } })] }), null, 'model boyanmış');
  assert.equal(go({ stl_parts: [part(FILE('a'), { qty: 3 })], sliced: null }), null, 'parçadan üç adet var');
  assert.equal(go({ sliced: sliced({ files: [{ name: 'a.3mf', file: FILE('a') }, { name: 'x.gcode', file: FILE('e', 'gcode') }] }) }), null, 'tablaların hangi dosyadan geldiği belirsiz');
  assert.equal(go({ sliced: null, materials: [{ filament_id: 2, grams: 1, role: 'renk' }] }), null, 'renkler elle girilmiş');
  assert.equal(go({}, {}, { name: 'a.3mf', sliced: null, model: null }), null);
});

test('ürünün dosyaları: tekrar yok; ayrı satılan tablada yalnız o tablanın dosyası', () => {
  const L = load();
  const p = { stl_parts: [part(FILE('a')), part(FILE('c', 'stl'))], sliced: { files: [{ name: 'a.3mf', file: FILE('a') }, { name: 'g.gcode', file: FILE('e', 'gcode') }], plates: [plate(1, 'A', [], 1, { model: FILE('c', 'stl') }), plate(2, 'B', [], 1)] } };
  const of = (pl) => plain(L.productFiles(p, pl).map((f) => f.file[0]));
  assert.deepEqual([of(null), of(1), of(2), of(9)], [['a', 'c', 'e'], ['c'], ['a', 'e'], ['a', 'c', 'e']]);
  assert.deepEqual(plain(L.productFiles({ stl_parts: [], sliced: null })), []);
});

// ------------------------------------------------------------------ sorma akışı
async function flow({ answer, product, change = {}, form = null, stale = 0 }) {
  const log = []; let left = stale;
  const c = { id: 'k1', name: 'a.3mf', hash: 'b'.repeat(64), path: 'C:/x/a.3mf', product_id: 7, files: [FILE('a')], own: true, plates: asIs('A'), ...change };
  const sys = async (ch, o) => { if (ch === 'sys.bambuSettle') log.push(`karar ${o.accept}`); return { ok: true, data: ch === 'sys.bambuChanges' ? [c] : ch === 'sys.fileImport' ? read(FILE('b'), ['A']) : ch === 'sys.saveImageData' ? 'yeni.png' : ch === 'sys.slice' ? { ok: false, reason: 'dosya bozuk' } : null }; };
  const api = async (m, a) => {
    if (m === 'products.calc') { log.push(`yaz ${a.stamp} ${a.sliced.files[0].file[0]} ${a.sliced.plates[0].image}`); return { ok: true, data: { stale: left-- > 0 } }; }
    return { ok: true, data: m === 'products.get' ? product : m === 'products.byFile' ? (log.push(`ara ${a.files}`), [{ id: 7 }]) : m === 'filaments.list' ? stock : null };
  };
  const L = load({ sys, api });
  L.state.info = { bambu: true };
  L.refresh = () => {};
  L.toast = (x) => log.push(`bildirim ${x}`);
  L.confirm = async (q) => { log.push(`sor ${q}`); return answer; };
  L.editProduct = async (id) => { log.push(`form ${id}`); L.state.productForm = form; };
  await L.bambu.check();
  for (let i = 0; i < 20; i++) await new Promise((r) => { setImmediate(r); });
  return { L, log };
}
const kept = () => ({ id: 7, name: 'Araba', updated_at: 's1', filament_id: 1, weight_g: 10, support_g: 0, waste_g: 0, print_minutes: 60, stl_parts: [part(FILE('a'))], sliced: { mode: null, files: [{ name: 'a.3mf', file: FILE('a') }], picked: [1], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }], plates: [plate(1, 'A', [fil(1, 10, '#101010')], 60)] } });

test('sorma: Evet ürünü yeniler ve hesabı başlatır; hesaplanamazsa söylenir. Hayır ürüne dokunmaz', async () => {
  const yes = await flow({ answer: true, product: kept(), stale: 1 });
  assert.deepEqual(yes.log, ['sor "a.3mf" Bambu Studio\'da değişti. Üründeki dosya güncellensin mi?', 'yaz s1 b yeni.png', 'yaz s1 b yeni.png', 'bildirim Araba: dosya güncellendi. Gram ve süre arka planda hesaplanıyor.', 'karar true',
    'bildirim Araba: gram ve süre hesaplanamadı (dosya bozuk). Eski değerler tahmin olarak duruyor.']);
  const no = await flow({ answer: false, product: kept() });
  assert.deepEqual(no.log.slice(1), ['karar false']);
  const closed = await flow({ answer: null, product: kept() });
  await closed.L.bambu.check();
  assert.equal(closed.log.length, 1, 'yanıtlanmadan kapatılan soru "Hayır" sayılmaz, aynı oturumda da tekrarlanmaz');
});

test('sorma: tablalar değiştiyse ürün formu açılır; kayıt yalnız ürün kaydedilince kesinleşir, vazgeçilirse yeniden sorulur', async () => {
  let end; const form = { id: 7, root: null, has: () => true, take: async (c, fn) => { end = fn; } };
  const { L, log } = await flow({ answer: true, product: kept(), change: { plates: null }, form });
  assert.deepEqual(log.slice(1), ['form 7']);
  form.root = undefined; // sahte sayfada açık pencere yok
  await L.bambu.check();
  assert.equal(log.length, 2, 'form açıkken aynı kayıt bir daha sorulmaz');
  end(false);
  assert.equal(log.length, 2);
  await L.bambu.check();
  assert.match(log[2], /^sor /);
  end(true);
  assert.equal(log[log.length - 1], 'karar true');
});

test('sorma: ürünü bilinmeyen kayıt dosyasından bulunur; ürün yoksa sorulmaz; telefonda ve Bambu Studio yokken düğme çıkmaz', async () => {
  const found = await flow({ answer: false, product: kept(), change: { product_id: null } });
  assert.deepEqual([found.log[0], found.log.length], [`ara ${FILE('a')}`, 3]);
  const gone = await flow({ answer: true, product: null });
  assert.deepEqual(gone.log, [`ara ${FILE('a')}`]);
  const { L } = found;
  assert.match(L.bambu.button('data-x="1"', 'a"b.stl'), /data-x="1".*aria-label="a&quot;b\.stl/);
  L.state.info = { bambu: false };
  assert.equal(L.bambu.button(''), '');
  L.state.info = { bambu: true }; L.phone = {};
  assert.deepEqual([L.bambu.button(''), L.bambu.check()], ['', null]);
});

// ------------------------------------------------------------------ kayıtlar
test('veri: dosyası olan iş üretim hattında bilinir, ürün dosyasından bulunur, değişen projenin ölçüsü yazılır', async () => {
  const db = await Database.open(null);
  try {
    const api = createServices(db);
    const base = { cost_mode: 'auto', price_kurus: 10000, weight_g: 10, support_g: 0, waste_g: 0, print_minutes: 60, labor_minutes: 0, extras_kurus: 0, packaging_kurus: 0, active: 1 };
    const { stl_parts: parts, sliced } = kept();
    const a = api['products.save']({ ...base, name: 'Modelli', stl_parts: parts, width_mm: 50 }).id;
    const b = api['products.save']({ ...base, name: 'Dilimli', sliced: { ...sliced, files: [{ name: 'x.gcode.3mf', file: FILE('e') }] } }).id;
    const c = api['products.save']({ ...base, name: 'Dosyasız', sliced: { ...sliced, files: [] } }).id;
    const names = (files) => api['products.byFile']({ files }).map((x) => x.name);
    assert.deepEqual([names([FILE('a')]), names([FILE('d'), FILE('e')]), names([FILE('d')]), names([]), names(['%'])], [['Modelli'], ['Dilimli'], [], [], []]);

    api['orders.create']({ client_ref: 'r1', customer: { first_name: 'Örnek' }, items: [a, b, c].map((id) => ({ product_id: id, qty: 1, unit_price_kurus: 10000 })) });
    const has = (list) => Object.fromEntries(list.map((x) => [x.name || x.title, !!x.has_files]));
    assert.deepEqual(has(api['production.pending']()), { Modelli: true, Dilimli: true, Dosyasız: false });
    const pr = api['printers.save']({ name: 'P1', bed_x_mm: 200, bed_y_mm: 200, bed_z_mm: 200 }).id;
    for (const it of api['production.pending']()) api['jobs.assign']({ item_id: it.item_id, printer_id: pr, qty: 1 });
    assert.deepEqual(has(api['production.board']().printers[0].jobs), { Modelli: true, Dilimli: true, Dosyasız: false });

    const p = api['products.get'](a);
    assert.deepEqual(api['products.calc']({ id: a, stamp: p.updated_at, fields: { width_mm: 100 } }), { stale: false });
    assert.equal(api['products.get'](a).width_mm, 100);
  } finally { db.close(); }
});
