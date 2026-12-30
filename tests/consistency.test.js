'use strict';
// 0.33.0 — Programı rastgele kullanıp her adımda bütün kayıtların birbirini tuttuğunu denetler: sipariş durumu ↔ üretim hattı,
// filament stoğu ↔ hareketler, rezerv, raf, yazıcı durumu, tahsilat, hesap bakiyeleri. Tohumlar sabittir, sonuç hep aynıdır.
// Daha uzun deneme: TUTARLILIK_TUR=40 node --test tests/consistency.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices, UserError, STATUSES, today } = require('../src/main/services');
const { OPEN, DONE } = require('../src/main/orderflow');

const TL = (x) => Math.round(x * 100);
const LOST = ['iptal', 'iade'];
// mulberry32: tohumlu rastgele sayı
const random = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const fil = (index, grams) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false });
const plate = (index, name, minutes, filaments, more = {}) => ({ index, name, minutes, minutes0: minutes, total_g: filaments.reduce((a, f) => a + f.grams, 0), filaments, settings: {}, ...more });

async function shop() {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0, commission_rate: 5 });
  const f = ['Siyah', 'Beyaz', 'Altın', 'Yeşil'].map((color) => api['filaments.save']({ name: `PLA ${color}`, material: 'PLA', color, price_kg_kurus: TL(500), initial_g: 6000 }).id);
  const base = { price_kurus: TL(300), packaging_kurus: 0 };
  const vazo = api['products.save']({ ...base, name: 'Vazo', filament_id: f[0], weight_g: 100, print_minutes: 60, variants: [{ name: 'Beyaz', filament_id: f[1] }] });
  const kutu = api['products.save']({ ...base, name: 'Kutu', filament_id: f[0], weight_g: 40, support_g: 3, waste_g: 2, print_minutes: 30, materials: [{ filament_id: f[2], grams: 10, role: 'renk' }] });
  const map = [{ index: 1, filament_id: f[3], role: 'ana' }, { index: 2, filament_id: f[1], role: 'renk' }];
  const takim = api['products.save']({ ...base, name: 'Takım', filament_id: f[3], weight_g: 100, print_minutes: 90, materials: [{ filament_id: f[1], grams: 30, role: 'renk' }],
    sliced: { file: null, picked: [1, 2, 3], qty: 1, map, plates: [plate(1, 'Gövde', 40, [fil(1, 50), fil(2, 10)]), plate(2, 'Kapak', 30, [fil(1, 20)]), plate(3, 'Ayak', 20, [fil(2, 20)])] } });
  const set = api['products.save']({ ...base, name: 'Hayvan seti', filament_id: f[3], weight_g: 90, print_minutes: 90, materials: [{ filament_id: f[1], grams: 40, role: 'renk' }],
    sliced: { mode: 'ayri', file: 'set.3mf', picked: [1, 2], qty: 1, map, plates: [plate(1, 'Kedi', 60, [fil(1, 50)]), plate(2, 'Tavşan', 30, [fil(2, 40)], { qty: 4 })] },
    variants: [{ name: 'Kedi', plate: 1 }, { name: 'Tavşan', plate: 2 }] });
  const printers = ['Sol', 'Sağ'].map((name) => api['printers.save']({ name }).id);
  const lines = [{ product_id: vazo.id }, { product_id: vazo.id, variant_id: vazo.variants[0].id }, { product_id: kutu.id }, { product_id: takim.id },
    ...set.variants.map((v) => ({ product_id: set.id, variant_id: v.id })), { name: 'Özel parça', unit_price_kurus: TL(90), unit_cost_kurus: TL(20), weight_g: 25, print_minutes: 15, filament_id: f[2] }];
  const accounts = api['accounts.list']().map((a) => a.id);
  const reasons = api['production.defects']().map((r) => r.key);
  return { db, api, f, printers, lines, accounts, reasons };
}

