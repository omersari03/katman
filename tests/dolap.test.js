'use strict';
// Dolap fiyat hesabı (dolap.js + market.js) ve programa bağlanışı. Beklenen tutarlar Dolap Üyelik Sözleşmesi tablosundandır.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const schema = require('../src/main/schema');
const m = require('../src/main/market');
const d = require('../src/main/dolap');

const near = (a, b, t = 1) => assert.ok(Math.abs(a - b) <= t, `${a} ≈ ${b}`);
const TL = (x) => Math.round(x * 100);
const conf = (o = {}) => m.cleanConfig(o, 'dolap');
const cargo = (P, desi, o) => { const k = d.cargo(TL(P), desi, conf(o)); return [k.seller === null ? null : k.seller / 100, k.buyer === null ? null : k.buyer / 100]; };
const sale = (P, { cost = 0, desi = 1, commission = 18, ...o } = {}) => m.breakdown(TL(P), { cost, desi, commission, cfg: conf(o), m: d });

test('komisyon: 100 TL altı sabit 20 TL, 10.000 TL ve üstü sabit 2.000 TL, arası yüzde', () => {
  assert.deepEqual([99.9, 100, 9999.9, 10000, 25000].map((P) => sale(P).comm), [2000, 1800, 179998.2, 200000, 200000]);
  assert.deepEqual([99.9, 100].map((P) => sale(P).commFixed), [true, false]);
  near(sale(500, { commission: 15 }).comm, 7500);
  assert.equal(conf().commission, 18); // aynı ürünü sık yükleyen hesap profesyonel satıcıdır
  assert.equal(conf({ seller: 'bireysel' }).commission, 15);
  assert.equal(conf({ seller: 'bireysel', commission: 9 }).commission, 9);
});

test('kargo: 250 TL altını alıcı, 250–399 TL arasını ikisi, 400 TL ve üstünü satıcı öder; ücret paket boyuna göre', () => {
  assert.deepEqual([249.99, 250, 399.99, 400].map((P) => cargo(P, 1)), [[0, 39.99], [29.99, 29.99], [29.99, 29.99], [50.99, 0]]);
  assert.deepEqual([249.99, 250, 400].map((P) => cargo(P, 2)), [[0, 135.99], [105.99, 29.99], [135.99, 0]]);
  assert.deepEqual([249.99, 250, 400].map((P) => cargo(P, 6)), [[0, 199.99], [169.99, 29.99], [199.99, 0]]);
  assert.deepEqual([1.99, 2, 5.99, 6].map((x) => cargo(500, x)[0]), [50.99, 135.99, 135.99, 199.99]); // 2 ve 6 desi sınırı
  assert.deepEqual(cargo(200, 1, { free_cargo: true }), [39.99, 0]); // "Kargo bedava"
});

test('kargo firması: ek ücret her fiyatta satıcıdandır; büyük pakette firma fiyatının 199,99 TL üstü eklenir', () => {
  assert.deepEqual(['tex_sube', 'surat', 'ptt', 'aras', 'tex_ev', 'dhl', 'yurtici'].map((c) => cargo(150, 1, { carrier: c })[0]), [0, 0, 0, 13, 25, 50, 67]);
  assert.deepEqual(['tex_sube', 'surat', 'ptt', 'aras', 'tex_ev', 'dhl', 'yurtici'].map((c) => cargo(150, 3, { carrier: c })[0]), [0, 0, 0, 14, 25, 61, 68]);
  assert.deepEqual(cargo(500, 1, { carrier: 'aras' }), [63.99, 0]);
  near(cargo(500, 7.5, { carrier: 'yurtici' })[0], 204.84, 0.001);
  near(cargo(500, 7.5, { carrier: 'surat' })[0], 199.99, 0.001); // firma daha ucuzsa taban fiyat düşmez
  near(cargo(100, 20, { carrier: 'dhl' })[0], 399.95 - 199.99, 0.001);
  assert.deepEqual(cargo(500, 31), [null, null]);
  assert.deepEqual(cargo(500, 31, { cargo_own: true, cargo_own_kurus: 40000 }), [400, null]);
});

test('döküm: 500 TL, küçük paket, bireysel satıcı, Aras: 361,01 TL geçer (stopaj hariç); KDV ve stopaj hesaba girer', () => {
  const b = sale(500, { commission: 15, carrier: 'aras', stopaj: 0, kdv_payer: false });
  near(b.payout, TL(361.01), 0.01);
  const k = sale(500, { cost: TL(100), commission: 18 });
  near(k.stopaj, 416.67);
  near(k.profit, 50000 / 1.2 - 9000 / 1.2 - 5099 / 1.2 - 416.67 - 10000);
  // Alıcı hizmet bedeli satıcıdan düşmez
  assert.deepEqual([99, 100, 499, 500].map((P) => Math.round(sale(P).buyerFee)), [1500, 500, 2495, 5000]);
  // İade: tamamlanmayan satışta komisyon yok, dönüş kargosu alıcı hizmet bedelinden; gidiş kargosu satıcıda
  near(sale(500, { return_rate: 10, kdv_payer: false }).returns, 509.9, 0.01);
  near(sale(500, { ad_rate: 15 }).ad, 7500); // "Satılırsa öde"
});

