'use strict';
// Ürün barkodu (0.31.0): biçim, benzersizlik, sabitlik, eski kayıtlara verme, etiket
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Database } = require('../src/main/db');
const { migrations } = require('../src/main/schema');
const { createServices, today } = require('../src/main/services');
const b = require('../src/main/barcode');

const FORM = /^[A-Z0-9]{2,6}-[A-Z0-9]+-[A-Z0-9]+-V\d{2,}-[A-Z0-9]{3}-\d{6}-[A-Z0-9]{3}$/;
const DAY = today().replace(/^\d\d(\d\d)-(\d\d)-(\d\d)$/, '$3$2$1');
const part = (code) => { const [firm, name, sku, variant, color, date] = code.split('-'); return { firm, name, sku, variant, color, date }; };

async function shop(name = 'Lumé Studio') {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ business_name: name });
  const fil = (color, extra = {}) => api['filaments.save']({ name: `PLA ${color}`, material: 'PLA', color, price_kg_kurus: 50000, initial_g: 1000, min_g: 0, ...extra });
  return { db, api, fil };
}

test('firma, renk ve ürün kodları: Türkçe ve işaretli harfler karşılığına döner', () => {
  assert.equal(b.ascii('Lumé Şişe & Çığ İÖÜ ı'), 'LUMESISECIGIOUI');
  assert.equal(b.firmCode('Lumé Studio'), 'LUME');
  assert.equal(b.firmCode('3D Atölye'), '3DATOL');
  assert.equal(b.firmCode('Karadenizli Baskı'), 'KARADE');
  assert.equal(b.firmCode('★'), 'FIRMA');
  assert.deepEqual(['Siyah', 'Açık Mavi', 'Koyu Yeşil', 'Turuncu', 'Turkuaz', ''].map(b.colorCode), ['SIY', 'AMA', 'KYE', 'TUR', 'TRK', 'STD']);
  assert.equal(b.colorIn('KIRMIZI / büyük boy'), 'kırmızı');
  assert.equal(b.colorIn('Mavili set'), null);
});

test('bilinen renklerin kodları birbirinden farklıdır', () => {
  const names = ['siyah', 'beyaz', 'gri', 'gümüş', 'altın', 'bronz', 'bakır', 'kırmızı', 'bordo', 'pembe', 'fuşya', 'mor', 'lila', 'lacivert', 'mavi', 'turkuaz', 'yeşil', 'haki', 'sarı', 'turuncu', 'krem', 'bej', 'kahverengi', 'şeffaf', 'ahşap'];
  assert.equal(new Set(names.map(b.colorCode)).size, names.length);
});

test('uzun ad, uzun stok kodu ve yüzüncü varyasyonda da 40 karakteri aşmaz', () => {
  for (const name of ['Vazo', 'Çok Uzun Adlı Dekoratif Dalgalı Salon Vazosu', '★★']) for (const sku of ['1', '00007', 'ANA-0007', 'COK-UZUN-STOK-KODU-2026']) for (const no of [0, 1, 99, 100, 1234]) {
    const c = b.compose({ firm: b.firmCode('Karadenizli'), name, sku, no, color: 'SIY', date: '2026-12-27 10:00:00' });
    assert.ok(c.length <= 40, c); assert.match(c, FORM);
  }
});

test('yeni ürün: firma, ürün, stok kodu, varyant, renk ve tarih barkodda; her varyasyonun barkodu ayrı', async () => {
  const { api, fil } = await shop();
  const black = fil('Siyah'); const white = fil('Beyaz');
  const p = api['products.save']({ name: 'Dalgalı Vazo', price_kurus: 1000, sku: '00007', filament_id: black.id, weight_g: 10, variants: [{ name: 'Beyaz', filament_id: white.id }, { name: 'Kırmızı' }, { name: 'Büyük boy' }] });
  assert.match(p.barcode, FORM); assert.ok(p.barcode.length <= 40);
  assert.deepEqual(part(p.barcode), { firm: 'LUME', name: 'DALGALIVAZ', sku: '00007', variant: 'V00', color: 'SIY', date: DAY });
  // Kendi filamenti → onun rengi; filamentsiz ama adı renk → adı; ikisi de yoksa ürünün rengi
  assert.deepEqual(p.variants.map((v) => part(v.barcode)).map((x) => [x.variant, x.color]), [['V01', 'BEY'], ['V02', 'KIR'], ['V03', 'SIY']]);
  assert.equal(new Set([p.barcode, ...p.variants.map((v) => v.barcode)]).size, 4);
});