// Rastgele bir işlem seçer: [ad, çağrı]. Geçersiz istekler de bilerek gönderilir; program bunları açık bir iletiyle geri çevirmelidir.
function step({ db, api, f, printers, lines, accounts, reasons: REASONS }, rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const upTo = (n) => 1 + Math.floor(rnd() * n);
  const yes = (p) => rnd() < p;
  const orders = db.all('SELECT * FROM orders');
  const live = orders.filter((x) => !['teslim', 'kargoda', ...LOST].includes(x.status));
  const o = orders.length ? pick(live.length && yes(0.8) ? live : orders) : null;
  const items = o ? db.all('SELECT * FROM order_items WHERE order_id=?', [o.id]) : [];
  const left = items.filter((i) => i.produced_qty < i.qty);
  const it = items.length ? pick(left.length && yes(0.7) ? left : items) : null;
  const queue = db.all("SELECT * FROM print_jobs WHERE status='sirada'");
  const run = db.all("SELECT * FROM print_jobs WHERE status='basiyor'");
  const recolor = (list) => (list && list.length && yes(0.3) ? [{ key: pick(list).key, filament_id: pick(f) }] : null);
  const itemColors = () => (yes(0.3) ? recolor(api['orders.get'](o.id).items.find((i) => i.id === it.id).colors) : null);
  const r = run.length ? pick(run) : null;
  const cart = () => Array.from({ length: upTo(3) }, () => ({ ...pick(lines), qty: upTo(3), discount_kurus: yes(0.2) ? TL(10) : 0 }));
  const reopen = () => (yes(0.5) ? { mode: 'geri_al' } : { mode: 'yeniden', reason: pick(REASONS) });
  const flow = () => ({ ...(yes(0.6) ? { reopen: { ...reopen(), ...(yes(0.4) && items.length ? { items: items.filter((i) => i.produced_qty > 0).map((i) => ({ id: i.id, qty: upTo(i.produced_qty) })) } : {}) } } : {}), from_rack: yes(0.5), to_rack: yes(0.5) });
  const acts = [
    [5, 'orders.create', () => ({ customer: { first_name: 'Ayşe' }, items: cart(), order_discount_kurus: yes(0.3) ? TL(15) : 0, shipping_kurus: yes(0.3) ? TL(50) : 0, channel: yes(0.2) ? 'Trendyol' : 'Instagram' })],
    [2, 'orders.editItems', () => o && { id: o.id, items: [...items.map((i) => ({ ...i, qty: upTo(3) })), ...(yes(0.5) ? cart() : [])] }],
    [14, 'jobs.assign', () => it && { item_id: it.id, printer_id: pick(printers), qty: upTo(Math.max(1, it.qty - it.produced_qty)), colors: itemColors(), plates: yes(0.1) ? [1, 3] : null }],
    [12, 'jobs.start', () => queue.length && { id: pick(queue).id }],
    [12, 'jobs.finish', () => r && { id: r.id, grams: 20 + Math.round(rnd() * 900) / 10, minutes: upTo(90), result: 'sorunsuz', all: yes(0.3) }],
    [4, 'jobs.waste', () => run.length && { id: pick(run).id, grams: upTo(30), reason: pick(REASONS) }],
    [3, 'jobs.unstart', () => run.length && { id: pick(run).id }],
    [3, 'jobs.remove', () => queue.length && { id: pick(queue).id }],
    [2, 'jobs.split', () => queue.length && { id: pick(queue).id, qty: 1, printer_id: pick(printers) }],
    [2, 'jobs.move', () => queue.length && { id: pick(queue).id, printer_id: pick(printers) }],
    [2, 'jobs.step', () => queue.length && { id: pick(queue).id, dir: pick(['up', 'down']) }],
    [3, 'jobs.plate', () => queue.length > 1 && { ids: [pick(queue).id, pick(queue).id] }],
    [1, 'jobs.unplate', () => queue.length && { id: pick(queue).id }],
    [2, 'jobs.manual', () => ({ printer_id: pick(printers), kind: pick(['stok', 'deneme']), ...pick(lines.slice(0, 6)), qty: upTo(2) })],
    [16, 'orders.setStatus', () => o && { id: o.id, status: yes(0.6) ? pick([...OPEN, 'beklemede', 'uretildi']) : pick(STATUSES).key, ...flow() }],
    [2, 'orders.ship', () => o && { id: o.id, shipping_cost_kurus: TL(upTo(80)), shipping_account_id: pick(accounts), from_rack: yes(0.5) }],
    [6, 'orders.reopen', () => { const made = items.filter((i) => i.produced_qty > 0); const m = made.length && pick(made); return m && { id: o.id, items: [{ id: m.id, qty: upTo(m.produced_qty) }], ...reopen() }; }],
    [2, 'orders.settle', () => o && { id: o.id, from_rack: yes(0.5) }],
    [5, 'orders.produce', () => it && { item_id: it.id, qty: upTo(Math.max(1, it.qty - it.produced_qty)), ...(yes(0.5) ? { printer_id: pick(printers), minutes: upTo(60), result: 'sorunsuz' } : {}), colors: itemColors() }],
    [2, 'orders.waste', () => it && { item_id: it.id, grams: upTo(20), reason: pick(REASONS), printer_id: yes(0.5) ? pick(printers) : null }],
    [4, 'orders.fromStock', () => it && { item_id: it.id, qty: upTo(2) }],
    [2, 'products.stockMove', () => { const l = pick(lines.slice(0, 6)); return { product_id: l.product_id, variant_id: l.variant_id || null, qty: pick([-2, -1, 1, 2, 3]), note: 'sayım' }; }],
    [2, 'filaments.move', () => ({ filament_id: pick(f), kind: 'giris', grams: 200 + upTo(800) })],
    [5, 'payments.add', () => o && { order_id: o.id, kind: pick(['tahsilat', 'tahsilat', 'iade']), amount_kurus: TL(upTo(300)), account_id: pick(accounts) }],
    [3, 'payments.reverse', () => { const p = db.all('SELECT id FROM payments'); return p.length && { id: pick(p).id, reason: 'yanlış' }; }],
    [2, 'transactions.add', () => ({ kind: pick(['gelir', 'gider', 'transfer']), category: 'Kira', amount_kurus: TL(upTo(100)), account_id: accounts[0], to_account_id: accounts[1] })],
    [1, 'transactions.reverse', () => { const p = db.all('SELECT id FROM transactions'); return p.length && { id: pick(p).id, reason: 'yanlış' }; }],
    [1, 'orders.archive', () => o && { id: o.id, archived: yes(0.5) }],
    [3, 'printers.setStatus', () => ({ id: pick(printers), status: pick(['bosta', 'bosta', 'bosta', 'bakimda', 'arizali']) })],
    [1, 'orders.delete', () => o && { id: o.id }],
  ];
  let at = rnd() * acts.reduce((a, x) => a + x[0], 0);
  const [, name, args] = acts.find((x) => (at -= x[0]) < 0) || acts[0];
  return [name, args()];
}