test('aynı kâr: fiyat hedefi tutar, bir kuruş altı tutmaz; eşiklerin arasında da en düşük geçerli fiyat seçilir', () => {
  for (const desi of [1, 3, 8]) for (const [cost, price] of [[500, 3000], [3000, 9000], [5000, 15000], [8000, 25000], [20000, 60000], [500000, 980000]]) for (const rounding of ['90', 'tl', 'none']) {
    const r = m.quote({ market: 'dolap', cost, price, desi, goal: 'same' }, { rounding });
    const at = (P) => m.breakdown(P, { cost, desi, commission: 18, cfg: conf({ rounding }), m: d }).net;
    assert.ok(r.at.net >= r.direct.net, `${cost}/${price}/${desi}`);
    assert.ok(at(r.exact - 1) < r.direct.net + 1, `${cost}/${price}/${desi}: daha düşük fiyat da tutuyor`); // 1 kuruş yuvarlama payı
    for (const P of [9990, 24990, 39990, 999990]) if (P < r.exact) assert.ok(at(P) < r.direct.net + 1, `${P} yeterliydi`);
  }
});

test('zarar aralığı: orta pakette 250 TL kargo payını satıcıya geçirir, başabaşın üstünde de zarar edilir', () => {
  const r = m.quote({ market: 'dolap', cost: 15000, price: 30000, desi: 3, goal: 'price', list_price: 26000 }, { kdv_payer: false, stopaj: 0 });
  assert.equal(r.breakeven, 18293); // 150 / 0,82
  assert.deepEqual(r.loss_ranges, [{ from: 25000, to: 31218 }]); // (150 + 105,99) / 0,82
  assert.ok(r.at.net < 0);
  assert.equal(r.better.price, 24990); // eşiğin altında daha çok kalır
  assert.ok(r.better.net > r.at.net && r.better.net > 0);
  assert.deepEqual([r.pack.below, r.pack.save], [2, 7600]); // 135,98 yerine 59,98
  assert.equal(m.quote({ market: 'dolap', cost: 1000, price: 30000, desi: 1, goal: 'price', list_price: 60000 }, {}).better, null);
});

test('pazarlık payı: ilan fiyatından en yüksek indirime kadar her satışta hedef tutar', () => {
  for (const offer_rate of [5, 10, 20, 30]) for (const desi of [1, 3]) for (const [cost, price] of [[3000, 9000], [8000, 25000], [15000, 30000], [20000, 60000]]) {
    const r = m.quote({ market: 'dolap', cost, price, desi, goal: 'same' }, { offer_rate });
    const net = (P) => m.breakdown(P, { cost, desi, commission: 18, cfg: conf({ offer_rate }), m: d }).net;
    const low = Math.round(r.price * (1 - offer_rate / 100));
    assert.equal(r.at.P, low); assert.equal(r.full.P, r.price);
    for (let P = low; P <= r.price; P += 50) assert.ok(net(P) >= r.direct.net - 1, `%${offer_rate} ${cost}/${price}/${desi}: ${P} kuruşta hedef tutmuyor`);
  }
  assert.equal(conf({ offer_rate: 45 }).offer_rate, 0); // alıcı en çok %30 teklif edebilir
  assert.equal(m.quote({ market: 'dolap', cost: 3000, price: 9000, goal: 'same' }, {}).full, null);
});

