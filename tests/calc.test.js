'use strict';
// Arka plan hesabı (0.25.0): dosya hemen açılır, dilimleyicinin sonucu sonradan tahminin yerine geçer.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { createSlicer } = require('../src/main/slicer');
const { clean } = require('../src/main/sliced');

const JS = path.join(__dirname, '../src/renderer/js');
const FILE = (c, ext = '3mf') => `${c.repeat(64)}.${ext}`;
const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));

// Ekran kodu, küçük bir sahte sayfayla
function load({ sys = async () => ({ ok: true, data: null }), api = async () => ({ ok: true, data: null }) } = {}) {
  const el = () => ({ textContent: '', innerHTML: '', classList: { toggle() {}, add() {}, remove() {} }, parentNode: null, appendChild(x) { x.parentNode = this; }, remove() { this.parentNode = null; }, querySelector: () => el(), querySelectorAll: () => [] });
  const document = { ...el(), body: el(), addEventListener() {}, createElement: el, getElementById: el, activeElement: null };
  const win = { addEventListener() {}, lume: { sys, api } };
  const ctx = vm.createContext({ window: win, console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}, Intl, Date, document, location: { hash: '' }, crypto: { randomUUID: () => String(Math.random()) } });
  for (const f of ['core.js', 'calc.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  return win.L;
}
const model = (file, { g = 10, minutes = 20, rotate = 'none', needs = false, source } = {}) => ({ file, name: 'a.stl', qty: 1, no_support: false, color: null, analysis: { part_g: g, support_g: 0, print_minutes: minutes, needs_support: needs, width_mm: 1, depth_mm: 2, height_mm: 3, volume_cm3: 1, params: { rotate }, ...(source ? { source } : {}) } });
const guess = (index, calc, g = 10, minutes = 20) => ({ index, name: `T${index}`, minutes, minutes0: minutes, total_g: g, total0: g, qty: 1, settings: {}, source: 'tahmin', calc, filaments: [{ index: 1, grams: g, grams0: g, type: 'PLA', color: '#111111', name: null, support: false }] });
const stock = [{ id: 1, name: 'Siyah', material: 'PLA', color_hex: '#111111', stock_g: 500, active: 1 }, { id: 2, name: 'Kırmızı', material: 'PLA', color_hex: '#ff0000', stock_g: 500, active: 1 }];
const mesh = (file, more = {}) => ({ file, rotate: 'none', support: false, result: { ok: true, grams: 14.5, support_g: 1.5, minutes: 33, printer: 'P', filament: 'F' }, ...more });

test('tek modelin sonucu yalnız aynı dosya, yön ve destekteki tahmini tablaya yazılır; elle değiştirilene dokunulmaz', () => {
  const L = load();
  const c = { file: FILE('a'), plate: null, n: 1, rotate: 'none', support: false };
  const s = { plates: [guess(1, c), guess(2, { ...c, n: 3 }), guess(3, { ...c, rotate: 'x90' }), guess(4, { ...c, file: FILE('b') }), guess(5, c)], picked: [1, 2, 3, 4, 5], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }] };
  s.plates[4].filaments[0].grams = 99; // kullanıcı düzeltti
  const n = L.slicedFill(s, mesh(FILE('a')), stock);
  same(n.plates.map((p) => [p.total_g, p.minutes, p.source]), [[14.5, 33, 'program'], [43.5, 99, 'program'], [10, 20, 'tahmin'], [10, 20, 'tahmin'], [10, 20, 'tahmin']]);
  assert.equal(L.slicedEdited(n.plates[0]), false);
  assert.equal(s.plates[0].source, 'tahmin', 'verilen kayıt değişmez');
  assert.equal(L.slicedFill(n, mesh(FILE('a')), stock), null, 'ikinci kez uygulanmaz');
  assert.equal(L.slicedFill(s, mesh(FILE('c')), stock), null);
});