const near = (a, b, msg, tol = 0.11) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} ≠ ${b}`);
function check({ db, api, f }) {
  const board = api['production.board']();
  const jobs = board.printers.flatMap((p) => p.jobs.map((j) => ({ ...j, printer: p })));
  const active = db.all("SELECT j.*, oi.order_id FROM print_jobs j LEFT JOIN order_items oi ON oi.id=j.order_item_id WHERE j.status IN ('sirada','basiyor')");
  assert.equal(jobs.length, active.length, 'hattaki her iş üretim sayfasında görünür');
  assert.deepEqual(board.mismatch, [], 'durumu üretimiyle çelişen sipariş yok');
  for (const p of board.printers) {
    const run = p.jobs.filter((j) => j.status === 'basiyor');
    assert.equal(p.status === 'basiyor', run.length > 0, `${p.name}: "Basıyor" yalnız basılan iş varken`);
    assert.ok(run.length <= 1 || new Set(run.map((j) => j.plate_id)).size === 1, 'yazıcıda aynı anda tek baskı');
  }
  // Rezerv: bekleyen ve sıradaki işlerin henüz basılmamış gramı
  let open = 0;
  for (const o of db.all('SELECT * FROM orders')) {
    const items = db.all('SELECT * FROM order_items WHERE order_id=?', [o.id]);
    const line = active.filter((j) => j.order_id === o.id);
    const say = `${o.order_no} (${o.status})`;
    if (DONE.includes(o.status) || LOST.includes(o.status)) assert.equal(line.filter((j) => j.status === 'sirada').length, 0, `${say}: kapanan siparişin sırada işi kalmaz`);
    if (line.some((j) => j.status === 'basiyor')) assert.ok(['uretimde', 'beklemede', ...LOST].includes(o.status), `${say}: işi basılan sipariş "Baskıda" görünür`);
    for (const i of items) {
      const mine = line.filter((j) => j.order_item_id === i.id).reduce((a, j) => a + j.qty, 0);
      const wait = (board.pending.find((x) => x.item_id === i.id) || { remaining: 0 }).remaining;
      assert.ok(i.from_stock_qty >= 0 && i.from_stock_qty <= i.produced_qty && i.produced_qty + mine <= i.qty, `${say}: adetler`);
      if (OPEN.includes(o.status) || o.status === 'beklemede') assert.equal(i.produced_qty + mine + wait, i.qty, `${say}: üretilmemiş her adet hatta ya da bekleyenlerde`);
      else assert.equal(wait, 0, `${say}: kapanan sipariş bekleyenlerde çıkmaz`);
      // Hiç basılmamış görünen satırın siparişe yazılmış tüketimi de olmamalı (tablası basılıp yarım kalan iş hariç)
      if (i.produced_qty === i.from_stock_qty && !LOST.includes(o.status) && !db.get("SELECT id FROM print_jobs WHERE order_item_id=? AND plates LIKE '%\"g\":%'", [i.id])) {
        near(db.value("SELECT COALESCE(SUM(grams),0) FROM filament_movements WHERE order_item_id=? AND kind='tuketim'", [i.id]), 0, `${say}: üretilmemiş satırda tüketim yok`, 0.35);
      }
      if (wait) open += wait * i.weight_g;
    }
    assert.ok(db.value("SELECT COALESCE(SUM(cost_kurus),0) FROM filament_movements WHERE order_id=? AND kind='tuketim'", [o.id]) >= -20, `${say}: malzeme maliyeti eksiye düşmez`);
    assert.equal(db.value('SELECT to_status FROM order_status_history WHERE order_id=? ORDER BY id DESC LIMIT 1', [o.id]), o.status, `${say}: geçmişin son satırı durumla aynı`);
  }
  for (const j of jobs) if (j.order_item_id && !LOST.includes(active.find((x) => x.id === j.id).order_status || db.value('SELECT status FROM orders WHERE id=?', [active.find((x) => x.id === j.id).order_id]))) open += j.left_grams;
  const fils = api['filaments.list']({ includeInactive: true });
  near(fils.reduce((a, x) => a + x.reserved_g, 0), open, 'rezerv = basılacak gram', 0.6);
  for (const id of f) {
    const x = fils.find((y) => y.id === id);
    near(x.stock_g, db.value('SELECT SUM(grams) FROM filament_movements WHERE filament_id=?', [id]), `${x.name}: stok = hareketlerin toplamı`);
    assert.ok(x.stock_g >= 0, `${x.name}: stok eksi olmaz`);
  }
  assert.equal(db.value('SELECT COUNT(*) FROM (SELECT SUM(qty) AS n FROM product_stock_moves GROUP BY product_id, variant_id) WHERE n<0'), 0, 'raf eksi olmaz');
  // Para
  const list = api['orders.list']({ includeArchived: true });
  for (const o of list) {
    assert.ok(o.paid_kurus >= 0, `${o.order_no}: tahsilat eksiye düşmez`);
    if (!LOST.includes(o.status)) assert.equal(o.total_kurus - o.paid_kurus, o.balance_kurus - o.overpaid_kurus, `${o.order_no}: kalan`);
  }
  const panel = api.dashboard({});
  assert.equal(panel.receivables_kurus, list.reduce((a, o) => a + o.balance_kurus, 0), 'pano alacağı = siparişlerin kalanı');
  const acc = api['accounts.list']();
  for (const a of acc) assert.equal(a.balance_kurus, a.opening_kurus + api['accounts.movements'](a.id).reduce((s, m) => s + m.amount_kurus, 0), `${a.name}: bakiye = hareketler`);
  const s = api['reports.summary']({ from: today(), to: today() });
  assert.equal(acc.reduce((a, x) => a + x.balance_kurus - x.opening_kurus, 0), s.cash_in_kurus - s.cash_out_kurus, 'nakit değişimi = hesapların değişimi');
  const sold = api['reports.byProduct']({ from: today(), to: today() });
  const extra = db.value("SELECT COALESCE(SUM(shipping_kurus + extra_kurus),0) FROM orders WHERE status NOT IN ('iptal','iade')");
  near(sold.reduce((a, p) => a + p.revenue_kurus, 0) + extra, s.revenue_kurus, 'ürünlerin cirosu = siparişlerin cirosu', 40);
  assert.equal(panel.production.waiting_qty, board.pending.reduce((a, x) => a + x.qty - x.produced_qty, 0) + jobs.filter((j) => j.order_item_id && !board.pending.some((x) => x.item_id === j.order_item_id) && !LOST.includes(db.value('SELECT o.status FROM orders o JOIN order_items i ON i.order_id=o.id WHERE i.id=?', [j.order_item_id]))).reduce((a, j) => a + j.qty, 0), 'panodaki "üretilecek" sayısı üretim sayfasıyla aynı');
}
// Geri çevrilen işlem hiçbir iz bırakmaz
const digest = (db) => JSON.stringify(['orders', 'order_items', 'print_jobs', 'filament_movements', 'product_stock_moves', 'payments', 'transactions', 'order_status_history', 'audit_logs'].map((t) => db.value(`SELECT COUNT(*) FROM ${t}`))
  .concat(db.value('SELECT SUM(stock_g) FROM filaments'), db.value("SELECT GROUP_CONCAT(id || status || qty) FROM print_jobs"), db.value('SELECT GROUP_CONCAT(id || status) FROM orders'), db.value('SELECT SUM(produced_qty) FROM order_items')));

const TURNS = Number(process.env.TUTARLILIK_TUR) || 4;
for (let seed = 1; seed <= TURNS; seed++) {
  test(`Rastgele kullanım (${seed}): her adımda stok, hat, durum ve para birbirini tutar`, async () => {
    const t = await shop();
    const rnd = random(seed * 7919);
    const log = [];
    for (let i = 0; i < 260; i++) {
      const [name, args] = step(t, rnd);
      if (!args) continue;
      const before = digest(t.db);
      log.push(`${i}. ${name} ${JSON.stringify(args)}`);
      try {
        t.api[name](args);
      } catch (e) {
        if (!(e instanceof UserError)) throw new Error(`${name} beklenmeyen hata: ${e.message}\n${log.slice(-12).join('\n')}`, { cause: e });
        log[log.length - 1] += ` → ${e.message}`;
        assert.equal(digest(t.db), before, `${name} geri çevrildi ama kayıt değişti: ${e.message}`);
      }
      try { check(t); } catch (e) { throw new Error(`${e.message}\nSon işlemler:\n${log.slice(-14).join('\n')}`, { cause: e }); }
    }
  });
}

// ------------------------------------------------------------ denetimde bulunan tek tek hatalar
test('Sipariş indirimi ürünün cirosundan ve kârından da düşer', async () => {
  const { api, lines } = await shop();
  api['settings.set']({ commission_rate: 10 });
  // 300 + 2×300 = 900 TL, 90 TL indirim, 100 TL kargo → 910 TL; satırlar %10 indirimli
  api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ ...lines[0], qty: 1 }, { ...lines[2], qty: 2 }], order_discount_kurus: TL(90), shipping_kurus: TL(100) });
  const rows = Object.fromEntries(api['reports.byProduct']({ from: today(), to: today() }).map((r) => [r.name, r]));
  assert.equal(rows.Vazo.revenue_kurus, TL(270));
  assert.equal(rows.Kutu.revenue_kurus, TL(540));
  assert.equal(rows.Vazo.commission_kurus, TL(27)); // toplamın %10'u, indirimli tutara düşen pay
  assert.equal(rows.Vazo.profit_kurus, TL(270 - 27) - rows.Vazo.cost_kurus);
  assert.deepEqual(api['reports.table']({ type: 'varyasyon', from: today(), to: today() }).rows.map((r) => r[3]).sort(), [TL(270), TL(540)].sort());
  assert.equal(api.dashboard({}).top_products[0].revenue_kurus, TL(540));
});

test('Parası iade edilmiş tahsilat, iade kaydı dururken iptal edilemez', async () => {
  const { api, lines, accounts } = await shop();
  const { id } = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ ...lines[0], qty: 1 }] });
  const pay = (kind, tl) => api['payments.add']({ order_id: id, kind, amount_kurus: TL(tl), account_id: accounts[0] }).payments.at(-1).id;
  const first = pay('tahsilat', 300);
  const back = pay('iade', 300);
  assert.throws(() => api['payments.reverse']({ id: first, reason: 'yanlış' }), /Önce para iadesi/);
  assert.equal(api['orders.get'](id).paid_kurus, 0);
  api['payments.reverse']({ id: back, reason: 'yanlış' });
  api['payments.reverse']({ id: first, reason: 'yanlış' });
  assert.equal(api['orders.get'](id).balance_kurus, TL(300));
});

test('Aynı telefon, hesap adı ve kategori adı düzenlerken de ikinci kez kullanılamaz', async () => {
  const { api } = await shop();
  const a = api['customers.save']({ first_name: 'Ayşe', phone: '0555 111 22 33' });
  const b = api['customers.save']({ first_name: 'Zeynep', phone: '0555 444 55 66' });
  assert.throws(() => api['customers.save']({ ...b, phone: '+90 555 111 2233' }), /zaten kayıtlı: Ayşe/);
  assert.equal(api['customers.save']({ ...a, city: 'İzmir' }).city, 'İzmir'); // kendi numarası engel değil
  const [kasa, banka] = api['accounts.list']();
  assert.throws(() => api['accounts.save']({ ...banka, name: kasa.name }), /zaten var/);
  assert.throws(() => api['accounts.save']({ name: kasa.name }), /zaten var/);
  api['accounts.save']({ ...kasa, opening_kurus: 5 });
  const [k1, k2] = api['categories.save']({ name: 'Yeni kategori' });
  assert.throws(() => api['categories.save']({ ...k1, name: k2.name }), /zaten var/);
});

test('Kullanımdan kaldırılan hesapta kalan para kasa toplamından kaybolmaz', async () => {
  const { api, accounts } = await shop();
  api['transactions.add']({ kind: 'sermaye', amount_kurus: TL(500), account_id: accounts[1] });
  api['accounts.save']({ ...api['accounts.list']().find((a) => a.id === accounts[1]), active: 0 });
  assert.equal(api.dashboard({}).cash_total_kurus, TL(500));
  api['transactions.add']({ kind: 'transfer', amount_kurus: TL(500), account_id: accounts[1], to_account_id: accounts[0] });
  const d = api.dashboard({});
  assert.equal(d.cash_total_kurus, TL(500));
  assert.ok(!d.accounts.some((a) => a.id === accounts[1]));
});

test('Pano: kargoya verilmiş sipariş yaklaşan teslimlerde beklemez, paketlenmiş olan bekler', async () => {
  const { api, lines } = await shop();
  const make = (status) => { const { id } = api['orders.create']({ customer: { first_name: status }, items: [{ ...lines[0], qty: 1 }], due_date: today() }); api['orders.setStatus']({ id, status }); return id; };
  make('kargoda');
  const wait = make('paketlendi');
  assert.deepEqual(api.dashboard({}).upcoming.map((o) => o.id), [wait]);
});

test('Durum penceresi raftaki ürünü aynı ürünün iki satırına birden saymaz', async () => {
  const { api, lines } = await shop();
  api['products.stockMove']({ product_id: lines[2].product_id, qty: 3, note: 'sayım' });
  const { id } = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ ...lines[2], qty: 2 }, { ...lines[2], qty: 2 }] });
  const plan = api['orders.flowPlan']({ id, status: 'paketlendi' });
  assert.deepEqual(plan.finish.map((i) => i.rack_qty), [2, 1]);
  api['orders.setStatus']({ id, status: 'paketlendi', from_rack: true });
  assert.deepEqual(api['orders.get'](id).items.map((i) => i.from_stock_qty), [2, 1]);
});