test('çok renkli ürün CRK, renksiz ürün STD; destek malzemesi renk sayılmaz', async () => {
  const { api, fil } = await shop();
  const black = fil('Siyah'); const white = fil('Beyaz');
  const save = (more) => part(api['products.save']({ name: 'Kedi', price_kurus: 1, weight_g: 20, ...more }).barcode).color;
  assert.equal(save({ filament_id: black.id, materials: [{ filament_id: white.id, grams: 5, role: 'renk' }] }), 'CRK');
  assert.equal(save({ filament_id: black.id, support_g: 5, materials: [{ filament_id: white.id, grams: 5, role: 'destek' }] }), 'SIY');
  assert.equal(save({}), 'STD');
});

test('tek dosyadan ayrı satılan ürünler: barkodda satırın kendi adı ve tablasının rengi yazar', async () => {
  const { api, fil } = await shop();
  const green = fil('Yeşil'); const white = fil('Beyaz');
  const use = (index, grams) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false });
  const plate = (index, name, filaments) => ({ index, name, minutes: 60, minutes0: 60, total_g: filaments.reduce((a, f) => a + f.grams, 0), filaments, settings: {} });
  const p = api['products.save']({ name: 'Hayvan seti', price_kurus: 1, sku: '00009', filament_id: green.id, weight_g: 100, print_minutes: 180, materials: [{ filament_id: white.id, grams: 40, role: 'renk' }],
    sliced: { mode: 'ayri', file: 'set.3mf', picked: [1, 2, 3], qty: 1, map: [{ index: 1, filament_id: green.id, role: 'ana' }, { index: 2, filament_id: white.id, role: 'renk' }],
      plates: [plate(1, 'Kedi', [use(1, 50)]), plate(2, 'Köpek', [use(1, 10), use(2, 10)]), plate(3, 'Kuş', [use(2, 30)])] },
    variants: [{ name: 'Kedi', plate: 1 }, { name: 'Köpek', plate: 2 }, { name: 'Kuş', plate: 3 }] });
  assert.deepEqual(p.variants.map((v) => part(v.barcode)).map((x) => [x.name, x.variant, x.color]), [['KEDI', 'V01', 'YES'], ['KOPEK', 'V02', 'CRK'], ['KUS', 'V03', 'BEY']]);
  assert.equal(part(p.barcode).name, 'HAYVANSETI');
});

test('barkod bir kez verilir: ad, renk, stok kodu, firma değişse de aynı kalır; boş kaydedilince yenilenir', async () => {
  const { db, api, fil } = await shop();
  const black = fil('Siyah'); const white = fil('Beyaz');
  const p = api['products.save']({ name: 'Vazo', price_kurus: 1, filament_id: black.id, weight_g: 1, variants: [{ name: 'Mavi' }] });
  api['settings.set']({ business_name: 'Başka Ad' });
  const q = api['products.save']({ ...p, name: 'Saksı', sku: 'YENI-1', filament_id: white.id });
  assert.equal(q.barcode, p.barcode); assert.equal(q.variants[0].barcode, p.variants[0].barcode);
  // Barkod alanını hiç göndermeyen eski arayüz barkodu silmez
  const { barcode: _a, ...old } = q; old.variants = q.variants.map(({ barcode: _b, ...v }) => v);
  const r = api['products.save'](old);
  assert.equal(r.barcode, p.barcode); assert.equal(r.variants[0].barcode, p.variants[0].barcode);
  const n = api['products.save']({ ...r, barcode: '' });
  assert.deepEqual([part(n.barcode).firm, part(n.barcode).name, part(n.barcode).sku, part(n.barcode).color], ['BASKA', 'SAKSI', 'YENI1', 'BEY']);
  assert.equal(n.variants[0].barcode, p.variants[0].barcode);
  // Eski barkod kayıtlarda bulunabilir
  assert.match(db.value("SELECT detail FROM audit_logs WHERE action='barkod_degistir'"), new RegExp(p.barcode));
});

