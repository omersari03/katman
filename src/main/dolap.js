'use strict';
// Dolap'ın kesintileri (0.24.0). Hesabın kendisi market.js'tedir; burada yalnız Dolap'a özgü tarife ve kurallar var.
// Para KURUŞ; bütün tutarlara KDV dahildir.
//
// Kaynak: Dolap Üyelik Sözleşmesi (dolap.com/kullanici-sozlesmesi, md. 7.1 ve Ek-2) ve Dolap Yardım Merkezi; 23.12.2026'da okundu.
// - Satıcı komisyonu ürünün KDV dahil fiyatından: 100 TL altı sabit 20 TL; 100–9.999 TL arası profesyonel satıcı %18, bireysel %15;
//   10.000 TL ve üstü sabit 2.000 TL. Yalnız tamamlanan siparişten kesilir.
// - Kargo: 250 TL altını alıcı öder; 250–399 TL paylaşılır (alıcı her boyda 29,99 TL); 400 TL ve üstünü satıcı öder.
//   Ücret paketin gerçek desisine göredir (küçük < 2, orta < 6, büyük ≥ 6). Seçilen kargo firmasının ek ücreti her durumda satıcıdandır.
// - Alıcı hizmet bedeli (15 TL / %5 / %10) alıcıdan alınır, satıcının kazancından düşmez. İade kargosu da onun içindedir.
// - 01.01.2027'de yürürlüğe giren değişiklik protokolü komisyonu ve kargo tablosunu değiştirmiyor; "Ürüne Özel Komisyon" ve "Süper Satıcı" kalkıyor.

const TARIFF_DATE = '2026-12-23';
const SELLERS = { pro: 18, bireysel: 15 };

const FIXED_LOW = { below: 10000, fee: 2000 };
const FIXED_HIGH = { from: 1000000, fee: 200000 };
const SHARED_FROM = 25000;  // 250 TL: kargo paylaşılmaya başlar
const SELLER_FROM = 40000;  // 400 TL: kargonun tamamı satıcıda

const SIZES = [
  { name: 'Küçük paket', range: '0–1,99 desi', max: 2, under: 3999, shared: 2999, seller: 5099 },
  { name: 'Orta paket', range: '2–5,99 desi', max: 6, under: 13599, shared: 10599, seller: 13599 },
  { name: 'Büyük paket', range: '6 desi ve üstü', max: Infinity, under: 19999, shared: 16999, seller: 19999 },
];
const BUYER_SHARE = 2999;
const BIG_BASE = 19999;

// extra: [küçük, orta] pakette firmanın ek ücreti; col: büyük paket tablosundaki sütunu
const CARRIERS = {
  tex_sube: { name: 'Trendyol Express (esnaf noktası / şube)', extra: [0, 0], col: 5 },
  surat: { name: 'Sürat Kargo', extra: [0, 0], col: 1 },
  ptt: { name: 'PTT Kargo', extra: [0, 0], col: 3 },
  aras: { name: 'Aras Kargo', extra: [1300, 1400], col: 2 },
  tex_ev: { name: 'Trendyol Express (adresten alma)', extra: [2500, 2500], col: 4 },
  dhl: { name: 'DHL eCommerce', extra: [5000, 6100], col: 0 },
  yurtici: { name: 'Yurtiçi Kargo', extra: [6700, 6800], col: 6 },
};
// Büyük paket: firmanın desi fiyatı 199,99 TL'yi aşarsa aradaki fark ek ücrettir.
// Desi alt sınırı → [DHL, Sürat, Aras, PTT, TEX evden, TEX esnaf/şube, Yurtiçi]
const BIG = {
  6: [18611, 12649, 11530, 10500, 12576, 10140, 18112],
  7: [19667, 13556, 12228, 11035, 13247, 10811, 20484],
  8: [20723, 14447, 13611, 12397, 14578, 12142, 21270],
  9: [22043, 15354, 14999, 13763, 15914, 13478, 22590],
  10: [22967, 16245, 16783, 15811, 17658, 15222, 23587],
  11: [24023, 16804, 17341, 16650, 18244, 15808, 25116],
  12: [25343, 17545, 18159, 17549, 18955, 16519, 26695],
  13: [26663, 18269, 19036, 18451, 19800, 17364, 27536],
  14: [27983, 18994, 19909, 19350, 20641, 18205, 29694],
  15: [28115, 19720, 20780, 20248, 21480, 19044, 31278],
  16: [31943, 20852, 21653, 21146, 22320, 19884, 32173],
  17: [33659, 21986, 22526, 22045, 23231, 20795, 33960],
  18: [35903, 23134, 23578, 22944, 24336, 21900, 35645],
  19: [37883, 24267, 24702, 23846, 25393, 22957, 36385],
  20: [39995, 25188, 25822, 24745, 26314, 23878, 37170],
  21: [43295, 26357, 26977, 25644, 27439, 25003, 39277],
  22: [45407, 27391, 27983, 26544, 28412, 25976, 40490],
  23: [48971, 28425, 28898, 27443, 29294, 26858, 42018],
  24: [52271, 29458, 29810, 28340, 30172, 27736, 42859],
  25: [55307, 30493, 30725, 29242, 31052, 28616, 45750],
  26: [58871, 33265, 31640, 30140, 31933, 29497, 50017],
  27: [62171, 34328, 32553, 31040, 32813, 30377, 52384],
  28: [65471, 35377, 33466, 31939, 33691, 31255, 54757],
  29: [68771, 36426, 34380, 32838, 34571, 32135, 56653],
  30: [72071, 37475, 34380, 33664, 34843, 32407, 57233],
};
const MAX_DESI = 30;

