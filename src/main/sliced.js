'use strict';
// Ürünün tablaları: products.sliced alanındaki JSON (0.20.2). Tabla tabla gram, renk ve süre; dosyadan okunur veya elle girilir
// (manual). Dilimleyicinin ilk değerleri (grams0 / minutes0) ve kullanıcının seçimleri de durur; dosya olmadan yeniden düzenlenir.
const ROLES = ['ana', 'renk', 'destek'];
const SOURCES = ['dosya', 'program', 'tahmin']; // dilimlenmiş dosyadan / Bambu Studio'ya hesaplatıldı / tahmin
const text = (v) => (v === null || v === undefined || v === '' ? null : String(v).slice(0, 200));
const amount = (v) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.min(Math.round(x * 100) / 100, 1e6) : 0; };
const index = (v) => { const x = Number(v); return Number.isInteger(x) && x > 0 && x < 1e4 ? x : null; };
const arr = (v) => (Array.isArray(v) ? v.slice(0, 200) : []);

// Saklanan özgün dosyalar ("modeller" klasöründe içerik özetiyle); aynı dosya bir kez
const files = (v) => {
  const ok = arr(v).filter((f) => f && /^[a-f0-9]{64}\.(3mf|gcode|gco|g)$/.test(f.file || ''));
  return [...new Map(ok.map((f) => [f.file, { name: text(f.name) || f.file, file: f.file }])).values()];
};

// Tahmini tablanın arka planda nasıl hesaplanacağı: dosya + dosyadaki tabla no (proje) veya yön ve destek (tek model). n: çarpan
const calcOf = (c) => (c && /^[a-f0-9]{64}\.(stl|3mf|step|stp)$/.test(c.file || '') ? {
  file: c.file, plate: index(c.plate), n: Math.min(999, Math.max(1, Math.round(amount(c.n)))),
  ...(index(c.plate) ? {} : { rotate: /^[\w-]{1,8}$/.test(c.rotate || '') ? c.rotate : 'none', support: !!c.support }),
} : null);

// Yalnız bilinen alanlar, beklenen türde alınır; tabla yoksa null döner
function clean(v) {
  if (!v || typeof v !== 'object') return null;
  const plates = arr(v.plates).filter((p) => p && index(p.index)).map((p) => {
    const s = p.settings || {};
    return {
      index: index(p.index), name: text(p.name), manual: !!p.manual, minutes: Math.round(amount(p.minutes)), minutes0: Math.round(amount(p.minutes0)),
      qty: Math.min(999, Math.max(1, Math.round(amount(p.qty)))), source: SOURCES.includes(p.source) ? p.source : null, dims: arr(p.dims).length === 3 ? arr(p.dims).map(amount) : null,
      model: /^[a-f0-9]{64}\.(stl|3mf|step|stp)$/.test(p.model || '') ? p.model : null, // tablanın geldiği model (stl_parts içindeki dosya)
      ...(p.source === 'tahmin' && calcOf(p.calc) ? { calc: calcOf(p.calc) } : {}),
      total_g: amount(p.total_g), total0: amount(p.total0), wipe_g: amount(p.wipe_g) || null, objects: Math.round(amount(p.objects)) || null,
      image: /^[\w-]+\.(png|jpe?g|webp)$/i.test(p.image || '') ? p.image : null,
      settings: {
        layer_mm: amount(s.layer_mm) || null, nozzle_mm: amount(s.nozzle_mm) || null, infill: text(s.infill),
        support: typeof s.support === 'boolean' ? s.support : null, height_mm: amount(s.height_mm) || null,
      },
      filaments: arr(p.filaments).filter((f) => f && index(f.index)).map((f) => ({
        index: index(f.index), grams: amount(f.grams), grams0: amount(f.grams0), type: text(f.type), name: text(f.name), vendor: text(f.vendor),
        color: /^#[0-9a-f]{6}$/i.test(f.color || '') ? f.color : null, support: !!f.support,
      })),
    };
  });
  if (!plates.length) return null;
  const has = new Set(plates.map((p) => p.index));
  const picked = arr(v.picked).map(index).filter((i) => has.has(i));
  return {
    // ayri: her tabla kendi başına satılan ve üretilen ürün; parca: tablalar tek ürünün parçaları (0.23.0 öncesi kayıtlar)
    mode: plates.length < 2 ? null : v.mode === 'ayri' ? 'ayri' : 'parca',
    file: text(v.file), files: files(v.files), generator: text(v.generator), printer: text(v.printer), unsliced: arr(v.unsliced).map(index).filter(Boolean), plates,
    picked: picked.length ? [...new Set(picked)] : [...has], qty: Math.max(1, Math.round(amount(v.qty))), img: has.has(index(v.img)) ? index(v.img) : null,
    map: arr(v.map).filter((m) => m && index(m.index)).map((m) => ({ index: index(m.index), filament_id: Number.isInteger(m.filament_id) ? m.filament_id : null, role: ROLES.includes(m.role) ? m.role : 'renk' })),
  };
}

