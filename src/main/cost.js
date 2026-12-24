'use strict';
// 3D baskı maliyet motoru. Saf fonksiyonlar: veritabanına dokunmaz, test edilebilir.
// Girdi ve çıktılarda para birimi KURUŞ'tur; her bileşen ayrı yuvarlanır ve toplam,
// gösterilen bileşenlerin toplamına birebir eşittir.

const r = (x) => Math.round(Number(x) || 0);
const n = (x) => (x === null || x === undefined || x === '' ? 0 : Number(x) || 0);

/** Aylık sabit giderler (kira, internet, muhasebe…): [{ name, kurus }]. Ayarda JSON metin olarak durur; bozuk satır atılır. */
function fixedCosts(v) {
  let list = v;
  if (typeof v === 'string') { try { list = JSON.parse(v || '[]'); } catch (_) { list = []; } }
  return (Array.isArray(list) ? list : [])
    .map((x) => ({ name: String((x && x.name) || '').trim().slice(0, 60), kurus: Math.max(0, r(x && x.kurus)) }))
    .filter((x) => x.name || x.kurus);
}
/** Bir baskı saatine düşen sabit gider (kuruş): aylık toplam ÷ ayda baskı yapılan saat. Saat girilmediyse dağıtılamaz. */
function overheadHour(s) {
  const hours = n(s.monthly_print_hours);
  return hours > 0 ? fixedCosts(s.fixed_costs).reduce((a, x) => a + x.kurus, 0) / hours : 0;
}

/**
 * @param {object} p ürün parametreleri
 *   weight_g, support_g, waste_g, print_minutes, power_w, labor_minutes,
 *   extras_kurus, packaging_kurus, fail_rate (%), filament_price_kg_kurus
 * @param {object} s ayarlar
 *   electricity_kwh_kurus, machine_hour_kurus (amortisman), maintenance_hour_kurus (bakım), labor_hour_kurus,
 *   default_power_w, default_fail_rate, fixed_costs + monthly_print_hours (sabit gider payı)
 */
function computeUnitCost(p, s) {
  const grams = n(p.weight_g) + n(p.support_g) + n(p.waste_g);
  const hours = n(p.print_minutes) / 60;
  const powerW = p.power_w === null || p.power_w === undefined || p.power_w === '' ? n(s.default_power_w) : n(p.power_w);
  const failRate = p.fail_rate === null || p.fail_rate === undefined || p.fail_rate === '' ? n(s.default_fail_rate) : n(p.fail_rate);

  const filament = r((grams / 1000) * n(p.filament_price_kg_kurus));
  const electricity = r((powerW / 1000) * hours * n(s.electricity_kwh_kurus));
  const machine = r(hours * n(s.machine_hour_kurus));
  const maintenance = r(hours * n(s.maintenance_hour_kurus));
  const overhead = r(hours * overheadHour(s));
  const labor = r((n(p.labor_minutes) / 60) * n(s.labor_hour_kurus));
  const extras = r(p.extras_kurus);
  const packaging = r(p.packaging_kurus);
  // Tahmini fire karşılığı: başarısız baskıda kaybedilen filament+enerji+makine+bakım payı.
  // Gerçekleşen fireler ayrıca kaydedilir; bu yalnızca tahmindir (iki kez sayılmaz).
  const failReserve = r(((filament + electricity + machine + maintenance) * failRate) / 100);

  const total = filament + electricity + machine + maintenance + overhead + labor + extras + packaging + failReserve;
  return {
    grams,
    hours,
    power_w: powerW,
    fail_rate: failRate,
    filament,
    electricity,
    machine,
    maintenance,
    overhead,
    labor,
    extras,
    packaging,
    fail_reserve: failReserve,
    total,
  };
}

/**
 * Fiyat analizi. Kâr marjı = kâr / satış fiyatı (maliyet üzerine ekleme oranı DEĞİL).
 * @param {number} unitCost üretim maliyeti (kuruş)
 * @param {number} price satış fiyatı (kuruş)
 * @param {number} commissionRate satış fiyatı üzerinden komisyon %
 * @param {number} targetMargin satış fiyatı üzerinden hedef marj %
 * @param {object} sale satışa özel giderler: fee (sipariş başına işlem ücreti), shipping (satıcının ödediği kargo payı), kuruş;
 *   vat (fiyatın içindeki KDV %), income_tax (kâr üzerinden %). KDV varsa marj KDV hariç fiyat üzerindendir.
 */
function priceAnalysis(unitCost, price, commissionRate = 0, targetMargin = 0, sale = {}) {
  const c = n(commissionRate) / 100;
  const m = n(targetMargin) / 100;
  const v = 1 / (1 + n(sale.vat) / 100); // KDV hariç pay
  const t = n(sale.income_tax) / 100;
  const fee = r(sale.fee);
  const shipping = r(sale.shipping);
  const fixed = n(unitCost) + fee + shipping;
  const commission = r(n(price) * c);
  const base = r(n(price) * v);
  const vat = n(price) - base;
  const totalCost = fixed + commission;
  const before = base - totalCost;
  const tax = before > 0 ? r(before * t) : 0;
  const profit = before - tax;
  const margin = base > 0 ? (profit / base) * 100 : 0;
  const markup = n(unitCost) > 0 ? ((n(price) - n(unitCost)) / n(unitCost)) * 100 : 0;
  // v: fiyatın KDV hariç payı, t: gelir vergisi, G: birim maliyet + işlem ücreti + kargo payı (KDV ve vergi yoksa v = 1, t = 0)
  // Başabaş: vP - cP = G  =>  P = G / (v - c)
  const breakeven = v - c > 1e-9 ? Math.ceil(fixed / (v - c)) : null;
  // Hedef marj: (1-t)(vP - cP - G) = m·vP  =>  P = (1-t)G / ((1-t)(v - c) - m·v)
  const left = (1 - t) * (v - c) - m * v;
  const suggested = left > 1e-9 ? Math.ceil((((1 - t) * fixed) / left).toFixed(6)) : null;
  return { commission, fee, shipping, vat, tax, total_cost: totalCost, profit, margin, markup, breakeven, suggested };
}

module.exports = { computeUnitCost, priceAnalysis, fixedCosts, overheadHour };