const DEFAULTS = { seller: 'pro', commission: SELLERS.pro, carrier: 'tex_sube', free_cargo: false, cargo_own: false, cargo_own_kurus: 0, return_rate: 0, ad_rate: 0, offer_rate: 0 };

function clean(o, { num, bool }) {
  const seller = SELLERS[o.seller] ? o.seller : DEFAULTS.seller;
  return {
    seller,
    commission: num(o.commission, 0, 60, SELLERS[seller]),
    carrier: CARRIERS[o.carrier] ? o.carrier : DEFAULTS.carrier,
    free_cargo: bool(o.free_cargo, DEFAULTS.free_cargo),
    cargo_own: bool(o.cargo_own, DEFAULTS.cargo_own),
    cargo_own_kurus: Math.round(num(o.cargo_own_kurus, 0, 1000000, 0)),
    return_rate: num(o.return_rate, 0, 90, 0),
    ad_rate: num(o.ad_rate, 0, 90, 0),
    offer_rate: num(o.offer_rate, 0, 30, 0), // alıcı en çok %30 indirim teklif edebilir
  };
}

const sizeOf = (desi) => SIZES.findIndex((s) => desi < s.max);

/** Kargo (KDV dahil): seller = satıcının kazancından düşen, buyer = alıcının sepette ödediği */
function cargo(P, desi, cfg) {
  if (cfg.cargo_own) return { seller: cfg.cargo_own_kurus, buyer: null, label: 'kendi yazdığınız tutar' };
  const i = sizeOf(desi);
  const s = SIZES[i];
  const c = CARRIERS[cfg.carrier];
  let extra = c.extra[i];
  if (i === 2) {
    const row = BIG[Math.floor(desi)];
    if (!row) return { seller: null, buyer: null, label: `${desi} desi: tarife ${MAX_DESI} desiye kadar` };
    extra = Math.max(0, row[c.col] - BIG_BASE);
  }
  const [mine, buyer, who] = P < SHARED_FROM ? (cfg.free_cargo ? [s.under, 0, 'satıcı öder'] : [0, s.under, 'alıcı öder'])
    : P < SELLER_FROM ? [s.shared, BUYER_SHARE, 'paylaşılır'] : [s.seller, 0, 'satıcı öder'];
  return { seller: mine + extra, buyer, extra, size: i, label: `${s.name.toLocaleLowerCase('tr')}, ${who}${extra ? ', firma ek ücreti dahil' : ''}` };
}

const commissionOf = (P, rate) => (P < FIXED_LOW.below ? { comm: FIXED_LOW.fee, fixed: true } : P >= FIXED_HIGH.from ? { comm: FIXED_HIGH.fee, fixed: true } : { comm: (P * rate) / 100, fixed: false });

const buyerFee = (P) => (P < 10000 ? 1500 : P < 50000 ? P * 0.05 : P * 0.1);

/** P (KDV dahil, kuruş) fiyatla bir satışın Dolap kesintileri */
function fees(P, { desi, commission, cfg }) {
  const c = commissionOf(P, commission);
  const k = cargo(P, desi, cfg);
  return {
    comm: c.comm, commFixed: c.fixed, cargo: k.seller, cargoLabel: k.label, service: 0,
    returnCost: k.seller || 0, // iadede komisyon alınmaz, dönüş kargosu alıcı hizmet bedelinden karşılanır; gidiş kargosu satıcıda kalır
    buyerFee: buyerFee(P), buyerCargo: k.buyer,
  };
}

// Paket bir küçük boya inerse kargodan ne kadar düşer (alıcı ve satıcı payı birlikte)
function pack(P, desi, cfg) {
  const i = sizeOf(desi);
  if (cfg.cargo_own || i < 1) return null;
  const sum = (d) => { const k = cargo(P, d, cfg); return k.seller === null ? null : k.seller + k.buyer; };
  const now = sum(desi); const next = sum(SIZES[i - 1].max - 0.01);
  return now === null || now <= next ? null : { name: SIZES[i].name, below: SIZES[i - 1].max, save: now - next };
}

function warnings(desi, cfg) {
  if (cfg.cargo_own) return [];
  if (desi >= MAX_DESI + 1) return [`${Math.floor(desi)} desi için tarife yok (${MAX_DESI} desiye kadar). Ayarlarda "Kargo payımı kendim yazayım" seçip tutarı girin.`];
  if (desi > 10 && cfg.carrier === 'tex_sube') return ['Trendyol Express esnaf noktası en çok 10 desi alır; paketi şubeye bırakın veya başka firma seçin.'];
  return [];
}

module.exports = {
  key: 'dolap', name: 'Dolap', tariff_date: TARIFF_DATE, DEFAULTS, SELLERS, CARRIERS, SIZES, clean, fees, cargo, pack, warnings, orderService: () => 0, commissionOf,
  edges: [FIXED_LOW.below, SHARED_FROM, SELLER_FROM, FIXED_HIGH.from], // kesintinin sıçradığı fiyatlar
  carrierList: () => Object.entries(CARRIERS).map(([k, c]) => [k, `${c.name}: ${c.extra[0] ? `küçük +${c.extra[0] / 100} ₺, orta +${c.extra[1] / 100} ₺` : 'ek ücret yok'}`]),
};