// Üretim hattı için tabla listesi: yalnız hesaba katılan tablalar, gramlar stok filamentleriyle. Tek tablalı üründe null.
// extras: ürünün ek malzemeleri; sırası tablalardaki renk sırasıyla aynıdır, formda filamenti değiştirilmişse o geçerlidir.
// variant: varyasyonun renk listesi (extras ile aynı sırada, boş = ürünün kendi filamenti). mainId: işin ana filamenti.
// only: yalnız bu tablalar basılacak (üretime verirken seçilir).
function jobPlates(s, { only = null, ...opts } = {}) {
  const list = pickedPlates(s);
  return list.length < 2 ? null : list.filter((p) => !only || only.includes(p.index)).map(plateReader(s, opts));
}
const pickedPlates = (s) => (s && Array.isArray(s.plates) ? s.plates.filter((p) => s.picked.includes(p.index)) : []);
// Tek tabla (ayrı ürün): gram ve renkler o tablanınki; tabla kayıtta yoksa null
function onePlate(s, index, opts = {}) {
  const p = s && Array.isArray(s.plates) ? s.plates.find((x) => x.index === Number(index)) : null;
  return p ? { ...plateReader(s, opts)(p), qty: p.qty || 1, dims: p.dims || null } : null;
}
// Tablayı stok filamentleriyle okuyan işlev
function plateReader(s, { extras = [], variant = null, mainId = null }) {
  const list = pickedPlates(s);
  const used = new Set(list.flatMap((p) => p.filaments.filter((f) => f.grams > 0).map((f) => f.index)));
  const main = s.map.find((m) => m.role === 'ana');
  // Ana filamentle aynı stok filamentine eşlenen renk, ürün formunda da ana filamente sayılır
  const own = s.map.filter((m) => used.has(m.index) && m.role !== 'ana' && !(main && m.role === 'renk' && m.filament_id === main.filament_id));
  const slots = [...own.filter((m) => m.role === 'renk'), ...own.filter((m) => m.role === 'destek')];
  const fil = new Map();
  slots.forEach((m, i) => {
    const same = slots.length === extras.length && extras[i].role === m.role;
    const k = same ? i : extras.findIndex((x) => x.filament_id === m.filament_id && x.role === m.role);
    const id = k >= 0 ? (Array.isArray(variant) && variant[k]) || extras[k].filament_id : m.filament_id;
    if (id) fil.set(m.index, { filament_id: Number(id), role: m.role });
  });
  const r2 = (x) => Math.round(x * 100) / 100;
  return (p) => {
    const mats = new Map();
    for (const f of p.filaments) {
      if (!(f.grams > 0)) continue;
      const m = fil.get(f.index) || { filament_id: mainId, role: 'ana' };
      const k = `${m.role}|${m.filament_id}`;
      mats.set(k, { ...m, grams: r2((mats.has(k) ? mats.get(k).grams : 0) + f.grams) });
    }
    const materials = [...mats.values()];
    return { index: p.index, name: p.name, image: p.image, minutes: p.minutes, grams: r2(materials.reduce((a, m) => a + m.grams, 0)), materials };
  };
}

module.exports = { clean, jobPlates, onePlate, pickedPlates };
