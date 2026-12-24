'use strict';
// Sürüm 0.20.0 — tekrarların sadeleşmesi: sipariş ekranındaki "Üretildi" / "Fire" baskı geçmişine yazılır,
// tarifin sonucu geçmişten gelir, Yönetim paneli / Finans / Raporlar ortak tarih aralığı kullanır, menüde tekrar yok.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const RECIPE = { layer_mm: 0.2, walls: 3, infill_pct: 15, support: 'yok', nozzle_c: 220, bed_c: 60 };
async function fresh() {
  const db = await Database.open(null);
  const api = createServices(db);
  const pr = api['printers.save']({ name: 'Kobra', brand: 'Anycubic', model: 'Kobra S1' });
  const pr2 = api['printers.save']({ name: 'A1', brand: 'Bambu Lab', model: 'A1' });
  const fil = api['filaments.save']({ name: 'PLA+ Siyah', brand: 'Filamix', material: 'PLA+', color: 'Siyah', price_kg_kurus: 50000, initial_g: 5000 });
  const prod = api['products.save']({ name: 'Vazo', price_kurus: 1000, filament_id: fil.id, printer_id: pr.id, weight_g: 10, print_minutes: 30, print_recipe: RECIPE });
  const order = api['orders.get'](api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ product_id: prod.id, qty: 4 }] }).id);
  const item = order.items[0];
  const jobs = () => db.all('SELECT * FROM print_jobs ORDER BY id');
  const moves = (kind) => db.all('SELECT * FROM filament_movements WHERE kind=? ORDER BY id', [kind]);
  return { db, api, pr, pr2, fil, prod, order, item, jobs, moves };
}

test('siparişte "Üretildi" yazıcıyla girilince baskı geçmişine sonucu ve tarifiyle yazılır', async () => {
  const { api, pr, prod, order, item, jobs, moves } = await fresh();
  // Sonuç ve kusur nedeni üretim hattındaki "Bitir" kurallarıyla denetlenir; hatada hiçbir şey kaydedilmez
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 1, printer_id: pr.id }), /Baskı sonucunu seçin/);
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 1, printer_id: pr.id, result: 'kusurlu' }), /Kusurlu baskıda neden zorunludur/);
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 1, printer_id: pr.id, result: 'fire' }), /"Fire" düğmesiyle/);
  assert.throws(() => api['orders.produce']({ item_id: item.id, qty: 9, printer_id: pr.id, result: 'sorunsuz' }), /En fazla 4/);
  assert.equal(jobs().length, 0);
  assert.equal(api['orders.get'](order.id).items[0].produced_qty, 0);

  const o = api['orders.produce']({ item_id: item.id, qty: 2, grams: 22, minutes: 65, printer_id: pr.id, result: 'kusurlu', reason: 'ipciklenme', note: 'üst yüzde' });
  assert.equal(o.items[0].produced_qty, 2);
  const [j] = jobs();
  assert.deepEqual([j.status, j.kind, j.qty, j.actual_grams, j.actual_minutes, j.result, j.defect_reason, j.result_note, j.order_item_id, j.product_id],
    ['bitti', 'siparis', 2, 22, 65, 'kusurlu', 'ipciklenme', 'üst yüzde', item.id, prod.id]);
  const snap = JSON.parse(j.recipe_snapshot);
  assert.deepEqual([snap.nozzle_c, snap.printer_name, snap.filament_name], [220, 'Kobra', 'Filamix · PLA+ · Siyah']);
  // Filament bir kez düşer ve kayda bağlanır
  const use = moves('tuketim');
  assert.equal(use.length, 1);
  assert.deepEqual([use[0].grams, use[0].job_id], [-22, j.id]);
  assert.match(use[0].note, /\(Kobra\)/);
  // Ürünün baskı geçmişi ve ölçülen oranlar bu kaydı görür
  const h = api['products.printHistory']({ product_id: prod.id });
  assert.deepEqual([h.stats.recorded, h.stats.defective], [1, 1]);
  assert.equal(h.rows[0].order_no, order.order_no);
  // Yazıcı seçilmezse (yazıcısı olmayan atölye) eskisi gibi yalnız adet ve stok
  api['orders.produce']({ item_id: item.id, qty: 1 });
  assert.equal(jobs().length, 1);
  assert.equal(api['orders.get'](order.id).items[0].produced_qty, 3);
});