test('elle yazılan barkod: kurala uymayan ve kullanılan reddedilir, hata olursa hiçbir şey değişmez', async () => {
  const { api } = await shop();
  const p = api['products.save']({ name: 'A', price_kurus: 1, barcode: ' 8690000 000012 ', variants: [{ name: 'Kırmızı', barcode: 'abc_1.x-Ş' }] });
  assert.equal(p.barcode, '8690000000012'); assert.equal(p.variants[0].barcode, 'abc_1.x-Ş');
  for (const bad of ['a/b', 'x'.repeat(41), 'a+b', '<b>']) assert.throws(() => api['products.save']({ name: 'B', price_kurus: 1, barcode: bad }), /barkod olamaz/);
  assert.throws(() => api['products.save']({ name: 'B', price_kurus: 1, barcode: '8690000000012' }), /"A" kaydında kullanılıyor/);
  assert.throws(() => api['products.save']({ name: 'B', price_kurus: 1, variants: [{ name: 'V', barcode: 'ABC_1.x-Ş' }] }), /"A – Kırmızı" kaydında/); // büyük/küçük harf farkı ayrı barkod sayılmaz
  assert.throws(() => api['products.save']({ name: 'B', price_kurus: 1, barcode: 'AYNI', variants: [{ name: 'V', barcode: 'AYNI' }] }), /kullanılıyor/);
  assert.equal(api['products.list']().length, 1);
});

test('iki varyasyonun barkodu yer değiştirebilir; kaldırılan varyasyonun barkodu yeniden kullanılabilir', async () => {
  const { api } = await shop();
  let p = api['products.save']({ name: 'A', price_kurus: 1, variants: [{ name: 'Bir', barcode: 'K1' }, { name: 'İki', barcode: 'K2' }] });
  const [x, y] = p.variants;
  p = api['products.save']({ ...p, variants: [{ ...x, barcode: 'K2' }, { ...y, barcode: 'K1' }] });
  assert.deepEqual(p.variants.map((v) => v.barcode), ['K2', 'K1']);
  p = api['products.save']({ ...p, variants: [p.variants[0]] });
  p = api['products.save']({ ...p, variants: [...p.variants, { name: 'İki yeniden', barcode: 'K1' }] });
  assert.deepEqual(p.variants.map((v) => v.barcode), ['K2', 'K1']);
  // Varyasyon numarası kaldırılanları da sayar: aynı numara ikinci kez verilmez
  p = api['products.save']({ ...p, variants: [...p.variants, { name: 'Dört' }] });
  assert.equal(part(p.variants[2].barcode).variant, 'V04');
});

test('kopyalanan ürün ve varyasyonları yeni barkod alır', async () => {
  const { api } = await shop();
  const p = api['products.save']({ name: 'A', price_kurus: 1, variants: [{ name: 'Bir' }] });
  const c = api['products.duplicate'](p.id);
  assert.match(c.barcode, FORM); assert.match(c.variants[0].barcode, FORM);
  assert.equal(new Set([p.barcode, p.variants[0].barcode, c.barcode, c.variants[0].barcode]).size, 4);
});

test('barkodla arama: ürün ve satıştaki varyasyon bulunur', async () => {
  const { api } = await shop();
  const p = api['products.save']({ name: 'Aranan', price_kurus: 1, barcode: 'URUN-1', variants: [{ name: 'Bir', barcode: 'VAR-1' }] });
  api['products.save']({ name: 'Diğer', price_kurus: 1 });
  const find = (search) => api['products.list']({ search }).map((x) => x.name);
  assert.deepEqual(find('urun-1'), ['Aranan']); assert.deepEqual(find('VAR-1'), ['Aranan']);
  assert.equal(api['products.list']({ search: 'VAR-1' })[0].variants[0].barcode, 'VAR-1');
  api['products.save']({ ...p, variants: [] });
  assert.deepEqual(find('VAR-1'), []);
  // Barkodların hepsi firma adıyla başlar; firma adından bir parça bütün ürünleri getirmez
  const other = api['products.list']({ search: 'Diğer' })[0].barcode;
  assert.deepEqual(find('lume'), []); assert.deepEqual(find('me'), []);
  assert.deepEqual(find(other), ['Diğer']); assert.deepEqual(find(other.slice(0, -4)), ['Diğer']);
});

