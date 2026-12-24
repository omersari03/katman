'use strict';
// Pazar yeri fiyat ve kârlılık hesabı: Trendyol (0.22.0) ve Dolap (0.24.0). Saf fonksiyonlar; para KURUŞ, oranlar yüzde.
// Hesap ortaktır; pazar yerleri yalnız kesinti kurallarında ayrılır (TRENDYOL burada, Dolap dolap.js'te).
//
// Trendyol kesintileri (Trendyol Satıcı Bilgi Merkezi ve 2026 tarifeleri):
// - Komisyon: KDV dahil satış fiyatı × kategori oranı. Oranın içinde %20 KDV vardır; ayrıca KDV eklenmez.
// - Platform hizmet bedeli: gönderi başına 10,99 TL + KDV ("Bugün Kargoda" şartını sağlayan gönderide 4,99 TL + KDV).
// - Kargo (anlaşmalı, KDV hariç): sepet 350 TL altında ve paket en çok 10 desiyse barem ücreti, değilse desi tarifesi.
//   Barem: 0–199,99 TL ve 200–349,99 TL. Tablo 1: 1 gün termin / hızlı teslimat şartı sağlanırsa; Tablo 2: sağlanmazsa.
// İkisinde de e-ticaret stopajı: KDV hariç satış tutarının %1'i. Gider değil, peşin vergidir; gelir vergisinden mahsup edilir.
// Tutarlar değişebilir: ayarlardan düzeltilebilir; tarife tarihi ekranda yazar.
const dolap = require('./dolap');

const TARIFF_DATE = '2026-10-05';
const SERVICE_VAT = 20; // komisyon, kargo, hizmet bedeli ve reklam faturalarındaki KDV
const BAREM_LIMITS = [20000, 35000];
const BAREM_MAX_DESI = 10;

// Barem ücretleri (KDV hariç, kuruş): [0–199,99 Tablo 1, 0–199,99 Tablo 2, 200–349,99 Tablo 1, 200–349,99 Tablo 2]
// Desi tarifesi (KDV hariç, kuruş): 0–1, 2, 3 … 30 desi
const CARRIERS = {
  tex: { name: 'Trendyol Express', barem: [3874, 7333, 7041, 7874],
    desi: [8195, 8195, 10020, 10720, 11410, 12560, 13341, 14232, 15064, 16418, 17342, 18220, 19046, 19810, 20603, 21382, 22432, 23382, 24328, 25277, 26334, 27261, 28324, 29335, 30336, 31598, 32776, 33864, 35065, 36055] },
  ptt: { name: 'PTT Kargo', barem: [4041, 7499, 7208, 8041],
    desi: [8195, 8195, 10000, 10560, 11061, 12083, 12917, 13830, 15000, 16984, 17821, 18717, 19616, 20514, 21408, 22304, 23202, 24098, 24997, 25894, 26790, 27687, 28583, 29479, 30377, 31275, 32171, 33067, 33964, 34860] },
  aras: { name: 'Aras Kargo', barem: [4833, 8083, 7916, 8624],
    desi: [8896, 8896, 10084, 10990, 11785, 12839, 13617, 14527, 15360, 16423, 17309, 17947, 18761, 19484, 20203, 21336, 22462, 23595, 24724, 25209, 26480, 27640, 28797, 29826, 30850, 32285, 33594, 34766, 36109, 37134] },
  surat: { name: 'Sürat Kargo', barem: [5458, 8708, 8541, 9249],
    desi: [9554, 9554, 10645, 11640, 12241, 13448, 14361, 15260, 16173, 17086, 18299, 19334, 20111, 20602, 21351, 22073, 23245, 24417, 25575, 26746, 27946, 29036, 30098, 31175, 32237, 33273, 34309, 35345, 36379, 37415] },
  yurtici: { name: 'Yurtiçi Kargo', barem: [8333, 11416, 11333, 11916],
    desi: [12175, 12175, 13256, 13541, 15716, 16475, 18634, 19350, 20550, 21459, 22848, 24284, 25052, 27013, 28454, 29269, 30896, 32429, 33102, 33815, 35733, 36835, 38226, 38991, 41623, 45506, 47659, 49816, 51542, 52070] },
};