test('siparişte "Fire" yazıcıyla girilince fire denemesi olarak geçmişe yazılır; neden listeden seçilir', async () => {
  const { api, pr2, fil, prod, order, item, jobs, moves } = await fresh();
  assert.throws(() => api['orders.waste']({ item_id: item.id, grams: 8, reason: 'Warping', printer_id: pr2.id }), /listede yok/);
  assert.equal(moves('fire').length, 0);
  api['orders.waste']({ item_id: item.id, grams: 8, reason: 'tabla', note: 'köşe kalktı', printer_id: pr2.id });
  const [j] = jobs();
  assert.deepEqual([j.status, j.result, j.defect_reason, j.actual_grams, j.printer_id], ['fire', 'fire', 'tabla', 8, pr2.id]);
  const [m] = moves('fire');
  assert.deepEqual([m.grams, m.job_id, m.order_id], [-8, j.id, order.id]);
  assert.match(m.note, /Tablaya yapışmadı \/ kalktı — köşe kalktı \(A1\)/);
  assert.equal(api['orders.get'](order.id).items[0].produced_qty, 0); // fire üretilen adedi artırmaz
  assert.equal(api['filaments.printStats']({ filament_id: fil.id }).fire, 1);
  assert.equal(api['products.printHistory']({ product_id: prod.id }).stats.fire, 1);
  // Danışman aynı yazıcı + filamentteki nedeni görür
  assert.deepEqual(api['production.workshop']({ product_id: prod.id, printer_id: pr2.id, filament_id: fil.id }).defects.map((d) => [d.reason, d.count]), [['tabla', 1]]);
  // Yazıcısız fire: neden anahtarı okunur metne çevrilir, eski serbest metin de kabul edilir
  api['orders.waste']({ item_id: item.id, grams: 3, reason: 'spagetti' });
  api['orders.waste']({ item_id: item.id, grams: 2, reason: 'Kayma' });
  assert.deepEqual(moves('fire').slice(1).map((x) => x.note.split(': ')[1]), ['Spagetti (baskı koptu)', 'Kayma']);
  assert.equal(jobs().length, 1);
});

test('tarifin sonucu baskı geçmişinden gelir; geçmiş yoksa eski elle girilmiş sonuç kalır', async () => {
  const { api, pr, pr2, fil, prod, item } = await fresh();
  const outcome = (o = {}) => api['products.recipeOutcome']({ product_id: prod.id, printer_id: pr.id, filament_id: fil.id, ...o });
  assert.equal(outcome(), null);
  const text = () => api['products.recipeText']({ recipe: { ...RECIPE, printer_id: pr.id, filament_id: fil.id, result: 'sorunlu', date: '2026-01-05' }, title: 'Vazo', product_id: prod.id });
  assert.match(text(), /\nSonuç: Sorunlu \(05\.01\.2026\)$/);
  const queued = api['jobs.manual']({ printer_id: pr.id, kind: 'stok', product_id: prod.id, qty: 1 });
  const card = () => api['production.board']().printers.find((p) => p.id === pr.id).jobs.find((j) => j.id === queued.id).recipe;
  assert.equal(card().result, 'denenmedi');

  api['orders.produce']({ item_id: item.id, qty: 1, printer_id: pr.id, result: 'sorunsuz' });
  const today = api['orders.get'](item.order_id).order_date;
  assert.deepEqual(outcome(), { result: 'sorunsuz', date: today });
  assert.match(text(), /\nSonuç: Sorunsuz \(\d\d\.\d\d\.\d{4}\)$/);
  assert.equal(card().result, 'sorunsuz');
  assert.equal(outcome({ printer_id: pr2.id }), null); // başka yazıcıdaki deneme bu yazıcının sonucu sayılmaz
  // En son kayıt geçerlidir: fire ve kusurlu "Sorunlu"
  api['orders.waste']({ item_id: item.id, grams: 4, reason: 'katman', printer_id: pr.id });
  assert.equal(outcome().result, 'sorunlu');
  assert.equal(card().result, 'sorunlu');
});

