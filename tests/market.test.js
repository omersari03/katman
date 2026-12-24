'use strict';
// Trendyol fiyat hesabı (market.js) ve programa bağlanışı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const m = require('../src/main/market');

const near = (a, b, d = 1) => assert.ok(Math.abs(a - b) <= d, `${a} ≈ ${b}`);

test('döküm: komisyon KDV dahil fiyattan, kargo ve hizmet bedeli KDV eklenerek, stopaj KDV hariç tutardan', () => {
  const cfg = m.cleanConfig({});
  const b = m.breakdown(45790, { cost: 10000, desi: 2, commission: 20, cfg });
  near(b.base, 38158.33);
  near(b.comm, 9158);                // 457,90 × %20
  near(b.cargo, 8195 * 1.2);         // TEX 2 desi
  near(b.service, 1099 * 1.2);
  near(b.stopaj, 381.58);            // %1 × KDV hariç
  near(b.payout, 45790 - 9158 - 9834 - 1318.8 - 381.58);
  // KDV mükellefi: kâr = KDV hariç satış − KDV hariç giderler − stopaj − maliyet
  near(b.profit, 38158.33 - 9158 / 1.2 - 8195 - 1099 - 381.58 - 10000);
  near(b.vatDue, 45790 - 38158.33 - (9158 + 9834 + 1318.8) * (1 / 6));
});

test('barem: 350 TL altı ve 10 desiye kadar barem, üstü desi tarifesi; termin şartı ücreti değiştirir', () => {
  const cfg = m.cleanConfig({});
  assert.equal(m.cargoNet(19999, 1, cfg).net, 3874);
  assert.equal(m.cargoNet(20000, 1, cfg).net, 7041);
  assert.equal(m.cargoNet(34999, 10, cfg).net, 7041);
  assert.equal(m.cargoNet(35000, 1, cfg).net, 8195);
  assert.equal(m.cargoNet(10000, 11, cfg).net, 17342);
  assert.equal(m.cargoNet(10000, 1, m.cleanConfig({ fast: false })).net, 7333);
  assert.equal(m.cargoNet(10000, 31, cfg).net, null);
  assert.equal(m.cargoNet(10000, 31, m.cleanConfig({ cargo_own: true, cargo_own_kurus: 5000 })).net, 5000);
});

test('aynı kâr: Trendyol fiyatı kendi kanalınızdaki net kârı bırakır, en düşük uygun fiyat seçilir, yuvarlama hedefi bozmaz', () => {
  for (const [cost, price, desi] of [[10000, 25000, 2], [3000, 9000, 1], [3000, 12000, 1], [40000, 120000, 12], [500, 3000, 1]]) {
    for (const rounding of ['90', 'tl', 'none']) {
      const r = m.quote({ cost, price, desi, goal: 'same' }, { rounding });
      assert.ok(r.at.net >= r.direct.net, `${cost}/${price}: ${r.at.net} < ${r.direct.net}`);
      if (rounding === '90') assert.equal(r.price % 100, 90);
      if (rounding === 'tl') assert.equal(r.price % 100, 0);
      // bir kuruş altı hedefin altında kalır (tam çözüm en düşük fiyattır)
      const below = m.breakdown(r.exact - 1, { cost, desi, commission: 20, cfg: m.cleanConfig({ rounding }) });
      assert.ok(below.net < r.direct.net + 1);
    }
  }
});

test('barem eşiği: daha ucuz barem aralığında hedef tutuyorsa üst aralığa çıkılmaz', () => {
  const r = m.quote({ cost: 3000, price: 9000, desi: 1, goal: 'same' }, {});
  assert.ok(r.price < 20000);
  assert.equal(r.at.barem, true);
});

test('hedef marj, hedef tutar ve elle fiyat', () => {
  const a = m.quote({ cost: 10000, price: 25000, desi: 2, goal: 'margin', target: 25 }, { rounding: 'none' });
  near(a.at.net / a.at.base * 100, 25, 0.05);
  const b = m.quote({ cost: 10000, price: 25000, desi: 2, goal: 'profit', target: 5000 }, { rounding: 'none' });
  near(b.at.net, 5000, 1);
  const c = m.quote({ cost: 10000, price: 25000, desi: 2, goal: 'price', list_price: 30000 }, {});
  assert.equal(c.price, 30000);
  assert.ok(c.breakeven > 0 && c.breakeven < 30000);
  near(m.breakdown(c.breakeven, { cost: 10000, desi: 2, commission: 20, cfg: m.cleanConfig({}) }).profit, 0, 2);
});