test('sürüm yükseltme: eski ürünler barkod alır, rafa giriş tarihi kullanılır, ikinci çalıştırma bir şey değiştirmez', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'barkod-'));
  const file = path.join(dir, 'lume.db');
  const all = migrations.slice();
  try {
    migrations.length = 20; // 0.30.0'ın şeması
    const old = await Database.open(file);
    old.tx(() => {
      old.run("UPDATE settings SET value='Lumé Studio' WHERE key='business_name'");
      for (const [id, name] of [[1, 'Kutu'], [2, 'Vazo']]) old.run("INSERT INTO products(id, code, sku, name, created_at, updated_at) VALUES (?,?,?,?,'2026-11-03 09:00:00','2026-11-03 09:00:00')", [id, `URN-${id}`, `0000${id}`, name]);
      old.run("INSERT INTO product_variants(id, product_id, name, active, created_at) VALUES (1,2,'Mavi',1,'2026-11-04 09:00:00'), (2,2,'Eski',0,'2026-11-04 09:00:00')");
      for (const [qty, day] of [[-1, '2026-11-10'], [3, '2026-11-20'], [2, '2026-11-25']]) old.run("INSERT INTO product_stock_moves(product_id, kind, qty, created_at) VALUES (1,'duzeltme',?,?)", [qty, `${day} 10:00:00`]);
    });
    old.close();
    migrations.push(...all.slice(20));
    let backup = null;
    const db = await Database.open(file, { beforeMigrate: (from) => { backup = from; } });
    assert.equal(backup, 20); // şema değişmeden önce yedek alınır
    const api = createServices(db);
    assert.equal(api['products.barcodeFill'](), 2);
    const read = () => [...db.all('SELECT barcode, updated_at FROM products ORDER BY id'), ...db.all('SELECT barcode FROM product_variants ORDER BY id')];
    const first = read();
    assert.deepEqual(first.slice(0, 2).map((r) => part(r.barcode).date), ['201126', '031126']);
    assert.deepEqual([part(first[2].barcode).variant, part(first[2].barcode).color, part(first[2].barcode).date], ['V01', 'MAV', '041126']);
    assert.equal(first[3].barcode, null); // kaldırılmış varyasyona verilmez
    assert.equal(first[0].updated_at, '2026-11-03 09:00:00');
    assert.equal(api['products.barcodeFill'](), 0);
    assert.deepEqual(read(), first);
    db.close();
  } finally {
    migrations.length = 0; migrations.push(...all);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Bağımsız okuyucu: çizgi genişliklerinden metne geri döner
function readBars(svg) {
  const width = Number(/viewBox="0 0 (\d+) 1"/.exec(svg)[1]);
  const edges = [...svg.matchAll(/M(\d+) 0h(\d+)v/g)].map((m) => [Number(m[1]), Number(m[2])]);
  const runs = [];
  edges.forEach(([x, w], i) => { runs.push(w); if (edges[i + 1]) runs.push(edges[i + 1][0] - x - w); });
  assert.equal(edges[0][0], 10); // iki yanda 10 birim boşluk
  const end = edges[edges.length - 1]; assert.equal(width - end[0] - end[1], 10);
  const text = runs.join('');
  assert.equal(text.slice(-7), '2331112');
  const vals = text.slice(0, -7).match(/.{6}/g).map((x) => b.WIDTHS.indexOf(x));
  const check = vals.pop();
  assert.equal(vals[0], 104);
  assert.equal(vals.slice(1).reduce((a, v, i) => a + v * (i + 1), 104) % 103, check);
  return vals.slice(1).map((v) => String.fromCharCode(v + 32)).join('');
}

test('çizgi barkod: tablo tutarlı, çizgilerden aynı kod okunur; Türkçe harfli barkod yalnız karekodla basılır', () => {
  assert.equal(b.WIDTHS.length, 107); assert.equal(new Set(b.WIDTHS).size, 107);
  for (const w of b.WIDTHS.slice(0, 106)) assert.equal([...w].reduce((a, x) => a + Number(x), 0), 11, w);
  for (const code of ['LUME-DALGALIVAZ-00007-V01-SIY-271226-K7Q', '8690000000012', 'abc_1.X']) assert.equal(readBars(b.bars(code)), code);
  assert.equal(b.bars('ŞİŞE-1'), null);
  assert.match(b.qr('ŞİŞE-1'), /^<svg/);
});

test('etiket: ürün ve satıştaki varyasyonları', async () => {
  const { api } = await shop();
  const p = api['products.save']({ name: 'A', price_kurus: 1, variants: [{ name: 'Bir' }, { name: 'İki' }] });
  const rows = api['products.labels']({ id: p.id });
  assert.deepEqual(rows.map((r) => [r.id, r.variant_name, r.barcode]), [[0, null, p.barcode], ...p.variants.map((v) => [v.id, v.name, v.barcode])]);
  for (const r of rows) { assert.equal(readBars(r.bars), r.barcode); assert.match(r.qr, /^<svg/); }
  assert.throws(() => api['products.labels']({ id: 999 }), /bulunamadı/);
});

test('ürün listesi raporunda stok kodu ve barkodlar yazar', async () => {
  const { api } = await shop();
  const p = api['products.save']({ name: 'A', price_kurus: 1, variants: [{ name: 'Bir' }] });
  const t = api['reports.table']({ type: 'urun-listesi', from: today(), to: today() });
  const at = (c) => t.rows[0][t.columns.indexOf(c)];
  assert.equal(at('Barkod'), p.barcode); assert.equal(at('Stok Kodu'), p.sku);
  assert.equal(at('Varyasyonlar'), `Bir: ${p.variants[0].barcode}`);
});

function screen() {
  const vm = require('node:vm');
  const ctx = vm.createContext({ L: { esc: (s) => String(s), icon: () => '', state: { settings: { business_name: 'A & B' } } } });
  for (const f of ['barcode.js', 'print.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../src/renderer/js', f), 'utf8'), ctx, { filename: f });
  return ctx.L;
}

