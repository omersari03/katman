'use strict';
// 3D baskı maliyet motoru. Saf fonksiyonlar: veritabanına dokunmaz, test edilebilir.
// Girdi ve çıktılarda para birimi KURUŞ'tur; her bileşen ayrı yuvarlanır ve toplam,
// gösterilen bileşenlerin toplamına birebir eşittir.

const r = (x) => Math.round(Number(x) || 0);
const n = (x) => (x === null || x === undefined || x === '' ? 0 : Number(x) || 0);

/**
 * @param {object} p ürün parametreleri
 *   weight_g, support_g, waste_g, print_minutes, power_w, labor_minutes,
 *   extras_kurus, packaging_kurus, fail_rate (%), filament_price_kg_kurus
 * @param {object} s ayarlar
 *   electricity_kwh_kurus, machine_hour_kurus, labor_hour_kurus,
 *   default_power_w, default_fail_rate
 */
function computeUnitCost(p, s) {
  const grams = n(p.weight_g) + n(p.support_g) + n(p.waste_g);
  const hours = n(p.print_minutes) / 60;
  const powerW = p.power_w === null || p.power_w === undefined || p.power_w === '' ? n(s.default_power_w) : n(p.power_w);
  const failRate = p.fail_rate === null || p.fail_rate === undefined || p.fail_rate === '' ? n(s.default_fail_rate) : n(p.fail_rate);

  const filament = r((grams / 1000) * n(p.filament_price_kg_kurus));
  const electricity = r((powerW / 1000) * hours * n(s.electricity_kwh_kurus));
  const machine = r(hours * n(s.machine_hour_kurus));
  const labor = r((n(p.labor_minutes) / 60) * n(s.labor_hour_kurus));
  const extras = r(p.extras_kurus);
  const packaging = r(p.packaging_kurus);
  // Tahmini fire karşılığı: başarısız baskıda kaybedilen filament+enerji+makine payı.
  // Gerçekleşen fireler ayrıca kaydedilir; bu yalnızca tahmindir (iki kez sayılmaz).
  const failReserve = r(((filament + electricity + machine) * failRate) / 100);

  const total = filament + electricity + machine + labor + extras + packaging + failReserve;
  return {
    grams,
    hours,
    power_w: powerW,
    fail_rate: failRate,
    filament,
    electricity,
    machine,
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
 */
function priceAnalysis(unitCost, price, commissionRate = 0, targetMargin = 0) {
  const c = n(commissionRate) / 100;
  const m = n(targetMargin) / 100;
  const commission = r(n(price) * c);
  const totalCost = n(unitCost) + commission;
  const profit = n(price) - totalCost;
  const margin = n(price) > 0 ? (profit / n(price)) * 100 : 0;
  const markup = n(unitCost) > 0 ? ((n(price) - n(unitCost)) / n(unitCost)) * 100 : 0;
  // Başabaş: P - cP = maliyet  =>  P = maliyet / (1 - c)
  const breakeven = c < 1 ? Math.ceil(n(unitCost) / (1 - c)) : null;
  // Hedef marj: P - cP - maliyet = mP  =>  P = maliyet / (1 - c - m)
  const suggested = c + m < 1 ? Math.ceil(n(unitCost) / (1 - c - m)) : null;
  return { commission, total_cost: totalCost, profit, margin, markup, breakeven, suggested };
}

module.exports = { computeUnitCost, priceAnalysis };