test('KDV mükellefi değil, stopaj mahsubu, iade, reklam ve gelir vergisi hesaba girer', () => {
  const base = { cost: 10000, desi: 2, commission: 20 };
  const off = m.breakdown(40000, { ...base, cfg: m.cleanConfig({ kdv_payer: false }) });
  assert.equal(off.vatOut, 0); assert.equal(off.inVat, 0);
  near(off.profit, 40000 - 8000 - 9834 - 1318.8 - 400 - 10000);
  const mahsup = m.breakdown(40000, { ...base, cfg: m.cleanConfig({ stopaj_offset: true }) });
  const normal = m.breakdown(40000, { ...base, cfg: m.cleanConfig({}) });
  near(mahsup.profit - normal.profit, normal.stopaj);
  const ret = m.breakdown(40000, { ...base, cfg: m.cleanConfig({ return_rate: 10 }) });
  near(normal.profit - ret.profit, (9834 * 2 + 1318.8) * 0.1 / 1.2);
  const tax = m.breakdown(40000, { ...base, cfg: m.cleanConfig({ income_tax: 20 }) });
  near(tax.net, normal.profit * 0.8);
  const imp = m.quote({ cost: 10000, price: 25000, desi: 2, goal: 'same' }, { commission: 60, ad_rate: 45 });
  assert.equal(imp.price, null);
  assert.ok(imp.warnings.length);
});

test('ayar temizliği: boş değer varsayılan, sınır dışı değer reddedilir', () => {
  assert.deepEqual(m.cleanConfig({}), m.cleanConfig(null));
  assert.equal(m.cleanConfig({ commission: '' }).commission, 20);
  assert.equal(m.cleanConfig({ commission: 99 }).commission, 20);
  assert.equal(m.cleanConfig({ commission: '18,5' }).commission, 18.5);
  assert.equal(m.cleanConfig({ carrier: 'yok' }).carrier, 'tex');
  assert.equal(m.cleanProduct({}), null);
  assert.deepEqual(m.cleanProduct({ commission: 18, desi: '', price_kurus: 39990 }), { commission: 18, desi: null, price_kurus: 39990 });
});

test('program: ürüne kayıt, ayarlar, fiyat listesi ve Trendyol siparişinin kesintisi', async () => {
  const db = await Database.open(null);
  assert.ok(db.value('SELECT MAX(version) FROM schema_migrations') >= 17);
  const api = createServices(db);
  const p = api['products.save']({ name: 'Vazo', price_kurus: 25000, weight_g: 100, print_minutes: 120, width_mm: 200, depth_mm: 200, height_mm: 250 });
  const q0 = api['market.quote']({ product_id: p.id });
  assert.equal(q0.desi, Math.ceil((22 * 22 * 27) / 3000)); // ölçü + 2 cm ambalaj payı
  assert.equal(q0.product.desi_guess, true);
  api['market.saveProduct']({ id: p.id, commission: 18, desi: 3, price_kurus: 39990 });
  assert.deepEqual(api['products.get'](p.id).trendyol, { commission: 18, desi: 3, price_kurus: 39990 });
  const again = api['products.save']({ ...api['products.get'](p.id), name: 'Vazo 2' }); // form kaydı Trendyol bilgisini korur
  assert.equal(api['products.get'](again.id).trendyol.price_kurus, 39990);
  const q = api['market.quote']({ product_id: p.id });
  assert.equal(q.commission, 18); assert.equal(q.desi, 3);
  const cfg = api['market.saveConfig']({ commission: 21, carrier: 'aras', rounding: 'tl', bogus: 1 });
  assert.equal(cfg.bogus, undefined);
  assert.equal(api['market.config']().carrier, 'aras');
  const [row] = api['market.products']();
  assert.equal(row.markets.trendyol.commission, 18); assert.equal(row.markets.trendyol.price_kurus % 100, 0); assert.equal(row.markets.trendyol.listed_kurus, 39990);
  // Trendyol siparişi: komisyon + hizmet bedeli + stopaj kârdan düşer (ürüne kayıtlı %18, ayardaki %21 değil); diğer kanalda ayardaki komisyon
  const ty = api['orders.get'](api['orders.create']({ customer: { first_name: 'A' }, channel: 'Trendyol', items: [{ product_id: p.id, qty: 1 }] }).id);
  const fees = m.orderFees(25000, api['market.config'](), { units: [{ price: 25000, qty: 1, commission: 18 }] });
  assert.equal(fees.fee, Math.round(4500 + 1318.8 + 208.33));
  assert.equal(ty.channel, 'Trendyol'); assert.equal(ty.commission_kurus, fees.fee); assert.equal(ty.commission_rate, fees.rate);
  const ig = api['orders.get'](api['orders.create']({ customer: { first_name: 'B' }, items: [{ product_id: p.id, qty: 1 }] }).id);
  assert.equal(ig.channel, 'Instagram'); assert.equal(ig.commission_kurus, 0);
  api['orders.editItems']({ id: ty.id, items: [{ id: ty.items[0].id, product_id: p.id, qty: 2, unit_price_kurus: 25000 }] });
  assert.equal(api['orders.get'](ty.id).commission_kurus, m.orderFees(50000, api['market.config'](), { units: [{ price: 25000, qty: 2, commission: 18 }] }).fee);
  const t = api['reports.table']({ type: 'kanallar', from: '2000-01-01', to: '2100-01-01' });
  assert.deepEqual(t.rows.map((r) => r[0]).sort(), ['Instagram', 'Trendyol']);
  assert.equal(api['reports.table']({ type: 'pazaryeri', from: '2026-01-01', to: '2026-01-01' }).rows.length, 1);
});