test('projenin sonucu: renkler var olan sütunlara bağlanır, yeni renge stoktan en yakın filament seçilir, tek ana filament kalır', () => {
  const L = load();
  const calc = (plate) => ({ file: FILE('d'), plate, n: 1 });
  const s = { plates: [guess(4, calc(1)), guess(5, calc(2)), guess(6, calc(7))], picked: [4, 5, 6], qty: 1, map: [{ index: 1, filament_id: 1, role: 'ana' }] };
  const f = (index, grams, color) => ({ index, grams, type: 'PLA', color, name: 'Generic PLA', support: false });
  const task = { file: FILE('d'), project: true, result: { ok: true, generator: 'BambuStudio', printer: 'A1', plates: [{ index: 1, minutes: 60, total_g: 12, filaments: [f(1, 10, '#101010'), f(2, 2, '#fe0000')], thumbnail: 'data:image/png;base64,AA' }, { index: 2, minutes: 30, total_g: 5, filaments: [f(2, 5, '#fe0000')] }] } };
  const n = L.slicedFill(s, task, stock);
  same(n.plates.map((p) => [p.index, p.name, p.minutes, p.source, p.filaments.map((x) => [x.index, x.grams])]), [[4, 'T4', 60, 'program', [[2, 10], [3, 2]]], [5, 'T5', 30, 'program', [[3, 5]]], [6, 'T6', 20, 'tahmin', [[1, 10]]]]);
  same(n.map, [{ index: 1, filament_id: 1, role: 'ana' }, { index: 2, filament_id: 1, role: 'renk' }, { index: 3, filament_id: 2, role: 'renk' }]);
  assert.equal(n.plates[0].thumbnail, 'data:image/png;base64,AA');
  // Bütün tahminler kalkınca tahminin sütunu da kalkar, en çok kullanılan ana olur
  const all = L.slicedFill({ ...s, plates: s.plates.slice(0, 2), picked: [4, 5] }, task, stock);
  same(all.map, [{ index: 2, filament_id: 1, role: 'ana' }, { index: 3, filament_id: 2, role: 'renk' }]);
  same(L.slicedTotals(all), { filament_id: 1, weight_g: 17, support_g: 0, materials: [{ filament_id: 2, grams: 7, role: 'renk' }], print_minutes: 90 });
});

test('kayıtlı ürüne arka plan sonucu: gram, süre, maliyet ve geçmiş yenilenir; elle yazılan gram ve arada kaydedilen ürün korunur', async () => {
  const db = await Database.open(null);
  try {
    const api = createServices(db);
    const fid = api['filaments.save']({ name: 'PLA Siyah', material: 'PLA', color: 'Siyah', color_hex: '#111111', price_kg_kurus: 60000, initial_g: 1000 }).id;
    const L = load();
    const c = (ch) => ({ file: FILE(ch), plate: null, n: 1, rotate: 'none', support: false });
    const base = { cost_mode: 'auto', filament_id: fid, price_kurus: 50000, support_g: 0, waste_g: 0, labor_minutes: 0, extras_kurus: 0, packaging_kurus: 0, active: 1 };
    const sep = api['products.save']({ ...base, name: 'Set', weight_g: 20, print_minutes: 40, stl_parts: [model(FILE('a')), model(FILE('b'))],
      sliced: { mode: 'ayri', plates: [guess(1, c('a')), guess(2, c('b'))], picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: fid, role: 'ana' }] }, variants: [{ name: 'A', plate: 1, price_kurus: 20000 }, { name: 'B', plate: 2, price_kurus: 30000 }] });
    const p = api['products.get'](sep.id);
    same(p.sliced.plates[0].calc, { file: FILE('a'), plate: null, n: 1, rotate: 'none', support: false });
    const n = L.productCalc(p, mesh(FILE('a')), api['filaments.list']({}));
    assert.deepEqual(api['products.calc']({ id: p.id, stamp: 'eski', ...n }), { stale: true });
    assert.equal(api['products.get'](p.id).weight_g, 20, 'arada değişen ürüne yazılmaz');
    const hist = p.cost_history.length;
    assert.deepEqual(api['products.calc']({ id: p.id, stamp: p.updated_at, ...JSON.parse(JSON.stringify(n)) }), { stale: false });
    const q = api['products.get'](p.id);
    assert.deepEqual([q.weight_g, q.print_minutes, q.stl_parts[0].analysis.source, q.stl_parts[1].analysis.source], [24.5, 53, 'program', undefined]);
    assert.deepEqual(q.sliced.plates.map((x) => [x.total_g, x.source, !!x.calc]), [[14.5, 'program', false], [10, 'tahmin', true]]);
    assert.deepEqual(api['products.list']({}).find((x) => x.id === p.id).variants.map((v) => v.weight_g), [14.5, 10]);
    assert.ok(q.cost_history.length >= hist);
    assert.equal(q.price_kurus, 50000);

    // Tek modelli ürün: süre elle değiştirilmiş, yalnız gram yenilenir
    const one = api['products.get'](api['products.save']({ ...base, name: 'Tek', weight_g: 10, print_minutes: 45, stl_parts: [model(FILE('a'))] }).id);
    const r = L.productCalc(one, mesh(FILE('a')), []);
    same(r.fields, { weight_g: 13, support_g: 1.5 });
    api['products.calc']({ id: one.id, stamp: one.updated_at, ...r });
    const after = api['products.get'](one.id);
    assert.deepEqual([after.weight_g, after.support_g, after.print_minutes], [13, 1.5, 45]);
    assert.ok(after.unit_cost_kurus > one.unit_cost_kurus);
    assert.equal(L.productCalc(after, mesh(FILE('a')), []), null);
    assert.equal(L.productCalc(one, mesh(FILE('a'), { rotate: 'x90' }), []), null);
  } finally { db.close(); }
});

