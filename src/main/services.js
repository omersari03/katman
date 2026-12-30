'use strict';
// İş kuralları katmanı. Arayüz (renderer) yalnızca buradaki fonksiyonları çağırır.
// Her yazma işlemi db.tx() içinde atomik çalışır; hata olursa hiçbir şey kaydedilmez.
const { computeUnitCost, priceAnalysis, fixedCosts, overheadHour } = require('./cost');
const { densityFor } = require('./stl');
const recipe = require('./recipe');
const { clean: slicedClean, jobPlates, onePlate, pickedPlates } = require('./sliced');
const { matsOf } = require('./jobcolors');
const { reasonLabel } = require('./workshop');
const market = require('./market');
const barcode = require('./barcode');
const { createOrderFlow, DONE } = require('./orderflow');

// ---------------------------------------------------------------- yardımcılar
class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };

function nowTs() {
  // Europe/Istanbul saatiyle "YYYY-MM-DD HH:MM:SS"
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).format(new Date()).replace('T', ' ');
}
const today = () => nowTs().slice(0, 10);
function addDays(isoDate, days) {
  const d = new Date(isoDate + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const str = (v) => (v === null || v === undefined ? '' : String(v).trim());
const optStr = (v) => { const s = str(v); return s === '' ? null : s; };
function kurus(v, field, { allowZero = true } = {}) {
  const x = Number(v ?? 0);
  if (!Number.isFinite(x) || !Number.isInteger(x)) fail(`${field}: geçersiz tutar.`);
  if (x < 0 || (!allowZero && x === 0)) fail(`${field}: tutar ${allowZero ? 'negatif olamaz' : 'sıfırdan büyük olmalı'}.`);
  return x;
}
function num(v, field, { min = 0, allowNull = false } = {}) {
  if ((v === null || v === undefined || v === '') && allowNull) return null;
  const x = Number(v ?? 0);
  if (!Number.isFinite(x) || x < min) fail(`${field}: geçersiz değer.`);
  return x;
}
const normPhone = (p) => { const d = str(p).replace(/\D/g, ''); return d ? d.slice(-10) : null; };
const parseJson = (s, d) => { try { return JSON.parse(s); } catch (_) { return d; } };

const STATUSES = [
  { key: 'alindi', label: 'Sipariş alındı' },
  { key: 'tasarim', label: 'Tasarım / onay bekleniyor' },
  { key: 'sirada', label: 'Üretim sırasında' },
  { key: 'uretimde', label: 'Baskıda' },
  { key: 'uretildi', label: 'Üretim tamamlandı' },
  { key: 'son_islem', label: 'Son işlemde' },
  { key: 'kalite', label: 'Kalite kontrolde' },
  { key: 'paketlendi', label: 'Paketlendi' },
  { key: 'kargoda', label: 'Kargoya verildi' },
  { key: 'teslim', label: 'Teslim edildi' },
  { key: 'beklemede', label: 'Beklemeye alındı' },
  { key: 'iptal', label: 'İptal edildi' },
  { key: 'iade', label: 'İade edildi' },
];
const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s.key, s.label]));
const CLOSED = ['teslim', 'iptal', 'iade'];
const NOT_REVENUE = ['iptal', 'iade'];

function checkTransition(from, to) {
  if (!STATUS_LABEL[to]) fail('Geçersiz sipariş durumu.');
  if (from === to) fail('Sipariş zaten bu durumda.');
  if (from === 'iptal') fail('İptal edilmiş sipariş yeniden açılamaz. Gerekirse siparişi kopyalayın.');
  if (from === 'iade') fail('İade edilmiş siparişin durumu değiştirilemez.');
  if (from === 'teslim' && !['iade', 'kargoda'].includes(to)) fail('Teslim edilmiş sipariş yalnızca "İade edildi" durumuna geçebilir; yanlış işaretlendiyse önce "Kargoya verildi" durumuna geri alın.');
  if (to === 'iade' && !['teslim', 'kargoda'].includes(from)) fail('Yalnızca kargoya verilmiş veya teslim edilmiş sipariş iade edilebilir. Teslim öncesi için "İptal" kullanın.');
}