// ---- arayüz: gerçek core.js ve app.js'teki menü listesi
const JS = path.join(__dirname, '../src/renderer/js');
function loadCore() {
  const win = { addEventListener() {} };
  const ctx = vm.createContext({ window: win, console, setTimeout, Intl, document: { addEventListener() {} } });
  vm.runInContext(fs.readFileSync(path.join(JS, 'core.js'), 'utf8'), ctx, { filename: 'core.js' });
  return win.L;
}

test('ortak tarih aralığı: varsayılan bu ay; seçilen aralık üç sayfada aynı kalır', () => {
  const L = loadCore();
  let renders = 0;
  L.render = () => { renders++; };
  const t = L.today();
  assert.deepEqual({ ...L.range() }, { from: t.slice(0, 8) + '01', to: t }); // vm içindeki nesne kopyalanarak karşılaştırılır
  assert.match(L.rangeHtml(), /class="chip on" data-rng="ay"/);
  const handlers = {};
  const node = (k) => (handlers[k] = { dataset: k.startsWith('rng') ? { rng: k.slice(4) } : { range: k }, value: '' });
  const els = { range: [node('from'), node('to')], rng: ['bugun', 'hafta', 'ay', 'gecen', 'yil'].map((k) => node('rng-' + k)) };
  L.bindRange({ querySelectorAll: (s) => (s === '[data-range]' ? els.range : els.rng) });
  handlers['rng-gecen'].onclick();
  const last = L.addDays(t.slice(0, 8) + '01', -1);
  assert.deepEqual({ ...L.range() }, { from: last.slice(0, 8) + '01', to: last });
  assert.match(L.rangeHtml(), /class="chip on" data-rng="gecen"/);
  handlers.from.value = '2026-03-04';
  handlers.from.onchange();
  assert.equal(L.range().from, '2026-03-04');
  assert.doesNotMatch(L.rangeHtml(), /chip on/); // elle seçilen aralıkta hiçbir kısayol işaretli değil
  handlers.to.value = '';
  handlers.to.onchange(); // silinen tarih aralığı bozmaz
  assert.equal(L.range().to, last);
  assert.equal(renders, 2);
  // Kâr gibi eksi olabilen tutar
  assert.match(L.moneySigned(-150), /class="neg"/);
  assert.match(L.moneySigned(0), /class="pos"/);
});

test('menüde aynı sayfaya giden iki satır yok; pano ve katalog üst sayfalarından açılır', () => {
  const src = fs.readFileSync(path.join(JS, 'app.js'), 'utf8');
  const start = src.indexOf('const NAV = ') + 'const NAV = '.length;
  const nav = vm.runInNewContext('(' + src.slice(start, src.indexOf('\n];', start) + 2) + ')');
  const pages = nav.flatMap(([, items]) => items.map(([k]) => k));
  assert.deepEqual([...pages], ['panel', 'yeni-siparis', 'siparisler', 'uretim', 'yazicilar', 'urunler', 'pazaryeri', 'stok', 'musteriler', 'finans', 'raporlar', 'ayarlar']);
  assert.ok(pages.every((p) => !p.includes('/')));
  assert.match(src, /'yazici-katalogu': 'yazicilar'/);
  // Pano Siparişler'den, katalog Yazıcılarım'dan açılabilir
  assert.match(fs.readFileSync(path.join(JS, 'pages/orders.js'), 'utf8'), /'#\/siparisler\/kanban'/);
  assert.match(fs.readFileSync(path.join(JS, 'pages/production.js'), 'utf8'), /href="#\/yazici-katalogu"/);
});