test('hesap sırası: küçük dosya önce, form açıkken forma, kaydedilince ürüne yazılır; vazgeçilen form sıradakini durdurur', async () => {
  const log = []; const wait = [];
  const product = { id: 7, updated_at: 'x', weight_g: 10, support_g: 0, waste_g: 0, print_minutes: 20, sliced: null, stl_parts: [model(FILE('b'))] };
  const sys = (ch, o) => { if (ch !== 'sys.slice') { log.push(`${ch}`); return Promise.resolve({ ok: true, data: true }); } log.push(`dilimle ${o.name}`); return new Promise((go) => wait.push(() => go({ ok: true, data: { ok: true, grams: 14.5, support_g: 1.5, minutes: 33, printer: 'P', filament: 'F' } }))); };
  const api = async (m, a) => { if (m === 'products.calc') log.push(`yaz ${a.id} ${a.fields.weight_g}`); return { ok: true, data: m === 'products.get' ? product : m === 'filaments.list' ? [] : { stale: false } }; };
  const L = load({ sys, api });
  L.toast = (t) => log.push(`bildirim ${t}`);
  const turn = async () => { wait.shift()(); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  const g = L.calc.group();
  const seen = []; const off = g.listen((t) => { if (t && t.result) seen.push(t.name); });
  g.add([{ file: FILE('b'), name: 'büyük', rotate: 'none', support: false, size: 90 }, { file: FILE('a'), name: 'küçük', rotate: 'none', support: false, size: 5 }]);
  assert.equal(L.calc.busy({ calc: { file: FILE('b'), plate: null } }), true);
  await turn();
  assert.deepEqual([log, seen], [['dilimle küçük', 'dilimle büyük'], ['küçük']]);
  await g.saved({ id: 7, name: 'Set' });
  off(); g.leave();
  await turn();
  assert.deepEqual(log.slice(-2), ['yaz 7 13', 'bildirim Set: gram ve süre kesinleşti.']);
  assert.equal(L.calc.busy({ calc: { file: FILE('b'), plate: null } }), false);
  // Kaydedilmeden kapanan form
  log.length = 0;
  const h = L.calc.group();
  h.add([{ file: FILE('a'), name: 'bir', size: 1 }, { file: FILE('b'), name: 'iki', size: 2 }]);
  h.leave();
  await turn();
  assert.deepEqual(log, ['dilimle bir', 'sys.stlCancel']);
});

test('dilimleyici yoksa sıradakiler denenmez, neden forma bildirilir', async () => {
  let n = 0;
  const L = load({ sys: async () => { n += 1; return { ok: true, data: { ok: false, missing: true, reason: 'Bambu Studio bulunamadı' } }; } });
  const g = L.calc.group(); const states = [];
  g.listen((t) => { if (t && t.result) states.push(t.state); });
  g.add([{ file: FILE('a'), name: 'a' }, { file: FILE('b'), name: 'b' }]);
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual([n, states, g.pending(), g.reason()], [1, ['olmadi', 'olmadi'], false, 'Bambu Studio bulunamadı']);
});

test('dilimleme sonucu saklanır: aynı dosya ve ayar yeniden dilimlenmez, yön, destek veya ayar değişince yeniden hesaplanır', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-onbellek-'));
  try {
    const put = (k, n, v) => { fs.mkdirSync(path.join(root, 'Marka', k), { recursive: true }); fs.writeFileSync(path.join(root, 'Marka', k, `${n}.json`), JSON.stringify({ name: n, ...v })); };
    put('machine', 'Marka X1 0.4 nozzle', { default_print_profile: 'p', default_filament_profile: ['Generic PLA @X1'] });
    put('process', 'p', {}); put('filament', 'Generic PLA @X1', {});
    const kept = new Map(); const keys = []; let works = 0;
    const s = createSlicer({ exe: () => process.execPath, log: () => {}, roots: () => [path.join(root, 'Marka')], work: async () => { works += 1; throw new Error('çalıştı'); }, cache: { get: (k) => { keys.push(k); return kept.get(k) || null; }, set: (k, v) => kept.set(k, v) } });
    const params = { material: 'PLA', layer_mm: 0.2, walls: 2, infill_pct: 15, top_bottom_layers: 4, rotate: 'none' };
    const o = (more = {}, pr = {}) => ({ params: { ...params, ...pr }, printer: { brand: 'Marka', model: 'X1', nozzle_mm: 0.4 }, id: FILE('a'), ...more });
    await assert.rejects(s.mesh(new Float32Array(9), o()), /çalıştı/);
    assert.equal(kept.size, 0, 'başarısız sonuç saklanmaz');
    kept.set(keys[0], { grams: 5 });
    assert.deepEqual([await s.mesh(null, o()), works], [{ grams: 5 }, 1]);
    for (const x of [o({ support: true }), o({}, { rotate: 'x90' }), o({}, { infill_pct: 40 }), o({ id: FILE('b') })]) await assert.rejects(s.mesh(new Float32Array(9), x), /çalıştı/);
    assert.equal(new Set(keys).size, 5);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('dilimleme sonucu diskte kalır: program yeniden açılınca da okunur, bozuk kayıt yok sayılır', async () => {
  const { createModelService } = require('../src/main/modelservice');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-disk-'));
  try {
    const dirs = { modelsDir: () => path.join(root, 'modeller'), thumbsDir: () => path.join(root, 'onizleme'), slicesDir: () => path.join(root, 'dilimleme') };
    fs.mkdirSync(dirs.modelsDir()); fs.writeFileSync(path.join(root, 'modeller', FILE('a')), 'x');
    let n = 0; const log = [];
    const open = () => createModelService({ ...dirs, log: (...a) => log.push(a.join(' ')), slicer: { exe: () => { n += 1; return null; } } });
    await assert.rejects(open().sliceProject(FILE('a'), { name: 'a' }));
    assert.equal(fs.existsSync(dirs.slicesDir()), false, 'başarısız sonuç yazılmaz');
    // Anahtar: dilimleyici bulunamadığında da aynıdır; sonucu elle koyup okunduğunu doğrula
    const key = require('crypto').createHash('sha256').update(JSON.stringify([1, undefined, undefined, 'proje', FILE('a')])).digest('hex');
    fs.mkdirSync(dirs.slicesDir()); fs.writeFileSync(path.join(dirs.slicesDir(), `${key}.json`), JSON.stringify({ plates: [{ index: 1, minutes: 5 }] }));
    assert.deepEqual((await open().sliceProject(FILE('a'), { name: 'a' })).plates, [{ index: 1, minutes: 5 }]);
    fs.writeFileSync(path.join(dirs.slicesDir(), `${key}.json`), '{yarım');
    await assert.rejects(open().sliceProject(FILE('a'), { name: 'a' }));
    assert.ok(n > 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tahmini tablanın hesap tanımı yalnız geçerli dosyayla ve tahmin sürerken saklanır', () => {
  const p = (more) => clean({ plates: [{ ...guess(1, { file: FILE('a'), plate: 3, n: 2, rotate: '../x', support: 1 }), ...more }], picked: [1], qty: 1, map: [] }).plates[0];
  assert.deepEqual(p({}).calc, { file: FILE('a'), plate: 3, n: 2 });
  assert.equal(p({ source: 'program' }).calc, undefined);
  assert.equal(p({ calc: { file: '../../lume.db' } }).calc, undefined);
  assert.equal(p({ calc: { file: FILE('a'), rotate: '../x' } }).calc.rotate, 'none');
});