// ---------------------------------------------------------------- servis fabrikası
function createServices(db) {
  const audit = (action, entity, id, detail) =>
    db.run('INSERT INTO audit_logs(action, entity, entity_id, detail, created_at) VALUES (?,?,?,?,?)',
      [action, entity, id ?? null, detail ? JSON.stringify(detail) : null, nowTs()]);

  // ------------------------------------------------------------ ayarlar
  function settingsRaw() {
    const o = {};
    for (const r of db.all('SELECT key, value FROM settings')) o[r.key] = r.value;
    return o;
  }
  function settingsGet() {
    const s = settingsRaw();
    for (const k of ['cargo_companies', 'expense_categories', 'income_categories', 'channels', 'payment_methods', 'non_pl_categories']) {
      s[k] = parseJson(s[k], []);
    }
    s.fixed_costs = fixedCosts(s.fixed_costs);
    return s;
  }
  // Maliyet ayarlarında sayı beklenen alanlar: [ad, üst sınır]
  const COST_NUMBERS = {
    machine_price_kurus: ['Yazıcı alış bedeli'], machine_residual_kurus: ['Yazıcının kalan değeri'], machine_life_hours: ['Yazıcı ömrü'],
    machine_hour_kurus: ['Amortisman'], maintenance_hour_kurus: ['Bakım'], monthly_print_hours: ['Aylık baskı saati', 100000],
    default_labor_minutes: ['Varsayılan işçilik süresi', 100000], default_extras_kurus: ['Etiket ve yardımcı malzeme'],
    sale_fee_kurus: ['İşlem ücreti'], sale_shipping_kurus: ['Kargo payı'], commission_rate: ['Komisyon oranı', 99], target_margin: ['Hedef kâr marjı', 99], default_fail_rate: ['Fire oranı', 100],
  };
  function settingsSet(values) {
    return db.tx(() => {
      for (const [k, v] of Object.entries(values || {})) {
        if (!/^[a-z][a-z0-9_]*$/.test(k)) fail('Geçersiz ayar anahtarı.'); // rakam da olur: slice_flow_mm3s
        if (COST_NUMBERS[k] && str(v)) {
          const [label, max = 1e12] = COST_NUMBERS[k];
          if (!(Number(v) >= 0 && Number(v) <= max)) fail(`${label} geçersiz.`);
        }
        const val = k === 'fixed_costs' ? JSON.stringify(fixedCosts(v)) : Array.isArray(v) ? JSON.stringify(v.map(str).filter(Boolean)) : str(v);
        db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, val]);
      }
      audit('ayar_guncelle', 'settings', null, Object.keys(values || {}));
      return settingsGet();
    });
  }

  function nextNumber(name, prefix, width = 6) {
    const year = Number(today().slice(0, 4));
    db.run('INSERT INTO counters(name, year, value) VALUES (?, ?, 0) ON CONFLICT(name, year) DO NOTHING', [name, year]);
    db.run('UPDATE counters SET value = value + 1 WHERE name = ? AND year = ?', [name, year]);
    const v = db.value('SELECT value FROM counters WHERE name = ? AND year = ?', [name, year]);
    return `${prefix}-${year}-${String(v).padStart(width, '0')}`;
  }

  // ------------------------------------------------------------ kategoriler
  const categoriesList = () => db.all('SELECT * FROM categories ORDER BY active DESC, name');
  function categorySave(c) {
    return db.tx(() => {
      const name = str(c.name) || fail('Kategori adı zorunludur.');
      if (db.get('SELECT id FROM categories WHERE name = ? AND id IS NOT ?', [name, c.id || null])) fail('Bu kategori zaten var.');
      if (c.id) db.run('UPDATE categories SET name=?, active=? WHERE id=?', [name, c.active === 0 ? 0 : 1, c.id]);
      else db.run('INSERT INTO categories(name, created_at) VALUES (?, ?)', [name, nowTs()]);
      return categoriesList();
    });
  }

  // ------------------------------------------------------------ filament / stok
  function filamentsList({ includeInactive = false } = {}) {
    // Rezerve miktar fiziksel stoktan düşülmez; açık siparişlerin henüz üretilmemiş
    // adetlerinden hesaplanır. Sipariş iptal edilince kendiliğinden serbest kalır.
    const rows = db.all(`SELECT f.*, (SELECT name FROM printers WHERE id=f.calib_printer_id) AS calib_printer_name,
        (SELECT COALESCE(SUM(-grams),0) FROM filament_movements m WHERE m.filament_id=f.id AND m.kind IN ('tuketim','fire') AND m.created_at >= ?) AS used_30d_g,
        COALESCE(r.g,0) AS reserved_g
      FROM filaments f LEFT JOIN (SELECT oi.filament_id AS fid, SUM((oi.qty - oi.produced_qty) * oi.weight_g) AS g FROM orders o JOIN order_items oi ON oi.order_id=o.id
           WHERE oi.materials IS NULL AND o.status NOT IN ('iptal','iade','teslim','kargoda') GROUP BY oi.filament_id) r ON r.fid=f.id ${includeInactive ? '' : 'WHERE f.active = 1'} ORDER BY f.material, f.color, f.name`, [addDays(today(), -30)]);
    // Çok renkli ürünlerin rezervi her filamente kendi gramıyla dağıtılır
    const extra = {};
    for (const it of db.all(`SELECT oi.qty, oi.produced_qty, oi.materials FROM order_items oi JOIN orders o ON o.id=oi.order_id
        WHERE oi.materials IS NOT NULL AND oi.qty > oi.produced_qty AND o.status NOT IN ('iptal','iade','teslim','kargoda')`)) {
      for (const m of parseJson(it.materials, [])) {
        if (m && m.filament_id) extra[m.filament_id] = (extra[m.filament_id] || 0) + (it.qty - it.produced_qty) * Number(m.grams || 0);
      }
    }
    // Üretim hattındaki işler. Rezerv sipariş satırının tanımlı renginde durur: basılmış tablanın gramı stoktan düştüğü için
    // oradan çıkar; başka renkle basılacak işin gramı tanımlı renkten o renge geçer (0.32.0).
    const add = (id, g) => { if (id) extra[id] = (extra[id] || 0) + g; };
    for (const j of db.all(`SELECT j.qty, j.filament_id, j.materials, j.plates, oi.filament_id AS own_id, oi.weight_g FROM print_jobs j JOIN order_items oi ON oi.id=j.order_item_id JOIN orders o ON o.id=oi.order_id
        WHERE j.status IN ('sirada','basiyor') AND o.status NOT IN ('iptal','iade','teslim','kargoda')`)) {
      const plan = parseJson(j.plates, null);
      const move = (m, g) => { const own = m.role === 'ana' ? j.own_id : m.own || m.filament_id; if (own !== m.filament_id) { add(own, -g); add(m.filament_id, g); } };
      if (!plan) {
        for (const m of matsOf(j)) move(m, j.qty * (j.materials ? Number(m.grams) || 0 : j.weight_g));
        continue;
      }
      for (const p of plan.list) {
        // Rezerv sipariş adedine göredir; takımdan fazla ürün çıkıyorsa tablanın yalnız bu adede düşen payı sayılır
        const share = j.qty / (plan.per * p.need);
        for (const m of p.materials) {
          add(m.role === 'ana' ? j.own_id : m.own || m.filament_id, -p.log.length * share * m.grams);
          move(m, (p.need - p.log.length) * share * m.grams);
        }
      }
    }
    return rows.map((f) => {
      const reserved = Math.max(0, Math.round((f.reserved_g + (extra[f.id] || 0)) * 10) / 10);
      return { ...f, reserved_g: reserved, available_g: Math.round((f.stock_g - reserved) * 10) / 10 };
    });
  }
  // İsteğe bağlı baskı değerleri (v11): boş → NULL; dolu ise makul aralıkta olmalı, min ≤ max.
  function printTemps(f) {
    const opt = (v, label, lo, hi) => {
      if (v === null || v === undefined || String(v).trim() === '') return null;
      const n = Number(String(v).replace(',', '.'));
      if (!Number.isFinite(n) || n < lo || n > hi) fail(`${label} ${lo}–${hi} arasında olmalı.`);
      return n;
    };
    const nMin = opt(f.nozzle_min_c, 'Nozul en düşük sıcaklığı', 150, 500), nMax = opt(f.nozzle_max_c, 'Nozul en yüksek sıcaklığı', 150, 500);
    const bMin = opt(f.bed_min_c, 'Tabla en düşük sıcaklığı', 0, 150), bMax = opt(f.bed_max_c, 'Tabla en yüksek sıcaklığı', 0, 150);
    if (nMin != null && nMax != null && nMin > nMax) fail('Nozul sıcaklığında en düşük değer en yüksekten büyük olamaz.');
    if (bMin != null && bMax != null && bMin > bMax) fail('Tabla sıcaklığında en düşük değer en yüksekten büyük olamaz.');
    return [nMin, nMax, bMin, bMax, opt(f.dry_c, 'Kurutma sıcaklığı', 30, 120), opt(f.dry_h, 'Kurutma süresi', 0.5, 48)];
  }
  // Kalibrasyon (v13): yazıcıya özeldir. Gönderilmeyen alan kayıttaki değerini korur.
  const CALIB_NUM = [['calib_nozzle_c', 'Kalibre nozul sıcaklığı', 150, 500], ['calib_bed_c', 'Kalibre tabla sıcaklığı', 0, 150], ['calib_fan_pct', 'Kalibre fan', 0, 100],
    ['flow_ratio', 'Akış oranı', 0.5, 1.5], ['pressure_advance', 'Basınç ilerlemesi (PA)', 0, 2], ['max_flow_mm3s', 'En çok akış', 0.5, 100]];
  function calibFields(f, cur) {
    const raw = (k) => (f[k] === undefined ? (cur ? cur[k] : null) : f[k]);
    const out = {};
    for (const [k, label, lo, hi] of CALIB_NUM) {
      const s = String(raw(k) ?? '').trim();
      const n = s === '' ? null : Number(s.replace(',', '.'));
      if (n !== null && (!Number.isFinite(n) || n < lo || n > hi)) fail(`${label} ${String(lo).replace('.', ',')}–${String(hi).replace('.', ',')} arasında olmalı.`);
      out[k] = n;
    }
    const pid = raw('calib_printer_id');
    out.calib_printer_id = pid ? (db.get('SELECT id FROM printers WHERE id=?', [Number(pid)]) || fail('Kalibrasyon yazıcısı bulunamadı.')).id : null;
    out.calib_date = optStr(raw('calib_date'));
    if (out.calib_date && !recipe.isDate(out.calib_date)) fail('Kalibrasyon tarihi geçersiz.');
    out.calib_note = optStr(raw('calib_note'));
    out.calibrated = raw('calibrated') ? 1 : 0;
    // 0.17.0 öncesinde sıcaklıksız işaretlenmiş kartlar (ör. "Pasife al") kaydedilebilsin; yeni işaret nozul ister
    if (out.calibrated && out.calib_nozzle_c === null && !(cur && cur.calibrated && cur.calib_nozzle_c === null)) fail('"Kalibre edildi" için en az kalibre nozul sıcaklığını girin.');
    return out;
  }
  function filamentSave(f) {
    return db.tx(() => {
      const cal = calibFields(f, f.id ? db.get('SELECT * FROM filaments WHERE id=?', [f.id]) : null);
      const calKeys = Object.keys(cal);
      const name = str(f.name) || fail('Filament adı zorunludur.');
      const vals = [name, str(f.material) || 'PLA', optStr(f.brand), optStr(f.feature), optStr(f.color), optStr(f.color_hex),
        kurus(f.price_kg_kurus, 'Kilogram fiyatı'), num(f.min_g, 'Minimum stok'), f.active === 0 ? 0 : 1,
        ...printTemps(f), ...calKeys.map((k) => cal[k]), nowTs()];
      let id = f.id;
      if (id) {
        db.run('UPDATE filaments SET name=?, material=?, brand=?, feature=?, color=?, color_hex=?, price_kg_kurus=?, min_g=?, active=?, nozzle_min_c=?, nozzle_max_c=?, bed_min_c=?, bed_max_c=?, dry_c=?, dry_h=?, ' + calKeys.map((k) => k + '=?').join(', ') + ', updated_at=? WHERE id=?', [...vals, id]);
      } else {
        id = db.run('INSERT INTO filaments(name, material, brand, feature, color, color_hex, price_kg_kurus, min_g, active, nozzle_min_c, nozzle_max_c, bed_min_c, bed_max_c, dry_c, dry_h, ' + calKeys.join(', ') + `, updated_at, created_at) VALUES (${[...vals, 0].map(() => '?').join(',')})`, [...vals, nowTs()]).lastId;
        const initial = num(f.initial_g, 'Başlangıç stoğu');
        if (initial > 0) moveFilament(id, 'giris', initial, null, null, 'Açılış stoğu');
      }
      return db.get('SELECT * FROM filaments WHERE id=?', [id]);
    });
  }
  // Tek giriş noktası: stok miktarını yalnızca hareket kaydıyla değiştirir.
  function moveFilament(filamentId, kind, grams, orderId, itemId, note, jobId = null) {
    const f = db.get('SELECT * FROM filaments WHERE id=?', [filamentId]) || fail('Filament bulunamadı.');
    const g = Math.round(Number(grams) * 10) / 10;
    if (!Number.isFinite(g) || g === 0) fail('Gram miktarı geçersiz.');
    if (f.stock_g + g < -1e-9) fail(`${f.name} stoğu yetersiz. Mevcut: ${f.stock_g} g, gereken: ${-g} g. Önce stok girişi yapın.`);
    const cost = Math.round((Math.abs(g) / 1000) * f.price_kg_kurus);
    db.run('INSERT INTO filament_movements(filament_id, kind, grams, cost_kurus, order_id, order_item_id, note, created_at, job_id) VALUES (?,?,?,?,?,?,?,?,?)',
      [filamentId, kind, g, cost, orderId, itemId, optStr(note), nowTs(), jobId]);
    db.run('UPDATE filaments SET stock_g = ROUND(stock_g + ?, 1), updated_at=? WHERE id=?', [g, nowTs(), filamentId]);
    return cost;
  }
  // Çok malzemeli tüketim: toplam gramı, anlık görüntüdeki adet başı dağılıma göre filamentlere böler.
  // Dağılım yoksa (tek renkli ürün) tamamı tek filamentten düşer. mainId verilirse ana filamentin yerine geçer.
  function splitGrams(materialsJson, mainId, total) {
    const mats = parseJson(materialsJson, null);
    if (!Array.isArray(mats) || !mats.length) return mainId ? [{ filament_id: mainId, grams: total }] : [];
    const list = mats.map((m) => ({ filament_id: (m.role === 'ana' && mainId) ? mainId : (m.filament_id || null), grams: Math.max(0, Number(m.grams) || 0) }));
    const sum = list.reduce((a, m) => a + m.grams, 0);
    if (sum <= 0) return mainId ? [{ filament_id: mainId, grams: total }] : [];
    const merged = new Map();
    for (const m of list) if (m.filament_id && m.grams > 0) merged.set(m.filament_id, (merged.get(m.filament_id) || 0) + m.grams);
    const out = [...merged].map(([filament_id, g]) => ({ filament_id, grams: Math.round(((total * g) / sum) * 10) / 10 }));
    return out.filter((m) => m.grams > 0);
  }
  function consumeMaterials(materialsJson, mainId, total, kind, orderId, itemId, note, jobId = null) {
    for (const m of splitGrams(materialsJson, mainId, total)) moveFilament(m.filament_id, kind, -m.grams, orderId, itemId, note, jobId);
  }
  // Filament girişi satın alma ise (ödenen tutar girildiyse) finansa "Filament alımı" gideri yazılır;
  // istenirse kilogram fiyatı bu alımın fiyatıyla güncellenir.
  function filamentMove({ filament_id, kind, grams, note, paid_kurus, account_id, update_price, tx_date }) {
    return db.tx(() => {
      if (!['giris', 'duzeltme', 'fire'].includes(kind)) fail('Geçersiz stok hareketi.');
      let g = num(grams, 'Gram', { min: -1e9 });
      if (kind === 'giris' && g <= 0) fail('Giriş miktarı sıfırdan büyük olmalı.');
      if (kind === 'fire') g = -Math.abs(g);
      if (kind !== 'giris' && !str(note)) fail('Stok düzeltmesi ve fire kayıtlarında açıklama zorunludur.');
      const f = db.get('SELECT * FROM filaments WHERE id=?', [filament_id]) || fail('Filament bulunamadı.');
      const paid = kind === 'giris' && paid_kurus !== undefined && paid_kurus !== null && paid_kurus !== '' ? kurus(paid_kurus, 'Ödenen tutar') : 0;
      if (paid > 0) {
        transactionAdd({ kind: 'gider', category: 'Filament alımı', amount_kurus: paid, account_id, tx_date,
          note: `${f.name}${f.color ? ' ' + f.color : ''} — ${Math.round(g)} g${str(note) ? ' · ' + str(note) : ''}` });
        if (update_price) db.run('UPDATE filaments SET price_kg_kurus=?, updated_at=? WHERE id=?', [Math.round((paid * 1000) / g), nowTs(), f.id]);
      }
      moveFilament(filament_id, kind, g, null, null, note);
      return db.get('SELECT * FROM filaments WHERE id=?', [filament_id]);
    });
  }
  const filamentMovements = (id) => db.all(`SELECT m.*, o.order_no FROM filament_movements m LEFT JOIN orders o ON o.id=m.order_id WHERE m.filament_id=? ORDER BY m.id DESC LIMIT 300`, [id]);

  // ------------------------------------------------------------ ürünler
  // Ürünün ek renk/destek malzemeleri (ana filament hariç)
  const MAX_MATERIALS = 16;
  function extraMaterialsOf(p) {
    const arr = Array.isArray(p.materials) ? p.materials : parseJson(p.materials, []);
    return Array.isArray(arr) ? arr.filter((m) => m && m.filament_id && Number(m.grams) > 0) : [];
  }
  function materialsClean(arr, weight, support) {
    if (arr === null || arr === undefined || arr === '') return [];
    const list = typeof arr === 'string' ? parseJson(arr, null) : arr;
    if (!Array.isArray(list)) fail('Renk / malzeme listesi geçersiz.');
    const out = list.filter((m) => m && (m.filament_id || str(m.grams))).map((m, i) => {
      const fid = Number(m.filament_id) || fail(`${i + 1}. ek renk/malzeme: filament seçin.`);
      db.get('SELECT id FROM filaments WHERE id=?', [fid]) || fail(`${i + 1}. ek renk/malzeme: filament bulunamadı.`);
      const grams = num(m.grams, `${i + 1}. ek renk/malzeme gramı`);
      if (grams <= 0) fail(`${i + 1}. ek renk/malzeme: gram sıfırdan büyük olmalı.`);
      // Dilimleyici 0,01 g hassasiyetle verir; 0,1'e yuvarlamak toplamı ağırlığın üstüne çıkarıp kaydı engelliyordu (0.21.0)
      return { filament_id: fid, grams: Math.round(grams * 100) / 100, role: m.role === 'destek' ? 'destek' : 'renk' };
    });
    if (out.length > MAX_MATERIALS) fail(`Bir ürüne en fazla ${MAX_MATERIALS} ek renk/malzeme eklenebilir.`);
    const colorG = out.filter((m) => m.role === 'renk').reduce((a, m) => a + m.grams, 0);
    const supG = out.filter((m) => m.role === 'destek').reduce((a, m) => a + m.grams, 0);
    if (colorG > weight + 0.011) fail(`Ek renklerin toplamı (${Math.round(colorG * 10) / 10} g) ürün ağırlığından (${weight} g) fazla olamaz. Ürün ağırlığı tüm renklerin toplamıdır.`);
    if (supG > support + 0.011) fail(`Destek malzemelerinin toplamı (${Math.round(supG * 10) / 10} g) destek ağırlığından (${support} g) fazla olamaz.`);
    return out;
  }
  // Adet başı malzeme dağılımı: ana filament = ağırlık − ek renkler + destek − ek destekler + purge/fire
  function materialSplit(p, mainId, variant = null) {
    let extra = extraMaterialsOf(p);
    // Renk kombinasyonlu varyasyon: ek malzemelerin filamenti sırasıyla değişir (boş = ürünün kendi filamenti)
    const vm = variant ? parseJson(variant.materials, null) : null;
    if (Array.isArray(vm)) extra = extra.map((m, i) => (vm[i] ? { ...m, filament_id: Number(vm[i]) } : m));
    if (!extra.length) return null;
    const colorG = extra.filter((m) => m.role !== 'destek').reduce((a, m) => a + Number(m.grams), 0);
    const supG = extra.filter((m) => m.role === 'destek').reduce((a, m) => a + Number(m.grams), 0);
    const mainG = Math.max(0, Number(p.weight_g || 0) - colorG) + Math.max(0, Number(p.support_g || 0) - supG) + Number(p.waste_g || 0);
    const r1 = (x) => Math.round(x * 10) / 10;
    return [{ filament_id: mainId || null, grams: r1(mainG), role: 'ana' }, ...extra.map((m) => ({ filament_id: Number(m.filament_id), grams: r1(Number(m.grams)), role: m.role === 'destek' ? 'destek' : 'renk' }))];
  }
  // ---- tablası ayrı satılan ürün (0.23.0): dosyada N tabla varsa her tabla kendi gramı, süresi ve renkleriyle tek başına üründür
  const slicedOf = (p) => (p && typeof p.sliced === 'object' ? p.sliced : parseJson((p && p.sliced) || 'null', null));
  const isSeparate = (p) => { const s = slicedOf(p); return !!s && s.mode === 'ayri' && pickedPlates(s).length > 1; };
  // Hesapların kullandığı birim: varyasyon bir tablaya bağlıysa o tabla, only verildiyse yalnız seçilen tablalar, değilse ürünün tamamı
  function unitOf(p, variant = null, only = null) {
    const whole = { p, v: variant, plate: null };
    if (!(variant && variant.plate) && !only) return whole;
    const s = slicedOf(p);
    if (!s) return whole;
    const opts = { extras: extraMaterialsOf(p), variant: variant ? (Array.isArray(variant.materials) ? variant.materials : parseJson(variant.materials || 'null', null)) : null, mainId: (variant && variant.filament_id) || p.filament_id };
    const one = variant && variant.plate ? onePlate(s, variant.plate, opts) : null;
    const list = one ? [one] : only ? jobPlates(s, { ...opts, only }) : null;
    if (!list || !list.length) return whole;
    const per = one ? one.qty : s.qty;
    const r2 = (x) => Math.round(x * 100) / 100;
    const mats = new Map();
    for (const m of list.flatMap((x) => x.materials)) { const k = `${m.role}|${m.filament_id}`; mats.set(k, { ...m, grams: (mats.has(k) ? mats.get(k).grams : 0) + m.grams / per }); }
    const all = [...mats.values()].map((m) => ({ ...m, grams: r2(m.grams) })).filter((m) => m.grams > 0);
    const sum = (f) => r2(all.filter(f).reduce((a, m) => a + m.grams, 0));
    const dims = one && one.dims ? { width_mm: one.dims[0] || null, depth_mm: one.dims[1] || null, height_mm: one.dims[2] || null } : {};
    return {
      plate: one, v: variant ? { ...variant, materials: null } : null,
      p: { ...p, ...dims, weight_g: sum((m) => m.role !== 'destek'), support_g: sum((m) => m.role === 'destek'), waste_g: 0, print_minutes: Math.round(list.reduce((a, x) => a + x.minutes, 0) / per), materials: all.filter((m) => m.role !== 'ana') },
    };
  }
  const gramsOf = (p) => Math.round((Number(p.weight_g || 0) + Number(p.support_g || 0) + Number(p.waste_g || 0)) * 100) / 100;
  // Varyasyonun listelerde görünen değerleri
  // Doğrudan satışın fiyat analizi: komisyon, işlem ücreti, kargo payı; ayarda açıksa KDV ve gelir vergisi (oranlar pazar yeriyle ortaktır)
  function saleCosts(s, taxes = null) {
    const tax = s.sale_tax === '1' ? taxes || marketConfig() : null;
    return { fee: s.sale_fee_kurus, shipping: s.sale_shipping_kurus, vat: tax && tax.kdv_payer ? tax.vat : 0, income_tax: tax ? tax.income_tax : 0 };
  }
  const directFixed = (s) => (Number(s.sale_fee_kurus) || 0) + (Number(s.sale_shipping_kurus) || 0);
  const analyse = (unitCost, price, s, taxes = null) => priceAnalysis(unitCost, price, s.commission_rate, s.target_margin, saleCosts(s, taxes));
  function variantView(p, v, s) {
    if (!v.plate) return v;
    const u = unitOf(p, v);
    const c = productCost(p, s, v);
    return { ...v, weight_g: gramsOf(u.p), print_minutes: u.p.print_minutes, unit_cost_kurus: c.unitCost, filament_name: c.filament_name, image: (u.plate && u.plate.image) || null, plate_qty: u.plate ? u.plate.qty : 1,
      analysis: analyse(c.unitCost, v.price_kurus ?? p.price_kurus, s) };
  }
  // Tabla tabla satılan ürünün listelerdeki maliyeti: en az kazandıran tabla (dosyanın toplamı tek ürünün maliyeti değildir)
  function weakestPlate(views) {
    const list = views.filter((v) => v.plate);
    return list.length ? list.reduce((a, v) => (v.analysis.profit < a.analysis.profit ? v : a)) : null;
  }
  // Görsel ve ölçüsü tablasından gelen varyasyonlar: Map(varyasyon no → { image, dims })
  function plateViews() {
    const out = new Map(); const cache = new Map();
    for (const r of db.all('SELECT v.id, v.plate, p.id AS pid, p.sliced FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.plate IS NOT NULL AND p.sliced IS NOT NULL')) {
      if (!cache.has(r.pid)) cache.set(r.pid, parseJson(r.sliced, null));
      const x = ((cache.get(r.pid) || {}).plates || []).find((y) => y.index === r.plate);
      if (x) out.set(r.id, { image: x.image || null, dims: x.dims && x.dims[0] ? { width_mm: x.dims[0], depth_mm: x.dims[1], height_mm: x.dims[2] || null } : null });
    }
    return out;
  }
  const filamentShort = (f) => (f ? [f.brand, f.material, f.feature, f.color].filter(Boolean).join(' ') || f.name : '—');
  function productCost(product, s, variant0 = null, only = null) {
    const { p, v: variant } = unitOf(product, variant0, only);
    const filId = (variant && variant.filament_id) || p.filament_id;
    const fil = filId ? db.get('SELECT price_kg_kurus, name FROM filaments WHERE id=?', [filId]) : null;
    const split = materialSplit(p, filId, variant);
    let price = fil ? fil.price_kg_kurus : 0;
    let materials = null;
    if (split) {
      // Karışık kilogram fiyatı: her malzeme kendi fiyatıyla (toplam filament tutarı birebir korunur)
      materials = split.map((m) => {
        const f = m.filament_id ? db.get('SELECT * FROM filaments WHERE id=?', [m.filament_id]) : null;
        return { ...m, name: f ? filamentShort(f) : 'Ana filament seçilmedi', color_hex: f ? f.color_hex : null, price_kg_kurus: f ? f.price_kg_kurus : 0,
          cost_kurus: Math.round((m.grams / 1000) * (f ? f.price_kg_kurus : 0)) };
      });
      const grams = materials.reduce((a, m) => a + m.grams, 0);
      price = grams > 0 ? materials.reduce((a, m) => a + m.grams * m.price_kg_kurus, 0) / grams : 0;
    }
    const breakdown = computeUnitCost({ ...p, filament_price_kg_kurus: price }, s);
    if (materials) breakdown.materials = materials;
    const unitCost = p.cost_mode === 'manual' ? p.manual_cost_kurus : breakdown.total;
    const extraCount = split ? split.length - 1 : 0;
    return { breakdown, unitCost, filament_id: filId || null, filament_name: fil ? fil.name + (extraCount ? ` + ${extraCount} malzeme` : '') : null,
      filament_price_kg_kurus: Math.round(price), materials: split };
  }
  function enrichProduct(p, s) {
    const c = productCost(p, s);
    const a = analyse(c.unitCost, p.price_kurus, s);
    return { ...p, unit_cost_kurus: c.unitCost, cost_breakdown: c.breakdown, analysis: a, filament_name: c.filament_name };
  }
  // ------------------------------------------------------------ Pazar yeri fiyatı (market.js): Trendyol ve Dolap
  // Ürüne özel değerler products.<pazar yeri> sütununda, ayarlar settings.<pazar yeri> anahtarında durur. Vergi ayarları ortaktır (settings.trendyol).
  const MARKET_KEYS = Object.keys(market.MARKETS);
  const marketOfChannel = (channel) => MARKET_KEYS.find((k) => market.MARKETS[k].name === channel) || null;
  function marketConfig(q) {
    const key = market.marketKey(q && q.market);
    const s = settingsRaw();
    const main = { vat: s.vat_rate, ...parseJson(s.trendyol || 'null', {}) };
    return market.cleanConfig(key === 'trendyol' ? main : { ...parseJson(s[key] || 'null', {}), ...market.cleanShared(main) }, key);
  }
  function marketSaveConfig(v) {
    const key = market.marketKey(v && v.market);
    return db.tx(() => {
      const put = (k, o) => db.run('INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [k, JSON.stringify(o)]);
      const c = market.cleanConfig(v, key);
      if (key !== 'trendyol') {
        const shared = market.cleanShared(c);
        put('trendyol', { ...marketConfig(), ...shared });
        put(key, Object.fromEntries(Object.entries(c).filter(([k]) => !(k in shared))));
      } else put(key, c);
      audit('ayar_guncelle', 'settings', null, [key]);
      return c;
    });
  }
  const marketMeta = () => Object.fromEntries(MARKET_KEYS.map((k) => { const m = market.MARKETS[k]; return [k, { name: m.name, tariff_date: m.tariff_date, carriers: m.carrierList(), sellers: m.SELLERS || null }]; }));
  // Tablası ayrı satılan üründe fiyat ve desi tablaya, komisyon ürüne aittir
  const listingOf = (p, key, v) => {
    const rec = typeof p[key] === 'string' ? parseJson(p[key], null) : p[key] || null;
    return v ? { ...(rec || {}), price_kurus: ((rec && rec.variants) || {})[v.id] || null, desi: ((rec && rec.variant_desi) || {})[v.id] || null } : rec;
  };
  // Paket desisi: üründe yazılıysa o; değilse diğer pazar yeri için ölçülmüş desi; o da yoksa ürün ölçülerine her yönde 2 cm ambalaj payı
  // eklenerek tahmin edilir. Trendyol'da desi yukarı yuvarlanır; Dolap'ta paket boyu 2 ve 6 desi sınırında değiştiği için yuvarlanmaz.
  function productDesi(p, key, v) {
    const own = listingOf(p, key, v);
    if (own && own.desi) return { desi: own.desi, guess: false, known: true };
    const cm = (x) => (Number(x) > 0 ? Number(x) / 10 + 2 : null);
    const box = [cm(p.width_mm), cm(p.depth_mm), cm(p.height_mm)];
    const up = market.desiOf(...box);
    const other = MARKET_KEYS.filter((k) => k !== key).map((k) => ({ k, desi: (listingOf(p, k, v) || {}).desi })).find((x) => x.desi);
    if (other && other.desi !== up) return { desi: other.desi, guess: true, known: true, from: market.MARKETS[other.k].name };
    return { desi: (key === 'dolap' ? Math.max(market.desiRaw(...box) || 0, up ? (Number(p.weight_g) || 0) / 1000 : 0) : up) || 1, guess: true, known: !!up };
  }
  // q: { market, product_id?, variant_id?, draft? (kaydedilmemiş ürün formu), cost, price, desi, commission, goal, target, list_price, config? } — verilmeyen değer üründen / ayarlardan gelir
  function marketQuote(q = {}) {
    const s = settingsRaw();
    const key = market.marketKey(q.market);
    const cfg = q.config ? market.cleanConfig(q.config, key) : marketConfig({ market: key });
    let p = null; let v = null; let unitCost = null;
    if (q.product_id) {
      p = db.get('SELECT * FROM products WHERE id=?', [Number(q.product_id)]) || fail('Ürün bulunamadı.');
      v = q.variant_id ? db.get('SELECT * FROM product_variants WHERE id=? AND product_id=?', [Number(q.variant_id), p.id]) || fail('Varyasyon bulunamadı.') : null;
      unitCost = productCost(p, s, v).unitCost;
      if (v) p = { ...unitOf(p, v).p, name: `${p.name} · ${v.name}`, price_kurus: v.price_kurus ?? p.price_kurus };
    }
    const src = p || (q.draft && typeof q.draft === 'object' ? q.draft : null);
    const listing = src ? listingOf(src, key, v) : null;
    const pick = (x, d) => (x === undefined || x === null || x === '' ? d : x);
    const d = src ? productDesi(src, key, v) : { desi: 1, guess: true, known: false };
    const r = market.quote({
      market: key, cost: pick(q.cost, unitCost), price: pick(q.price, p && p.price_kurus), desi: pick(q.desi, d.desi),
      commission: pick(q.commission, listing && listing.commission), goal: q.goal, target: q.target,
      list_price: pick(q.list_price, listing && listing.price_kurus), direct_commission: s.commission_rate, direct_fixed: directFixed(s),
    }, cfg);
    return { ...r, product: p ? { id: p.id, name: p.name, code: p.code, cost_kurus: unitCost, price_kurus: p.price_kurus, listing, desi_guess: d.guess && !(q.desi > 0), desi_known: d.known, desi_from: d.from || null } : null };
  }
  // Bütün ürünler: her pazar yeri için programdaki fiyatla aynı kârı veren fiyat, başabaş ve kayıtlı fiyattaki kâr
  function marketProducts() {
    const s = settingsRaw();
    const cfgs = Object.fromEntries(MARKET_KEYS.map((k) => [k, marketConfig({ market: k })]));
    // Tabla tabla satılan üründe her tabla ayrı satırdır
    const rows = db.all('SELECT * FROM products WHERE active=1 ORDER BY name').flatMap((p) => {
      const vs = isSeparate(p) ? db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1 AND plate IS NOT NULL ORDER BY plate, id', [p.id]) : [];
      return vs.length ? vs.map((v) => ({ p, v })) : [{ p, v: null }];
    });
    return rows.map(({ p: product, v }) => {
      const u = unitOf(product, v);
      const p = v ? { ...u.p, name: `${product.name} · ${v.name}`, price_kurus: v.price_kurus ?? product.price_kurus, image: (u.plate && u.plate.image) || product.image } : product;
      const cost = productCost(product, s, v).unitCost;
      const markets = Object.fromEntries(MARKET_KEYS.map((key) => {
        const rec = listingOf(p, key, v);
        const base = { market: key, cost, price: p.price_kurus, desi: productDesi(p, key, v).desi, commission: rec && rec.commission, direct_commission: s.commission_rate, direct_fixed: directFixed(s) };
        const same = market.quote({ ...base, goal: 'same' }, cfgs[key]);
        const cur = rec && rec.price_kurus ? market.quote({ ...base, goal: 'price', list_price: rec.price_kurus }, cfgs[key]).at : null;
        return [key, { desi: base.desi, commission: same.commission, price_kurus: same.price, breakeven_kurus: same.breakeven, listed_kurus: (rec && rec.price_kurus) || null,
          listed_net_kurus: cur ? cur.net : null, listed_margin: cur ? cur.margin : null, warning: same.warnings[0] || null }];
      }));
      return { id: p.id, variant_id: v ? v.id : null, code: p.code, name: p.name, image: p.image, cost_kurus: cost, price_kurus: p.price_kurus, markets };
    });
  }
  function marketSaveProduct({ market: mk, id, variant_id = null, commission, desi, price_kurus }) {
    const key = market.marketKey(mk);
    return db.tx(() => {
      const p = db.get(`SELECT id, ${key} FROM products WHERE id=?`, [Number(id)]) || fail('Ürün bulunamadı.');
      const old = parseJson(p[key] || 'null', null) || {};
      const rec = market.cleanProduct({ ...old, ...(commission !== undefined ? { commission } : {}), ...(desi === undefined ? {} : variant_id ? { variant_desi: { ...(old.variant_desi || {}), [Number(variant_id)]: desi } } : { desi }), ...(price_kurus === undefined ? {} : variant_id ? { variants: { ...(old.variants || {}), [Number(variant_id)]: price_kurus } } : { price_kurus }) });
      db.run(`UPDATE products SET ${key}=?, updated_at=? WHERE id=?`, [rec ? JSON.stringify(rec) : null, nowTs(), p.id]);
      audit(`urun_${key}`, 'products', p.id, rec);
      return rec;
    });
  }
  // Pazar yeri siparişinin kesintisi: komisyon satır satır (Dolap'ta 100 TL altı ve 10.000 TL üstü sabit), ürüne kayıtlı oran varsa onunla.
  // Trendyol müşterinin ödediği toplamdan, Dolap yalnız ürün bedelinden keser.
  function marketOrderFees(key, items, { subtotal, orderDiscount, total }) {
    const amount = key === 'trendyol' ? total : subtotal - orderDiscount;
    const rates = new Map();
    const rateOf = (id) => {
      if (!id) return null;
      if (!rates.has(id)) { const p = db.get(`SELECT ${key} FROM products WHERE id=?`, [id]); rates.set(id, (parseJson((p && p[key]) || 'null', null) || {}).commission ?? null); }
      return rates.get(id);
    };
    const units = subtotal > 0 ? items.map((i) => ({ price: ((i.line_total_kurus / i.qty) * amount) / subtotal, qty: i.qty, commission: rateOf(i.product_id) })) : null;
    return market.orderFees(total, marketConfig({ market: key }), { market: key, units });
  }

  function productsList({ search = '', category_id = null, includeInactive = false } = {}) {
    const s = settingsRaw();
    const where = [];
    const params = [];
    if (!includeInactive) where.push('p.active = 1');
    if (category_id) { where.push('p.category_id = ?'); params.push(category_id); }
    if (str(search)) {
      where.push('(p.name LIKE ? OR p.code LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ? OR EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id AND x.active = 1 AND x.barcode LIKE ?))');
      // Her barkod firma adıyla başlar: kısa aramada parçası değil, yalnız tamamı eşleşir ("me" yazınca LUME… hepsini getirmesin)
      const q = `%${str(search)}%`;
      const code = str(search).replace(/\s+/g, '');
      const part = code.length >= 8 && /\d/.test(code) ? `%${code}%` : code;
      params.push(q, q, q, part, part);
    }
    const rows = db.all(`SELECT p.*, c.name AS category_name,
        (SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=p.id AND o.status NOT IN ('iptal','iade')) AS sold_qty,
        (SELECT COALESCE(SUM(m.qty),0) FROM product_stock_moves m WHERE m.product_id=p.id) AS stock_qty
      FROM products p LEFT JOIN categories c ON c.id=p.category_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.active DESC, p.name`, params);
    const variants = db.all('SELECT * FROM product_variants WHERE active = 1 ORDER BY id');
    // Liste hafif kalsın: parça/renklendirme verisi yalnızca ürün açılınca (products.get) gelir
    const plateCount = (j) => { const x = parseJson(j || 'null', null); return x ? x.picked.length : 0; };
    return rows.map((p) => {
      const views = variants.filter((v) => v.product_id === p.id).map((v) => variantView(p, v, s));
      const out = { ...enrichProduct({ ...p, stl_parts: null, sliced: null }, s), plate_count: plateCount(p.sliced), separate: isSeparate(p), variants: views };
      const weak = out.separate ? weakestPlate(views) : null;
      return weak ? { ...out, unit_cost_kurus: weak.unit_cost_kurus, analysis: weak.analysis } : out;
    });
  }
  function productGet(id) {
    const s = settingsRaw();
    const p = db.get('SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?', [id]) || fail('Ürün bulunamadı.');
    return {
      ...enrichProduct(p, s),
      stl_parts: stlPartsOf(p),
      print_recipe: parseJson(p.print_recipe || 'null', null),
      sliced: parseJson(p.sliced || 'null', null),
      trendyol: parseJson(p.trendyol || 'null', null),
      dolap: parseJson(p.dolap || 'null', null),
      materials: extraMaterialsOf(p),
      variants: db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1 ORDER BY id', [id]).map((v) => ({ ...v, materials: parseJson(v.materials, null) })),
      stock: productStock(id),
      stock_moves: db.all(`SELECT m.*, v.name AS variant_name, o.order_no FROM product_stock_moves m LEFT JOIN product_variants v ON v.id=m.variant_id
        LEFT JOIN orders o ON o.id=m.order_id WHERE m.product_id=? ORDER BY m.id DESC LIMIT 100`, [id]),
      cost_history: db.all('SELECT * FROM product_cost_history WHERE product_id=? ORDER BY id DESC LIMIT 50', [id]),
      sales: db.all(`SELECT o.id AS order_id, o.order_no, o.order_date, o.status, oi.qty, oi.variant_name, oi.line_total_kurus, oi.unit_cost_kurus
        FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? ORDER BY o.id DESC LIMIT 100`, [id]),
    };
  }
  // Saklanan dosyayı kullanan ürünler (Bambu Studio'da kaydedilen projenin hangi üründen açıldığı bilinmiyorsa)
  function productsByFile({ files }) {
    const list = (Array.isArray(files) ? files : []).filter((f) => /^[a-f0-9]{64}\.\w{1,5}$/.test(f)).slice(0, 50);
    if (!list.length) return [];
    return db.all(`SELECT id, name FROM products WHERE ${list.map(() => 'stl_file=? OR stl_parts LIKE ? OR sliced LIKE ?').join(' OR ')} ORDER BY active DESC, id`, list.flatMap((f) => [f, `%"${f}"%`, `%"${f}"%`]));
  }
  // STL dosyası veri klasöründe içerik özetiyle adlandırılır (ör. 3f…a1.stl).
  function stlFileName(v) {
    const n = optStr(v);
    if (n && !/^[a-f0-9]{64}\.(stl|3mf|step|stp)$/.test(n)) fail('Geçersiz STL dosya adı.');
    return n;
  }
  function stlAnalysisJson(v) {
    if (v === null || v === undefined || v === '') return null;
    const j = typeof v === 'string' ? v : JSON.stringify(v);
    if (j.length > 20000) fail('STL analiz verisi çok büyük.');
    JSON.parse(j);
    return j;
  }
  // Montaj ürünleri: ürünün STL parçaları. Eski kayıtlarda yalnızca stl_file vardır; tek parça sayılır.
  const MAX_STL_PARTS = 60;
  function stlPartsOf(p) {
    if (p.stl_parts) {
      try { const arr = JSON.parse(p.stl_parts); if (Array.isArray(arr)) return arr; } catch (_) { /* bozuksa eski alana düş */ }
    }
    if (!p.stl_file) return [];
    let analysis = null;
    try { analysis = p.stl_analysis ? JSON.parse(p.stl_analysis) : null; } catch (_) { analysis = null; }
    return analysis ? [{ file: p.stl_file, name: p.stl_name || 'model.stl', qty: 1, no_support: false, analysis }] : [];
  }
  function stlPartsClean(parts) {
    if (parts === null || parts === undefined || parts === '') return [];
    const arr = typeof parts === 'string' ? JSON.parse(parts) : parts;
    if (!Array.isArray(arr)) fail('STL parça listesi geçersiz.');
    if (arr.length > MAX_STL_PARTS) fail(`Bir ürüne en fazla ${MAX_STL_PARTS} STL parçası eklenebilir.`);
    return arr.map((x) => {
      const file = stlFileName(x && x.file) || fail('STL parçasının dosyası eksik.');
      const qty = Math.round(Number(x.qty ?? 1));
      if (!Number.isFinite(qty) || qty < 1 || qty > 999) fail('STL parça adedi 1 ile 999 arasında olmalıdır.');
      const analysis = JSON.parse(stlAnalysisJson(x.analysis) || 'null') || fail('STL parçasının analizi eksik.');
      return { file, name: optStr(x.name) || 'model.stl', qty, no_support: !!x.no_support, analysis, ...(x.color ? { color: partColorClean(x.color) } : {}) };
    });
  }
  // Parça renklendirmesi (renk yuvaları, gövde renkleri, yüzey boyaması RLE, yuva başına gram)
  function partColorClean(c) {
    if (!c || typeof c !== 'object') return null;
    const slots = Array.isArray(c.slots) ? c.slots.slice(0, 32).map((s) => ({
      filament_id: s && s.filament_id ? (db.get('SELECT id FROM filaments WHERE id=?', [Number(s.filament_id)]) || fail('Renklendirmedeki filament bulunamadı.')).id : null,
      ext: Math.max(0, Math.min(255, Math.round(Number(s && s.ext) || 0))), hint: /^#[0-9A-Fa-f]{6}$/.test(String(s && s.hint)) ? s.hint : null,
    })) : [];
    if (!slots.length) return null;
    const user = c.user === null || c.user === undefined ? null : String(c.user);
    if (user && (user.length > 4 * 1024 * 1024 || !/^[0-9:,]+$/.test(user))) fail('Renklendirme verisi geçersiz veya çok büyük.');
    const bodies = Array.isArray(c.bodies) ? c.bodies.slice(0, 256).map((b) => Math.max(0, Math.min(slots.length - 1, Math.round(Number(b) || 0)))) : [];
    const grams = slots.map((_, i) => Math.max(0, Math.round((Number(c.grams && c.grams[i]) || 0) * 10) / 10));
    return { v: 1, tris: Math.round(Number(c.tris) || 0), slots, bodies, user, cleared3mf: !!c.cleared3mf, grams };
  }
  // STL analizi için dilimleme parametreleri (ayarlar + filament yoğunluğu)
  function stlParams({ filament_id, rotate } = {}) {
    const s = settingsRaw();
    const n = (k, d) => { const v = Number(s[k]); return Number.isFinite(v) && v > 0 ? v : d; };
    const fil = filament_id ? db.get('SELECT material FROM filaments WHERE id=?', [filament_id]) : null;
    return {
      layer_mm: n('slice_layer_mm', 0.2), walls: n('slice_walls', 2), line_mm: n('slice_line_mm', 0.42),
      top_bottom_layers: n('slice_top_bottom_layers', 4), infill_pct: Math.min(100, Number(s.slice_infill_pct ?? 15) || 0),
      overhang_deg: n('slice_overhang_deg', 45), support_density_pct: n('slice_support_density_pct', 15), flow_mm3s: n('slice_flow_mm3s', 12),
      layer_change_s: Number(s.slice_layer_change_s ?? 9) || 0, weight_factor: n('slice_weight_factor', 1), time_factor: n('slice_time_factor', 1),
      density: densityFor(fil ? fil.material : 'PLA'), material: fil ? fil.material : 'PLA',
      rotate: rotate || 'none',
    };
  }
  // Otomatik stok kodu: mevcut kodlar çoğunlukla sayıysa sıradaki sayı (00007); değilse kategori adının
  // ilk 3 harfi (kategori yoksa ayarlardaki ön ek) + sıra no, ör. ANA-0007.
  // Sıra, o ön ekle verilmiş en büyük numaradan devam eder; elle girilmiş kodlarla çakışmaz.
  function skuPrefix(categoryId) {
    const s = settingsRaw();
    const cat = categoryId ? db.value('SELECT name FROM categories WHERE id=?', [categoryId]) : null;
    return (barcode.ascii(cat || s.sku_prefix).slice(0, 3) || 'STK').padEnd(3, 'X');
  }
  function skuSuggest({ category_id = null, except_id = null } = {}) {
    // İşletme stok kodlarını sayıyla veriyorsa (ör. 00001, 00002) aynı düzen sürdürülür: en büyük + 1, aynı hane sayısı
    const skus = db.all("SELECT sku FROM products WHERE sku IS NOT NULL AND sku <> '' AND id IS NOT ?", [except_id || null]).map((r) => r.sku.trim());
    const numeric = skus.filter((x) => /^\d{1,12}$/.test(x));
    if (numeric.length && numeric.length * 2 >= skus.length) {
      const width = Math.max(...numeric.map((x) => x.length));
      const next = Math.max(...numeric.map(Number)) + 1;
      return String(next).padStart(width, '0');
    }
    const pre = skuPrefix(category_id);
    let max = 0;
    for (const r of db.all('SELECT sku FROM products WHERE sku LIKE ? AND id IS NOT ?', [pre + '-%', except_id || null])) {
      const m = /^[A-Z0-9]+-(\d+)$/.exec(r.sku || '');
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${pre}-${String(max + 1).padStart(4, '0')}`;
  }
  // ------------------------------------------------------------ barkod (0.31.0, barcode.js)
  // Bir kez verilir; ürünün adı, rengi veya stok kodu değişse de aynı kalır, çünkü pazar yerleri ürünü barkoduyla tanır
  // (Trendyol'da onaylanmış ürünün barkodu değiştirilemez). Boş kaydedilen barkod yeniden üretilir.
  const barcodeHolder = (code) => db.get('SELECT 0 AS variant, id, id AS product_id, name, 1 AS active FROM products WHERE barcode=?', [code])
    || db.get('SELECT 1 AS variant, v.id, p.id AS product_id, p.name || \' – \' || v.name AS name, v.active FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.barcode=?', [code]);
  const barcodeTable = (variant) => (variant ? 'product_variants' : 'products');
  function barcodeColor(p, v, s) {
    const named = barcode.colorIn(v && v.name);
    // Filamenti seçilmemiş "Kırmızı" varyasyonunun rengi ürünün filamenti değil, adıdır
    if (named && !v.plate && !v.filament_id && !v.materials) return barcode.colorCode(named);
    const c = productCost(p, s, v);
    const ids = c.breakdown.materials ? [...new Set(c.breakdown.materials.filter((m) => m.role !== 'destek' && m.grams > 0 && m.filament_id).map((m) => m.filament_id))] : [c.filament_id];
    if (ids.length > 1) return barcode.MULTI;
    const f = ids[0] ? db.get('SELECT name, color FROM filaments WHERE id=?', [ids[0]]) : null;
    return barcode.colorCode((f && (f.color || barcode.colorIn(f.name))) || named || barcode.colorIn(p.name));
  }
  function barcodeMake(p, v, s) {
    // Tarih: rafa ilk giriş; rafa hiç girmediyse ürünün programa kaydedildiği gün
    const date = db.value('SELECT MIN(created_at) FROM product_stock_moves WHERE product_id=? AND variant_id IS ? AND qty > 0', [p.id, v ? v.id : null]) || (v || p).created_at;
    const no = v ? db.value('SELECT COUNT(*) FROM product_variants WHERE product_id=? AND id<=?', [p.id, v.id]) : 0;
    // Tablası ayrı satılan satır başlı başına üründür: barkoda dosyanın değil, onun adı yazılır
    const o = { firm: barcode.firmCode(s.barcode_prefix || s.business_name), name: v && v.plate ? v.name : p.name, sku: p.sku || p.code, no, color: barcodeColor(p, v, s), date };
    let code;
    do code = barcode.compose(o); while (barcodeHolder(code));
    return code;
  }
  // Barkodu olmayan ürün ve varyasyonlara barkod verir; verilmiş olana dokunmaz (tekrar çalıştırılabilir)
  function barcodeGive(productId) {
    const s = settingsRaw();
    const p = db.get('SELECT * FROM products WHERE id=?', [productId]);
    if (!p.barcode) db.run('UPDATE products SET barcode=? WHERE id=?', [barcodeMake(p, null, s), p.id]);
    for (const v of db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1 AND barcode IS NULL ORDER BY id', [p.id])) db.run('UPDATE product_variants SET barcode=? WHERE id=?', [barcodeMake(p, v, s), v.id]);
  }
  function barcodeFill() {
    const ids = db.all('SELECT id FROM products WHERE barcode IS NULL UNION SELECT product_id FROM product_variants WHERE active=1 AND barcode IS NULL').map((r) => r.id);
    if (ids.length) db.tx(() => { ids.forEach(barcodeGive); audit('barkod_ver', 'products', null, { adet: ids.length }); });
    return ids.length;
  }
  // Formdan gelenler: { variant, id, code }. code verilmediyse kayıttaki kalır, boşsa yenisi üretilir.
  function barcodeSet(productId, rows) {
    const set = [];
    for (const r of rows) {
      if (r.code === undefined) continue;
      const old = db.value(`SELECT barcode FROM ${barcodeTable(r.variant)} WHERE id=?`, [r.id]);
      const code = str(r.code) ? barcode.clean(r.code) || fail(`"${str(r.code)}" barkod olamaz. Harf, rakam, nokta, tire ve alt çizgi kullanın; en fazla ${barcode.MAX} karakter.`) : null;
      if (code !== old) set.push({ ...r, code, old });
    }
    // Önce hepsi boşaltılır: iki varyasyonun barkodu birbiriyle yer değiştirebilsin
    for (const r of set) db.run(`UPDATE ${barcodeTable(r.variant)} SET barcode=NULL WHERE id=?`, [r.id]);
    for (const r of set.filter((x) => x.code)) {
      const h = barcodeHolder(r.code);
      if (h && h.active) fail(`"${r.code}" barkodu "${h.name}" kaydında kullanılıyor.`);
      if (h) db.run('UPDATE product_variants SET barcode=NULL WHERE id=?', [h.id]); // kaldırılmış varyasyonun barkodu yeniden kullanılabilir
      db.run(`UPDATE ${barcodeTable(r.variant)} SET barcode=? WHERE id=?`, [r.code, r.id]);
    }
    barcodeGive(productId);
    const changed = set.filter((r) => r.old);
    if (changed.length) audit('barkod_degistir', 'products', productId, changed.map((r) => ({ variant_id: r.variant ? r.id : null, eski: r.old, yeni: db.value(`SELECT barcode FROM ${barcodeTable(r.variant)} WHERE id=?`, [r.id]) })));
  }
  // Etikette basılacaklar: ürünün kendisi ve satıştaki varyasyonları
  function productLabels({ id }) {
    const p = db.get('SELECT * FROM products WHERE id=?', [Number(id)]) || fail('Ürün bulunamadı.');
    return [{ ...p, id: 0, variant_name: null }, ...db.all('SELECT id, name AS variant_name, barcode FROM product_variants WHERE product_id=? AND active=1 ORDER BY id', [p.id])]
      .filter((x) => x.barcode).map((x) => ({ id: x.id, name: p.name, variant_name: x.variant_name, sku: p.sku, barcode: x.barcode, bars: barcode.bars(x.barcode), qr: barcode.qr(x.barcode) }));
  }
  // Baskı tarifi (v13): bkz. recipe.js
  const recipeLook = {
    printer: (id) => db.get('SELECT * FROM printers WHERE id=?', [id]),
    filament: (id) => db.get('SELECT * FROM filaments WHERE id=?', [id]),
  };
  const recipeClean = (r) => recipe.clean(r, recipeLook, fail);
  // Formdaki (kaydedilmemiş olabilir) tarifin panoya kopyalanacak metni
  function recipeText({ recipe: r, title, product_id = null } = {}) {
    const c = recipeClean(r) || fail('Baskı tarifi boş.');
    // Kayıtlı ürünün sonucu baskı geçmişinden (0.20.0); geçmiş yoksa tarifte saklı sonuç
    const known = product_id ? production.read['products.recipeOutcome']({ product_id, printer_id: c.printer_id, filament_id: c.filament_id }) : null;
    return recipe.toText(known ? { ...c, ...known } : c, c.printer_id ? recipeLook.printer(c.printer_id) : null, str(title));
  }
  function productSave(p) {
    return db.tx(() => {
      const s = settingsRaw();
      const name = str(p.name) || fail('Ürün adı zorunludur.');
      const costMode = p.cost_mode === 'manual' ? 'manual' : 'auto';
      let sku = optStr(p.sku);
      const oldSku = p.id ? db.value('SELECT sku FROM products WHERE id=?', [p.id]) : null;
      if (sku && sku !== oldSku && db.get('SELECT id FROM products WHERE sku=? AND id IS NOT ?', [sku, p.id || null])) fail(`"${sku}" stok kodu başka bir üründe kullanılıyor.`);
      if (!sku) sku = skuSuggest({ category_id: p.category_id || null, except_id: p.id || null });
      const fields = {
        sku, name, category_id: p.category_id || null, description: optStr(p.description), image: optStr(p.image),
        price_kurus: kurus(p.price_kurus, 'Satış fiyatı'), active: p.active === 0 ? 0 : 1, personalized: p.personalized ? 1 : 0,
        cost_mode: costMode, manual_cost_kurus: kurus(p.manual_cost_kurus, 'Manuel maliyet'), filament_id: p.filament_id || null,
        weight_g: num(p.weight_g, 'Ağırlık'), support_g: num(p.support_g, 'Destek ağırlığı'), waste_g: num(p.waste_g, 'Purge/fire'),
        print_minutes: Math.round(num(p.print_minutes, 'Baskı süresi')), power_w: num(p.power_w, 'Güç', { allowNull: true }),
        labor_minutes: Math.round(num(p.labor_minutes, 'İşçilik süresi')), extras_kurus: kurus(p.extras_kurus, 'Yardımcı malzeme'),
        packaging_kurus: kurus(p.packaging_kurus, 'Ambalaj'), fail_rate: num(p.fail_rate, 'Fire oranı', { allowNull: true }),
        width_mm: num(p.width_mm, 'Genişlik', { allowNull: true }), height_mm: num(p.height_mm, 'Yükseklik', { allowNull: true }),
        depth_mm: num(p.depth_mm, 'Derinlik', { allowNull: true }), notes: optStr(p.notes), updated_at: nowTs(),
        printer_id: p.printer_id ? (db.get('SELECT id FROM printers WHERE id=?', [Number(p.printer_id)]) || fail('Seçilen yazıcı bulunamadı.')).id : null,
        stl_file: stlFileName(p.stl_file), stl_name: optStr(p.stl_name), stl_analysis: stlAnalysisJson(p.stl_analysis), stl_parts: null,
      };
      const mats = materialsClean(p.materials, fields.weight_g, fields.support_g);
      fields.materials = mats.length ? JSON.stringify(mats) : null;
      // Parça listesi gönderildiyse o esastır; eski tek-STL alanları ilk parçayla doldurulur (eski sürümler de açabilsin).
      if (p.stl_parts !== undefined) {
        const parts = stlPartsClean(p.stl_parts);
        const first = parts[0] || null;
        fields.stl_parts = parts.length ? JSON.stringify(parts) : null;
        fields.stl_file = first ? first.file : null;
        fields.stl_name = first ? first.name : null;
        fields.stl_analysis = first ? JSON.stringify(first.analysis) : null;
      }
      // Tarif gönderilmediyse kayıttaki korunur
      if (p.print_recipe !== undefined) { const rc = recipeClean(p.print_recipe); fields.print_recipe = rc ? JSON.stringify(rc) : null; }
      if (p.sliced !== undefined) { const sl = slicedClean(p.sliced); fields.sliced = sl ? JSON.stringify(sl) : null; }
      for (const k of MARKET_KEYS) if (p[k] !== undefined) { const rec = market.cleanProduct(p[k]); fields[k] = rec ? JSON.stringify(rec) : null; }
      const keys = Object.keys(fields);
      let id = p.id;
      if (id) {
        db.get('SELECT id FROM products WHERE id=?', [id]) || fail('Ürün bulunamadı.');
        db.run(`UPDATE products SET ${keys.map((k) => k + '=?').join(', ')} WHERE id=?`, [...keys.map((k) => fields[k]), id]);
      } else {
        const code = nextNumber('product', s.product_prefix || 'URN', 4);
        id = db.run(`INSERT INTO products(code, created_at, ${keys.join(', ')}) VALUES (?, ?, ${keys.map(() => '?').join(', ')})`,
          [code, nowTs(), ...keys.map((k) => fields[k])]).lastId;
      }
      // Varyasyonlar: siparişlerde kullanılmış olabilecekleri için silinmez, pasife alınır.
      const keep = [];
      const codes = [{ variant: false, id, code: p.barcode }];
      const plateOk = new Set(pickedPlates(parseJson(db.value('SELECT sliced FROM products WHERE id=?', [id]) || 'null', null)).map((x) => x.index));
      for (const v of p.variants || []) {
        const vname = str(v.name);
        if (!vname) continue;
        const plate = v.plate ? Number(v.plate) : null;
        if (plate && !plateOk.has(plate)) fail(`"${vname}": bağlı olduğu tabla dosyada yok veya hesaba katılmıyor.`);
        const price = v.price_kurus === null || v.price_kurus === undefined || v.price_kurus === '' ? null : kurus(v.price_kurus, 'Varyasyon fiyatı');
        const vm = Array.isArray(v.materials) && v.materials.some(Boolean) ? JSON.stringify(v.materials.slice(0, MAX_MATERIALS).map((x) => {
          if (!x) return null;
          return (db.get('SELECT id FROM filaments WHERE id=?', [Number(x)]) || fail(` varyasyonu: filament bulunamadı.`)).id;
        })) : null;
        if (v.id) {
          db.run('UPDATE product_variants SET name=?, price_kurus=?, filament_id=?, materials=?, plate=?, active=1 WHERE id=? AND product_id=?', [vname, price, v.filament_id || null, vm, plate, v.id, id]);
          keep.push(v.id);
        } else {
          keep.push(db.run('INSERT INTO product_variants(product_id, name, price_kurus, filament_id, materials, plate, created_at) VALUES (?,?,?,?,?,?,?)', [id, vname, price, v.filament_id || null, vm, plate, nowTs()]).lastId);
        }
        codes.push({ variant: true, id: keep[keep.length - 1], code: v.barcode });
      }
      db.run(`UPDATE product_variants SET active=0 WHERE product_id=? ${keep.length ? `AND id NOT IN (${keep.map(() => '?').join(',')})` : ''}`, [id, ...keep]);
      barcodeSet(id, codes);
      // Maliyet geçmişi: fiyat veya maliyet değiştiyse kaydet
      const saved = db.get('SELECT * FROM products WHERE id=?', [id]);
      const weak = isSeparate(saved) ? weakestPlate(db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1', [id]).map((v) => variantView(saved, v, s))) : null;
      if (isSeparate(saved) && !weak) fail('Tablalar ayrı ürün olarak seçilmiş ama hiçbir tablaya ad verilmemiş.');
      const unit = weak ? weak.unit_cost_kurus : productCost(saved, s).unitCost;
      costHistoryAdd(saved, unit);
      audit(p.id ? 'urun_guncelle' : 'urun_ekle', 'products', id, { name });
      return productGet(id);
    });
  }
  function costHistoryAdd(p, unit) {
    const last = db.get('SELECT * FROM product_cost_history WHERE product_id=? ORDER BY id DESC LIMIT 1', [p.id]);
    if (last && last.unit_cost_kurus === unit && last.price_kurus === p.price_kurus) return;
    db.run('INSERT INTO product_cost_history(product_id, price_kurus, unit_cost_kurus, created_at) VALUES (?,?,?,?)', [p.id, p.price_kurus, unit, nowTs()]);
  }
  // Arka planda biten dilimleme (0.25.0): yalnız tablalar, modellerin ölçümü ve onlardan gelen gram / süre yazılır.
  // stamp: ürünün okunduğu andaki updated_at. Bu arada ürün kaydedildiyse { stale: true } döner; çağıran yeniden okuyup dener.
  function productCalc({ id, stamp, sliced, stl_parts: list, fields = {} }) {
    return db.tx(() => {
      const p = db.get('SELECT * FROM products WHERE id=?', [Number(id)]) || fail('Ürün bulunamadı.');
      if (p.updated_at !== stamp) return { stale: true };
      const set = { updated_at: nowTs() };
      if (sliced) set.sliced = JSON.stringify(slicedClean(sliced) || fail('Tabla kaydı geçersiz.'));
      if (list) {
        const parts = stlPartsClean(list);
        if (!parts.length) fail('Model listesi boş.');
        Object.assign(set, { stl_parts: JSON.stringify(parts), stl_file: parts[0].file, stl_name: parts[0].name, stl_analysis: JSON.stringify(parts[0].analysis) });
      }
      for (const [k, label] of [['weight_g', 'Ağırlık'], ['support_g', 'Destek ağırlığı'], ['waste_g', 'Purge/fire'], ['print_minutes', 'Baskı süresi'], ['width_mm', 'Genişlik'], ['depth_mm', 'Derinlik'], ['height_mm', 'Yükseklik']]) if (fields[k] !== undefined) set[k] = num(fields[k], label);
      if (fields.materials) { const m = materialsClean(fields.materials, set.weight_g ?? p.weight_g, set.support_g ?? p.support_g); set.materials = m.length ? JSON.stringify(m) : null; }
      if (fields.filament_id) set.filament_id = (db.get('SELECT id FROM filaments WHERE id=?', [Number(fields.filament_id)]) || fail('Filament bulunamadı.')).id;
      const keys = Object.keys(set);
      db.run(`UPDATE products SET ${keys.map((k) => k + '=?').join(', ')} WHERE id=?`, [...keys.map((k) => set[k]), p.id]);
      const saved = db.get('SELECT * FROM products WHERE id=?', [p.id]);
      const s = settingsRaw();
      const weak = isSeparate(saved) ? weakestPlate(db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1', [p.id]).map((v) => variantView(saved, v, s))) : null;
      costHistoryAdd(saved, weak ? weak.unit_cost_kurus : productCost(saved, s).unitCost);
      audit('urun_hesap', 'products', p.id, { weight_g: saved.weight_g, print_minutes: saved.print_minutes });
      return { stale: false };
    });
  }
  // ------------------------------------------------------------ hazır ürün (raf) stoğu
  // Stok yalnızca hareketlerden hesaplanır: stok için baskı (+), siparişi stoktan karşılama (−), iptal (+), elle düzeltme
  function productStock(productId) {
    return db.all(`SELECT m.variant_id, v.name AS variant_name, SUM(m.qty) AS qty FROM product_stock_moves m LEFT JOIN product_variants v ON v.id=m.variant_id
      WHERE m.product_id=? GROUP BY m.variant_id HAVING SUM(m.qty) <> 0 ORDER BY v.name`, [productId]);
  }
  const stockQty = (productId, variantId) => db.value('SELECT COALESCE(SUM(qty),0) FROM product_stock_moves WHERE product_id=? AND variant_id IS ?', [productId, variantId || null]);
  function stockMoveInTx(productId, variantId, kind, qty, refs = {}, note = null) {
    if (!Number.isInteger(qty) || qty === 0) fail('Adet geçersiz.');
    const now = stockQty(productId, variantId);
    if (now + qty < 0) fail(`Rafta yeterli ürün yok. Mevcut: ${now} adet.`);
    db.run('INSERT INTO product_stock_moves(product_id, variant_id, kind, qty, order_id, order_item_id, job_id, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [productId, variantId || null, kind, qty, refs.order_id || null, refs.order_item_id || null, refs.job_id || null, optStr(note), nowTs()]);
    return now + qty;
  }
  function productStockMove({ product_id, variant_id = null, qty, note }) {
    return db.tx(() => {
      const p = db.get('SELECT id, name FROM products WHERE id=?', [product_id]) || fail('Ürün bulunamadı.');
      if (variant_id) db.get('SELECT id FROM product_variants WHERE id=? AND product_id=?', [variant_id, p.id]) || fail('Varyasyon bulunamadı.');
      const q = Math.round(Number(qty));
      if (!str(note)) fail('Raf stoğu düzeltmesinde açıklama zorunludur.');
      stockMoveInTx(p.id, variant_id, 'duzeltme', q, {}, note);
      audit('raf_stok_duzelt', 'products', p.id, { variant_id, qty: q });
      return productGet(p.id);
    });
  }
  // Sipariş satırını raftaki üründen karşıla: üretilmiş sayılır, filament düşmez, raf stoğu azalır
  function itemFromStock({ item_id, qty }) {
    return db.tx(() => {
      const it = db.get('SELECT * FROM order_items WHERE id=?', [item_id]) || fail('Sipariş satırı bulunamadı.');
      if (!it.product_id) fail('Özel ürün satırı raftan karşılanamaz.');
      const o = db.get('SELECT * FROM orders WHERE id=?', [it.order_id]);
      if (['iptal', 'iade', 'kargoda', 'teslim'].includes(o.status)) fail('Bu siparişte raftan karşılama yapılamaz.');
      const q = Number(qty);
      const left = it.qty - it.produced_qty - lineQty(it.id);
      if (!Number.isInteger(q) || q <= 0) fail('Adet geçersiz.');
      if (q > left) fail(`Bu satırda en fazla ${left} adet raftan karşılanabilir (kalanı üretildi veya üretim hattında).`);
      rackToItem(o, it, q);
      flow.syncProduced(o.id);
      return orderGet(o.id);
    });
  }
  function rackToItem(o, it, q) {
    stockMoveInTx(it.product_id, it.variant_id, 'satis', -q, { order_id: o.id, order_item_id: it.id }, `${o.order_no} — raftan karşılandı`);
    db.run('UPDATE order_items SET produced_qty = produced_qty + ?, from_stock_qty = from_stock_qty + ? WHERE id=?', [q, q, it.id]);
    audit('raftan_karsila', 'order_items', it.id, { qty: q });
  }
  function productDuplicate(id) {
    const p = productGet(id);
    return productSave({ ...p, id: null, sku: null, barcode: null, name: p.name + ' (kopya)', ...Object.fromEntries(MARKET_KEYS.map((k) => [k, p[k] ? { ...p[k], variants: null, variant_desi: null } : null])), variants: p.variants.map((v) => ({ ...v, id: null, barcode: null })) });
  }
  function productSetActive({ id, active }) {
    return db.tx(() => {
      db.run('UPDATE products SET active=?, updated_at=? WHERE id=?', [active ? 1 : 0, nowTs(), id]);
      return productGet(id);
    });
  }
  // Ürün kaydedilmeden önce formdaki değerlerle canlı maliyet önizlemesi
  function costPreview(p) {
    const s = settingsRaw();
    // Önizlemede yarım girilmiş satırlar (filament veya gram eksik) yok sayılır
    const draft = { ...p, materials: (Array.isArray(p.materials) ? p.materials : []).filter((m) => m && Number(m.filament_id) && Number(m.grams) > 0) };
    const breakdown = productCost(draft, s).breakdown;
    const unitCost = p.cost_mode === 'manual' ? Number(p.manual_cost_kurus) || 0 : breakdown.total;
    // Tabla tabla satılan üründe her tablanın kendi maliyeti, fiyatı ve kârı
    const plates = isSeparate(draft) ? (p.variants || []).filter((v) => v.plate).map((v) => {
      const cost = p.cost_mode === 'manual' ? unitCost : productCost(draft, s, v).breakdown.total;
      const price = v.price_kurus ?? (Number(p.price_kurus) || 0);
      const u = unitOf(draft, v).p;
      return { plate: v.plate, name: v.name, grams: gramsOf(u), minutes: u.print_minutes, unit_cost_kurus: cost, price_kurus: price, analysis: analyse(cost, price, s) };
    }) : null;
    return { plates, breakdown, unit_cost_kurus: unitCost, analysis: analyse(unitCost, Number(p.price_kurus) || 0, s) };
  }
  // Ayarlar → Maliyet'teki örnek hesap: kaydedilmemiş ayarlarla, programın kendi maliyet hesabı
  function settingsPreview({ settings = {}, tax = null, grams = 100, minutes = 300 } = {}) {
    const s = { ...settingsRaw(), ...settings };
    const fil = db.value('SELECT AVG(price_kg_kurus) FROM filaments WHERE active=1 AND price_kg_kurus>0') || 0;
    const breakdown = computeUnitCost({ weight_g: num(grams, 'Ağırlık'), print_minutes: num(minutes, 'Süre'), labor_minutes: s.default_labor_minutes, extras_kurus: s.default_extras_kurus, packaging_kurus: s.default_packaging_kurus, filament_price_kg_kurus: fil }, s);
    const taxes = tax ? market.cleanShared(tax) : null;
    const price = analyse(breakdown.total, 0, s, taxes).suggested || 0;
    // Son 30 günde biten baskıların süresi: aylık baskı saati için öneri
    const done = db.get(`SELECT COUNT(*) AS jobs, COALESCE(SUM(COALESCE(actual_minutes, qty * minutes_per)),0) AS minutes FROM print_jobs WHERE status='bitti' AND substr(finished_at,1,10) > ?`, [addDays(today(), -30)]);
    return { filament_kg_kurus: Math.round(fil), overhead_hour_kurus: Math.round(overheadHour(s)), fixed_total_kurus: fixedCosts(s.fixed_costs).reduce((a, x) => a + x.kurus, 0),
      breakdown, price_kurus: price, analysis: analyse(breakdown.total, price, s, taxes), last30: { jobs: done.jobs, hours: Math.round(done.minutes / 6) / 10 } };
  }

  // ------------------------------------------------------------ müşteriler
  const TR = new Intl.Collator('tr', { numeric: true }); // Ç, Ş, İ alfabedeki yerinde; "Ad 2", "Ad 10"dan önce
  function customersList({ search = '', limit = 0 } = {}) {
    const q = str(search);
    const params = [];
    let where = '';
    if (q) {
      const digits = q.replace(/\D/g, '');
      where = 'WHERE (c.first_name || \' \' || COALESCE(c.last_name,\'\')) LIKE ? OR c.instagram LIKE ? OR c.city LIKE ?';
      params.push(`%${q}%`, `%${q.replace(/^@/, '')}%`, `%${q}%`);
      if (digits.length >= 3) { where += ' OR c.phone_norm LIKE ?'; params.push(`%${digits}%`); }
    }
    const rows = db.all(`SELECT c.*, COALESCE(s.order_count,0) AS order_count, COALESCE(s.total_kurus,0) AS total_kurus, s.last_order
      FROM customers c LEFT JOIN (SELECT customer_id, SUM(status NOT IN ('iptal','iade')) AS order_count,
          SUM(CASE WHEN status NOT IN ('iptal','iade') THEN total_kurus ELSE 0 END) AS total_kurus, MAX(order_date) AS last_order
        FROM orders WHERE customer_id IS NOT NULL GROUP BY customer_id) s ON s.customer_id=c.id ${where}`, params)
      .sort((a, b) => TR.compare(a.first_name, b.first_name) || TR.compare(a.last_name || '', b.last_name || '') || a.id - b.id);
    return Number(limit) > 0 ? rows.slice(0, Number(limit)) : rows;
  }
  function customerFields(c) {
    const first = str(c.first_name) || fail('Müşteri adı zorunludur.');
    return {
      first_name: first, last_name: optStr(c.last_name), phone: optStr(c.phone), phone_norm: normPhone(c.phone),
      email: optStr(c.email), instagram: optStr(str(c.instagram).replace(/^@/, '')), city: optStr(c.city), district: optStr(c.district),
      address: optStr(c.address), postal_code: optStr(c.postal_code), notes: optStr(c.notes), updated_at: nowTs(),
    };
  }
  function customerUpsertInTx(c) {
    const f = customerFields(c);
    const keys = Object.keys(f);
    if (c.id) {
      db.get('SELECT id FROM customers WHERE id=?', [c.id]) || fail('Müşteri bulunamadı.');
      db.run(`UPDATE customers SET ${keys.map((k) => k + '=?').join(', ')} WHERE id=?`, [...keys.map((k) => f[k]), c.id]);
      return c.id;
    }
    return db.run(`INSERT INTO customers(created_at, ${keys.join(', ')}) VALUES (?, ${keys.map(() => '?').join(', ')})`, [nowTs(), ...keys.map((k) => f[k])]).lastId;
  }
  function customerSave(c) {
    return db.tx(() => {
      const phone = normPhone(c.phone);
      if (phone && phone !== (c.id && db.value('SELECT phone_norm FROM customers WHERE id=?', [c.id]))) {
        const dup = db.get('SELECT id, first_name, last_name FROM customers WHERE phone_norm=? AND id IS NOT ?', [phone, c.id || null]);
        if (dup) fail(`Bu telefon numarası zaten kayıtlı: ${dup.first_name} ${dup.last_name || ''}`.trim());
      }
      const id = customerUpsertInTx(c);
      return customerGet(id);
    });
  }
  const customerFindByPhone = (phone) => { const p = normPhone(phone); return p && p.length >= 7 ? db.get('SELECT * FROM customers WHERE phone_norm=?', [p]) : null; };
  function customerGet(id) {
    const c = db.get('SELECT * FROM customers WHERE id=?', [id]) || fail('Müşteri bulunamadı.');
    const orders = ordersList({ customer_id: id, includeArchived: true });
    const payments = db.all(`SELECT p.*, o.order_no, a.name AS account_name FROM payments p JOIN orders o ON o.id=p.order_id JOIN accounts a ON a.id=p.account_id
      WHERE o.customer_id=? AND p.reversed_by IS NULL ORDER BY p.paid_at DESC, p.id DESC`, [id]);
    const active = orders.filter((o) => !NOT_REVENUE.includes(o.status));
    return {
      ...c, orders, payments,
      stats: {
        order_count: active.length,
        total_kurus: active.reduce((a, o) => a + o.total_kurus, 0),
        paid_kurus: orders.reduce((a, o) => a + o.paid_kurus, 0),
        balance_kurus: active.reduce((a, o) => a + o.balance_kurus, 0),
        last_order: orders[0] ? orders[0].order_date : null,
        refunded_count: orders.filter((o) => o.status === 'iade').length,
      },
    };
  }

  // ------------------------------------------------------------ hesaplar
  function accountsList() {
    return db.all(`SELECT a.*,
      a.opening_kurus
      + COALESCE((SELECT SUM(CASE WHEN kind='tahsilat' THEN amount_kurus ELSE -amount_kurus END) FROM payments p WHERE p.account_id=a.id AND p.reversed_by IS NULL),0)
      + COALESCE((SELECT SUM(CASE WHEN kind IN ('gelir','sermaye') THEN amount_kurus WHEN kind IN ('gider','cekim','transfer') THEN -amount_kurus ELSE 0 END) FROM transactions t WHERE t.account_id=a.id AND t.reversed=0),0)
      + COALESCE((SELECT SUM(amount_kurus) FROM transactions t WHERE t.to_account_id=a.id AND t.kind='transfer' AND t.reversed=0),0)
      AS balance_kurus
      FROM accounts a ORDER BY a.active DESC, a.id`);
  }
  function accountSave(a) {
    return db.tx(() => {
      const name = str(a.name) || fail('Hesap adı zorunludur.');
      const opening = Number(a.opening_kurus || 0);
      if (!Number.isInteger(opening)) fail('Açılış bakiyesi geçersiz.');
      if (db.get('SELECT id FROM accounts WHERE name=? AND id IS NOT ?', [name, a.id || null])) fail('Bu adda bir hesap zaten var.');
      if (a.id) db.run('UPDATE accounts SET name=?, type=?, opening_kurus=?, active=? WHERE id=?', [name, str(a.type) || 'nakit', opening, a.active === 0 ? 0 : 1, a.id]);
      else db.run('INSERT INTO accounts(name, type, opening_kurus, created_at) VALUES (?,?,?,?)', [name, str(a.type) || 'nakit', opening, nowTs()]);
      return accountsList();
    });
  }
  function accountMovements(id) {
    return db.all(`SELECT * FROM (
        SELECT p.paid_at AS date, CASE WHEN p.kind='tahsilat' THEN 'Tahsilat' ELSE 'Müşteriye iade' END AS type, o.order_no AS ref,
               CASE WHEN p.kind='tahsilat' THEN p.amount_kurus ELSE -p.amount_kurus END AS amount_kurus, p.note, p.created_at
        FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.account_id=? AND p.reversed_by IS NULL
        UNION ALL
        SELECT t.tx_date, CASE t.kind WHEN 'gelir' THEN 'Gelir' WHEN 'gider' THEN 'Gider' WHEN 'sermaye' THEN 'Sermaye girişi' WHEN 'cekim' THEN 'Sahip para çekimi' ELSE 'Transfer (çıkış)' END,
               t.category, CASE WHEN t.kind IN ('gelir','sermaye') THEN t.amount_kurus ELSE -t.amount_kurus END, t.note, t.created_at
        FROM transactions t WHERE t.account_id=? AND t.reversed=0
        UNION ALL
        SELECT t.tx_date, 'Transfer (giriş)', t.category, t.amount_kurus, t.note, t.created_at FROM transactions t WHERE t.to_account_id=? AND t.kind='transfer' AND t.reversed=0
      ) ORDER BY date DESC, created_at DESC LIMIT 500`, [id, id, id]);
  }

  // ------------------------------------------------------------ siparişler
  // Siparişin tahsil edilen net tutarı ve para iadesi yapılıp yapılmadığı (iptal edilen ödeme kaydı sayılmaz)
  const PAID = `COALESCE((SELECT SUM(CASE WHEN p.kind='tahsilat' THEN p.amount_kurus ELSE -p.amount_kurus END) FROM payments p WHERE p.order_id=o.id AND p.reversed_by IS NULL),0)`;
  const REFUNDED = `EXISTS (SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.reversed_by IS NULL AND p.kind='iade')`;
  function orderMoney(o, { paid, refunded } = db.get(`SELECT ${PAID} AS paid, ${REFUNDED} AS refunded FROM orders o WHERE o.id=?`, [o.id])) {
    const owed = NOT_REVENUE.includes(o.status) ? 0 : o.total_kurus;
    const balance = owed - paid;
    let payStatus;
    if (NOT_REVENUE.includes(o.status)) payStatus = paid > 0 ? 'İade bekliyor' : (refunded ? 'İade edildi' : 'Ödenmedi');
    else if (paid <= 0) payStatus = 'Ödenmedi';
    else if (paid < owed) payStatus = 'Kısmi ödendi';
    else if (paid === owed) payStatus = 'Tamamı ödendi';
    else payStatus = 'Fazla ödeme';
    return { paid_kurus: paid, balance_kurus: Math.max(0, balance), overpaid_kurus: Math.max(0, -balance), payment_status: payStatus };
  }
  function ordersList({ search = '', status = '', from = '', to = '', customer_id = null, payment = '', late = false, includeArchived = false, due_from = '', due_to = '', limit = 0 } = {}) {
    const where = [];
    const params = [];
    if (!includeArchived) where.push('o.archived = 0');
    if (status === 'acik') where.push(`o.status NOT IN ('teslim','iptal','iade')`);
    else if (status === 'gonderilecek') where.push(`o.status NOT IN ('kargoda','teslim','iptal','iade')`);
    // Pano: bütün açık siparişler + son 14 günde teslim edilenler
    else if (status === 'pano') { where.push(`o.status NOT IN ('iptal','iade') AND (o.status <> 'teslim' OR substr(COALESCE(o.delivered_at, o.order_date),1,10) >= ?)`); params.push(addDays(today(), -14)); } else if (status) { where.push('o.status = ?'); params.push(status); }
    if (isDate(due_from)) { where.push('o.due_date >= ?'); params.push(due_from); }
    if (isDate(due_to)) { where.push('o.due_date <= ?'); params.push(due_to); }
    if (isDate(from)) { where.push('o.order_date >= ?'); params.push(from); }
    if (isDate(to)) { where.push('o.order_date <= ?'); params.push(to); }
    if (customer_id) { where.push('o.customer_id = ?'); params.push(customer_id); }
    if (late) { where.push(`o.due_date < ? AND o.status NOT IN ('teslim','iptal','iade','kargoda')`); params.push(today()); }
    if (str(search)) {
      const q = `%${str(search)}%`;
      where.push(`(o.order_no LIKE ? OR o.ship_name LIKE ? OR o.ship_phone LIKE ? OR c.instagram LIKE ? OR o.tracking_no LIKE ?
        OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id=o.id AND oi.name LIKE ?))`);
      params.push(q, q, q, `%${str(search).replace(/^@/, '')}%`, q, q);
    }
    const max = Number.isInteger(limit) && limit > 0 ? limit : 0;
    const rows = db.all(`SELECT o.*, c.instagram, c.first_name, c.last_name, ${PAID} AS pay_net, ${REFUNDED} AS pay_refunded,
        (SELECT COALESCE(SUM(qty),0) FROM order_items oi WHERE oi.order_id=o.id) AS item_count,
        (SELECT GROUP_CONCAT(name || CASE WHEN variant_name IS NOT NULL THEN ' (' || variant_name || ')' ELSE '' END || ' x' || qty, ', ') FROM order_items oi WHERE oi.order_id=o.id) AS item_summary,
        (SELECT GROUP_CONCAT(img, '|') FROM (SELECT p.image AS img FROM order_items oi JOIN products p ON p.id=oi.product_id
          WHERE oi.order_id=o.id AND p.image IS NOT NULL AND p.image<>'' GROUP BY p.image ORDER BY MIN(oi.id))) AS item_images
      FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.order_date DESC, o.id DESC ${max && !payment ? `LIMIT ${max}` : ''}`, params);
    const t = today();
    let out = rows.map(({ pay_net, pay_refunded, ...o }) => ({ ...o, ...orderMoney(o, { paid: pay_net, refunded: pay_refunded }), status_label: STATUS_LABEL[o.status], is_late: !!(o.due_date && o.due_date < t && !['teslim', 'iptal', 'iade', 'kargoda'].includes(o.status)) }));
    if (payment === 'acik') out = out.filter((o) => o.balance_kurus > 0);
    else if (payment) out = out.filter((o) => o.payment_status === payment);
    return max ? out.slice(0, max) : out;
  }
  function orderGet(id) {
    const o = db.get('SELECT o.*, c.instagram, c.first_name, c.last_name, c.email FROM orders o LEFT JOIN customers c ON c.id=o.customer_id WHERE o.id=?', [id]) || fail('Sipariş bulunamadı.');
    const items = db.all(`SELECT oi.*, p.code AS product_code, p.image AS product_image, p.printer_id AS product_printer_id,
        (SELECT COALESCE(SUM(j.qty),0) FROM print_jobs j WHERE j.order_item_id=oi.id AND j.status IN ('sirada','basiyor')) AS line_qty,
        (SELECT COALESCE(SUM(m.qty),0) FROM product_stock_moves m WHERE m.product_id=oi.product_id AND m.variant_id IS oi.variant_id) AS rack_qty
      FROM order_items oi LEFT JOIN products p ON p.id=oi.product_id WHERE oi.order_id=? ORDER BY oi.id`, [id])
      .map((i, _, all) => ({ ...i, cost_snapshot: parseJson(i.cost_snapshot, null), plates: production.itemPlates(i), colors: production.itemColors(i), product_image: (all.some((x) => x.variant_id) && (plateViews().get(i.variant_id) || {}).image) || i.product_image }));
    const payments = db.all('SELECT p.*, a.name AS account_name FROM payments p JOIN accounts a ON a.id=p.account_id WHERE p.order_id=? ORDER BY p.paid_at, p.id', [id]);
    const history = db.all('SELECT * FROM order_status_history WHERE order_id=? ORDER BY id', [id])
      .map((h) => ({ ...h, from_label: STATUS_LABEL[h.from_status] || null, to_label: STATUS_LABEL[h.to_status] }));
    const consumption = db.all(`SELECT m.*, f.name AS filament_name FROM filament_movements m JOIN filaments f ON f.id=m.filament_id WHERE m.order_id=? ORDER BY m.id`, [id]);
    const actualMaterial = consumption.reduce((a, m) => a + m.cost_kurus, 0);
    const waste = consumption.filter((m) => m.kind === 'fire').reduce((a, m) => a + m.cost_kurus, 0);
    const money = orderMoney(o);
    const pr = orderProfit(o, actualMaterial - waste);
    const shippingTx = o.shipping_tx_id ? db.get('SELECT t.id, t.account_id, t.tx_date, a.name AS account_name FROM transactions t JOIN accounts a ON a.id=t.account_id WHERE t.id=? AND t.reversed=0', [o.shipping_tx_id]) : null;
    return {
      ...o, ...money, status_label: STATUS_LABEL[o.status], items, payments, history, consumption,
      shipping_account_id: shippingTx ? shippingTx.account_id : null,
      shipping_account_name: shippingTx ? shippingTx.account_name : null,
      editable_items: itemsEditable(o, items),
      flow_mismatch: flow.mismatch(o, items),
      profit: {
        revenue_kurus: pr.revenue,
        estimated_cost_kurus: pr.lost ? 0 : o.cost_total_kurus,
        shipping_cost_kurus: o.shipping_cost_kurus,
        commission_kurus: pr.commission,
        lost_material_kurus: pr.lost ? actualMaterial - waste : 0,
        lost: pr.lost,
        profit_kurus: pr.profit,
        margin: pr.revenue > 0 ? (pr.profit / pr.revenue) * 100 : 0,
        actual_material_kurus: actualMaterial,
        waste_kurus: waste,
      },
    };
  }

  // Sipariş kârı. Satılan siparişte: ciro − tahmini maliyet − kargoya ödenen − komisyon.
  // İptal/iade siparişte ciro yoktur; zarar = kargoya ödenen + üretimde gerçekten harcanan filament
  // (fireler ayrıca "gerçekleşen fire" olarak sayıldığı için burada tekrar eklenmez).
  function orderProfit(o, usedMaterialKurus) {
    if (NOT_REVENUE.includes(o.status)) {
      return { lost: true, revenue: 0, commission: 0, profit: -(o.shipping_cost_kurus + (usedMaterialKurus || 0)) };
    }
    return { lost: false, revenue: o.total_kurus, commission: o.commission_kurus, profit: o.total_kurus - o.cost_total_kurus - o.shipping_cost_kurus - o.commission_kurus };
  }
  const usedMaterial = (orderId) => db.value(`SELECT COALESCE(SUM(cost_kurus),0) FROM filament_movements WHERE order_id=? AND kind='tuketim'`, [orderId]);

  // Üretime başlamamış sipariş: üretim/fire kaydı yok ve durum üretim öncesi.
  const EDITABLE_STATUSES = ['alindi', 'tasarim', 'sirada', 'beklemede'];
  function itemsEditable(o, items) {
    if (!EDITABLE_STATUSES.includes(o.status)) return false;
    if ((items || db.all('SELECT produced_qty FROM order_items WHERE order_id=?', [o.id])).some((i) => i.produced_qty > 0)) return false;
    if (db.get(`SELECT j.id FROM print_jobs j JOIN order_items oi ON oi.id=j.order_item_id WHERE oi.order_id=? AND j.status<>'iptal' LIMIT 1`, [o.id])) return false;
    // Geri alınmış üretimin hareketleri birbirini götürür; fire ve basılmış tabla engeldir
    return !db.get("SELECT filament_id FROM filament_movements WHERE order_id=? GROUP BY filament_id HAVING ABS(SUM(grams)) > 0.05 OR SUM(kind='fire') > 0 LIMIT 1", [o.id]);
  }

  function buildItems(items, s) {
    if (!Array.isArray(items) || !items.length) fail('Sepet boş. En az bir ürün ekleyin.');
    return items.map((it, idx) => {
      const qty = Number(it.qty);
      if (!Number.isInteger(qty) || qty <= 0) fail(`${idx + 1}. satır: adet geçersiz.`);
      let row;
      if (it.product_id) {
        const p = db.get('SELECT * FROM products WHERE id=?', [it.product_id]) || fail(`${idx + 1}. satır: ürün bulunamadı.`);
        let v = null;
        if (it.variant_id) {
          v = db.get('SELECT * FROM product_variants WHERE id=? AND product_id=?', [it.variant_id, p.id]) || fail(`${idx + 1}. satır: varyasyon bulunamadı.`);
        }
        // Dosyada birden çok ayrı ürün varsa hangisinin satıldığı belli olmalı (kayıtlı eski satır olduğu gibi kalır)
        if (!v && !it.id && isSeparate(p)) fail(`${p.name}: bu dosyada birden çok ürün var. Hangisinin üretileceğini seçin.`);
        const c = productCost(p, s, v);
        const unit = unitOf(p, v).p;
        const listPrice = v && v.price_kurus !== null ? v.price_kurus : p.price_kurus;
        const unitPrice = it.unit_price_kurus === undefined || it.unit_price_kurus === null ? listPrice : kurus(it.unit_price_kurus, `${p.name} fiyatı`);
        row = {
          product_id: p.id, variant_id: v ? v.id : null, name: p.name, variant_name: v ? v.name : null, qty,
          unit_price_kurus: unitPrice, unit_cost_kurus: c.unitCost,
          weight_g: gramsOf(unit), print_minutes: unit.print_minutes, filament_id: c.filament_id, materials: c.materials ? JSON.stringify(c.materials) : null,
          // Anlık görüntü: sonradan fiyat/maliyet değişse bile bu sipariş etkilenmez.
          cost_snapshot: JSON.stringify({
            mode: p.cost_mode, list_price_kurus: listPrice, filament_name: c.filament_name, filament_price_kg_kurus: c.filament_price_kg_kurus,
            electricity_kwh_kurus: Number(s.electricity_kwh_kurus), machine_hour_kurus: Number(s.machine_hour_kurus), labor_hour_kurus: Number(s.labor_hour_kurus),
            maintenance_hour_kurus: Number(s.maintenance_hour_kurus) || 0, overhead_hour_kurus: Math.round(overheadHour(s)),
            breakdown: c.breakdown,
          }),
        };
      } else {
        const name = str(it.name) || fail(`${idx + 1}. satır: özel ürün adı zorunludur.`);
        row = {
          product_id: null, variant_id: null, name, variant_name: optStr(it.variant_name), qty,
          unit_price_kurus: kurus(it.unit_price_kurus, `${name} fiyatı`), unit_cost_kurus: kurus(it.unit_cost_kurus, `${name} maliyeti`),
          weight_g: num(it.weight_g, 'Ağırlık'), print_minutes: Math.round(num(it.print_minutes, 'Süre')), filament_id: it.filament_id || null, materials: null,
          cost_snapshot: JSON.stringify({ mode: 'ozel' }),
        };
      }
      const gross = row.qty * row.unit_price_kurus;
      const discount = kurus(it.discount_kurus, `${row.name} indirimi`);
      if (discount > gross) fail(`${row.name}: indirim satır tutarından büyük olamaz.`);
      return { ...row, discount_kurus: discount, line_total_kurus: gross - discount, note: optStr(it.note) };
    });
  }

  function cartTotals(args) {
    const s = settingsRaw();
    const items = buildItems(args.items, s);
    // Düzenlenen siparişte kendi oranı kullanılır
    const rate = args.commission_rate !== undefined && args.commission_rate !== null ? args.commission_rate : s.commission_rate;
    const own = args.edit_order_id ? db.get('SELECT sale_fee_kurus FROM orders WHERE id=?', [Number(args.edit_order_id)]) : null;
    return { ...totalsFrom(items, args, rate, args.channel, own ? own.sale_fee_kurus : s.sale_fee_kurus), shortages: shortagesFor(items, args.edit_order_id) };
  }
  // Sepetteki ürünlerin filament ihtiyacı (çok renkliyse her filamente kendi gramıyla)
  function materialNeeds(items) {
    const need = {};
    for (const i of items) {
      const left = i.qty - (i.produced_qty || 0);
      if (left <= 0) continue;
      const mats = i.materials ? parseJson(i.materials, null) : null;
      if (Array.isArray(mats) && mats.length) {
        for (const m of mats) if (m && m.filament_id) need[m.filament_id] = (need[m.filament_id] || 0) + left * Number(m.grams || 0);
      } else if (i.filament_id && Number(i.weight_g) > 0) need[i.filament_id] = (need[i.filament_id] || 0) + left * Number(i.weight_g);
    }
    return need;
  }
  // Stok uyarısı: ihtiyaç > (stok − diğer açık siparişlerin rezervi). Düzenlenen siparişin kendi rezervi geri eklenir.
  function shortagesFor(items, editOrderId) {
    if (settingsRaw().stock_tracking !== '1') return [];
    const need = materialNeeds(items);
    if (!Object.keys(need).length) return [];
    const own = editOrderId ? materialNeeds(db.all('SELECT * FROM order_items WHERE order_id=?', [editOrderId])) : {};
    const r1 = (x) => Math.round(x * 10) / 10;
    const fl = filamentsList({ includeInactive: true });
    const out = [];
    for (const [id, g] of Object.entries(need)) {
      const f = fl.find((x) => x.id === Number(id));
      if (!f) continue;
      const avail = f.available_g + (own[id] || 0);
      if (g > avail + 0.05) out.push({ filament_id: f.id, name: f.name, color: f.color, color_hex: f.color_hex, need_g: r1(g), available_g: r1(Math.max(0, avail)), missing_g: r1(g - Math.max(0, avail)) });
    }
    return out;
  }
  const commissionRate = (r) => { const x = Number(r); return Number.isFinite(x) && x > 0 && x < 100 ? x : 0; };
  function totalsFrom(items, args, rate = 0, channel = null, saleFee = 0) {
    const subtotal = items.reduce((a, i) => a + i.line_total_kurus, 0);
    const orderDiscount = kurus(args.order_discount_kurus, 'Sipariş indirimi');
    if (orderDiscount > subtotal) fail('Sipariş indirimi ara toplamdan büyük olamaz.');
    const shipping = kurus(args.shipping_kurus, 'Kargo ücreti');
    const extra = kurus(args.extra_kurus, 'Ek ücret');
    const total = subtotal - orderDiscount + shipping + extra;
    const cost = items.reduce((a, i) => a + i.qty * i.unit_cost_kurus, 0);
    // Komisyon müşterinin ödediği toplam tutar üzerinden hesaplanır
    // Trendyol / Dolap siparişi: komisyon + hizmet bedeli + stopaj (Pazar yeri fiyatı sayfasındaki ayarlar). Kargo siparişte ayrıca girilir.
    const mk = marketOfChannel(channel);
    const mf = mk ? marketOrderFees(mk, items, { subtotal, orderDiscount, total }) : null;
    // Kendi satışında: komisyon + sipariş başına sabit işlem ücreti (ödeme altyapısı vb.); tutardan büyük olamaz
    const own = Math.max(0, Math.round(Number(saleFee) || 0));
    const fee = mf || !(total > 0) ? 0 : Math.min(own, total - Math.round((total * commissionRate(rate)) / 100));
    const commission = mf ? mf.fee : Math.round((total * commissionRate(rate)) / 100) + fee;
    const profit = total - cost - commission;
    return {
      items,
      qty: items.reduce((a, i) => a + i.qty, 0),
      weight_g: items.reduce((a, i) => a + i.qty * i.weight_g, 0),
      print_minutes: items.reduce((a, i) => a + i.qty * i.print_minutes, 0),
      subtotal_kurus: subtotal,
      item_discount_kurus: items.reduce((a, i) => a + i.discount_kurus, 0),
      order_discount_kurus: orderDiscount,
      shipping_kurus: shipping,
      extra_kurus: extra,
      total_kurus: total,
      cost_kurus: cost,
      commission_rate: mf ? mf.rate : commissionRate(rate),
      sale_fee_kurus: mk ? 0 : own,
      commission_kurus: commission,
      profit_kurus: profit,
      margin: total > 0 ? (profit / total) * 100 : 0,
    };
  }

  function orderCreate(args) {
    return db.tx(() => {
      // Çift kayıt koruması: aynı istek ikinci kez gelirse mevcut sipariş döner
      if (args.client_ref) {
        const existing = db.get('SELECT id FROM orders WHERE client_ref=?', [args.client_ref]);
        if (existing) return { id: existing.id, duplicate: true };
      }
      const s = settingsRaw();
      const totals = totalsFrom(buildItems(args.items, s), args, s.commission_rate, str(args.channel), s.sale_fee_kurus);
      const cust = args.customer || {};
      let customerId = cust.id || null;
      if (!customerId && str(cust.first_name)) {
        const found = customerFindByPhone(cust.phone);
        customerId = found ? found.id : customerUpsertInTx(cust);
      }
      if (customerId && args.update_customer) {
        // Yalnızca formda gelen alanları güncelle; e-posta, not gibi diğer alanlar korunur
        const existing = db.get('SELECT * FROM customers WHERE id=?', [customerId]) || fail('Müşteri bulunamadı.');
        const merged = { ...existing };
        for (const [k, v] of Object.entries(cust)) if (v !== undefined && k !== 'id') merged[k] = v;
        customerUpsertInTx({ ...merged, id: customerId });
      }
      const ship = args.ship || {};
      const shipName = str(ship.name) || [str(cust.first_name), str(cust.last_name)].filter(Boolean).join(' ');
      if (!shipName) fail('Alıcı adı zorunludur.');
      const orderDate = isDate(args.order_date) ? args.order_date : today();
      if (args.due_date && !isDate(args.due_date)) fail('Teslim tarihi geçersiz.');
      const start = STATUS_LABEL[args.status] ? args.status : 'alindi';
      if (NOT_REVENUE.includes(start)) fail('İptal veya iade başlangıç durumu olamaz.');
      // Üretimi bitmiş durumla açılan siparişin üretim kaydı da tutulur
      const status = DONE.includes(start) ? 'alindi' : start;
      const orderNo = nextNumber('order', s.order_prefix || 'SP');
      const ts = nowTs();
      const id = db.run(`INSERT INTO orders(order_no, client_ref, customer_id, status, priority, channel, order_date, due_date,
          ship_name, ship_phone, ship_city, ship_district, ship_address, ship_postal,
          items_subtotal_kurus, order_discount_kurus, shipping_kurus, extra_kurus, extra_label, total_kurus, cost_total_kurus, note, created_at, updated_at,
          commission_rate, commission_kurus, sale_fee_kurus)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [orderNo, optStr(args.client_ref), customerId, status, args.priority === 'acil' ? 'acil' : 'normal', str(args.channel) || 'Instagram', orderDate, optStr(args.due_date),
        shipName, optStr(ship.phone ?? cust.phone), optStr(ship.city ?? cust.city), optStr(ship.district ?? cust.district), optStr(ship.address ?? cust.address), optStr(ship.postal ?? cust.postal_code),
        totals.subtotal_kurus, totals.order_discount_kurus, totals.shipping_kurus, totals.extra_kurus, optStr(args.extra_label), totals.total_kurus, totals.cost_kurus, optStr(args.note), ts, ts,
        totals.commission_rate, totals.commission_kurus, totals.sale_fee_kurus]).lastId;
      insertItems(id, totals.items, ts);
      db.run('INSERT INTO order_status_history(order_id, from_status, to_status, note, created_at) VALUES (?,?,?,?,?)', [id, null, status, 'Sipariş oluşturuldu', ts]);
      if (args.initial_payment && Number(args.initial_payment.amount_kurus) > 0) {
        paymentAddInTx({ ...args.initial_payment, order_id: id, kind: 'tahsilat', client_ref: args.client_ref ? args.client_ref + ':pay' : null });
      }
      audit('siparis_olustur', 'orders', id, { order_no: orderNo, total: totals.total_kurus });
      if (start !== status) orderSetStatus({ id, status: start });
      return { id, order_no: orderNo, duplicate: false };
    });
  }
  function insertItems(id, items, ts) {
      for (const i of items) {
        db.run(`INSERT INTO order_items(order_id, product_id, variant_id, name, variant_name, qty, unit_price_kurus, discount_kurus, line_total_kurus,
            unit_cost_kurus, weight_g, print_minutes, filament_id, cost_snapshot, note, created_at${i.plates ? ', plates' : ''}${i.materials ? ', materials' : ''}) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?${i.plates ? ',?' : ''}${i.materials ? ',?' : ''})`,
        [id, i.product_id, i.variant_id, i.name, i.variant_name, i.qty, i.unit_price_kurus, i.discount_kurus, i.line_total_kurus,
          i.unit_cost_kurus, i.weight_g, i.print_minutes, i.filament_id, i.cost_snapshot, i.note, ts, ...(i.plates ? [i.plates] : []), ...(i.materials ? [i.materials] : [])]);
      }
  }
  // Üretime verirken "yalnız şu tablalar" seçilince satır seçilen tablalara göre yeniden hesaplanır: gram, süre, malzeme ve maliyet.
  // Müşteriye verilen fiyat değişmez. Tek tabla ayrı ürünse satır o varyasyona bağlanır.
  function itemSetPlates(it, indexes) {
    const p = db.get('SELECT * FROM products WHERE id=?', [it.product_id]) || fail('Ürün bulunamadı.');
    const s = settingsRaw();
    const picked = pickedPlates(slicedOf(p));
    const list = picked.filter((x) => indexes.includes(x.index));
    if (!list.length) fail('En az bir tabla seçin.');
    const v0 = it.variant_id ? db.get('SELECT * FROM product_variants WHERE id=?', [it.variant_id]) : null;
    const v = !v0 && list.length === 1 && isSeparate(p) ? db.get('SELECT * FROM product_variants WHERE product_id=? AND plate=? AND active=1 ORDER BY id LIMIT 1', [p.id, list[0].index]) : null;
    const only = v || list.length === picked.length ? null : list.map((x) => x.index);
    const base = { ...p, filament_id: it.filament_id || p.filament_id };
    const c = productCost(base, s, v || v0, only);
    const u = unitOf(base, v || v0, only).p;
    const names = list.every((x) => x.name) ? list.map((x) => x.name).join(', ') : '';
    const label = v ? v.name : only ? [v0 && v0.name, names && names.length <= 60 ? names : `Tabla ${only.join(', ')}`].filter(Boolean).join(' · ') : v0 ? v0.name : null;
    db.run('UPDATE order_items SET variant_id=?, variant_name=?, plates=?, weight_g=?, print_minutes=?, filament_id=?, materials=?, unit_cost_kurus=?, cost_snapshot=? WHERE id=?', [
      (v || v0 || {}).id || null, label, only ? JSON.stringify(only) : null, gramsOf(u), u.print_minutes, c.filament_id, c.materials ? JSON.stringify(c.materials) : null, c.unitCost,
      JSON.stringify({ ...(parseJson(it.cost_snapshot, null) || {}), filament_name: c.filament_name, filament_price_kg_kurus: c.filament_price_kg_kurus, breakdown: c.breakdown }), it.id]);
    db.run('UPDATE orders SET cost_total_kurus=(SELECT COALESCE(SUM(qty*unit_cost_kurus),0) FROM order_items WHERE order_id=orders.id), updated_at=? WHERE id=?', [nowTs(), it.order_id]);
    audit('siparis_tabla_sec', 'order_items', it.id, { plates: list.map((x) => x.index) });
    return db.get('SELECT * FROM order_items WHERE id=?', [it.id]);
  }

  // Üretime başlamamış siparişin ürünlerini, adetlerini, fiyatlarını ve ek tutarlarını değiştirir.
  // Değişmeyen satırların maliyet anlık görüntüsü korunur; yeni/değişen satırlar güncel maliyetle hesaplanır.
  function orderEditItems(args) {
    return db.tx(() => {
      const o = db.get('SELECT * FROM orders WHERE id=?', [args.id]) || fail('Sipariş bulunamadı.');
      if (!itemsEditable(o)) fail('Üretimi başlamış, üretim hattına atanmış, kargolanmış veya kapanmış siparişin ürünleri değiştirilemez. Yalnızca üretim hattına atanmamış, üretim kaydı/fire girilmemiş, "Alındı", "Tasarım", "Üretim sırasında" veya "Beklemede" durumundaki siparişler düzenlenebilir.');
      const s = settingsRaw();
      const old = db.all('SELECT * FROM order_items WHERE order_id=?', [o.id]);
      const built = buildItems(args.items, s).map((row, idx) => {
        const src = args.items[idx];
        const prev = src && src.id ? old.find((x) => x.id === Number(src.id)) : null;
        // Aynı ürün/seçenek ise eski maliyet anlık görüntüsünü koru (adet/fiyat değişse bile birim maliyet aynı kalır)
        if (prev && row.product_id && prev.product_id === row.product_id && (prev.variant_id || null) === (row.variant_id || null)) {
          return { ...row, unit_cost_kurus: prev.unit_cost_kurus, weight_g: prev.weight_g, print_minutes: prev.print_minutes, filament_id: prev.filament_id, materials: prev.materials, cost_snapshot: prev.cost_snapshot, plates: prev.plates, variant_name: prev.variant_name };
        }
        return row;
      });
      const extras = {
        order_discount_kurus: args.order_discount_kurus ?? o.order_discount_kurus,
        shipping_kurus: args.shipping_kurus ?? o.shipping_kurus,
        extra_kurus: args.extra_kurus ?? o.extra_kurus,
      };
      const totals = totalsFrom(built, extras, o.commission_rate, o.channel, o.sale_fee_kurus);
      const ts = nowTs();
      // Geri alınmış üretimin kayıtları durur, yalnız silinen satıra bağları kalkar
      for (const t of ['print_jobs', 'filament_movements', 'product_stock_moves']) db.run(`UPDATE ${t} SET order_item_id=NULL WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=?)`, [o.id]);
      db.run('DELETE FROM order_items WHERE order_id=?', [o.id]);
      insertItems(o.id, totals.items, ts);
      db.run(`UPDATE orders SET items_subtotal_kurus=?, order_discount_kurus=?, shipping_kurus=?, extra_kurus=?, extra_label=?, total_kurus=?, cost_total_kurus=?,
          commission_rate=?, commission_kurus=?, updated_at=? WHERE id=?`,
      [totals.subtotal_kurus, totals.order_discount_kurus, totals.shipping_kurus, totals.extra_kurus, args.extra_label === undefined ? o.extra_label : optStr(args.extra_label),
        totals.total_kurus, totals.cost_kurus, totals.commission_rate, totals.commission_kurus, ts, o.id]);
      const fmt = (k) => (k / 100).toFixed(2).replace('.', ',') + ' TL';
      db.run('INSERT INTO order_status_history(order_id, from_status, to_status, note, created_at) VALUES (?,?,?,?,?)',
        [o.id, o.status, o.status, `Ürünler düzenlendi: toplam ${fmt(o.total_kurus)} → ${fmt(totals.total_kurus)}`, ts]);
      audit('siparis_urun_duzenle', 'orders', o.id, { old_total: o.total_kurus, new_total: totals.total_kurus, old_items: old.map((i) => [i.name, i.variant_name, i.qty, i.unit_price_kurus]) });
      return orderGet(o.id);
    });
  }

  // Kargoya ödenen tutar: seçilen kasa/bankadan "Kargo" gideri olarak düşer ve siparişe bağlanır.
  // Bu bağlı kayıt kâr hesabında yalnızca siparişin maliyeti olarak sayılır (faaliyet giderine tekrar girmez).
  // Tutar veya hesap değişirse eski kayıt iz bırakarak iptal edilir, yenisi açılır.
  function setShippingCost(o, amountIn, accountIn, company) {
    const amount = kurus(amountIn, 'Kargo maliyeti');
    const accountId = accountIn ? Number(accountIn) : null;
    if (accountId) db.get('SELECT id FROM accounts WHERE id=?', [accountId]) || fail('Kargo ücretinin ödendiği hesap bulunamadı.');
    const prev = o.shipping_tx_id ? db.get('SELECT * FROM transactions WHERE id=? AND reversed=0', [o.shipping_tx_id]) : null;
    if (amount > 0 && !accountId && !prev && amount !== o.shipping_cost_kurus) fail('Kargo ücretini ödediğiniz kasa/banka hesabını seçin.');
    const target = accountId || (prev ? prev.account_id : null);
    const wantTx = amount > 0 && !!target;
    let txId = prev ? prev.id : null;
    if (prev && (!wantTx || prev.amount_kurus !== amount || prev.account_id !== target)) {
      db.run("UPDATE transactions SET reversed=1, note=COALESCE(note,'') || ? WHERE id=?", [' [Kargo ücreti siparişte değiştirildi]', prev.id]);
      audit('kargo_gider_iptal', 'transactions', prev.id, { order: o.order_no });
      txId = null;
    }
    if (wantTx && !txId) {
      txId = db.run('INSERT INTO transactions(kind, category, amount_kurus, account_id, tx_date, note, order_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
        ['gider', 'Kargo', amount, target, today(), `${o.order_no} kargo ücreti${company ? ' — ' + company : ''}`, o.id, nowTs()]).lastId;
      audit('kargo_gider', 'transactions', txId, { order: o.order_no, amount });
    }
    db.run('UPDATE orders SET shipping_cost_kurus=?, shipping_tx_id=? WHERE id=?', [amount, txId, o.id]);
  }

  function orderUpdateInfo(args) {
    return db.tx(() => {
      const o = db.get('SELECT * FROM orders WHERE id=?', [args.id]) || fail('Sipariş bulunamadı.');
      if (args.due_date && !isDate(args.due_date)) fail('Teslim tarihi geçersiz.');
      const ship = args.ship || {};
      db.run(`UPDATE orders SET due_date=?, priority=?, note=?, ship_name=?, ship_phone=?, ship_city=?, ship_district=?, ship_address=?, ship_postal=?,
          cargo_company=?, tracking_no=?, updated_at=? WHERE id=?`,
      [optStr(args.due_date), args.priority === 'acil' ? 'acil' : 'normal', optStr(args.note), str(ship.name) || o.ship_name, optStr(ship.phone), optStr(ship.city),
        optStr(ship.district), optStr(ship.address), optStr(ship.postal), optStr(args.cargo_company), optStr(args.tracking_no), nowTs(), o.id]);
      setShippingCost(o, args.shipping_cost_kurus, args.shipping_account_id, optStr(args.cargo_company));
      audit('siparis_guncelle', 'orders', o.id, null);
      return orderGet(o.id);
    });
  }

  // Kargoya verme: kargo bilgisi, ödenen ücret (ve kasası) ile durum değişikliği tek işlemde kaydedilir.
  function orderShip(args) {
    return db.tx(() => {
      const o = db.get('SELECT * FROM orders WHERE id=?', [args.id]) || fail('Sipariş bulunamadı.');
      checkTransition(o.status, 'kargoda');
      db.run('UPDATE orders SET cargo_company=?, tracking_no=?, updated_at=? WHERE id=?', [optStr(args.cargo_company), optStr(args.tracking_no), nowTs(), o.id]);
      setShippingCost(o, args.shipping_cost_kurus, args.shipping_account_id, optStr(args.cargo_company));
      return orderSetStatus({ id: o.id, status: 'kargoda', note: args.note, deduct: args.deduct, from_rack: args.from_rack });
    });
  }

  // Durum değişince üretim kaydı da buna uyar (orderflow.js): reopen { items: [{ id, qty }], mode: 'geri_al'|'yeniden', reason } ürünü
  // üretime döndürürken; deduct / from_rack üretilmemiş ürünü tamamlarken; to_rack iptal ve iadede ürünü rafa alırken kullanılır.
  function orderSetStatus({ id, status, note, reopen, deduct, from_rack, to_rack }) {
    return db.tx(() => {
      const o = db.get('SELECT * FROM orders WHERE id=?', [id]) || fail('Sipariş bulunamadı.');
      checkTransition(o.status, status);
      const ts = nowTs();
      const extra = {};
      if (status === 'kargoda' && !o.shipped_at) extra.shipped_at = ts;
      if (status === 'teslim') extra.delivered_at = ts;
      if (status === 'iptal') extra.cancelled_at = ts;
      // Yanlış işaretlenen kargo ve teslim geri alınınca tarihi de kalkar
      if (o.status === 'teslim' && status === 'kargoda') extra.delivered_at = null;
      if (o.status === 'kargoda' && !['teslim', 'iptal', 'iade'].includes(status)) extra.shipped_at = null;
      const sets = ['status=?', 'updated_at=?', ...Object.keys(extra).map((k) => k + '=?')];
      db.run(`UPDATE orders SET ${sets.join(', ')} WHERE id=?`, [status, ts, ...Object.values(extra), id]);
      const hid = db.run('INSERT INTO order_status_history(order_id, from_status, to_status, note, created_at) VALUES (?,?,?,?,?)', [id, o.status, status, optStr(note), ts]).lastId;
      audit('siparis_durum', 'orders', id, { from: o.status, to: status });
      const done = flow.apply(o, status, { reopen, deduct, from_rack, to_rack });
      if (done) db.run('UPDATE order_status_history SET note=? WHERE id=?', [[optStr(note), done].filter(Boolean).join(' · '), hid]);
      return orderGet(id);
    });
  }

  function orderArchive({ id, archived }) {
    return db.tx(() => {
      const o = db.get('SELECT status FROM orders WHERE id=?', [id]) || fail('Sipariş bulunamadı.');
      // Arşivdeki açık sipariş üretim hattında görünmez ama filamenti ayrılmış kalırdı
      if (archived && !CLOSED.includes(o.status)) fail('Açık sipariş arşive kaldırılamaz. Önce teslim edildi, iptal veya iade durumuna alın.');
      db.run('UPDATE orders SET archived=?, updated_at=? WHERE id=?', [archived ? 1 : 0, nowTs(), id]);
      return orderGet(id);
    });
  }

  // Kısmi üretim: üretilen adedi ve gerçek filament tüketimini kaydeder.
  // Sipariş ekranından "Üretildi". printer_id verilirse (0.20.0) baskı geçmişine sonucuyla birlikte bitmiş deneme olarak da yazılır.
  // colors: tanımlı renginden başka renkle basıldıysa ([{ key, filament_id }]); sipariş satırı değişmez.
  function itemProduce({ item_id, qty, grams, deduct_stock = true, client_ref, printer_id, minutes, result, reason, note, photo, colors = null }) {
    return db.tx(() => {
      if (client_ref && db.get('SELECT id FROM audit_logs WHERE action=? AND detail=?', ['uretim', JSON.stringify({ ref: client_ref })])) {
        return orderGet(db.value('SELECT order_id FROM order_items WHERE id=?', [item_id]));
      }
      const it = db.get('SELECT * FROM order_items WHERE id=?', [item_id]) || fail('Sipariş satırı bulunamadı.');
      const q = Number(qty);
      // Üretim hattında sıradaki/basılan adetler elle "Üretildi" ile ikinci kez sayılamaz
      const inLine = lineQty(it.id);
      if (inLine > 0 && Number.isInteger(q) && it.produced_qty + q + inLine > it.qty) {
        fail(`Bu ürünün ${inLine} adedi üretim hattında (yazıcı sırasında). Elle en fazla ${Math.max(0, it.qty - it.produced_qty - inLine)} adet kaydedilebilir; hattaki işler "Bitir" ile kaydedilir.`);
      }
      const g0 = grams === undefined || grams === null || grams === '' ? Math.round(it.weight_g * q * 10) / 10 : num(grams, 'Gram');
      const used = production.painted({ filament_id: it.filament_id, materials: it.materials }, colors);
      const at = printer_id ? production.itemAttempt({ ...it, filament_id: used.filament_id, materials: used.materials }, { printer_id, qty: q, grams: g0, minutes, result, reason, note, photo }) : null;
      const g = produceInTx(it, q, g0, { deduct: deduct_stock, filamentId: used.filament_id, materials: used.materials, jobId: at && at.id, label: at ? ` (${at.printer})` : '' });
      audit('uretim', 'order_items', item_id, client_ref ? { ref: client_ref } : { qty: q, grams: g });
      return orderGet(it.order_id);
    });
  }
  const lineQty = (itemId) => db.value(`SELECT COALESCE(SUM(qty),0) FROM print_jobs WHERE order_item_id=? AND status IN ('sirada','basiyor')`, [itemId]);
  // Üretilen adedi artırır ve gerçek tüketimi stoktan bir kez düşer (elle "Üretildi" ve hattaki "Bitir" ortak kullanır).
  function produceInTx(it, q, grams, { deduct = true, filamentId = null, jobId = null, label = '', materials } = {}) {
    const o = db.get('SELECT * FROM orders WHERE id=?', [it.order_id]);
    if (['iptal', 'iade'].includes(o.status)) fail('İptal/iade edilmiş siparişte üretim kaydedilemez.');
    if (!Number.isInteger(q) || q <= 0) fail('Üretilen adet geçersiz.');
    if (it.produced_qty + q > it.qty) fail(`En fazla ${it.qty - it.produced_qty} adet daha üretim kaydedilebilir.`);
    db.run('UPDATE order_items SET produced_qty = produced_qty + ? WHERE id=?', [q, it.id]);
    const g = grams === undefined || grams === null || grams === '' ? Math.round(it.weight_g * q * 10) / 10 : num(grams, 'Gram');
    const fil = filamentId || it.filament_id;
    if (deduct && settingsRaw().stock_tracking === '1' && g > 0) {
      // Çok renkli üründe gerçek gram, ürünün renk/destek dağılımına göre her filamentten düşer
      consumeMaterials(materials === undefined ? it.materials : materials, fil, g, 'tuketim', o.id, it.id, `${o.order_no} — ${it.name} x${q}${label}`, jobId);
    }
    flow.syncProduced(o.id);
    return g;
  }
  // Başarısız baskı: harcanan filament fire olarak stoktan düşer ve siparişin gerçek maliyetine yazılır.
  // Sipariş ekranından fire. printer_id verilirse (0.20.0) baskı geçmişine fire denemesi olarak da yazılır; neden listedeki anahtarlardan biri olmalıdır.
  // plate: çok tablalı üründe fire olan tabla; filament o tablanın renklerinden düşer (0.21.0).
  function itemWaste({ item_id, grams, reason, printer_id, note, photo, plate, colors = null }) {
    return db.tx(() => {
      let it = db.get('SELECT * FROM order_items WHERE id=?', [item_id]) || fail('Sipariş satırı bulunamadı.');
      const g = num(grams, 'Fire gramı');
      if (g <= 0) fail('Fire miktarı sıfırdan büyük olmalı.');
      if (!str(reason)) fail('Fire nedeni zorunludur.');
      const pl = plate ? (production.itemPlates(it) || []).find((x) => x.index === Number(plate)) || fail('Tabla bulunamadı.') : null;
      const used = production.painted({ filament_id: it.filament_id, materials: pl ? JSON.stringify(pl.materials) : it.materials }, colors);
      const mats = used.materials;
      it = { ...it, filament_id: used.filament_id, materials: mats };
      if (!splitGrams(mats, it.filament_id, g).length) fail('Bu satıra filament tanımlı değil; fireyi Filament sayfasından kaydedin.');
      const o = db.get('SELECT order_no FROM orders WHERE id=?', [it.order_id]);
      const at = printer_id ? production.itemAttempt(pl ? { ...it, plate_label: pl.label, weight_g: pl.grams, print_minutes: pl.minutes, materials: mats } : it, { printer_id, qty: 1, grams: g, fire: true, reason, note, photo }) : null;
      const why = (reasonLabel(str(reason)) || str(reason)) + (optStr(note) ? ` — ${optStr(note)}` : '');
      consumeMaterials(mats, it.filament_id, g, 'fire', it.order_id, it.id, `${o.order_no} — ${it.name}${pl ? ` (${pl.label})` : ''}: ${why}${at ? ` (${at.printer})` : ''}`, at && at.id);
      return orderGet(it.order_id);
    });
  }

  // ------------------------------------------------------------ tahsilat
  function paymentAddInTx(p) {
    if (p.client_ref) {
      const existing = db.get('SELECT id FROM payments WHERE client_ref=?', [p.client_ref]);
      if (existing) return existing.id;
    }
    const o = db.get('SELECT * FROM orders WHERE id=?', [p.order_id]) || fail('Sipariş bulunamadı.');
    const kind = p.kind === 'iade' ? 'iade' : 'tahsilat';
    const amount = kurus(p.amount_kurus, 'Tutar', { allowZero: false });
    db.get('SELECT id FROM accounts WHERE id=?', [p.account_id]) || fail('Kasa/banka hesabı seçin.');
    const money = orderMoney(o);
    if (kind === 'iade' && amount > money.paid_kurus) fail(`İade tutarı, tahsil edilen tutarı (${(money.paid_kurus / 100).toFixed(2)} TL) aşamaz.`);
    const paidAt = isDate(p.paid_at) ? p.paid_at : today();
    const id = db.run('INSERT INTO payments(order_id, client_ref, kind, amount_kurus, method, account_id, paid_at, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [o.id, optStr(p.client_ref), kind, amount, str(p.method) || 'Nakit', p.account_id, paidAt, optStr(p.note), nowTs()]).lastId;
    audit(kind === 'iade' ? 'para_iadesi' : 'tahsilat', 'payments', id, { order: o.order_no, amount });
    return id;
  }
  function paymentAdd(p) {
    return db.tx(() => { paymentAddInTx(p); return orderGet(p.order_id); });
  }
  // Silme yok: kayıt iz bırakarak geçersiz kılınır.
  function paymentReverse({ id, reason }) {
    return db.tx(() => {
      const p = db.get('SELECT * FROM payments WHERE id=?', [id]) || fail('Ödeme bulunamadı.');
      if (p.reversed_by) fail('Bu ödeme zaten iptal edilmiş.');
      if (!str(reason)) fail('İptal nedeni zorunludur.');
      if (p.kind === 'tahsilat') {
        const { paid_kurus: paid } = orderMoney(db.get('SELECT * FROM orders WHERE id=?', [p.order_id]));
        if (paid < p.amount_kurus) fail('Bu tahsilatın parası müşteriye iade edilmiş görünüyor. Önce para iadesi kaydını iptal edin.');
      }
      db.run('UPDATE payments SET reversed_by=1, note=COALESCE(note,\'\') || ? WHERE id=?', [` [İPTAL: ${str(reason)}]`, id]);
      audit('odeme_iptal', 'payments', id, { reason: str(reason) });
      return orderGet(p.order_id);
    });
  }

  // ------------------------------------------------------------ gelir / gider
  function transactionAdd(t) {
    return db.tx(() => {
      if (t.client_ref) {
        const ex = db.get('SELECT id FROM transactions WHERE client_ref=?', [t.client_ref]);
        if (ex) return ex;
      }
      if (!['gelir', 'gider', 'transfer', 'sermaye', 'cekim'].includes(t.kind)) fail('Geçersiz işlem türü.');
      const amount = kurus(t.amount_kurus, 'Tutar', { allowZero: false });
      db.get('SELECT id FROM accounts WHERE id=?', [t.account_id]) || fail('Hesap seçin.');
      if (t.kind === 'transfer') {
        if (!t.to_account_id) fail('Hedef hesabı seçin.');
        if (Number(t.to_account_id) === Number(t.account_id)) fail('Kaynak ve hedef hesap aynı olamaz.');
      }
      if (['gelir', 'gider'].includes(t.kind) && !str(t.category)) fail('Kategori seçin.');
      const id = db.run('INSERT INTO transactions(client_ref, kind, category, amount_kurus, account_id, to_account_id, tx_date, note, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [optStr(t.client_ref), t.kind, optStr(t.category), amount, t.account_id, t.kind === 'transfer' ? t.to_account_id : null,
          isDate(t.tx_date) ? t.tx_date : today(), optStr(t.note), nowTs()]).lastId;
      audit('finans_kayit', 'transactions', id, { kind: t.kind, amount });
      return db.get('SELECT * FROM transactions WHERE id=?', [id]);
    });
  }
  function transactionReverse({ id, reason }) {
    return db.tx(() => {
      const t = db.get('SELECT * FROM transactions WHERE id=?', [id]) || fail('Kayıt bulunamadı.');
      if (t.reversed) fail('Bu kayıt zaten iptal edilmiş.');
      if (t.order_id) fail('Bu kayıt bir siparişin kargo ücretidir. Değiştirmek için siparişin "Alıcı ve teslimat" bilgilerinden kargo ücretini düzenleyin.');
      if (!str(reason)) fail('İptal nedeni zorunludur.');
      db.run('UPDATE transactions SET reversed=1, note=COALESCE(note,\'\') || ? WHERE id=?', [` [İPTAL: ${str(reason)}]`, id]);
      audit('finans_iptal', 'transactions', id, { reason: str(reason) });
      return true;
    });
  }
  function transactionsList({ from = '', to = '', kind = '' } = {}) {
    const where = [];
    const params = [];
    if (isDate(from)) { where.push('t.tx_date >= ?'); params.push(from); }
    if (isDate(to)) { where.push('t.tx_date <= ?'); params.push(to); }
    if (kind) { where.push('t.kind = ?'); params.push(kind); }
    return db.all(`SELECT t.*, a.name AS account_name, b.name AS to_account_name FROM transactions t
      JOIN accounts a ON a.id=t.account_id LEFT JOIN accounts b ON b.id=t.to_account_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.tx_date DESC, t.id DESC`, params);
  }

  // ------------------------------------------------------------ özet / raporlar
  // Kavramlar ayrıdır: CİRO (sipariş tutarı, sipariş tarihine göre), TAHSİLAT (nakit girişi),
  // ALACAK (ciro - tahsilat), GİDER (kâr/zarar giderleri), NAKİT (hesap bakiyeleri).
  function summary(from, to) {
    const s = settingsGet();
    const { count, revenue, cogs, commission } = db.get(`SELECT COUNT(*) AS count, COALESCE(SUM(total_kurus),0) AS revenue, COALESCE(SUM(cost_total_kurus + shipping_cost_kurus),0) AS cogs,
        COALESCE(SUM(commission_kurus),0) AS commission FROM orders WHERE order_date BETWEEN ? AND ? AND status NOT IN ('iptal','iade')`, [from, to]);
    // İptal/iade edilen siparişlerin zararı: kargoya ödenen + üretimde harcanan filament (fire hariç; o ayrıca sayılır)
    const lost = db.all(`SELECT o.id, o.order_no, o.status, o.shipping_cost_kurus,
        COALESCE((SELECT SUM(m.cost_kurus) FROM filament_movements m WHERE m.order_id=o.id AND m.kind='tuketim'),0) AS material_kurus
      FROM orders o WHERE o.order_date BETWEEN ? AND ? AND o.status IN ('iptal','iade')`, [from, to]);
    const lostShipping = lost.reduce((a, o) => a + o.shipping_cost_kurus, 0);
    const lostMaterial = lost.reduce((a, o) => a + o.material_kurus, 0);
    const wasteActual = db.value(`SELECT COALESCE(SUM(cost_kurus),0) FROM filament_movements WHERE kind='fire' AND substr(created_at,1,10) BETWEEN ? AND ?`, [from, to]);
    const pay = db.get(`SELECT COALESCE(SUM(CASE WHEN kind='tahsilat' THEN amount_kurus END),0) AS inflow, COALESCE(SUM(CASE WHEN kind='iade' THEN amount_kurus END),0) AS refunds
      FROM payments WHERE reversed_by IS NULL AND paid_at BETWEEN ? AND ?`, [from, to]);
    // linked=1: siparişe bağlı kargo gideri (sipariş maliyetinde zaten sayılır)
    const tx = db.all(`SELECT kind, category, (order_id IS NOT NULL) AS linked, SUM(amount_kurus) AS total FROM transactions
      WHERE reversed=0 AND tx_date BETWEEN ? AND ? GROUP BY kind, category, linked`, [from, to]);
    const nonPl = new Set(s.non_pl_categories);
    const inPl = (t) => !t.linked && !nonPl.has(t.category);
    const sumKind = (k, pred = () => true) => tx.filter((t) => t.kind === k && pred(t)).reduce((a, t) => a + t.total, 0);
    const expensePl = sumKind('gider', inPl);
    const expenseAll = sumKind('gider');
    const otherIncome = sumKind('gelir');
    const gross = revenue - cogs - commission;
    const lostTotal = lostShipping + lostMaterial;
    // Sabit giderin (kira, internet…) satılan ürünlerin maliyetine dağıtılmış kısmı aynı kategorideki gider kaydında ikinci kez düşülmez
    const fixedNames = new Set(s.fixed_costs.map((x) => x.name));
    const fixedPl = sumKind('gider', (t) => inPl(t) && fixedNames.has(t.category));
    const overhead = fixedPl > 0 ? Math.min(fixedPl, Math.round(db.value(`SELECT COALESCE(SUM(oi.qty * json_extract(oi.cost_snapshot, '$.breakdown.overhead')),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.order_date BETWEEN ? AND ? AND o.status NOT IN ('iptal','iade') AND json_valid(oi.cost_snapshot) AND json_extract(oi.cost_snapshot, '$.mode')='auto'`, [from, to]) || 0)) : 0;
    const operating = gross + otherIncome - expensePl + overhead - wasteActual - lostTotal;
    const byCat = {};
    for (const t of tx.filter((x) => x.kind === 'gider')) {
      const key = t.category + (t.linked ? '|linked' : '');
      byCat[key] = byCat[key] || { category: t.category, total_kurus: 0, in_pl: inPl(t), reason: t.linked ? 'siparis' : (nonPl.has(t.category) ? 'liste' : null) };
      byCat[key].total_kurus += t.total;
    }
    return {
      from, to,
      order_count: count,
      revenue_kurus: revenue,
      avg_order_kurus: count ? Math.round(revenue / count) : 0,
      cogs_kurus: cogs,
      commission_kurus: commission,
      gross_profit_kurus: gross,
      gross_margin: revenue > 0 ? (gross / revenue) * 100 : 0,
      other_income_kurus: otherIncome,
      expense_pl_kurus: expensePl,
      overhead_in_cost_kurus: overhead,
      expense_all_kurus: expenseAll,
      waste_actual_kurus: wasteActual,
      lost_count: lost.length,
      lost_shipping_kurus: lostShipping,
      lost_material_kurus: lostMaterial,
      lost_total_kurus: lostTotal,
      operating_profit_kurus: operating,
      operating_margin: revenue > 0 ? (operating / revenue) * 100 : 0,
      collected_kurus: pay.inflow,
      refunds_kurus: pay.refunds,
      capital_in_kurus: sumKind('sermaye'),
      owner_draw_kurus: sumKind('cekim'),
      cash_in_kurus: pay.inflow + otherIncome + sumKind('sermaye'),
      cash_out_kurus: pay.refunds + expenseAll + sumKind('cekim'),
      expenses_by_category: Object.values(byCat).sort((a, b) => b.total_kurus - a.total_kurus),
    };
  }

  function receivablesTotal() {
    return db.value(`SELECT COALESCE(SUM(MAX(0, o.total_kurus - ${PAID})),0) FROM orders o WHERE o.status NOT IN ('iptal','iade')`);
  }

  // Satırın müşteriden alınan tutarı: siparişe yapılan indirim satırlara tutarları oranında düşülür
  const LINE_NET = 'oi.line_total_kurus * (1.0 - CASE WHEN o.items_subtotal_kurus > 0 THEN o.order_discount_kurus * 1.0 / o.items_subtotal_kurus ELSE 0 END)';
  const LINE_FEE = `CASE WHEN o.total_kurus > 0 THEN ${LINE_NET} * o.commission_kurus / o.total_kurus ELSE 0 END`;
  const SUM_INT = (x) => `CAST(ROUND(SUM(${x})) AS INTEGER)`;
  function salesByProduct(from, to) {
    return db.all(`SELECT COALESCE(oi.product_id, 0) AS product_id, oi.name, SUM(oi.qty) AS qty, ${SUM_INT(LINE_NET)} AS revenue_kurus,
        SUM(oi.qty * oi.unit_cost_kurus) AS cost_kurus,
        ${SUM_INT(LINE_FEE)} AS commission_kurus,
        ${SUM_INT(LINE_NET)} - SUM(oi.qty * oi.unit_cost_kurus) - ${SUM_INT(LINE_FEE)} AS profit_kurus,
        SUM(oi.qty * oi.weight_g) AS grams
      FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.order_date BETWEEN ? AND ? AND o.status NOT IN ('iptal','iade')
      GROUP BY COALESCE(oi.product_id, 0), CASE WHEN oi.product_id IS NULL THEN oi.name END ORDER BY revenue_kurus DESC`, [from, to]);
  }
  function salesByVariant(from, to) {
    return db.all(`SELECT oi.name, COALESCE(oi.variant_name,'—') AS variant, SUM(oi.qty) AS qty, ${SUM_INT(LINE_NET)} AS revenue_kurus
      FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.order_date BETWEEN ? AND ? AND o.status NOT IN ('iptal','iade')
      GROUP BY oi.name, oi.variant_name ORDER BY qty DESC`, [from, to]);
  }
  function dailySeries(from, to) {
    const rev = Object.fromEntries(db.all(`SELECT order_date AS d, SUM(total_kurus) AS v, COUNT(*) AS c FROM orders WHERE order_date BETWEEN ? AND ? AND status NOT IN ('iptal','iade') GROUP BY order_date`, [from, to]).map((r) => [r.d, r]));
    const col = Object.fromEntries(db.all(`SELECT paid_at AS d, SUM(CASE WHEN kind='tahsilat' THEN amount_kurus ELSE -amount_kurus END) AS v FROM payments WHERE reversed_by IS NULL AND paid_at BETWEEN ? AND ? GROUP BY paid_at`, [from, to]).map((r) => [r.d, r.v]));
    const exp = Object.fromEntries(db.all(`SELECT tx_date AS d, SUM(amount_kurus) AS v FROM transactions WHERE kind='gider' AND reversed=0 AND tx_date BETWEEN ? AND ? GROUP BY tx_date`, [from, to]).map((r) => [r.d, r.v]));
    const out = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      out.push({ date: d, revenue_kurus: rev[d] ? rev[d].v : 0, orders: rev[d] ? rev[d].c : 0, collected_kurus: col[d] || 0, expense_kurus: exp[d] || 0 });
      if (out.length > 3660) break;
    }
    return out;
  }
  function monthlySeries(year) {
    const rows = db.all(`SELECT substr(order_date,1,7) AS m, SUM(total_kurus) AS revenue, SUM(cost_total_kurus + shipping_cost_kurus + commission_kurus) AS cost FROM orders
      WHERE substr(order_date,1,4)=? AND status NOT IN ('iptal','iade') GROUP BY m`, [String(year)]);
    // Siparişe bağlı kargo giderleri zaten "maliyet" sütununda; burada tekrar gösterilmez
    const exp = db.all(`SELECT substr(tx_date,1,7) AS m, SUM(amount_kurus) AS v FROM transactions WHERE kind='gider' AND reversed=0 AND order_id IS NULL AND substr(tx_date,1,4)=? GROUP BY m`, [String(year)]);
    return Array.from({ length: 12 }, (_, i) => {
      const m = `${year}-${String(i + 1).padStart(2, '0')}`;
      const r = rows.find((x) => x.m === m);
      const e = exp.find((x) => x.m === m);
      return { month: m, revenue_kurus: r ? r.revenue : 0, cost_kurus: r ? r.cost : 0, expense_kurus: e ? e.v : 0 };
    });
  }

  function dashboard({ from, to } = {}) {
    const t = today();
    const f = isDate(from) ? from : t.slice(0, 8) + '01';
    const tt = isDate(to) ? to : t;
    const statusCounts = Object.fromEntries(STATUSES.map((st) => [st.key, 0]));
    for (const r of db.all(`SELECT status, COUNT(*) AS c FROM orders WHERE archived=0 GROUP BY status`)) statusCounts[r.status] = r.c;
    const openItems = db.get(`SELECT COALESCE(SUM(oi.qty - oi.produced_qty),0) AS waiting, COALESCE(SUM((oi.qty - oi.produced_qty) * oi.print_minutes),0) AS minutes
      FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE o.archived=0 AND o.status NOT IN ('iptal','iade','teslim','kargoda')`);
    const lowStock = db.all('SELECT * FROM filaments WHERE active=1 AND stock_g <= min_g ORDER BY stock_g');
    const accounts = accountsList().filter((a) => a.active || a.balance_kurus !== 0);
    const weekStart = addDays(t, -6);
    return {
      today: t,
      range: { from: f, to: tt },
      today_summary: summary(t, t),
      week_summary: summary(weekStart, t),
      year_summary: summary(t.slice(0, 5) + '01-01', t),
      range_summary: summary(f, tt),
      receivables_kurus: receivablesTotal(),
      cash_total_kurus: accounts.reduce((a, x) => a + x.balance_kurus, 0),
      accounts,
      status_counts: statusCounts,
      production: { waiting_qty: openItems.waiting, waiting_minutes: openItems.minutes },
      late_orders: ordersList({ late: true, limit: 10 }),
      late_count: db.value("SELECT COUNT(*) FROM orders WHERE archived=0 AND due_date < ? AND status NOT IN ('teslim','iptal','iade','kargoda')", [t]),
      upcoming: ordersList({ status: 'gonderilecek', due_from: t, due_to: addDays(t, 3), limit: 10 }),
      low_stock: lowStock,
      series: dailySeries(addDays(tt, -29) < f ? addDays(tt, -29) : f, tt),
      top_products: salesByProduct(f, tt).slice(0, 6),
      filament_today_g: db.value(`SELECT MAX(0, COALESCE(SUM(-grams),0)) FROM filament_movements WHERE kind IN ('tuketim','fire') AND substr(created_at,1,10)=?`, [t]),
    };
  }

  function reportTable({ type, from, to }) {
    if (!isDate(from) || !isDate(to)) fail('Rapor için başlangıç ve bitiş tarihi seçin.');
    if (from > to) fail('Başlangıç tarihi bitiş tarihinden sonra olamaz.');
    const M = 'money';
    switch (type) {
      case 'ozet': {
        const s = summary(from, to);
        const rows = [
          ['Sipariş sayısı', s.order_count, 'int'], ['Ciro (sipariş tutarı)', s.revenue_kurus, M], ['Ortalama sipariş tutarı', s.avg_order_kurus, M],
          ['Tahmini ürün maliyeti + kargo', s.cogs_kurus, M], ['Satış komisyonu', s.commission_kurus, M], ['Brüt kâr', s.gross_profit_kurus, M], ['Brüt kâr marjı (%)', s.gross_margin, 'pct'],
          ['Diğer gelirler', s.other_income_kurus, M], ['Giderler (kâr hesabına giren)', s.expense_pl_kurus, M], ...(s.overhead_in_cost_kurus ? [['Ürün maliyetinde zaten sayılan sabit gider', s.overhead_in_cost_kurus, M]] : []), ['Gerçekleşen fire maliyeti', s.waste_actual_kurus, M],
          [`İade/iptal zararı (${s.lost_count} sipariş: kargo + harcanan filament)`, s.lost_total_kurus, M],
          ['Vergi öncesi işletme kârı', s.operating_profit_kurus, M], ['İşletme kâr marjı (%)', s.operating_margin, 'pct'],
          ['Tahsilat (nakit girişi)', s.collected_kurus, M], ['Müşteriye iadeler', s.refunds_kurus, M], ['Tüm giderler (nakit çıkışı)', s.expense_all_kurus, M],
          ['Sermaye girişi', s.capital_in_kurus, M], ['Sahip para çekimi', s.owner_draw_kurus, M], ['Toplam açık alacak (bugün)', receivablesTotal(), M],
        ];
        return { title: 'Genel Özet Raporu', columns: ['Kalem', 'Değer|row'], rows: rows.map((r) => [r[0], r[1]]), rowTypes: rows.map((r) => r[2]) };
      }
      case 'siparisler': {
        const list = ordersList({ from, to, includeArchived: true });
        const revenue = list.filter((o) => !NOT_REVENUE.includes(o.status)).reduce((a, o) => a + o.total_kurus, 0);
        const rows = list.map((o) => [o.order_no, o.order_date, o.ship_name, o.instagram ? '@' + o.instagram : '', o.status_label,
          o.item_summary || '', o.total_kurus, o.paid_kurus, o.balance_kurus, o.payment_status, NOT_REVENUE.includes(o.status) ? 0 : o.cost_total_kurus,
          o.shipping_cost_kurus, NOT_REVENUE.includes(o.status) ? 0 : o.commission_kurus, orderProfit(o, NOT_REVENUE.includes(o.status) ? usedMaterial(o.id) : 0).profit]);
        return { title: 'Sipariş Listesi', totals: { label: 'TOPLAM (iptal ve iade tutarı hariç)', 6: revenue }, columns: ['Sipariş No', 'Tarih|date', 'Alıcı', 'Instagram', 'Durum', 'Ürünler', 'Tutar|money', 'Tahsil Edilen|money', 'Kalan|money', 'Ödeme Durumu', 'Tahmini Maliyet|money', 'Kargoya Ödenen|money', 'Komisyon|money', 'Tahmini Kâr / Zarar|money'], rows };
      }
      case 'urunler': {
        const rows = salesByProduct(from, to).map((r) => [r.name, r.qty, r.revenue_kurus, r.cost_kurus, r.profit_kurus, r.revenue_kurus ? (r.profit_kurus / r.revenue_kurus) * 100 : 0, r.grams]);
        return { title: 'Ürün Bazında Satış ve Kârlılık', columns: ['Ürün', 'Adet|int', 'Ciro|money', 'Maliyet|money', 'Kâr|money', 'Marj %|pct', 'Filament (g)|int'], rows };
      }
      case 'varyasyon': {
        const rows = salesByVariant(from, to).map((r) => [r.name, r.variant, r.qty, r.revenue_kurus]);
        return { title: 'Renk / Varyasyon Bazında Satış', columns: ['Ürün', 'Varyasyon', 'Adet|int', 'Ciro|money'], rows };
      }
      case 'gunluk': {
        const rows = dailySeries(from, to).map((d) => [d.date, d.orders, d.revenue_kurus, d.collected_kurus, d.expense_kurus]);
        return { title: 'Günlük Satış Raporu', columns: ['Tarih|date', 'Sipariş|int', 'Ciro|money', 'Tahsilat|money', 'Gider|money'], rows };
      }
      case 'giderler': {
        const rows = transactionsList({ from, to }).filter((x) => !x.reversed).map((x) => [x.tx_date,
          { gelir: 'Gelir', gider: 'Gider', transfer: 'Transfer', sermaye: 'Sermaye', cekim: 'Para çekimi' }[x.kind], x.category || '', x.account_name + (x.to_account_name ? ' → ' + x.to_account_name : ''),
          ...[['gelir', 'sermaye'], ['gider', 'cekim'], ['transfer']].map((k) => (k.includes(x.kind) ? x.amount_kurus : '')), x.note || '']);
        return { title: 'Gelir - Gider Hareketleri', columns: ['Tarih|date', 'Tür', 'Kategori', 'Hesap', 'Giriş|money', 'Çıkış|money', 'Transfer|money', 'Açıklama'], rows };
      }
      case 'tahsilat': {
        const rows = db.all(`SELECT p.paid_at, o.order_no, o.ship_name, p.kind, p.method, a.name AS account, p.amount_kurus FROM payments p JOIN orders o ON o.id=p.order_id JOIN accounts a ON a.id=p.account_id
          WHERE p.reversed_by IS NULL AND p.paid_at BETWEEN ? AND ? ORDER BY p.paid_at`, [from, to]).map((r) => [r.paid_at, r.order_no, r.ship_name, r.kind === 'iade' ? 'İade' : 'Tahsilat', r.method, r.account, r.kind === 'iade' ? -r.amount_kurus : r.amount_kurus]);
        return { title: 'Tahsilat Raporu', columns: ['Tarih|date', 'Sipariş No', 'Müşteri', 'Tür', 'Yöntem', 'Hesap', 'Tutar|money'], rows };
      }
      case 'alacaklar': {
        const rows = ordersList({ includeArchived: true }).filter((o) => o.balance_kurus > 0).map((o) => [o.order_no, o.order_date, o.ship_name, o.ship_phone || '', o.status_label, o.total_kurus, o.paid_kurus, o.balance_kurus]);
        return { title: 'Açık Müşteri Alacakları', columns: ['Sipariş No', 'Tarih|date', 'Müşteri', 'Telefon', 'Durum', 'Tutar|money', 'Tahsil Edilen|money', 'Kalan|money'], rows };
      }
      case 'filament': {
        const rows = db.all(`SELECT f.name, f.material, f.color, f.stock_g, f.min_g, f.price_kg_kurus,
            COALESCE((SELECT SUM(-grams) FROM filament_movements m WHERE m.filament_id=f.id AND m.kind='tuketim' AND substr(m.created_at,1,10) BETWEEN ? AND ?),0) AS used,
            COALESCE((SELECT SUM(-grams) FROM filament_movements m WHERE m.filament_id=f.id AND m.kind='fire' AND substr(m.created_at,1,10) BETWEEN ? AND ?),0) AS waste
          FROM filaments f ORDER BY f.material, f.name`, [from, to, from, to]).map((f) => [f.name, f.material, f.color || '', f.stock_g, f.min_g, f.used, f.waste, Math.round((f.stock_g / 1000) * f.price_kg_kurus)]);
        return { title: 'Filament Stok ve Tüketim', columns: ['Filament', 'Malzeme', 'Renk', 'Stok (g)|int', 'Min. (g)|int', 'Tüketim (g)|int', 'Fire (g)|int', 'Stok Değeri|money'], rows };
      }
      case 'musteriler': {
        const rows = db.all(`SELECT c.first_name || ' ' || COALESCE(c.last_name,'') AS name, c.phone, c.instagram, COUNT(o.id) AS cnt, COALESCE(SUM(o.total_kurus),0) AS total
          FROM customers c JOIN orders o ON o.customer_id=c.id WHERE o.order_date BETWEEN ? AND ? AND o.status NOT IN ('iptal','iade')
          GROUP BY c.id ORDER BY total DESC`, [from, to]).map((r) => [r.name, r.phone || '', r.instagram ? '@' + r.instagram : '', r.cnt, r.total]);
        return { title: 'Müşteri Bazında Satış', columns: ['Müşteri', 'Telefon', 'Instagram', 'Sipariş|int', 'Tutar|money'], rows };
      }
      // Kayıt listeleri: tarih aralığından bağımsız, programdaki bütün kayıtlar (toplam satırı anlamsızdır)
      case 'urun-listesi': {
        const rows = productsList({ includeInactive: true }).map((p) => [p.code, p.name, p.category_name || '', p.sku || '', p.barcode || '', p.weight_g, p.support_g, p.waste_g, p.print_minutes, p.unit_cost_kurus, p.price_kurus, p.stock_qty, p.variants.map((v) => `${v.name}${v.barcode ? `: ${v.barcode}` : ''}`).join(', '), p.active ? 'Aktif' : 'Pasif', p.notes || '']);
        return { title: 'Ürün Listesi', noTotals: true, columns: ['Kod', 'Ürün', 'Kategori', 'Stok Kodu', 'Barkod', 'Gram', 'Destek (g)', 'Fire payı (g)', 'Baskı süresi (dk)', 'Birim Maliyet|money', 'Satış Fiyatı|money', 'Raf|int', 'Varyasyonlar', 'Durum', 'Notlar'], rows };
      }
      case 'musteri-listesi': {
        const rows = db.all('SELECT * FROM customers ORDER BY first_name, last_name').map((c) => [c.first_name, c.last_name || '', c.phone || '', c.email || '', c.instagram ? '@' + c.instagram : '', c.city || '', c.district || '', c.address || '', c.notes || '', c.created_at.slice(0, 10)]);
        return { title: 'Müşteri Listesi', noTotals: true, columns: ['Ad', 'Soyad', 'Telefon', 'E-posta', 'Instagram', 'İl', 'İlçe', 'Adres', 'Not', 'Kayıt Tarihi|date'], rows };
      }
      case 'kanallar': {
        const rows = db.all(`SELECT channel, COUNT(*) AS cnt, SUM(total_kurus) AS total, SUM(cost_total_kurus) AS cost, SUM(shipping_cost_kurus) AS ship, SUM(commission_kurus) AS comm
          FROM orders WHERE order_date BETWEEN ? AND ? AND status NOT IN ('iptal','iade') GROUP BY channel ORDER BY total DESC`, [from, to])
          .map((r) => { const profit = r.total - r.cost - r.ship - r.comm; return [r.channel, r.cnt, r.total, r.cost, r.ship, r.comm, profit, r.total > 0 ? (profit / r.total) * 100 : 0]; });
        return { title: 'Satış Kanalları', columns: ['Kanal', 'Sipariş|int', 'Ciro|money', 'Tahmini Maliyet|money', 'Kargoya Ödenen|money', 'Komisyon / Kesinti|money', 'Tahmini Kâr|money', 'Marj|pct'], rows };
      }
      case 'pazaryeri': {
        const cells = (m) => [m.commission, m.desi, m.price_kurus || 0, m.breakeven_kurus || 0, m.listed_kurus || 0, m.listed_net_kurus ?? '', m.listed_margin === null ? '' : Math.round(m.listed_margin * 10) / 10, m.warning || ''];
        const heads = (n, da) => [`${n} Komisyonu %`, `${n} Desi`, `${n} Fiyatı (aynı kâr)|money`, `${n} Başabaş|money`, `${da} Fiyat|money`, `${da} Net Kâr|money`, `${da} Marj %`, `${n} Uyarısı`];
        const rows = marketProducts().map((r) => [r.code, r.name, r.cost_kurus, r.price_kurus, ...cells(r.markets.trendyol), ...cells(r.markets.dolap)]);
        return { title: 'Pazar Yeri Fiyat Listesi', noTotals: true, columns: ['Kod', 'Ürün', 'Birim Maliyet|money', 'Programdaki Fiyat|money', ...heads('Trendyol', "Trendyol'daki"), ...heads('Dolap', "Dolap'taki")], rows };
      }
      default: fail('Bilinmeyen rapor türü.');
    }
    return null;
  }

  const flow = createOrderFlow(db, { fail, str, nowTs, audit, settingsRaw, produceInTx, stockMoveInTx, stockQty, checkTransition, orderGet, rackToItem, production: () => production });
  const production = require('./production').createProduction(db, { fail, str, optStr, num, nowTs, audit, settingsRaw, moveFilament, produceInTx, consumeMaterials, splitGrams, materialSplit, extraMaterialsOf, autoStatus: flow.autoStatus, syncLine: flow.syncLine, mismatched: flow.mismatched, parseJson, stockMoveInTx, today, addDays, unitOf, gramsOf, isSeparate, itemSetPlates, plateViews });
  const deletion = require('./deletion').createDeletion(db, { fail, audit });
  return {
    // salt okunur
    'meta.statuses': () => STATUSES,
    ...production.read,
    ...flow.read,
    ...deletion.read,
    'settings.get': settingsGet,
    'categories.list': categoriesList,
    'filaments.list': filamentsList,
    'filaments.movements': filamentMovements,
    'products.list': productsList,
    'products.get': productGet,
    'products.byFile': productsByFile,
    'products.recipeText': recipeText,
    'products.costPreview': costPreview,
    'settings.preview': settingsPreview,
    'market.meta': marketMeta,
    'market.config': marketConfig,
    'market.quote': marketQuote,
    'market.products': marketProducts,
    'products.skuSuggest': skuSuggest,
    'products.labels': productLabels,
    'products.stock': productStock,
    'stl.params': stlParams,
    'stl.riskParams': (o) => {
      const v = Number(settingsRaw().slice_nozzle_mm);
      return { ...stlParams(o), nozzle_mm: Number.isFinite(v) && v > 0 ? v : 0.4 };
    },
    'customers.list': customersList,
    'customers.get': customerGet,
    'customers.findByPhone': customerFindByPhone,
    'orders.list': ordersList,
    'orders.get': orderGet,
    'orders.cartTotals': cartTotals,
    'accounts.list': accountsList,
    'accounts.movements': accountMovements,
    'transactions.list': transactionsList,
    'reports.summary': ({ from, to }) => summary(from, to),
    'reports.table': reportTable,
    'reports.monthly': ({ year }) => monthlySeries(year),
    'reports.daily': ({ from, to }) => dailySeries(from, to),
    'reports.byProduct': ({ from, to }) => salesByProduct(from, to),
    dashboard,
    // yazma
    'settings.set': settingsSet,
    'market.saveConfig': marketSaveConfig,
    'market.saveProduct': marketSaveProduct,
    'categories.save': categorySave,
    'filaments.save': filamentSave,
    'filaments.move': filamentMove,
    'products.save': productSave,
    'products.barcodeFill': barcodeFill,
    'products.calc': productCalc,
    'products.duplicate': productDuplicate,
    'products.setActive': productSetActive,
    'customers.save': customerSave,
    'orders.create': orderCreate,
    'orders.updateInfo': orderUpdateInfo,
    'orders.ship': orderShip,
    'orders.editItems': orderEditItems,
    'orders.setStatus': orderSetStatus,
    'orders.archive': orderArchive,
    'orders.produce': itemProduce,
    'orders.waste': itemWaste,
    'orders.fromStock': itemFromStock,
    'products.stockMove': productStockMove,
    'payments.add': paymentAdd,
    'payments.reverse': paymentReverse,
    'accounts.save': accountSave,
    'transactions.add': transactionAdd,
    'transactions.reverse': transactionReverse,
    ...production.write,
    ...flow.write,
    ...deletion.write,
  };
}

module.exports = { createServices, UserError, STATUSES, nowTs, today, addDays };
