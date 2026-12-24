'use strict';
// Yüklenen her şey geri indirilebilir: dilimlenmiş dosya, görsel, yazıcı kataloğu, kayıt listeleri.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { safeName, exportStl, storeSliced, imagePath } = require('../src/main/stlstore');
const { parseCatalogCsv, toCatalogCsv } = require('../src/main/catalog');
const { buildCsv } = require('../src/main/exporter');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'katman-indir-'));

test('dilimlenmiş dosya birebir saklanır, orijinal adıyla iner; aynı dosya bir kez tutulur', async () => {
  const root = tmp(); const modelsDir = path.join(root, 'modeller');
  for (const name of ['çekmece seti.gcode.3mf', 'kutu.gcode']) {
    const src = path.join(root, name);
    const bytes = Buffer.from('PK\x03\x04' + name.repeat(20000));
    fs.writeFileSync(src, bytes);
    const a = await storeSliced(src, modelsDir);
    const b = await storeSliced(src, modelsDir);
    assert.deepEqual(a, b);
    assert.equal(a.name, name);
    fs.rmSync(src); // özgün dosya silinse de indirilebilir
    const dest = path.join(root, 'i-' + safeName(a.name, path.extname(a.file)));
    assert.equal(path.basename(dest), 'i-' + name);
    exportStl(a.file, dest, { modelsDir });
    assert.deepEqual(fs.readFileSync(dest), bytes);
  }
  assert.equal(fs.readdirSync(modelsDir).length, 2); // geçici dosya da kalmaz
  await assert.rejects(storeSliced(path.join(root, 'yok.gcode'), modelsDir), /bulunamadı/);
  fs.writeFileSync(path.join(root, 'a.exe'), 'x');
  await assert.rejects(storeSliced(path.join(root, 'a.exe'), modelsDir), /yalnızca/);
});

test('bozulmuş saklı kopya aynı dosya yeniden yüklenince onarılır', async () => {
  const root = tmp(); const modelsDir = path.join(root, 'modeller'); const src = path.join(root, 'a.gcode');
  fs.writeFileSync(src, 'G1 X1');
  const a = await storeSliced(src, modelsDir);
  fs.writeFileSync(path.join(modelsDir, a.file), 'G1');
  await storeSliced(src, modelsDir);
  assert.equal(fs.readFileSync(path.join(modelsDir, a.file), 'utf8'), 'G1 X1');
});

test('görsel yalnız görseller klasöründen verilir', () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'a-1.png'), 'x');
  assert.equal(imagePath('a-1.png', root), path.join(root, 'a-1.png'));
  assert.throws(() => imagePath('../lume.db', root), /Geçersiz/);
  assert.throws(() => imagePath('b.png', root), /bulunamadı/);
});

test('ürün: dosya bağı kaydedilir, kopyada ve eklenen ikinci dosyada korunur; geçersiz bağ alınmaz', async () => {
  const api = createServices(await Database.open(null));
  const fil = api['filaments.save']({ name: 'PLA', material: 'PLA', color: 'Siyah', price_kg_kurus: 50000 });
  const f = (c, x) => ({ name: `${c}.gcode.${x}`, file: c.repeat(64) + '.' + x });
  const plate = { index: 1, minutes: 10, total_g: 5, filaments: [{ index: 1, grams: 5 }] };
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, console, setTimeout, Intl, Date, document: { addEventListener() {} } });
  for (const n of ['core.js', 'pages/products.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', n), 'utf8'), ctx, { filename: n });
  const both = win.L.slicedAppend({ file: 'a', plates: [plate], files: [f('a', '3mf')] }, { file: 'b', plates: [plate], files: [f('b', '3mf')] });
  const sliced = { ...both, qty: 1, picked: [1, 2], map: [{ index: 1, filament_id: fil.id, role: 'ana' }], files: [...both.files, f('a', '3mf'), { name: 'x', file: '../../lume.db' }, f('c', 'exe')] };
  const p = api['products.save']({ name: 'Kutu', price_kurus: 1000, filament_id: fil.id, weight_g: 5, print_minutes: 10, sliced });
  assert.deepEqual(api['products.get'](p.id).sliced.files, [f('a', '3mf'), f('b', '3mf')]);
});

test('yazıcı kataloğu CSV olarak iner ve aynı bilgilerle geri okunur', () => {
  const row = { brand: 'A;B', model: 'X "1"', bed_x_mm: 256.5, bed_y_mm: 256, bed_z_mm: null, enclosure: 'kapali', max_nozzle_c: 300, max_bed_c: 100, max_chamber_c: null, note: 'iki\nsatır', source_type: null, source_url: null, power_w: 120 };
  const r = parseCatalogCsv(toCatalogCsv([row]));
  assert.deepEqual(r.errors, []);
  const { line: _l, ...got } = r.rows[0];
  assert.deepEqual(got, row);
});

test('ürün ve müşteri listesi: satışı olmayan kayıtlar da iner, anlamsız toplam satırı yazılmaz', async () => {
  const api = createServices(await Database.open(null));
  api['customers.save']({ first_name: 'Deneme', last_name: 'Kişi', phone: '05550000000' });
  api['products.save']({ name: 'Satılmamış', price_kurus: 1000, weight_g: 5, print_minutes: 10 });
  const range = { from: '2026-01-01', to: '2026-01-01' };
  const c = api['reports.table']({ type: 'musteri-listesi', ...range }); const p = api['reports.table']({ type: 'urun-listesi', ...range });
  assert.equal(c.rows.length, 1); assert.equal(p.rows[0][1], 'Satılmamış');
  for (const t of [c, p]) { assert.equal(t.rows[0].length, t.columns.length); assert.ok(!buildCsv(t, { business: 'X', ...range }).includes('TOPLAM')); }
});