test('program: Dolap fiyatı ve desisi Trendyol’dan ayrı saklanır, vergi ayarları ortaktır, liste ve rapor ikisini de verir', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const p = api['products.save']({ name: 'Saksı', price_kurus: TL(250), weight_g: 120, print_minutes: 120, width_mm: 100, depth_mm: 100, height_mm: 120 });
  assert.equal(api['market.quote']({ market: 'dolap', product_id: p.id }).desi, 0.68); // 12×12×14 ÷ 3000, yuvarlanmaz
  assert.equal(api['market.quote']({ product_id: p.id }).desi, 1);
  api['market.saveProduct']({ id: p.id, commission: 21, desi: 2, price_kurus: TL(399.9) });
  let q = api['market.quote']({ market: 'dolap', product_id: p.id });
  assert.deepEqual([q.desi, q.commission, q.product.desi_guess, q.product.desi_from], [2, 18, true, 'Trendyol']); // başka pazar yeri için ölçülmüş paket
  api['market.saveProduct']({ market: 'dolap', id: p.id, desi: 1.5, price_kurus: TL(349.9) });
  const got = api['products.get'](p.id);
  assert.deepEqual([got.trendyol.price_kurus, got.dolap.price_kurus, got.dolap.commission], [TL(399.9), TL(349.9), null]);
  api['products.save']({ ...got, name: 'Saksı 2' }); // form kaydı ikisini de korur
  assert.deepEqual([api['products.get'](p.id).trendyol.desi, api['products.get'](p.id).dolap.desi], [2, 1.5]);

  api['market.saveConfig']({ ...api['market.config']({ market: 'dolap' }), market: 'dolap', seller: 'bireysel', commission: 15, carrier: 'aras', vat: 10, income_tax: 15 });
  assert.deepEqual([api['market.config']({ market: 'dolap' }).carrier, api['market.config']({ market: 'dolap' }).vat], ['aras', 10]);
  assert.deepEqual([api['market.config']().carrier, api['market.config']().commission, api['market.config']().vat, api['market.config']().income_tax], ['tex', 20, 10, 15]);
  api['market.saveConfig']({ ...api['market.config'](), vat: 20 });
  assert.equal(api['market.config']({ market: 'dolap' }).vat, 20);
  assert.equal(JSON.parse(api['settings.get']().dolap || db.value("SELECT value FROM settings WHERE key='dolap'")).vat, undefined);

  const row = api['market.products']().find((x) => x.id === p.id);
  assert.deepEqual([row.markets.trendyol.listed_kurus, row.markets.dolap.listed_kurus, row.markets.dolap.commission], [TL(399.9), TL(349.9), 15]);
  const rep = api['reports.table']({ type: 'pazaryeri', from: '2026-01-01', to: '2026-01-01' });
  assert.equal(rep.rows[0].length, rep.columns.length);
  assert.ok(rep.columns.some((c) => c.startsWith("Dolap'taki Fiyat")));
  assert.deepEqual(Object.keys(api['market.meta']()), ['trendyol', 'dolap']);
  q = api['market.quote']({ market: 'dolap', draft: { width_mm: 100, depth_mm: 100, height_mm: 120, dolap: { commission: 12 } }, cost: 1000, price: 5000 });
  assert.deepEqual([q.desi, q.commission, q.product], [0.68, 12, null]);
  const copy = api['products.duplicate'](p.id);
  assert.equal(api['products.get'](copy.id).dolap.desi, 1.5);
});

test('Dolap siparişi: komisyon satır satır hesaplanır (100 TL altı sabit), indirim düşülür, stopaj eklenir', async () => {
  const api = createServices(await Database.open(null));
  const ucuz = api['products.save']({ name: 'Anahtarlık', price_kurus: TL(60), weight_g: 5, print_minutes: 10 });
  const vazo = api['products.save']({ name: 'Vazo', price_kurus: TL(300), weight_g: 100, print_minutes: 120 });
  const order = (channel, items, extra = {}) => api['orders.get'](api['orders.create']({ customer: { first_name: 'A' }, channel, items, ...extra }).id);
  const stopaj = (t) => (t / 1.2) * 0.01;
  const o = order('Dolap', [{ product_id: ucuz.id, qty: 2 }, { product_id: vazo.id, qty: 1 }]);
  assert.equal(o.channel, 'Dolap');
  assert.equal(o.commission_kurus, Math.round(2 * 2000 + 5400 + stopaj(42000)));
  const ind = order('Dolap', [{ product_id: vazo.id, qty: 1 }], { order_discount_kurus: TL(30) });
  assert.equal(ind.commission_kurus, Math.round(27000 * 0.18 + stopaj(27000)));
  api['market.saveProduct']({ market: 'dolap', id: vazo.id, commission: 10 }); // ürüne özel komisyon
  assert.equal(order('Dolap', [{ product_id: vazo.id, qty: 1 }]).commission_kurus, Math.round(3000 + stopaj(30000)));
  assert.equal(order('Instagram', [{ product_id: vazo.id, qty: 1 }]).commission_kurus, 0);
  assert.equal(order('Dolap', [{ product_id: ucuz.id, qty: 1, unit_price_kurus: TL(10) }]).commission_kurus, TL(10)); // kesinti satışı aşmaz
});

test('sürüm 19: eski veri açılınca Dolap sütunu eklenir, Trendyol kaydı olduğu gibi kalır', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-v19-'));
  const file = path.join(dir, 'lume.db');
  const later = schema.migrations.splice(18);
  try {
    const old = await Database.open(file);
    old.tx(() => old.run("INSERT INTO products(code, name, price_kurus, trendyol, created_at, updated_at) VALUES ('U1','Eski',100,'{\"commission\":18,\"desi\":3,\"price_kurus\":39990}','2026-01-01','2026-01-01')"));
    old.close();
  } finally { schema.migrations.push(...later); }
  const db = await Database.open(file);
  const p = createServices(db)['products.get'](1);
  assert.deepEqual([p.trendyol.price_kurus, p.dolap], [39990, null]);
  db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
