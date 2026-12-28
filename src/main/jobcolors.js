'use strict';
// Baskı renkleri (0.32.0): işin her rengi, üretime verirken veya bitirirken başka filamentle değiştirilebilir.
// Yalnız işin malzeme kopyası değişir; ürünün ve sipariş satırının tanımlı rengi aynı kalır.
// Malzeme: { filament_id, grams, role: 'ana' | 'renk' | 'destek', own? } — own, değiştirilen ek rengin üründeki filamentidir.
// Ana rengin tanımlı filamenti sipariş satırında / üründe durduğu için ayrıca yazılmaz.

// Rengin üründeki yeri; filament değişse de aynı kalır
const slotOf = (m) => `${m.role}|${m.role === 'ana' ? '' : m.own || m.filament_id || ''}`;
// Ekrandaki satırın anahtarı: yer + şu anki filament (aynı renk iki tablada farklı filamentle basılıyor olabilir)
const keyOf = (m) => `${slotOf(m)}|${m.filament_id || ''}`;

function change(m, id) {
  const { own, ...rest } = m;
  const from = own || m.filament_id;
  return { ...rest, filament_id: id, ...(m.role !== 'ana' && from && from !== id ? { own: from } : {}) };
}

// İşin (veya sipariş satırının) malzeme listesi; tek renkliyse yalnız ana filament
function matsOf(t) {
  const list = JSON.parse(t.materials || 'null');
  if (!Array.isArray(list) || !list.length) return [{ role: 'ana', filament_id: t.filament_id || null, grams: 0 }];
  return list.map((m) => (m.role === 'ana' ? { ...m, filament_id: t.filament_id || m.filament_id || null } : m));
}
const mainOf = (mats) => mats.find((m) => m.role === 'ana');

/**
 * t: { filament_id, materials, plates } (JSON alanlı kayıt) → aynı kaydın yeni renkli hâli.
 * colors: [{ key, filament_id }]. fresh: yeni açılan iş, anahtarda yalnız rengin yeri aranır.
 * plate: çok tablalı işte yalnız bu tabla; verilmezse basılmamış bütün tablalar.
 * Listede olmayan bir anahtar gelirse null döner (ekran eski kalmış).
 */
function repaint(t, colors, { fresh = false, plate = null } = {}) {
  const picks = new Map(colors.map((c) => [fresh ? String(c.key).replace(/\|[^|]*$/, '') : String(c.key), Number(c.filament_id)]));
  const seen = new Set();
  const paint = (m) => {
    const k = fresh ? slotOf(m) : keyOf(m);
    if (!picks.has(k)) return m;
    seen.add(k);
    return change(m, picks.get(k));
  };
  const plan = JSON.parse(t.plates || 'null');
  let mats = matsOf(t);
  if (plan) {
    plan.list = plan.list.map((p) => ((plate ? p.index === plate : p.log.length < p.need) ? { ...p, materials: p.materials.map(paint) } : p));
    // Bütün tablalarda aynı olan renk işin kendisine de yazılır (kart, geçmiş, danışman); tablalar ayrı renkteyse iş eski rengini korur
    const now = new Map();
    for (const p of plan.list) for (const m of p.materials) now.set(slotOf(m), !now.has(slotOf(m)) || now.get(slotOf(m)) === m.filament_id ? m.filament_id : null);
    mats = mats.map((m) => (now.get(slotOf(m)) ? change(m, now.get(slotOf(m))) : m));
  } else mats = mats.map(paint);
  if (seen.size < picks.size) return null;
  return { ...t, filament_id: (mainOf(mats) || {}).filament_id || t.filament_id || null, materials: t.materials ? JSON.stringify(mats) : null, plates: plan ? JSON.stringify(plan) : t.plates || null };
}

module.exports = { slotOf, keyOf, matsOf, mainOf, repaint };