const DEFAULTS = {
  commission: 20, service_kurus: 1099, same_day: false, carrier: 'tex', fast: true,
  cargo_own: false, cargo_own_kurus: 0, return_rate: 0, ad_rate: 0,
};
// Satıcının kendi vergi durumu ve yuvarlama tercihi: bütün pazar yerlerinde aynıdır
const SHARED = { vat: 20, kdv_payer: true, stopaj: 1, stopaj_offset: false, income_tax: 0, rounding: '90' };

const num = (v, lo, hi, d) => { if (v === null || v === undefined || String(v).trim() === '') return d; const x = Number(String(v).replace(',', '.')); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
const bool = (v, d) => (v === undefined || v === null || v === '' ? d : v === true || v === 1 || v === '1' || v === 'true');

const cleanShared = (o) => ({
  vat: num(o.vat, 0, 30, SHARED.vat),
  kdv_payer: bool(o.kdv_payer, SHARED.kdv_payer),
  stopaj: num(o.stopaj, 0, 10, SHARED.stopaj),
  stopaj_offset: bool(o.stopaj_offset, SHARED.stopaj_offset),
  income_tax: num(o.income_tax, 0, 60, SHARED.income_tax),
  rounding: ['90', 'tl', 'none'].includes(o.rounding) ? o.rounding : SHARED.rounding,
});
const cleanTrendyol = (o) => ({
  commission: num(o.commission, 0, 60, DEFAULTS.commission),
  service_kurus: Math.round(num(o.service_kurus, 0, 100000, DEFAULTS.service_kurus)),
  same_day: bool(o.same_day, DEFAULTS.same_day),
  carrier: CARRIERS[o.carrier] ? o.carrier : DEFAULTS.carrier,
  fast: bool(o.fast, DEFAULTS.fast),
  cargo_own: bool(o.cargo_own, DEFAULTS.cargo_own),
  cargo_own_kurus: Math.round(num(o.cargo_own_kurus, 0, 1000000, 0)),
  return_rate: num(o.return_rate, 0, 90, 0),
  ad_rate: num(o.ad_rate, 0, 90, 0),
});

/** Ayarlardaki JSON → geçerli değerler (bilinmeyen alan atılır, sınır dışı değer varsayılana döner) */
function cleanConfig(v, market = 'trendyol') {
  const o = v && typeof v === 'object' ? v : {};
  return { ...MARKETS[market].clean(o, { num, bool }), ...cleanShared(o) };
}

/** Ürüne özel değerler (products.trendyol / products.dolap): komisyon, paket desisi, pazar yerindeki fiyat */
function cleanProduct(v) {
  if (!v || typeof v !== 'object') return null;
  const out = {
    commission: v.commission === null || v.commission === '' || v.commission === undefined ? null : num(v.commission, 0, 60, null),
    desi: v.desi === null || v.desi === '' || v.desi === undefined ? null : num(v.desi, 0, 1000, null),
    price_kurus: Number.isInteger(Number(v.price_kurus)) && Number(v.price_kurus) > 0 ? Math.min(Number(v.price_kurus), 1e10) : null,
  };
  // Tabla tabla satılan üründe her tablanın (varyasyonun) kendi fiyatı
  const vs = Object.entries(v.variants && typeof v.variants === 'object' ? v.variants : {}).filter(([k, x]) => Number(k) > 0 && Number.isInteger(Number(x)) && Number(x) > 0).slice(0, 200);
  if (vs.length) out.variants = Object.fromEntries(vs.map(([k, x]) => [Number(k), Math.min(Number(x), 1e10)]));
  const ds = Object.entries(v.variant_desi && typeof v.variant_desi === 'object' ? v.variant_desi : {}).map(([k, x]) => [Number(k), num(x, 0, 1000, null)]).filter(([k, x]) => k > 0 && x > 0).slice(0, 200);
  if (ds.length) out.variant_desi = Object.fromEntries(ds);
  return Object.values(out).some((x) => x !== null) ? out : null;
}

// Paket ölçüsü (cm) → desi: en × boy × yükseklik ÷ 3000, yukarı yuvarlanır
const desiOf = (w, d, h) => (w > 0 && d > 0 && h > 0 ? Math.ceil((w * d * h) / 3000) : null);
// Yuvarlanmamış desi (iki basamak): Dolap'ta paket boyu 2 ve 6 desi sınırında değişir
const desiRaw = (w, d, h) => (w > 0 && d > 0 && h > 0 ? Math.ceil((w * d * h) / 30 - 1e-9) / 100 : null);

/** Sepet tutarına ve desiye göre kargo (KDV hariç). Desi tarifesi 30'a kadardır; üstü için kendi ücretinizi girin. */
function cargoNet(price, desi, cfg) {
  if (cfg.cargo_own) return { net: cfg.cargo_own_kurus, label: 'Kendi kargo ücretiniz' };
  const c = CARRIERS[cfg.carrier];
  const d = Math.max(1, Math.ceil(Number(desi) || 1));
  if (d <= BAREM_MAX_DESI && price < BAREM_LIMITS[1]) {
    const hi = price >= BAREM_LIMITS[0];
    return { net: c.barem[(hi ? 2 : 0) + (cfg.fast ? 0 : 1)], label: `${c.name} barem (${hi ? '200–349,99' : '0–199,99'} TL, ${cfg.fast ? '1 gün termin' : 'termin şartı yok'})`, barem: true };
  }
  if (d > c.desi.length) return { net: null, label: `${d} desi: tarife 30 desiye kadar` };
  return { net: c.desi[d - 1], label: `${c.name}, ${d} desi` };
}

const serviceFee = (cfg) => (cfg.same_day ? 499 : cfg.service_kurus) * (1 + SERVICE_VAT / 100);

const TRENDYOL = {
  key: 'trendyol', name: 'Trendyol', tariff_date: TARIFF_DATE, CARRIERS, clean: cleanTrendyol,
  edges: BAREM_LIMITS, // kesintinin sıçradığı fiyatlar
  fees(P, { desi, commission, cfg }) {
    const cg = cargoNet(P, desi, cfg);
    const cargo = cg.net === null ? null : cg.net * (1 + SERVICE_VAT / 100);
    const service = serviceFee(cfg);
    // İade: komisyon geri döner; gidiş ve dönüş kargosu ile hizmet bedeli satıcıda kalır
    return { comm: (P * commission) / 100, cargo, cargoLabel: cg.label, barem: !!cg.barem, service, returnCost: (cargo || 0) * 2 + service };
  },
  orderService: serviceFee,
  commissionOf: (P, rate) => ({ comm: (P * rate) / 100, fixed: false }),
  warnings: (desi, cfg) => (cargoNet(BAREM_LIMITS[1], desi, cfg).net === null ? [`${Math.ceil(desi)} desi için tarife yok (30 desiye kadar). Ayarlarda "Kendi kargo anlaşmam var" seçip gönderi başı ücreti girin.`] : []),
  pack: () => null,
  carrierList: () => Object.entries(CARRIERS).map(([k, c]) => [k, c.name]),
};
const MARKETS = { trendyol: TRENDYOL, dolap };
const marketKey = (k) => (Object.prototype.hasOwnProperty.call(MARKETS, String(k)) ? String(k) : 'trendyol');

/**
 * P (KDV dahil, kuruş) fiyatla bir satışın dökümü. Yuvarlanmamış değerler döner (fiyat çözümü için).
 * cost: birim üretim maliyeti (programdaki; ambalaj dahil). m: pazar yeri (verilmezse Trendyol).
 */
function breakdown(P, { cost, desi, commission, cfg, m = TRENDYOL }) {
  const k = cfg.vat / 100;
  const sv = 1 + SERVICE_VAT / 100;
  const payer = cfg.kdv_payer;
  const base = payer ? P / (1 + k) : P;                          // KDV hariç satış
  const vatOut = P - base;
  const f = m.fees(P, { desi, commission, cfg });                // komisyon, kargo ve hizmet bedelinin içinde KDV var
  const { comm, cargo, service } = f;
  const stopaj = (base * cfg.stopaj) / 100;
  const returns = f.returnCost * (cfg.return_rate / 100);
  const ad = (P * cfg.ad_rate) / 100;                            // reklam / öne çıkarma (KDV dahil)
  const inVat = payer ? (comm + (cargo || 0) + service + returns + ad) * (1 - 1 / sv) : 0;
  const vatDue = vatOut - inVat;                                 // eksi ise devreden KDV
  const payout = P - comm - (cargo || 0) - service - stopaj;     // pazar yerinin yatıracağı hakediş
  const stopajCost = cfg.stopaj_offset ? 0 : stopaj;
  const profit = P - vatDue - comm - (cargo || 0) - service - stopajCost - returns - ad - cost;
  const tax = profit > 0 ? (profit * cfg.income_tax) / 100 : 0;
  const net = profit - tax;
  return { P, base, vatOut, comm, commFixed: !!f.commFixed, cargo, cargoLabel: f.cargoLabel, barem: !!f.barem, service, stopaj, stopajCost, returns, ad, inVat, vatDue, payout, cost, profit, tax, net,
    margin: base > 0 ? (net / base) * 100 : 0, buyerFee: f.buyerFee ?? null, buyerCargo: f.buyerCargo ?? null };
}

const round = (b) => {
  const r = (x) => (x === null ? null : Math.round(x));
  const o = {};
  for (const [key, v] of Object.entries(b)) o[key] = typeof v === 'number' && key !== 'margin' ? r(v) : v;
  return o;
};

// Doğrudan satış (programdaki fiyat, kendi kanalınız): KDV mükellefiyseniz fiyatın içindeki KDV devlete gider
// fixed: satış başına işlem ücreti + satıcının ödediği kargo payı (Ayarlar → Maliyet)
function directSale(price, { cost, cfg, commission = 0, fixed = 0 }) {
  const base = cfg.kdv_payer ? price / (1 + cfg.vat / 100) : price;
  const comm = (price * commission) / 100;
  const profit = base - comm - fixed - cost;
  const tax = profit > 0 ? (profit * cfg.income_tax) / 100 : 0;
  return { P: price, base, vatOut: price - base, comm, fixed, cost, profit, tax, net: profit - tax, margin: base > 0 ? ((profit - tax) / base) * 100 : 0 };
}

const roundUp = (P, mode) => {
  if (mode === 'tl') return Math.ceil(P / 100) * 100;
  if (mode === '90') return Math.max(90, Math.ceil((P - 90) / 100) * 100 + 90);
  return Math.ceil(P);
};

/**
 * Hedefi tutturan satış fiyatı aralıkları [başlangıç, bitiş). Kesintiler belli fiyatlarda sıçradığı için (kargo eşikleri, sabit komisyon)
 * her fiyat aralığı ayrı çözülür: aralığın içinde kâr fiyatla artar, en düşük uygun kuruş ikiye bölerek bulunur.
 */
function okRanges(ctx, goal) {
  const at = (P) => { const v = goal(breakdown(P, ctx)); return v === null || Number.isNaN(v) ? -Infinity : v; };
  const edges = [1, ...ctx.m.edges, 1e10];
  const out = [];
  for (let i = 0; i + 1 < edges.length; i += 1) {
    const lo = edges[i]; const hi = edges[i + 1];
    const first = at(lo); const last = at(hi - 1);
    if (last < 0 || last <= first) continue; // hedef tutmuyor veya kesintiler fiyattan hızlı artıyor
    let a = lo; let b = hi - 1;
    if (first >= 0) b = lo;
    else while (b - a > 1) { const mid = Math.floor((a + b) / 2); if (at(mid) >= 0) b = mid; else a = mid; }
    const prev = out[out.length - 1];
    if (prev && prev[1] === b) prev[1] = hi; else out.push([b, hi]);
  }
  return out;
}

/**
 * Hedefi tutturan en düşük fiyat. Pazarlık payı varsa bulunan, ilan fiyatıdır: tam fiyattan en yüksek indirime kadar
 * her satışta hedef tutar. Yuvarlama bir eşiği aşıp hedefi bozarsa sonraki aralık denenir.
 */
function solve(ctx, goal) {
  const keep = 1 - (ctx.cfg.offer_rate || 0) / 100;
  let exact = null;
  for (const [from, to] of okRanges(ctx, goal)) {
    const P = Math.ceil(from / keep - 1e-6);
    if (P >= to) continue;
    if (exact === null) exact = P;
    const R = roundUp(P, ctx.cfg.rounding);
    if (R < to) return { exact, price: R };
  }
  return exact === null ? null : { exact, price: exact };
}

/**
 * Hesaplayıcı. q: { market, cost, price (programdaki), desi, commission, goal: 'same'|'margin'|'profit'|'price', target, list_price, direct_commission, direct_fixed }
 * price: ilan fiyatı · at: pazarlık payı kadar indirimle satışın dökümü (pay yoksa ilan fiyatından) · full: pazarlıksız satış
 */
function quote(q, cfgIn) {
  const m = MARKETS[marketKey(q.market)];
  const cfg = cleanConfig(cfgIn, m.key);
  const cost = Math.max(0, Math.round(Number(q.cost) || 0));
  const price = Math.max(0, Math.round(Number(q.price) || 0));
  const commission = num(q.commission, 0, 60, cfg.commission);
  const desi = num(q.desi, 0, 1000, 1) || 1;
  const ctx = { cost, desi, commission, cfg, m };
  const direct = directSale(price, { cost, cfg, commission: num(q.direct_commission, 0, 60, 0), fixed: num(q.direct_fixed, 0, 1e9, 0) });
  const warnings = m.warnings(desi, cfg);
  const goal = q.goal || 'same';
  const target = Number(q.target) || 0;
  const goals = {
    same: (b) => b.net - direct.net,
    margin: (b) => b.net - (b.base * target) / 100,
    profit: (b) => b.net - target,
  };
  const known = (fn) => (b) => (b.cargo === null ? null : fn(b));
  const safe = okRanges(ctx, known((b) => b.profit));
  let result = null;
  let listPrice = null;
  if (goal === 'price') listPrice = Math.max(0, Math.round(Number(q.list_price) || 0)) || null;
  else {
    result = solve(ctx, known(goals[goal]));
    if (result) listPrice = result.price;
    else if (breakdown(m.edges[0], ctx).cargo !== null) warnings.push('Bu ayarlarla hedefi tutturan fiyat yok: kesintiler satış fiyatından hızlı artıyor (komisyon + reklam + stopaj oranlarını kontrol edin).');
  }
  if (goal === 'same' && direct.net < 0) warnings.push('Programdaki fiyatla zaten zarar ediliyor; "aynı kâr" zararı korur. Hedef olarak kâr marjı seçin.');
  const sale = listPrice ? Math.round(listPrice * (1 - (cfg.offer_rate || 0) / 100)) : null;
  const at = sale ? round(breakdown(sale, ctx)) : null;
  if (at && at.cargo === null && !warnings.length) warnings.push('Kargo ücreti hesaplanamadı.');
  // Yazılan fiyat bir eşiği az aşıyorsa eşiğin hemen altında daha çok kalabilir
  let better = null;
  if (at && at.cargo !== null && goal === 'price') {
    for (const e of m.edges.filter((x) => x <= sale)) { const b = round(breakdown(e - 10, ctx)); if (b.net > at.net && (!better || b.net > better.net)) better = { price: e - 10, net: b.net }; }
  }
  return {
    market: m.key, tariff_date: m.tariff_date, carrier: m.CARRIERS[cfg.carrier].name, config: cfg, desi, commission,
    price: listPrice, exact: result ? result.exact : null, breakeven: safe.length ? safe[0][0] : null,
    // Başabaşın üstünde olduğu halde zarar ettiren fiyatlar (kesinti sıçraması)
    loss_ranges: safe.slice(1).map((r, i) => ({ from: safe[i][1], to: r[0] - 1 })),
    at, full: at && sale !== listPrice ? round(breakdown(listPrice, ctx)) : null, better,
    pack: at && at.cargo !== null ? m.pack(at.P, desi, cfg) : null, direct: round(direct), warnings,
  };
}

/**
 * Pazar yeri siparişinin kesintisi (komisyon + hizmet bedeli + stopaj): sipariş kârına "komisyon" olarak yazılır. Kargo ayrıca girilir.
 * units: satırlar [{ price (KDV dahil birim), qty, commission? }]; verilmezse toplam tek üründür.
 */
function orderFees(total, cfgIn, { market = 'trendyol', units = null } = {}) {
  const m = MARKETS[marketKey(market)];
  const cfg = cleanConfig(cfgIn, m.key);
  if (!(total > 0)) return { fee: 0, rate: 0 };
  const list = units && units.length ? units : [{ price: total, qty: 1 }];
  const amount = list.reduce((a, u) => a + u.price * u.qty, 0);
  const comm = list.reduce((a, u) => a + (u.price > 0 ? m.commissionOf(u.price, num(u.commission, 0, 60, cfg.commission)).comm * u.qty : 0), 0);
  const base = cfg.kdv_payer ? amount / (1 + cfg.vat / 100) : amount;
  const fee = Math.min(total, Math.round(comm + m.orderService(cfg) + (cfg.stopaj_offset ? 0 : (base * cfg.stopaj) / 100)));
  return { fee, rate: Math.round((fee / total) * 10000) / 100 };
}

module.exports = { quote, breakdown, cleanConfig, cleanShared, cleanProduct, cargoNet, desiOf, desiRaw, orderFees, marketKey, MARKETS, SHARED, CARRIERS, DEFAULTS, TARIFF_DATE };