test('formdaki açıklama programın ürettiği her barkodu tanır; elle yazılan için açıklama uydurmaz', async () => {
  const L = screen();
  const { api, fil } = await shop();
  const p = api['products.save']({ name: 'Dalgalı Vazo', price_kurus: 1, filament_id: fil('Siyah').id, weight_g: 1, variants: [{ name: 'Mavi' }] });
  const plain = (x) => JSON.parse(JSON.stringify(x));
  assert.deepEqual(plain(L.barcode.parts(p.barcode)).map((x) => x[1]), ['firma', 'ürün', 'stok kodu', 'ürünün kendisi', 'renk', `giriş: ${today().split('-').reverse().join('.')}`, 'size özel ek']);
  assert.equal(plain(L.barcode.parts(p.variants[0].barcode))[3][1], 'varyasyon');
  for (const x of ['8690000000012', '', null, 'LUME-VAZO']) assert.equal(L.barcode.parts(x), null);
});

test('okuyucu: varyasyonun barkodu varyasyonu, ürününki ürünü bulur; klavye düzeni tireyi bozsa da bulunur', () => {
  const { find } = screen().barcode;
  const list = [{ id: 1, barcode: 'LUME-VAZO-1-V00-SIY-271226-AAA', variants: [{ id: 5, barcode: 'LUME-VAZO-1-V01-MAV-271226-BBB' }] }, { id: 2, barcode: null, variants: [] }];
  assert.equal(find(list, 'LUME-VAZO-1-V01-MAV-271226-BBB').v.id, 5);
  assert.equal(find(list, 'LUME*VAZO*1*V00*SIY*271226*AAA').v, null);
  assert.equal(find(list, 'lume-vazo-1-v00-siy-271226-aaa').p.id, 1);
  for (const x of ['vazo', '', 'LUME-VAZO-1-V01', '---']) assert.equal(find(list, x), null);
  const { has } = screen().barcode;
  // Türkçe küçük harfte I → ı olur; barkod yine bulunur. Firma adı tek başına eşleşmez
  assert.deepEqual(['LUME-VAZO-1-V00-SIY', 'lume-vazo-1-v01', 'LUME-VAZO-1-V01-MAV-271226-BBB', 'lume', 'me', '', '-'].map((q) => has(list[0], q)), [true, true, true, false, false, false, false]);
});
