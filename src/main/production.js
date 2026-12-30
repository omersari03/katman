'use strict';
// Üretim hattı: yazıcı kataloğu, yazıcılarım ve baskı işleri.
// İşleri kullanıcı atar (otomatik atama yok). "Bitir" siparişteki mevcut "Üretildi" kaydını, "Fire" mevcut fire kaydını
// kullanır; filament stoktan yalnızca bir kez düşer. Ürün maliyet hesabına dokunulmaz.
const { parseCatalogCsv, FIELDS, NUMERIC } = require('./catalog');
const recipe = require('./recipe');
const { jobPlates } = require('./sliced');
const { createWorkshop, REASON, RESULTS, reasonLabel } = require('./workshop');

const PRINTER_STATUSES = [
  { key: 'bosta', label: 'Boşta' },
  { key: 'basiyor', label: 'Basıyor' },
  { key: 'bakimda', label: 'Bakımda' },
  { key: 'arizali', label: 'Arızalı' },
];
const PRINTER_LABEL = Object.fromEntries(PRINTER_STATUSES.map((s) => [s.key, s.label]));
const JOB_KINDS = { siparis: 'Sipariş', stok: 'Stok için baskı', deneme: 'Deneme baskısı' };
const ACTIVE = ['sirada', 'basiyor'];
// Üretim beklenen sipariş durumları (kargolanmış/teslim/iptal/iade hariç)
const CLOSED_ORDER = ['iptal', 'iade', 'teslim', 'kargoda'];

/**
 * Ürün baskı alanına sığıyor mu? Genişlik ve derinlik tablada 90° çevrilebilir; yükseklik çevrilmez.
 * @returns {{status:'sigar'|'sigmaz'|'olcu-yok'|'alan-yok', message:string}}
 */
function fitCheck(dims, bed) {
  const w = Number(dims && dims.width_mm) || 0;
  const d = Number(dims && dims.depth_mm) || 0;
  const h = Number(dims && dims.height_mm) || 0;
  if (!bed || !bed.bed_x_mm || !bed.bed_y_mm || !bed.bed_z_mm) return { status: 'alan-yok', message: 'Yazıcının baskı alanı girilmemiş; sığma kontrolü yapılamadı.' };
  if (!w || !d || !h) return { status: 'olcu-yok', message: 'Ürün ölçüsü girilmemiş; sığma kontrolü yapılamadı.' };
  const x = bed.bed_x_mm; const y = bed.bed_y_mm; const z = bed.bed_z_mm;
  const flat = (w <= x && d <= y) || (w <= y && d <= x);
  if (flat && h <= z) return { status: 'sigar', message: '' };
  const f = (n) => String(Math.round(n * 10) / 10).replace('.', ',');
  return { status: 'sigmaz', message: `Ürün (${f(w)} × ${f(d)} × ${f(h)} mm) bu yazıcının baskı alanına (${f(x)} × ${f(y)} × ${f(z)} mm) sığmıyor.` };
}

const { keyOf, matsOf, mainOf, repaint } = require('./jobcolors');

function createProduction(db, ctx) {
  const { fail, str, optStr, num, nowTs, audit, settingsRaw, moveFilament, produceInTx, consumeMaterials, splitGrams, materialSplit, extraMaterialsOf, autoStatus, syncLine, mismatched, parseJson, stockMoveInTx, unitOf, gramsOf, isSeparate, itemSetPlates, plateViews } = ctx;
  const workshop = createWorkshop(db, ctx);

  // Çok renkli işlerde kartta tek filament adı yerine malzeme listesi gösterilir: "Kahve PLA + Beyaz PLA, Sarı PLA · destek: PVA"
  function materialsLabel(materials, fallback) {
    const mats = parseJson(materials || 'null', null);
    if (!Array.isArray(mats) || mats.length < 2) return fallback;
    const name = (id) => { const f = id ? db.get('SELECT * FROM filaments WHERE id=?', [id]) : null; return f ? ([f.color, f.material].filter(Boolean).join(' ') || f.name) : '?'; };
    const main = mats.find((m) => m.role === 'ana');
    const colors = mats.filter((m) => m.role === 'renk').map((m) => name(m.filament_id));
    const sup = mats.filter((m) => m.role === 'destek').map((m) => name(m.filament_id));
    return [(main && main.filament_id ? name(main.filament_id) : 'Ana filament seçilmedi') + (colors.length ? ' + ' + colors.join(', ') : ''), sup.length ? 'destek: ' + sup.join(', ') : ''].filter(Boolean).join(' · ');
  }

  // ------------------------------------------------------------ katalog
  const numOrNull = (v, label) => {
    if (v === null || v === undefined || String(v).trim() === '') return null;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) fail(`${label} geçersiz.`);
    return n;
  };
  const CAT_LABELS = { bed_x_mm: 'Baskı alanı X', bed_y_mm: 'Baskı alanı Y', bed_z_mm: 'Baskı alanı Z', max_nozzle_c: 'Maks. nozzle sıcaklığı', max_bed_c: 'Maks. tabla sıcaklığı', max_chamber_c: 'Maks. oda sıcaklığı', power_w: 'Ortalama güç' };
  function catalogFields(c) {
    const o = {};
    for (const f of FIELDS) o[f] = NUMERIC.includes(f) ? numOrNull(c[f], CAT_LABELS[f]) : optStr(c[f]);
    if (!o.brand) fail('Marka zorunludur.');
    if (!o.model) fail('Model zorunludur.');
    return o;
  }
  function catalogList({ search = '' } = {}) {
    const q = str(search);
    return db.all(`SELECT c.*, (SELECT COUNT(*) FROM printers p WHERE p.catalog_id=c.id) AS printer_count FROM printer_catalog c
      ${q ? 'WHERE c.brand LIKE ? OR c.model LIKE ? OR c.note LIKE ?' : ''} ORDER BY c.brand COLLATE NOCASE, c.model COLLATE NOCASE`, q ? [`%${q}%`, `%${q}%`, `%${q}%`] : []);
  }
  function catalogSave(c) {
    return db.tx(() => {
      const f = catalogFields(c || {});
      const dup = db.get('SELECT id FROM printer_catalog WHERE brand=? COLLATE NOCASE AND model=? COLLATE NOCASE AND id<>?', [f.brand, f.model, c.id || 0]);
      if (dup) fail(`${f.brand} ${f.model} katalogda zaten var.`);
      const keys = Object.keys(f);
      const ts = nowTs();
      let id = c.id;
      if (id) {
        db.get('SELECT id FROM printer_catalog WHERE id=?', [id]) || fail('Katalog kaydı bulunamadı.');
        db.run(`UPDATE printer_catalog SET ${keys.map((k) => k + '=?').join(', ')}, edited=1, updated_at=? WHERE id=?`, [...keys.map((k) => f[k]), ts, id]);
      } else {
        id = db.run(`INSERT INTO printer_catalog(${keys.join(', ')}, origin, created_at, updated_at) VALUES (${keys.map(() => '?').join(', ')}, 'elle', ?, ?)`, [...keys.map((k) => f[k]), ts, ts]).lastId;
      }
      audit(c.id ? 'katalog_guncelle' : 'katalog_ekle', 'printer_catalog', id, { brand: f.brand, model: f.model });
      return db.get('SELECT * FROM printer_catalog WHERE id=?', [id]);
    });
  }
  // CSV'den içe aktarma: yalnızca katalogda olmayan modeller eklenir; mevcut (elle düzeltilmiş olabilecek) kayıtların üzerine yazılmaz.
  function catalogImport({ text }) {
    return db.tx(() => {
      let parsed;
      try { parsed = parseCatalogCsv(text); } catch (e) { fail(e.message); }
      let added = 0;
      const skipped = [];
      const ts = nowTs();
      for (const r of parsed.rows) {
        if (db.get('SELECT id FROM printer_catalog WHERE brand=? COLLATE NOCASE AND model=? COLLATE NOCASE', [r.brand, r.model])) { skipped.push(`${r.brand} ${r.model}`); continue; }
        db.run(`INSERT INTO printer_catalog(brand, model, bed_x_mm, bed_y_mm, bed_z_mm, enclosure, max_nozzle_c, max_bed_c, max_chamber_c, power_w, note, source_type, source_url, origin, created_at, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'csv',?,?)`,
        [r.brand, r.model, r.bed_x_mm, r.bed_y_mm, r.bed_z_mm, r.enclosure, r.max_nozzle_c, r.max_bed_c, r.max_chamber_c, r.power_w ?? null, r.note, r.source_type, r.source_url, ts, ts]);
        added += 1;
      }
      audit('katalog_ice_aktar', 'printer_catalog', null, { added, skipped: skipped.length, errors: parsed.errors.length });
      return { added, skipped, errors: parsed.errors, total: parsed.rows.length };
    });
  }

  // ------------------------------------------------------------ yazıcılarım
  const PRINTER_TECH = ['brand', 'model', 'bed_x_mm', 'bed_y_mm', 'bed_z_mm', 'enclosure', 'max_nozzle_c', 'max_bed_c', 'max_chamber_c', 'power_w'];
  function printersList({ includeInactive = false } = {}) {
    return db.all(`SELECT p.*, f.name AS filament_name, f.material AS filament_material, f.color AS filament_color,
        (SELECT COUNT(*) FROM print_jobs j WHERE j.printer_id=p.id AND j.status='sirada') AS queued_count,
        (SELECT COALESCE(SUM(j.qty * j.minutes_per),0) FROM print_jobs j WHERE j.printer_id=p.id AND j.status IN ('sirada','basiyor')) AS queued_minutes
      FROM printers p LEFT JOIN filaments f ON f.id=p.filament_id
      ${includeInactive ? '' : 'WHERE p.active=1'} ORDER BY p.active DESC, p.position, p.id`)
      .map((p) => {
        // Çok tablalı işlerde yalnız basılmamış tablaların süresi sayılır
        const plans = db.all(`SELECT qty, minutes_per, plates FROM print_jobs WHERE printer_id=? AND plates IS NOT NULL AND status IN ('sirada','basiyor')`, [p.id]);
        const diff = plans.reduce((a, j) => a + planLeft(parseJson(j.plates, null)).minutes - j.qty * j.minutes_per, 0);
        return { ...p, queued_minutes: p.queued_minutes + diff, status_label: PRINTER_LABEL[p.status] };
      });
  }
  const RULES = require('./advisor-rules.json');
  // Çok renk birimi ve test edilmiş sarkma açıları (v12). undefined → mevcut değer korunur.
  function printerAdvisorFields(p, cur) {
    let unit = p.multi_unit === undefined ? (cur ? cur.multi_unit : null) : optStr(p.multi_unit);
    if (unit && !RULES.unit_options.includes(unit)) fail('Çok renk birimi listede yok.');
    let tests = p.overhang_tests === undefined ? (cur ? cur.overhang_tests : null) : p.overhang_tests;
    if (typeof tests === 'string') { try { tests = tests.trim() ? JSON.parse(tests) : null; } catch (_) { fail('Sarkma testi değerleri okunamadı.'); } }
    const out = {};
    if (tests && typeof tests === 'object') {
      for (const m of RULES.tested_materials) {
        const raw = tests[m];
        if (raw === null || raw === undefined || String(raw).trim() === '') continue;
        const v = Number(String(raw).replace(',', '.'));
        if (!Number.isFinite(v) || v < 10 || v > 89) fail(`${m} sarkma açısı 10–89° arasında olmalı.`);
        out[m] = v;
      }
    }
    return [unit, Object.keys(out).length ? JSON.stringify(out) : null];
  }
  function printerSave(p) {
    return db.tx(() => {
      const name = str(p.name) || fail('Yazıcı adı zorunludur.');
      let tech = {};
      for (const k of PRINTER_TECH) tech[k] = NUMERIC.includes(k) ? numOrNull(p[k], CAT_LABELS[k]) : optStr(p[k]);
      const catalogId = p.catalog_id ? Number(p.catalog_id) : null;
      if (catalogId) {
        const c = db.get('SELECT * FROM printer_catalog WHERE id=?', [catalogId]) || fail('Seçilen katalog modeli bulunamadı.');
        // Formda boş bırakılan teknik alanlar katalogdan doldurulur; elle girilen değer korunur
        tech = Object.fromEntries(PRINTER_TECH.map((k) => [k, tech[k] ?? c[k] ?? null]));
      }
      const nozzle = numOrNull(p.nozzle_mm, 'Nozzle çapı');
      if (nozzle !== null && (nozzle <= 0 || nozzle > 3)) fail('Nozzle çapı 0 ile 3 mm arasında olmalı.');
      const filamentId = p.filament_id ? Number(p.filament_id) : null;
      if (filamentId) db.get('SELECT id FROM filaments WHERE id=?', [filamentId]) || fail('Filament bulunamadı.');
      const status = PRINTER_LABEL[p.status] ? p.status : 'bosta';
      const ts = nowTs();
      let id = p.id;
      if (id) {
        const cur = db.get('SELECT * FROM printers WHERE id=?', [id]) || fail('Yazıcı bulunamadı.');
        checkStatusChange(cur, status);
        const active = p.active === 0 || p.active === false ? 0 : 1;
        const jobs = active ? 0 : db.value(`SELECT COUNT(*) FROM print_jobs WHERE printer_id=? AND status IN ('sirada','basiyor')`, [cur.id]);
        if (jobs) fail(`Bu yazıcının sırasında ${jobs} iş var. Kullanımdan kaldırmadan önce işleri başka yazıcıya taşıyın veya sıradan kaldırın.`);
        db.run(`UPDATE printers SET name=?, catalog_id=?, ${PRINTER_TECH.map((k) => k + '=?').join(', ')}, nozzle_mm=?, filament_id=?, note=?, status=?, active=?, multi_unit=?, overhang_tests=?, updated_at=? WHERE id=?`,
          [name, catalogId, ...PRINTER_TECH.map((k) => tech[k]), nozzle, filamentId, optStr(p.note), status, active, ...printerAdvisorFields(p, cur), ts, id]);
      } else {
        const pos = db.value('SELECT COALESCE(MAX(position),0)+1 FROM printers');
        id = db.run(`INSERT INTO printers(name, catalog_id, ${PRINTER_TECH.join(', ')}, nozzle_mm, filament_id, note, status, position, multi_unit, overhang_tests, created_at, updated_at)
          VALUES (?,?,${PRINTER_TECH.map(() => '?').join(',')},?,?,?,?,?,?,?,?,?)`,
        [name, catalogId, ...PRINTER_TECH.map((k) => tech[k]), nozzle, filamentId, optStr(p.note), status === 'basiyor' ? 'bosta' : status, pos, ...printerAdvisorFields(p, null), ts, ts]).lastId;
      }
      audit(p.id ? 'yazici_guncelle' : 'yazici_ekle', 'printers', id, { name });
      return printerGet(id);
    });
  }
  function checkStatusChange(cur, status) {
    const running = db.get(`SELECT id, title FROM print_jobs WHERE printer_id=? AND status='basiyor'`, [cur.id]);
    if (running && status !== 'basiyor') fail(`Bu yazıcıda basılan iş var (${running.title}). Durumu değiştirmeden önce işi "Bitir" ya da "Fire" ile kapatın.`);
    // "Basıyor" iş başlatılınca kendiliğinden olur; işi olmayan yazıcıda yazıcının basmadığı görülmezdi
    if (!running && status === 'basiyor' && cur.status !== 'basiyor') fail('Yazıcı, üretim hattında bir iş başlatılınca kendiliğinden "Basıyor" olur.');
  }
  function printerSetStatus({ id, status }) {
    return db.tx(() => {
      const cur = db.get('SELECT * FROM printers WHERE id=?', [id]) || fail('Yazıcı bulunamadı.');
      if (!PRINTER_LABEL[status]) fail('Geçersiz yazıcı durumu.');
      checkStatusChange(cur, status);
      db.run('UPDATE printers SET status=?, updated_at=? WHERE id=?', [status, nowTs(), id]);
      audit('yazici_durum', 'printers', id, { from: cur.status, to: status });
      return printerGet(id);
    });
  }
  function printerGet(id) {
    const p = printersList({ includeInactive: true }).find((x) => x.id === Number(id)) || fail('Yazıcı bulunamadı.');
    const jobs = jobsQuery('j.printer_id=?', [p.id]);
    const fires = db.all(`SELECT m.*, f.name AS filament_name, j.title AS job_title, o.order_no FROM filament_movements m
        JOIN print_jobs j ON j.id=m.job_id JOIN filaments f ON f.id=m.filament_id LEFT JOIN orders o ON o.id=m.order_id
      WHERE j.printer_id=? AND m.kind='fire' ORDER BY m.id DESC LIMIT 200`, [p.id]);
    return {
      ...p,
      current: jobs.find((j) => j.status === 'basiyor') || null,
      running: jobs.filter((j) => j.status === 'basiyor'), // tablada birlikte basılan işlerin hepsi
      queue: jobs.filter((j) => j.status === 'sirada').sort((a, b) => a.position - b.position || a.id - b.id),
      history: jobs.filter((j) => j.status === 'bitti' || j.status === 'iptal').sort((a, b) => (b.finished_at || b.updated_at).localeCompare(a.finished_at || a.updated_at)).slice(0, 200),
      fires,
    };
  }

  // ------------------------------------------------------------ işler
  // ---- çok tablalı iş (0.21.0): ürünün tablaları iş açılırken kopyalanır; her tabla ayrı başlar, ayrı biter, kendi renklerinden düşer.
  // need: tablanın kaç kez basılacağı (adet / bir takımdan çıkan ürün); log: basılmış olanlar.
  const r2 = (x) => Math.round(x * 100) / 100;
  const plateLabel = (p) => `Tabla ${p.index}${p.name ? ` · ${p.name}` : ''}`;
  // only: üretime verirken seçilen tablalar. Varyasyon tek tablaya bağlıysa (ayrı ürün) iş düz iştir, tabla dökümü olmaz.
  function platesOf(productId, variantId, mainId, only = null) {
    const p = productId ? db.get('SELECT sliced, materials FROM products WHERE id=? AND sliced IS NOT NULL', [productId]) : null;
    const s = p && parseJson(p.sliced, null);
    if (!s) return null;
    const v = variantId ? db.get('SELECT materials, plate FROM product_variants WHERE id=?', [variantId]) : null;
    if (v && v.plate) return null;
    const list = jobPlates(s, { extras: extraMaterialsOf(p), variant: parseJson((v && v.materials) || 'null', null), mainId, only: Array.isArray(only) && only.length ? only : null });
    return list && list.length ? { per: s.qty, list } : null;
  }
  function planFor(productId, variantId, mainId, qty, only = null) {
    const s = platesOf(productId, variantId, mainId, only);
    return s ? JSON.stringify({ per: s.per, current: null, list: s.list.map((p) => ({ ...p, need: Math.ceil(qty / s.per), log: [] })) }) : null;
  }
  const planOf = (j) => parseJson(j.plates || 'null', null);
  const planDone = (plan) => plan.list.reduce((a, p) => a + p.log.length, 0);
  const planLeft = (plan) => plan.list.reduce((a, p) => ({ grams: r2(a.grams + (p.need - p.log.length) * p.grams), minutes: a.minutes + (p.need - p.log.length) * p.minutes }), { grams: 0, minutes: 0 });
  // Sıradaki tabla: en az basılmış olanların ilki (takım takım ilerler)
  const planNext = (plan) => plan.list.filter((p) => p.log.length < p.need).sort((a, b) => a.log.length - b.log.length || plan.list.indexOf(a) - plan.list.indexOf(b))[0] || null;
  // Kalan tablaların malzemesi, filament başına toplam
  const planMaterials = (plan) => {
    const m = new Map();
    for (const p of plan.list) {
      for (const x of p.materials) {
        const k = `${x.role === 'ana' ? 'ana' : ''}|${x.filament_id}`;
        const g = (p.need - p.log.length) * x.grams;
        if (g > 0) m.set(k, { ...x, grams: r2((m.has(k) ? m.get(k).grams : 0) + g) });
      }
    }
    return [...m.values()];
  };
  // Sipariş kalemi için tablalar (üretim föyü ve sipariş ekranındaki fire)
  function itemPlates(it) {
    const s = platesOf(it.product_id, it.variant_id, it.filament_id, parseJson(it.plates || 'null', null));
    if (!s) return null;
    const fils = filamentMap();
    return s.list.map((p) => ({ ...p, label: plateLabel(p), need: Math.ceil(it.qty / s.per), colors: p.materials.map((m) => colorOf(m, fils, it.filament_id)) }));
  }
  const filamentMap = () => new Map(db.all('SELECT * FROM filaments').map((f) => [f.id, f]));
  const colorName = (f) => [f.color, f.material].filter(Boolean).join(' ') || f.name;
  // own: ana rengin tanımlı filamenti. own_name yalnız işin rengi tanımlı renkten farklıysa dolar ("ürünün rengi: …").
  const colorOf = (m, fils, own = null) => {
    const f = fils.get(m.filament_id);
    const o = fils.get(m.role === 'ana' ? own : m.own);
    return { key: keyOf(m), filament_id: m.filament_id || null, role: m.role, grams: m.grams, name: f ? colorName(f) : 'Filament seçilmedi', color_hex: f ? f.color_hex : null, own_id: (m.role === 'ana' ? own : m.own || m.filament_id) || null, own_name: o && o !== f ? colorName(o) : null };
  };
  // Renk seçim listesinin satırları: aynı renk tek satır; total verilirse gramlar o toplama göre
  function colorRows(mats, fils, own = null, total = null) {
    const by = new Map();
    for (const m of mats) by.set(keyOf(m), { ...m, grams: r2((by.has(keyOf(m)) ? by.get(keyOf(m)).grams : 0) + (Number(m.grams) || 0)) });
    let list = [...by.values()];
    if (list.some((m) => m.grams > 0)) list = list.filter((m) => m.grams > 0);
    const sum = list.reduce((a, m) => a + m.grams, 0);
    const k = total === null ? 1 : sum > 0 ? total / sum : 0;
    return list.map((m) => colorOf({ ...m, grams: sum > 0 ? r2(m.grams * k) : total || 0 }, fils, own));
  }
  // Seçilen renkleri kayda uygular; filamentler var olmalı, anahtarlar kaydın kendi renklerinden olmalı
  function painted(t, colors, opts) {
    if (!Array.isArray(colors) || !colors.length) return t;
    for (const c of colors) db.get('SELECT id FROM filaments WHERE id=?', [Number(c.filament_id) || 0]) || fail('Filament bulunamadı.');
    return repaint(t, colors, opts) || fail('Renk listesi değişmiş. Pencereyi kapatıp yeniden açın.');
  }
  function paintJob(j, colors, opts) {
    const x = painted(j, colors, opts);
    if (x !== j) db.run('UPDATE print_jobs SET filament_id=?, materials=?, plates=? WHERE id=?', [x.filament_id, x.materials, x.plates, j.id]);
    return x;
  }
  // Sipariş satırı: adet başına renkler
  const itemColors = (it, fils = filamentMap()) => colorRows(matsOf(it), fils, it.filament_id, it.weight_g);
  // Elle eklenen iş: ürünün kendisinin ve varyasyonlarının adet başına renkleri
  function productColors({ product_id }) {
    const p = db.get('SELECT * FROM products WHERE id=?', [product_id]) || fail('Ürün bulunamadı.');
    const fils = filamentMap();
    const one = (v) => {
      const own = (v && v.filament_id) || p.filament_id;
      const u = unitOf(p, v);
      const split = materialSplit(u.p, own, u.v);
      return { variant_id: v ? v.id : null, title: v ? v.name : p.name, colors: colorRows(matsOf({ filament_id: own, materials: split && JSON.stringify(split) }), fils, own, gramsOf(u.p)) };
    };
    return [...(isSeparate(p) ? [] : [one(null)]), ...db.all('SELECT * FROM product_variants WHERE product_id=? AND active=1 ORDER BY id', [p.id]).map(one)];
  }

  // Ürünle saklanan dosya var mı (kartta "Bambu Studio'da aç" düğmesi)
  const hasFiles = (t) => `(${t}.stl_file IS NOT NULL OR INSTR(COALESCE(${t}.sliced,''), '"files":[{') > 0)`;
  function jobsQuery(where, params) {
    const look = { fils: filamentMap(), track: settingsRaw().stock_tracking === '1', views: plateViews() };
    return db.all(`SELECT j.*, pr.name AS printer_name, pr.bed_x_mm, pr.bed_y_mm, pr.bed_z_mm, pr.filament_id AS printer_filament_id, pr.status AS printer_status,
        f.name AS filament_name, f.material AS filament_material,
        CASE WHEN oi.id IS NOT NULL THEN oi.filament_id ELSE COALESCE((SELECT v.filament_id FROM product_variants v WHERE v.id=j.variant_id), pd.filament_id) END AS own_filament_id,
        oi.order_id, oi.variant_name, oi.qty AS item_qty, oi.produced_qty AS item_produced, o.order_no, o.ship_name, o.due_date, o.priority, o.status AS order_status,
        COALESCE(oi.product_id, j.product_id) AS dims_product_id, pd.width_mm, pd.depth_mm, pd.height_mm, pd.image AS product_image, pd.print_recipe, ${hasFiles('pd')} AS has_files,
        (SELECT COALESCE(SUM(-m.grams),0) FROM filament_movements m WHERE m.job_id=j.id AND m.kind='fire') AS fire_grams
      FROM print_jobs j JOIN printers pr ON pr.id=j.printer_id
        LEFT JOIN filaments f ON f.id=j.filament_id
        LEFT JOIN order_items oi ON oi.id=j.order_item_id LEFT JOIN orders o ON o.id=oi.order_id
        LEFT JOIN products pd ON pd.id=COALESCE(oi.product_id, j.product_id)
      WHERE ${where} ORDER BY j.position, j.id`, params).map((j) => enrichJob(j, look));
  }
  // Tablası ayrı satılan üründe görsel ve ölçü o tablanındır
  const withPlateView = (r, views) => { const x = views.get(r.variant_id); return x ? { ...r, ...(x.dims || {}), product_image: x.image || r.product_image } : r; };
  function enrichJob(row, { fils, track, views }) {
    const j = withPlateView(row, views);
    const fit = fitCheck(j, j);
    const warnings = [];
    if (fit.status === 'sigmaz') warnings.push(fit.message);
    if (j.status === 'sirada' && !j.materials && j.filament_id && j.printer_filament_id && j.filament_id !== j.printer_filament_id) warnings.push('Yazıcıda takılı filament bu işin filamentinden farklı.');
    if (j.order_status && ['iptal', 'iade'].includes(j.order_status) && ACTIVE.includes(j.status)) warnings.push(j.status === 'basiyor' ? 'Sipariş iptal/iade edildi. Baskı bitince "Bitir" deyin; harcanan filament siparişin zararına yazılır.' : 'Sipariş iptal/iade edildi; bu işi sıradan kaldırın.');
    if (j.order_status === 'beklemede' && j.status === 'sirada') warnings.push('Sipariş beklemeye alındı; başlatırsanız sipariş yeniden üretime geçer.');
    const plan = planOf(j);
    const left = plan ? planLeft(plan) : { grams: r2(j.grams_per * j.qty), minutes: j.minutes_per * j.qty };
    // Stok yetmeyecekse baskıdan önce söylenir (0.21.0); eskiden ancak "Bitir"de hata çıkıyordu
    if (track && ACTIVE.includes(j.status)) {
      const need = new Map();
      for (const m of plan ? planMaterials(plan) : splitGrams(j.materials, j.filament_id, left.grams)) {
        const id = m.filament_id || (m.role === 'ana' && j.filament_id);
        if (id) need.set(id, (need.get(id) || 0) + m.grams);
      }
      const g1 = (x) => String(Math.round(x * 10) / 10).replace('.', ',');
      for (const [id, g] of need) {
        const f = fils.get(id);
        if (f && g > f.stock_g + 0.05) warnings.push(`Stok yetersiz: ${f.name} — gereken ${g1(g)} g, stokta ${g1(f.stock_g)} g.`);
      }
    }
    const total = plan && plan.list.reduce((a, p) => ({ grams: a.grams + p.need * p.grams, minutes: a.minutes + p.need * p.minutes }), { grams: 0, minutes: 0 });
    const next = plan && planNext(plan);
    const view = plan && {
      per: plan.per, current: plan.current, next: next && next.index, done: planDone(plan), total: plan.list.reduce((a, p) => a + p.need, 0),
      list: plan.list.map((p) => ({ index: p.index, label: plateLabel(p), image: p.image, minutes: p.minutes, grams: p.grams, need: p.need, done: p.log.length,
        actual_grams: r2(p.log.reduce((a, l) => a + l.g, 0)), actual_minutes: p.log.reduce((a, l) => a + l.m, 0), colors: p.materials.map((m) => colorOf(m, fils, j.own_filament_id)) })),
    };
    // Renk seçim listesi (0.32.0): çok tablalı işte kalan tablaların toplamı
    const colors = plan ? colorRows(plan.list.flatMap((p) => p.materials.map((m) => ({ ...m, grams: (p.need - p.log.length) * m.grams }))).filter((m) => m.grams > 0), fils, j.own_filament_id)
      : colorRows(matsOf(j), fils, j.own_filament_id, left.grams);
    // Ürünün baskı tarifi (0.17.0): okunur satırlar; iş farklı yazıcı/filamentle basılacaksa not düşülür
    // Başlamış işte başladığı andaki kopya gösterilir (0.18.0); sonradan değişen tarif eski işi değiştirmez
    const r = parseJson((j.status === 'sirada' ? j.print_recipe : j.recipe_snapshot) || 'null', null);
    const notes = [];
    if (r && r.printer_name && r.printer_id !== j.printer_id) notes.push(`Tarif başka yazıcı için hazırlanmış: ${r.printer_name}.`);
    if (r && r.filament_name && j.filament_id && r.filament_id !== j.filament_id) notes.push(`Tarif başka filament için hazırlanmış: ${r.filament_name}.`);
    const rPrinter = r && r.printer_id ? db.get('SELECT * FROM printers WHERE id=?', [r.printer_id]) : null;
    // Sıradaki ve basılan işte sonuç, ürünün bu yazıcı + filamentle son kayıtlı baskısından gelir (0.20.0)
    const known = r && ACTIVE.includes(j.status) ? workshop.recipeOutcome({ product_id: j.dims_product_id, printer_id: j.printer_id, filament_id: j.filament_id }) : null;
    const shown = known ? { ...r, ...known } : r;
    const rv = r ? { summary: recipe.summary(r), lines: recipe.lines(r, rPrinter), result: shown.result, result_text: recipe.resultText(shown), notes } : null;
    return { ...j, plates: undefined, plan: view, colors, left_grams: left.grams, left_minutes: left.minutes, print_recipe: undefined, recipe_snapshot: undefined, recipe: rv, result_label: RESULTS[j.result] || null, reason_label: reasonLabel(j.defect_reason), filament_name: materialsLabel(j.materials, j.filament_name), multi: !!j.materials, kind_label: JOB_KINDS[j.kind], fit, warnings, est_grams: Math.round((total ? total.grams : j.grams_per * j.qty) * 10) / 10, est_minutes: total ? total.minutes : j.minutes_per * j.qty };
  }
  const jobGet = (id) => jobsQuery('j.id=?', [id])[0] || fail('İş bulunamadı.');
  const nextPos = (printerId) => db.value(`SELECT COALESCE(MAX(position),0)+1 FROM print_jobs WHERE printer_id=? AND status='sirada'`, [printerId]);
  const activePrinter = (id) => {
    const p = db.get('SELECT * FROM printers WHERE id=?', [id]) || fail('Yazıcı bulunamadı.');
    if (!p.active) fail('Bu yazıcı pasif; önce Yazıcılarım ekranından etkinleştirin.');
    return p;
  };
  const remainingFor = (it) => it.qty - it.produced_qty - db.value(`SELECT COALESCE(SUM(qty),0) FROM print_jobs WHERE order_item_id=? AND status IN ('sirada','basiyor')`, [it.id]);

  // Atanmayı bekleyen sipariş ürünleri: adet − üretilen − hattaki
  function pendingItems() {
    const views = plateViews();
    const fils = filamentMap();
    return db.all(`SELECT oi.id AS item_id, oi.order_id, oi.name, oi.variant_name, oi.qty, oi.produced_qty, oi.weight_g, oi.print_minutes, oi.filament_id, oi.materials, oi.note, oi.product_id, oi.variant_id, oi.plates,
        f.name AS filament_name, o.order_no, o.ship_name, o.due_date, o.priority, o.status AS order_status, o.order_date,
        p.width_mm, p.depth_mm, p.height_mm, p.image AS product_image, ${hasFiles('p')} AS has_files,
        (SELECT COALESCE(SUM(j.qty),0) FROM print_jobs j WHERE j.order_item_id=oi.id AND j.status IN ('sirada','basiyor')) AS line_qty
      FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id LEFT JOIN filaments f ON f.id=oi.filament_id
      WHERE o.status NOT IN (${CLOSED_ORDER.map(() => '?').join(',')}) AND o.archived=0
      ORDER BY CASE WHEN o.status='beklemede' THEN 1 ELSE 0 END, CASE WHEN o.priority='acil' THEN 0 ELSE 1 END, COALESCE(o.due_date,'9999-12-31'), o.id, oi.id`, CLOSED_ORDER)
      .map((r) => ({ ...r, filament_name: materialsLabel(r.materials, r.filament_name), multi: !!r.materials, colors: itemColors(r, fils), remaining: r.qty - r.produced_qty - r.line_qty }))
      .filter((r) => r.remaining > 0)
      .map((r) => ({ ...withPlateView(r, views), plates: undefined, plate_count: (platesOf(r.product_id, r.variant_id, r.filament_id, parseJson(r.plates || 'null', null)) || { list: [] }).list.length }));
  }
  // Üretime verirken gösterilen tabla seçimi: ürünün bütün tabları, hangileri bu satırda ve seçim değişebilir mi
  function assignPlates({ item_id }) {
    const it = db.get('SELECT * FROM order_items WHERE id=?', [item_id]) || fail('Sipariş satırı bulunamadı.');
    const all = platesOf(it.product_id, it.variant_id, it.filament_id);
    if (!all) return null;
    const only = parseJson(it.plates || 'null', null);
    const p = db.get('SELECT sliced FROM products WHERE id=?', [it.product_id]);
    return { ...plateChoice(all, it.filament_id), separate: isSeparate(p), chosen: only || null, locked: remainingFor(it) !== it.qty };
  }
  function plateChoice(s, own) {
    const fils = filamentMap();
    return { per: s.per, list: s.list.map((p) => ({ index: p.index, label: plateLabel(p), image: p.image, grams: p.grams, minutes: p.minutes, colors: p.materials.map((m) => colorOf(m, fils, own)) })) };
  }
  // Stok / deneme baskısında ürünün tablaları (ayrı satılan üründe varyasyonlar seçilir, burası boş döner)
  function productPlates({ product_id, variant_id = null }) {
    const p = db.get('SELECT * FROM products WHERE id=?', [product_id]) || fail('Ürün bulunamadı.');
    const own = (variant_id && db.value('SELECT filament_id FROM product_variants WHERE id=? AND product_id=?', [variant_id, p.id])) || p.filament_id;
    const s = isSeparate(p) ? null : platesOf(p.id, variant_id, own);
    return s ? plateChoice(s, own) : null;
  }
  function board() {
    // Kullanımdan kaldırılmış yazıcıda kalmış iş gizlenmez; yoksa ürün ne bekleyenlerde ne hatta görünürdü
    const jobs = jobsQuery(`j.status IN ('sirada','basiyor')`, []);
    const printers = printersList({ includeInactive: true }).filter((p) => p.active || jobs.some((j) => j.printer_id === p.id));
    return {
      printers: printers.map((p) => ({ ...p, jobs: jobs.filter((j) => j.printer_id === p.id).sort((a, b) => (a.status === 'basiyor' ? -1 : 0) - (b.status === 'basiyor' ? -1 : 0) || a.position - b.position || a.id - b.id) })),
      pending: pendingItems(),
      mismatch: mismatched(),
      statuses: PRINTER_STATUSES,
    };
  }

  // Sipariş ürününü yazıcıya ata (adet bölünebilir)
  // plates: yalnız bu tablalar basılacak (tabla no listesi); verilmezse satırdaki seçim geçerlidir. colors: bu işte değişen renkler
  function jobAssign({ item_id, printer_id, qty, plates = null, colors = null }) {
    return db.tx(() => {
      let it = db.get('SELECT * FROM order_items WHERE id=?', [item_id]) || fail('Sipariş satırı bulunamadı.');
      const o = db.get('SELECT * FROM orders WHERE id=?', [it.order_id]);
      if (CLOSED_ORDER.includes(o.status)) fail('Bu sipariş kargolanmış, teslim edilmiş veya iptal/iade edilmiş; üretim hattına atanamaz.');
      const p = activePrinter(printer_id);
      const q = Number(qty);
      const rem = remainingFor(it);
      if (!Number.isInteger(q) || q <= 0) fail('Adet geçersiz.');
      if (q > rem) fail(`Bu üründen en fazla ${rem} adet daha atanabilir.`);
      if (Array.isArray(plates)) {
        const all = platesOf(it.product_id, it.variant_id, it.filament_id);
        const want = all ? all.list.map((x) => x.index).filter((i) => plates.map(Number).includes(i)) : [];
        if (all && !want.length) fail('Üretilecek en az bir tabla seçin.');
        const now = all ? parseJson(it.plates || 'null', null) || all.list.map((x) => x.index) : [];
        if (all && (want.length !== now.length || want.some((i) => !now.includes(i)))) {
          if (rem !== it.qty) fail('Bu satırın bir kısmı üretildi veya üretim hattında; tabla seçimi değiştirilemez.');
          it = itemSetPlates(it, want);
        }
      }
      const ts = nowTs();
      const id = db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, title, qty, filament_id, grams_per, minutes_per, position, status, created_at, updated_at, materials, variant_id, plates)
        VALUES (?,?,?,?,?,?,?,?,?,?,'sirada',?,?,?,?,?)`,
      [p.id, 'siparis', it.id, it.product_id, it.name + (it.variant_name ? ` (${it.variant_name})` : ''), q, it.filament_id, it.weight_g, it.print_minutes, nextPos(p.id), ts, ts, it.materials || null, it.variant_id || null, planFor(it.product_id, it.variant_id, it.filament_id, q, parseJson(it.plates || 'null', null))]).lastId;
      paintJob(db.get('SELECT * FROM print_jobs WHERE id=?', [id]), colors, { fresh: true });
      autoStatus(o.id, 'sirada', `Üretim hattına atandı: ${p.name}`);
      audit('is_ata', 'print_jobs', id, { order: o.order_no, item: it.name, qty: q, printer: p.name });
      return jobGet(id);
    });
  }
  // Siparişe bağlı olmayan iş (stok için baskı, deneme). lines: aynı dosyadaki birden çok ürün tek seferde ([{ variant_id, qty }])
  function jobManual(a) {
    if (Array.isArray(a.lines)) {
      const lines = a.lines.filter((l) => l && Number(l.qty) > 0);
      if (!lines.length) fail('Üretilecek en az bir ürün seçin.');
      return db.tx(() => lines.map((l) => jobManual({ ...a, lines: null, variant_id: l.variant_id, qty: l.qty, colors: l.colors })));
    }
    return db.tx(() => {
      const p = activePrinter(a.printer_id);
      let kind = a.kind === 'deneme' ? 'deneme' : 'stok';
      let product = null;
      if (a.product_id) product = db.get('SELECT * FROM products WHERE id=?', [a.product_id]) || fail('Ürün bulunamadı.');
      let variant = null;
      if (a.variant_id) variant = (product && db.get('SELECT * FROM product_variants WHERE id=? AND product_id=?', [a.variant_id, product.id])) || fail('Varyasyon bulunamadı.');
      if (product && !variant && isSeparate(product)) fail(`${product.name}: bu dosyada birden çok ürün var. Hangisinin üretileceğini seçin.`);
      const all = product && Array.isArray(a.plates) ? platesOf(product.id, variant && variant.id, product.filament_id) : null;
      const only = all ? all.list.map((x) => x.index).filter((i) => a.plates.map(Number).includes(i)) : null;
      if (only && !only.length) fail('Üretilecek en az bir tabla seçin.');
      const part = !!only && only.length < all.list.length;
      if (part) kind = 'deneme'; // ürünün yalnız bir kısmı basılıyor: rafa hazır ürün eklenmez
      const title = str(a.title) || (product ? product.name + (variant ? ` (${variant.name})` : '') + (part ? ` — Tabla ${only.join(', ')}` : '') : '') || fail('İş adı veya ürün seçin.');
      const q = Number(a.qty);
      if (!Number.isInteger(q) || q <= 0) fail('Adet geçersiz.');
      const filamentId = a.filament_id ? Number(a.filament_id) : ((variant && variant.filament_id) || (product ? product.filament_id : null));
      if (filamentId) db.get('SELECT id FROM filaments WHERE id=?', [filamentId]) || fail('Filament bulunamadı.');
      const empty = (v) => v === undefined || v === null || v === '';
      const unit = product ? unitOf(product, variant, part ? only : null) : null;
      const grams = empty(a.grams_per) ? (unit ? gramsOf(unit.p) : 0) : num(a.grams_per, 'Tahmini gram');
      const minutes = empty(a.minutes_per) ? (unit ? unit.p.print_minutes : 0) : Math.round(num(a.minutes_per, 'Tahmini süre'));
      const ts = nowTs();
      // Çok renkli ürünün malzeme dağılımı işe kopyalanır; gram elle yazılsa da toplam bu orana göre bölünür (0.32.0)
      const split = product ? materialSplit(unit.p, filamentId, unit.v) : null;
      const id = db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, title, qty, filament_id, grams_per, minutes_per, position, status, note, created_at, updated_at, materials, variant_id, plates)
        VALUES (?,?,NULL,?,?,?,?,?,?,?,'sirada',?,?,?,?,?,?)`,
      [p.id, kind, product ? product.id : null, title, q, filamentId, grams, minutes, nextPos(p.id), optStr(a.note), ts, ts, split ? JSON.stringify(split) : null, variant ? variant.id : null,
        // gram veya süre elle yazıldıysa ürünün tabla dökümü bu işe uymaz
        product && empty(a.grams_per) && empty(a.minutes_per) ? planFor(product.id, variant && variant.id, filamentId, q, part ? only : null) : null]).lastId;
      paintJob(db.get('SELECT * FROM print_jobs WHERE id=?', [id]), a.colors, { fresh: true });
      audit('is_elle_ekle', 'print_jobs', id, { kind, title, qty: q, printer: p.name });
      return jobGet(id);
    });
  }
  const queuedJob = (id) => {
    const j = db.get('SELECT * FROM print_jobs WHERE id=?', [id]) || fail('İş bulunamadı.');
    if (j.status !== 'sirada') fail('Yalnızca sıradaki (başlamamış) iş değiştirilebilir.');
    return j;
  };
  // Sıradaki işin bir kısmını (veya tamamını) başka yazıcıya ayır
  function jobSplit({ id, qty, printer_id }) {
    return db.tx(() => {
      const j = queuedJob(id);
      const q = Number(qty);
      if (!Number.isInteger(q) || q <= 0 || q >= j.qty) fail(`Bölünecek adet 1 ile ${j.qty - 1} arasında olmalı.`);
      const plan = planOf(j);
      if (plan && planDone(plan)) fail(`"${j.title}" işinin ${planDone(plan)} tablası basılmış; adedi bölünemez. Kalan tablaları başka yazıcıya taşıyabilirsiniz.`);
      const planOfQty = (n) => (plan ? JSON.stringify({ ...plan, list: plan.list.map((p) => ({ ...p, need: Math.ceil(n / plan.per) })) }) : null);
      const target = activePrinter(printer_id || j.printer_id);
      const ts = nowTs();
      db.run('UPDATE print_jobs SET qty=qty-?, plates=?, updated_at=? WHERE id=?', [q, planOfQty(j.qty - q), ts, j.id]);
      const nid = db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, title, qty, filament_id, grams_per, minutes_per, position, status, note, created_at, updated_at, materials, variant_id, plates)
        VALUES (?,?,?,?,?,?,?,?,?,?,'sirada',?,?,?,?,?,?)`,
      [target.id, j.kind, j.order_item_id, j.product_id, j.title, q, j.filament_id, j.grams_per, j.minutes_per, nextPos(target.id), j.note, ts, ts, j.materials || null, j.variant_id || null, planOfQty(q)]).lastId;
      audit('is_bol', 'print_jobs', j.id, { qty: q, new_job: nid, printer: target.name });
      return { job: jobGet(j.id), new_job: jobGet(nid) };
    });
  }
  // Başka yazıcıya taşı ve/veya sırasını değiştir (before_id: bu işin önüne koy; yoksa sona)
  function jobMove({ id, printer_id, before_id }) {
    return db.tx(() => {
      const j = queuedJob(id);
      const target = activePrinter(printer_id || j.printer_id);
      // Tabladaki işler birlikte taşınır
      const group = j.plate_id ? db.all(`SELECT id FROM print_jobs WHERE plate_id=? AND status='sirada' ORDER BY position, id`, [j.plate_id]).map((r) => r.id) : [j.id];
      const list = db.all(`SELECT id FROM print_jobs WHERE printer_id=? AND status='sirada' ORDER BY position, id`, [target.id]).map((r) => r.id).filter((x) => !group.includes(x));
      const at = before_id ? list.indexOf(Number(before_id)) : -1;
      if (at >= 0) list.splice(at, 0, ...group); else list.push(...group);
      const ts = nowTs();
      for (const g of group) db.run('UPDATE print_jobs SET printer_id=?, updated_at=? WHERE id=?', [target.id, ts, g]);
      list.forEach((jid, i) => db.run('UPDATE print_jobs SET position=? WHERE id=?', [i + 1, jid]));
      if (target.id !== j.printer_id) audit('is_tasi', 'print_jobs', j.id, { to: target.name });
      return jobGet(j.id);
    });
  }
  function jobStep({ id, dir }) {
    return db.tx(() => {
      const j = queuedJob(id);
      const list = []; // tabladaki işler tek blok olarak yer değiştirir
      for (const r of db.all(`SELECT id, plate_id FROM print_jobs WHERE printer_id=? AND status='sirada' ORDER BY position, id`, [j.printer_id])) {
        const block = r.plate_id && list.find((b) => b.plate === r.plate_id);
        if (block) block.ids.push(r.id); else list.push({ plate: r.plate_id, ids: [r.id] });
      }
      const i = list.findIndex((b) => b.ids.includes(j.id));
      const k = dir === 'up' ? i - 1 : i + 1;
      if (k >= 0 && k < list.length) [list[i], list[k]] = [list[k], list[i]];
      list.flatMap((b) => b.ids).forEach((jid, n) => db.run('UPDATE print_jobs SET position=? WHERE id=?', [n + 1, jid]));
      return jobGet(j.id);
    });
  }
  // Sıradan kaldır: adetler bekleyenlere döner
  function jobRemove({ id }) {
    return db.tx(() => {
      const j = queuedJob(id);
      dropJob(j);
      if (j.order_item_id) syncLine(orderIdOf(j));
      return true;
    });
  }
  const orderIdOf = (j) => db.value('SELECT order_id FROM order_items WHERE id=?', [j.order_item_id]);
  // Biten, fire olan veya başlatması geri alınan işlerin siparişleri. Bu arada iptal/iade edilen siparişin işi sıraya dönmez, hattan çıkar
  function syncOrders(jobs) {
    for (const id of new Set(jobs.filter((j) => j.order_item_id).map(orderIdOf))) {
      if (CLOSED_ORDER.includes(db.value('SELECT status FROM orders WHERE id=?', [id]))) {
        for (const j of jobs.filter((x) => x.order_item_id && orderIdOf(x) === id)) {
          const now = db.get("SELECT * FROM print_jobs WHERE id=? AND status='sirada'", [j.id]);
          if (now) dropJob(now);
        }
      } else syncLine(id);
    }
  }
  // Üretim kaydı/fire yoksa silinir, varsa iz bırakarak iptal edilir
  function dropJob(j) {
    const hasMoves = platesDone(j) > 0 || db.get('SELECT id FROM filament_movements WHERE job_id=? UNION ALL SELECT id FROM print_jobs WHERE attempt_of=? LIMIT 1', [j.id, j.id]);
    if (hasMoves) db.run(`UPDATE print_jobs SET status='iptal', finished_at=?, updated_at=?, plate_id=NULL WHERE id=?`, [nowTs(), nowTs(), j.id]);
    else db.run('DELETE FROM print_jobs WHERE id=?', [j.id]);
    if (j.plate_id) dissolveIfSingle(j.plate_id);
    audit('is_kaldir', 'print_jobs', j.id, { title: j.title, qty: j.qty, kept: !!hasMoves });
  }
  // ------------------------------------------------------------ tabla (birden çok iş tek baskıda)
  // Aynı yazıcıda sıradaki işler bir tablada birleştirilir: birlikte başlar, birlikte biter. "Bitir"de girilen
  // gerçek gram ve süre işlere tahmini gram (ve süre) payına göre dağıtılır; fire de aynı şekilde bölünür.
  const plateMembers = (plateId, statuses = ['sirada', 'basiyor']) => db.all(`SELECT * FROM print_jobs WHERE plate_id=? AND status IN (${statuses.map(() => '?').join(',')}) ORDER BY position, id`, [plateId, ...statuses]);
  function dissolveIfSingle(plateId) {
    const left = db.all(`SELECT id FROM print_jobs WHERE plate_id=? AND status IN ('sirada','basiyor')`, [plateId]);
    if (left.length <= 1) db.run('UPDATE print_jobs SET plate_id=NULL WHERE plate_id=?', [plateId]);
  }
  function jobPlate({ ids }) {
    return db.tx(() => {
      const list = [...new Set((ids || []).map(Number))].map((x) => queuedJob(x));
      if (list.length < 2) fail('Tabla için aynı yazıcıda en az iki sıradaki iş seçin.');
      if (new Set(list.map((j) => j.printer_id)).size > 1) fail('Tabladaki işler aynı yazıcıda olmalı.');
      const multi = list.find((j) => j.plates);
      if (multi) fail(`"${multi.title}" zaten ${planOf(multi).list.length} ayrı tabladan oluşuyor; başka işlerle tek tablada birleştirilemez.`);
      // Seçilenlerden biri zaten bir tabladaysa o tablanın diğer işleri de katılır
      const plates = new Set(list.map((j) => j.plate_id).filter(Boolean));
      for (const pl of plates) for (const m of plateMembers(pl, ['sirada'])) if (!list.some((x) => x.id === m.id)) list.push(m);
      const plateId = Math.min(...list.map((j) => j.id));
      const ts = nowTs();
      for (const j of list) db.run('UPDATE print_jobs SET plate_id=?, updated_at=? WHERE id=?', [plateId, ts, j.id]);
      // sırada yan yana dursunlar
      const order = db.all(`SELECT id, plate_id FROM print_jobs WHERE printer_id=? AND status='sirada' ORDER BY position, id`, [list[0].printer_id]);
      const first = order.findIndex((r) => r.plate_id === plateId);
      const members = order.filter((r) => r.plate_id === plateId).map((r) => r.id);
      const rest = order.filter((r) => r.plate_id !== plateId).map((r) => r.id);
      rest.splice(first, 0, ...members);
      rest.forEach((jid, i) => db.run('UPDATE print_jobs SET position=? WHERE id=?', [i + 1, jid]));
      audit('tabla_olustur', 'print_jobs', plateId, { jobs: list.map((j) => j.id) });
      return jobGet(plateId);
    });
  }
  function jobUnplate({ id }) {
    return db.tx(() => {
      const j = queuedJob(id);
      if (!j.plate_id) fail('Bu iş bir tablada değil.');
      db.run('UPDATE print_jobs SET plate_id=NULL, updated_at=? WHERE id=?', [nowTs(), j.id]);
      dissolveIfSingle(j.plate_id);
      return jobGet(j.id);
    });
  }
  const savePlan = (id, plan) => db.run('UPDATE print_jobs SET plates=? WHERE id=?', [JSON.stringify(plan), id]);
  // Toplamı işlere pay oranında böl (yuvarlama farkı son işe)
  function share(total, weights, digits) {
    const sum = weights.reduce((a, w) => a + w, 0);
    const f = 10 ** digits;
    const parts = weights.map((w) => Math.round(((sum > 0 ? w / sum : 1 / weights.length) * total) * f) / f);
    parts[parts.length - 1] = Math.round((total - parts.slice(0, -1).reduce((a, x) => a + x, 0)) * f) / f;
    return parts;
  }

  // plate: çok tablalı işte basılacak tabla (verilmezse sıradaki)
  function jobStart({ id, plate }) {
    return db.tx(() => {
      const j0 = queuedJob(id);
      const jobs = j0.plate_id ? plateMembers(j0.plate_id, ['sirada']) : [j0];
      const p = activePrinter(j0.printer_id);
      if (p.status === 'bakimda' || p.status === 'arizali') fail(`Yazıcı "${PRINTER_LABEL[p.status]}" durumunda; iş başlatılamaz.`);
      const running = db.get(`SELECT title FROM print_jobs WHERE printer_id=? AND status='basiyor'`, [p.id]);
      if (running) fail(`Bu yazıcıda zaten basılan bir iş var: ${running.title}. Önce onu bitirin.`);
      for (const j of jobs) {
        if (j.order_item_id) {
          const o = db.get('SELECT o.status FROM orders o JOIN order_items oi ON oi.order_id=o.id WHERE oi.id=?', [j.order_item_id]);
          if (CLOSED_ORDER.includes(o.status)) fail(`Sipariş kargolanmış, teslim edilmiş veya iptal/iade edilmiş; "${j.title}" başlatılamaz. Sıradan kaldırın.`);
        }
      }
      const plan = planOf(j0);
      if (plan) {
        const p1 = plate ? plan.list.find((x) => x.index === Number(plate)) : planNext(plan);
        if (!p1) fail('Tabla bulunamadı.');
        if (p1.log.length >= p1.need) fail(`${plateLabel(p1)} zaten basılmış.`);
        savePlan(j0.id, { ...plan, current: p1.index });
      }
      const ts = nowTs();
      for (const j of jobs) {
        const pid = j.product_id || (j.order_item_id ? db.value('SELECT product_id FROM order_items WHERE id=?', [j.order_item_id]) : null);
        const tarif = pid ? parseJson(db.value('SELECT print_recipe FROM products WHERE id=?', [pid]) || 'null', null) : null;
        const snap = recipe.snapshot(tarif, p, j.filament_id ? db.get('SELECT * FROM filaments WHERE id=?', [j.filament_id]) : null);
        db.run(`UPDATE print_jobs SET status='basiyor', started_at=?, recipe_snapshot=?, updated_at=? WHERE id=?`, [ts, snap ? JSON.stringify(snap) : null, ts, j.id]);
        if (j.order_item_id) autoStatus(db.value('SELECT order_id FROM order_items WHERE id=?', [j.order_item_id]), 'uretimde', `Baskı başladı: ${p.name}`);
      }
      db.run(`UPDATE printers SET status='basiyor', updated_at=? WHERE id=?`, [ts, p.id]);
      audit('is_baslat', 'print_jobs', j0.id, { printer: p.name, plate: j0.plate_id || null });
      return jobGet(j0.id);
    });
  }
  // Yanlışlıkla başlatılan iş sıraya döner: filament düşmez, geçmişe yazılmaz. Tabladaki işler birlikte döner
  function unstartJob(j0) {
    const ts = nowTs();
    const jobs = j0.plate_id ? plateMembers(j0.plate_id, ['basiyor']) : [j0];
    for (const j of jobs) {
      const plan = planOf(j);
      if (plan) savePlan(j.id, { ...plan, current: null });
      db.run("UPDATE print_jobs SET status='sirada', started_at=NULL, recipe_snapshot=NULL, position=0, updated_at=? WHERE id=?", [ts, j.id]);
    }
    freePrinter(j0.printer_id, ts);
    audit('is_baslatma_geri', 'print_jobs', j0.id, { plate: j0.plate_id || null });
    syncOrders(jobs);
  }
  function jobUnstart({ id }) {
    return db.tx(() => { unstartJob(runningJob(id)); return true; });
  }
  // Sipariş ileri alınınca sıradaki iş tahmini değerleriyle biter (basılmış tablalar gerçek değerleriyle durur)
  function closeJob(j, deduct) {
    const ts = nowTs();
    if (j.plate_id) { db.run('UPDATE print_jobs SET plate_id=NULL WHERE id=?', [j.id]); dissolveIfSingle(j.plate_id); }
    const res = [null, null, 'Sipariş durumu değiştirilince tahmini değerlerle kaydedildi', null];
    const plan = planOf(j);
    if (plan) { finishPlates(j, plan, { g: planLeft(plan).grams, m: 0, all: true, deduct_stock: deduct, res, ts }); return; }
    finishOne(j, Math.round(j.grams_per * j.qty * 10) / 10, null, deduct, ` (${db.value('SELECT name FROM printers WHERE id=?', [j.printer_id])})`, ts, res);
  }
  // Geri alınan üretim: bitmiş işin n adedi hiç basılmamış sayılır; reason verilirse baskı fire olmuştur
  function undoJob(j, n, reason) {
    const ts = nowTs();
    const plan = planOf(j);
    const cut = (p, need) => JSON.stringify({ ...p, list: p.list.map((x) => ({ ...x, need, log: x.log.slice(0, need) })) });
    const bad = (p) => JSON.stringify({ ...p, list: p.list.map((x) => ({ ...x, log: x.log.map((l) => ({ ...l, r: 'fire', why: reason })) })) });
    if (n >= j.qty) {
      if (reason) db.run("UPDATE print_jobs SET status='fire', result='fire', defect_reason=?, plates=?, updated_at=? WHERE id=?", [reason, plan ? bad(plan) : null, ts, j.id]);
      else db.run("UPDATE print_jobs SET status='iptal', updated_at=? WHERE id=?", [ts, j.id]);
      return;
    }
    const k = n / j.qty;
    const part = (v, digits) => (v === null || v === undefined ? null : Math.round(v * k * 10 ** digits) / 10 ** digits);
    const g = part(j.actual_grams, 1); const m = part(j.actual_minutes, 0);
    if (reason) {
      db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, variant_id, title, qty, filament_id, grams_per, minutes_per, materials, status, started_at, finished_at,
          actual_grams, actual_minutes, recipe_snapshot, result, defect_reason, attempt_of, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'fire',?,?,?,?,?,'fire',?,?,?,?)`,
      [j.printer_id, j.kind, j.order_item_id, j.product_id, j.variant_id, j.title, n, j.filament_id, j.grams_per, j.minutes_per, j.materials, j.started_at, j.finished_at, g, m, j.recipe_snapshot, reason, j.id, ts, ts]);
    }
    db.run('UPDATE print_jobs SET qty=qty-?, actual_grams=actual_grams-?, actual_minutes=actual_minutes-?, plates=?, updated_at=? WHERE id=?',
      [n, g, m, plan ? cut(plan, Math.ceil((j.qty - n) / plan.per)) : null, ts, j.id]);
  }
  const platesDone = (j) => { const plan = planOf(j); return plan ? planDone(plan) : 0; };
  const leftGrams = (j) => { const plan = planOf(j); return plan ? planLeft(plan).grams : j.grams_per * j.qty; };
  const runningJob = (id) => {
    const j = db.get('SELECT * FROM print_jobs WHERE id=?', [id]) || fail('İş bulunamadı.');
    if (j.status !== 'basiyor') fail(j.status === 'bitti' ? 'Bu iş zaten bitirilmiş.' : 'Yalnızca basılan (başlatılmış) iş için kayıt girilebilir.');
    return j;
  };
  const freePrinter = (printerId, ts) => {
    if (!db.get(`SELECT id FROM print_jobs WHERE printer_id=? AND status='basiyor'`, [printerId])) {
      db.run(`UPDATE printers SET status='bosta', updated_at=? WHERE id=? AND status='basiyor'`, [ts, printerId]);
    }
  };
  // Sonuç alanları (0.18.0): kusurlu ve fire baskıda listedeki nedenlerden biri zorunlu; not ve fotoğraf isteğe bağlı
  function outcome(result, { reason, note, photo }) {
    if (result && !RESULTS[result]) fail('Baskı sonucu geçersiz.');
    const needs = result === 'kusurlu' || result === 'fire';
    const key = str(reason);
    if (needs && !key) fail(result === 'fire' ? 'Fire nedeni zorunludur.' : 'Kusurlu baskıda neden zorunludur.');
    if (needs && !REASON[key]) fail('Baskı sorunu nedeni listede yok.');
    const n = optStr(note);
    if (n && n.length > 1000) fail('Not en fazla 1000 karakter olabilir.');
    const ph = optStr(photo);
    if (ph && !/^[\w-]+\.(png|jpe?g|webp)$/i.test(ph)) fail('Fotoğraf adı geçersiz.');
    return [result || null, needs ? key : null, n, ph];
  }
  // Tek işin bitişi: siparişe bağlıysa "Üretildi" kaydı (stoktan bir kez düşer); stok için baskı rafa girer
  function finishOne(j, g, m, deduct_stock, label, ts, res) {
    if (j.order_item_id) {
      const it = db.get('SELECT * FROM order_items WHERE id=?', [j.order_item_id]);
      const o = db.get('SELECT * FROM orders WHERE id=?', [it.order_id]);
      if (['iptal', 'iade'].includes(o.status)) {
        // İptal edilmiş siparişin harcanan filamenti sipariş zararına yazılır; üretilen adet artmaz
        const fil = j.filament_id || it.filament_id;
        if (deduct_stock && settingsRaw().stock_tracking === '1' && g > 0) consumeMaterials(j.materials || it.materials, fil, g, 'tuketim', o.id, it.id, `${o.order_no} — ${it.name} x${j.qty} (iptal edilmiş sipariş)${label}`, j.id);
      } else {
        produceInTx(it, j.qty, g, { deduct: deduct_stock, filamentId: j.filament_id, jobId: j.id, label, materials: j.materials || it.materials });
      }
    } else {
      if (deduct_stock && settingsRaw().stock_tracking === '1' && g > 0) {
        consumeMaterials(j.materials, j.filament_id, g, 'tuketim', null, null, `${JOB_KINDS[j.kind]}: ${j.title} x${j.qty}${label}`, j.id);
      }
      // Stok için basılan ürün rafa girer (deneme baskısı girmez)
      if (j.kind === 'stok' && j.product_id) stockMoveInTx(j.product_id, j.variant_id, 'uretim', j.qty, { job_id: j.id }, `Stok için baskı${label}`);
    }
    db.run(`UPDATE print_jobs SET status='bitti', finished_at=?, actual_grams=?, actual_minutes=?, result=?, defect_reason=?, result_note=?, result_photo=?, updated_at=? WHERE id=?`, [ts, g, m, ...res, ts, j.id]);
  }
  // Çok tablalı işte bir tablanın (all: kalan bütün tablaların) bitişi. Filament o tablanın renklerinden hemen düşer.
  // Son tablaya kadar iş sıranın başına döner; hepsi bitince üretim kaydı bir kez yazılır (filament yeniden düşmez).
  function finishPlates(j, plan, { g, m, all, deduct_stock, res, ts }) {
    const printer = db.value('SELECT name FROM printers WHERE id=?', [j.printer_id]);
    const runs = all ? plan.list.flatMap((p) => Array(p.need - p.log.length).fill(p)) : [plan.list.find((p) => p.index === plan.current) || fail('Basılan tabla bulunamadı.')];
    const it = j.order_item_id ? db.get('SELECT * FROM order_items WHERE id=?', [j.order_item_id]) : null;
    const o = it ? db.get('SELECT id, order_no, status FROM orders WHERE id=?', [it.order_id]) : null;
    if (deduct_stock && settingsRaw().stock_tracking === '1' && g > 0) {
      const what = all ? (runs.length > 1 ? `kalan ${runs.length} tabla` : plateLabel(runs[0])) : plateLabel(runs[0]);
      const cancelled = o && ['iptal', 'iade'].includes(o.status) ? ' (iptal edilmiş sipariş)' : '';
      // Her tabla kendi rengiyle basılır; işin ana filamenti yalnız tablada renk yoksa kullanılır
      const mats = all ? planMaterials(plan) : runs[0].materials;
      consumeMaterials(JSON.stringify(mats), mats.length ? null : j.filament_id, g, 'tuketim', o && o.id, it && it.id,
        `${o ? o.order_no : JOB_KINDS[j.kind]} — ${j.title}: ${what}${cancelled} (${printer})`, j.id);
    }
    const gs = share(g, runs.map((p) => p.grams), 2);
    const ms = share(m, runs.map((p) => p.minutes || p.grams), 0);
    runs.forEach((p, i) => p.log.push({ g: gs[i], m: ms[i], at: ts, r: res[0], why: res[1], note: res[2], photo: res[3] }));
    plan.current = null;
    savePlan(j.id, plan);
    if (planNext(plan)) {
      db.run(`UPDATE print_jobs SET status='sirada', started_at=NULL, recipe_snapshot=NULL, position=0, updated_at=? WHERE id=?`, [ts, j.id]);
      return;
    }
    // Bütün iş için tek sonuç: bir tabla bile kusurluysa kusurlu
    const logs = plan.list.flatMap((p) => p.log.map((l) => ({ ...l, label: plateLabel(p) })));
    const bad = logs.find((l) => l.r === 'kusurlu');
    const notes = logs.filter((l) => l.note).map((l) => `${l.label}: ${l.note}`).join(' | ').slice(0, 1000) || null;
    const photo = (bad && bad.photo) || (logs.find((l) => l.photo) || {}).photo || null;
    finishOne(j, Math.round(logs.reduce((a, l) => a + l.g, 0) * 10) / 10, logs.reduce((a, l) => a + l.m, 0), false, ` (${printer}) — ${logs.length} tabla`, ts,
      [bad ? 'kusurlu' : res[0], bad ? bad.why : null, notes, photo]);
  }
  // Basılan işin (tablada: birlikte basılan işlerin) renklerini düzeltir
  function paintRunning(j0, colors, { all = false } = {}) {
    if (!Array.isArray(colors) || !colors.length) return j0;
    const jobs = j0.plate_id ? plateMembers(j0.plate_id, ['basiyor']) : [j0];
    const jobOf = (c) => Number(c.job_id) || j0.id;
    if (colors.some((c) => !jobs.some((j) => j.id === jobOf(c)))) fail('Renk listesi değişmiş. Pencereyi kapatıp yeniden açın.');
    for (const j of jobs) paintJob(j, colors.filter((c) => jobOf(c) === j.id), { plate: all ? null : (planOf(j) || {}).current });
    return runningJob(j0.id);
  }
  // Bitir: gerçek gram ve süre (tablada toplam; işlere tahmini payına göre bölünür). result: sorunsuz | kusurlu (tablada bütün işlere yazılır)
  // Çok tablalı üründe yalnız basılan tablayı bitirir; all: kalan tablaların hepsini tek kayıtla bitirir.
  // colors: gerçekte başka renkle basılanlar ([{ job_id, key, filament_id }]; job_id verilmezse bu iş)
  function jobFinish({ id, grams, minutes, deduct_stock = true, result, reason, note, photo, all = false, colors = null }) {
    return db.tx(() => {
      const j0 = paintRunning(runningJob(id), colors, { all });
      if (result === 'fire') fail('Fire, "Fire" düğmesiyle kaydedilir.');
      const res = outcome(result, { reason, note, photo });
      const g = num(grams, 'Gerçek filament');
      if (g <= 0) fail('Gerçek filament miktarı sıfırdan büyük olmalı.');
      const m = Math.round(num(minutes, 'Gerçek süre'));
      if (m <= 0) fail('Gerçek baskı süresi sıfırdan büyük olmalı.');
      const label = ` (${db.value('SELECT name FROM printers WHERE id=?', [j0.printer_id])})`;
      const ts = nowTs();
      const plan = planOf(j0);
      if (plan) {
        const label0 = plateLabel(plan.list.find((p) => p.index === plan.current) || { index: '?' });
        finishPlates(j0, plan, { g, m, all: !!all, deduct_stock, res, ts });
        freePrinter(j0.printer_id, ts);
        syncOrders([j0]);
        audit('is_bitir', 'print_jobs', j0.id, { grams: g, minutes: m, product_plate: all ? 'kalan hepsi' : label0, result: res[0], reason: res[1] });
        return jobGet(j0.id);
      }
      const jobs = j0.plate_id ? plateMembers(j0.plate_id, ['basiyor']) : [j0];
      const gs = share(g, jobs.map((j) => j.grams_per * j.qty), 1);
      const ms = share(m, jobs.map((j) => j.minutes_per * j.qty || j.grams_per * j.qty), 0);
      jobs.forEach((j, i) => finishOne(j, gs[i], ms[i], deduct_stock, label + (jobs.length > 1 ? ' — tabla' : ''), ts, res));
      freePrinter(j0.printer_id, ts);
      syncOrders(jobs);
      audit('is_bitir', 'print_jobs', j0.id, { grams: g, minutes: m, plate: j0.plate_id || null, jobs: jobs.length, result: res[0], reason: res[1] });
      return jobGet(j0.id);
    });
  }
  // Fire: harcanan filament fire olarak bir kez düşer (siparişliyse siparişin gerçek maliyetine yazılır); iş(ler) yeniden basılmak üzere sıraya döner.
  // Başarısız deneme ayrı satır olarak saklanır (status='fire'): o denemenin tarifi, nedeni, notu ve fotoğrafı korunur.
  function jobWaste({ id, grams, reason, note, photo, colors = null }) {
    return db.tx(() => {
      const j0 = paintRunning(runningJob(id), colors);
      const g = num(grams, 'Fire gramı');
      if (g <= 0) fail('Fire miktarı sıfırdan büyük olmalı.');
      const res = outcome('fire', { reason, note, photo });
      const why = reasonLabel(res[1]) + (res[2] ? ` — ${res[2]}` : '');
      let group = null; // tablada ortak: ilk fire satırının kimliği
      const printer = db.value('SELECT name FROM printers WHERE id=?', [j0.printer_id]);
      const jobs = j0.plate_id ? plateMembers(j0.plate_id, ['basiyor']) : [j0];
      const gs = share(g, jobs.map((j) => j.grams_per * j.qty), 1);
      const ts = nowTs();
      jobs.forEach((j, i) => {
        // Çok tablalı işte yalnız basılan tabla fire olur; önceki tablalar durur
        const plan = planOf(j);
        const bad = plan && plan.list.find((p) => p.index === plan.current);
        let mats = bad ? JSON.stringify(bad.materials) : j.materials;
        let fil = (bad && (mainOf(bad.materials) || {}).filament_id) || j.filament_id;
        const title = j.title + (bad ? ` — ${plateLabel(bad)}` : '');
        let orderId = null; let itemId = null; let prefix = JOB_KINDS[j.kind];
        if (j.order_item_id) {
          const it = db.get('SELECT * FROM order_items WHERE id=?', [j.order_item_id]);
          fil = fil || it.filament_id;
          mats = mats || it.materials;
          orderId = it.order_id; itemId = it.id;
          prefix = db.value('SELECT order_no FROM orders WHERE id=?', [it.order_id]);
        }
        if (gs[i] > 0) {
          if (!splitGrams(mats, fil, gs[i]).length) fail(`"${j.title}" işine filament tanımlı değil; fireyi Filament sayfasından kaydedin.`);
          consumeMaterials(mats, fil, gs[i], 'fire', orderId, itemId, `${prefix} — ${title}: ${why} (${printer})`, j.id);
        }
        const fid = db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, variant_id, title, qty, filament_id, grams_per, minutes_per, materials, status, started_at, finished_at,
            actual_grams, recipe_snapshot, result, defect_reason, result_note, result_photo, attempt_of, created_at, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,'fire',?,?,?,?,?,?,?,?,?,?,?)`,
        [j.printer_id, j.kind, j.order_item_id, j.product_id, j.variant_id || null, title, bad ? 1 : j.qty, fil || null, bad ? bad.grams : j.grams_per, bad ? bad.minutes : j.minutes_per, mats || null, j.started_at, ts,
          gs[i], j.recipe_snapshot || null, ...res, j.id, ts, ts]).lastId;
        group = group || fid;
        if (jobs.length > 1) db.run('UPDATE print_jobs SET plate_id=? WHERE id=?', [group, fid]);
        if (plan) savePlan(j.id, { ...plan, current: null });
        db.run(`UPDATE print_jobs SET status='sirada', started_at=NULL, recipe_snapshot=NULL, position=0, updated_at=? WHERE id=?`, [ts, j.id]);
      });
      freePrinter(j0.printer_id, ts);
      syncOrders(jobs);
      audit('is_fire', 'print_jobs', j0.id, { grams: g, reason: res[1], plate: j0.plate_id || null });
      return jobGet(j0.id);
    });
  }
  // Sipariş ekranından girilen üretim veya fire (0.20.0): üretim hattındaki "Bitir" ve "Fire" gibi bir baskı denemesi olarak geçmişe yazılır.
  // Stok ve adet işlemleri çağıran tarafta (services.itemProduce / itemWaste) yapılır; burada yalnız deneme satırı açılır.
  function itemAttempt(it, { printer_id, qty, grams, minutes, fire = false, result, reason, note, photo }) {
    const p = activePrinter(Number(printer_id));
    if (!fire && !result) fail('Baskı sonucunu seçin.');
    if (!fire && result === 'fire') fail('Fire, "Fire" düğmesiyle kaydedilir.');
    const res = outcome(fire ? 'fire' : result, { reason, note, photo });
    let m = null;
    if (minutes !== undefined && minutes !== null && minutes !== '') {
      m = Math.round(num(minutes, 'Baskı süresi'));
      if (m <= 0) fail('Baskı süresi sıfırdan büyük olmalı.');
    }
    const fil = it.filament_id ? db.get('SELECT * FROM filaments WHERE id=?', [it.filament_id]) : null;
    const tarif = it.product_id ? parseJson(db.value('SELECT print_recipe FROM products WHERE id=?', [it.product_id]) || 'null', null) : null;
    const snap = recipe.snapshot(tarif, p, fil);
    const ts = nowTs();
    const id = db.run(`INSERT INTO print_jobs(printer_id, kind, order_item_id, product_id, variant_id, title, qty, filament_id, grams_per, minutes_per, materials, status,
        finished_at, actual_grams, actual_minutes, recipe_snapshot, result, defect_reason, result_note, result_photo, created_at, updated_at)
      VALUES (?,'siparis',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [p.id, it.id, it.product_id || null, it.variant_id || null, it.name + (it.variant_name ? ` (${it.variant_name})` : '') + (it.plate_label ? ` — ${it.plate_label}` : ''), qty, it.filament_id || null, it.weight_g, it.print_minutes, it.materials || null,
      fire ? 'fire' : 'bitti', ts, grams, m, snap ? JSON.stringify(snap) : null, ...res, ts, ts]).lastId;
    audit(fire ? 'is_fire' : 'is_bitir', 'print_jobs', id, { item: it.id, printer: p.name, grams, result: res[0], reason: res[1], from: 'siparis' });
    return { id, printer: p.name };
  }
  return {
    itemAttempt,
    dropJob, closeJob, undoJob, unstartJob, platesDone, leftGrams,
    itemPlates,
    itemColors,
    painted,
    read: {
      'printerCatalog.list': catalogList,
      'printers.list': printersList,
      'printers.get': printerGet,
      'printers.statuses': () => PRINTER_STATUSES,
      'production.board': board,
      'production.pending': pendingItems,
      'production.assignPlates': assignPlates,
      'production.productPlates': productPlates,
      'production.productColors': productColors,
      'production.defects': () => Object.values(REASON).map(({ key, label }) => ({ key, label })),
      'production.workshop': workshop.record,
      'products.printHistory': workshop.productHistory,
      'products.recipeOutcome': workshop.recipeOutcome,
      'filaments.printStats': workshop.filamentStats,
      'production.fit': ({ dims, bed }) => fitCheck(dims, bed),
    },
    write: {
      'printerCatalog.save': catalogSave,
      'printerCatalog.import': catalogImport,
      'printers.save': printerSave,
      'printers.setStatus': printerSetStatus,
      'jobs.assign': jobAssign,
      'jobs.manual': jobManual,
      'jobs.split': jobSplit,
      'jobs.move': jobMove,
      'jobs.step': jobStep,
      'jobs.remove': jobRemove,
      'jobs.start': jobStart,
      'jobs.unstart': jobUnstart,
      'jobs.finish': jobFinish,
      'jobs.waste': jobWaste,
      'jobs.plate': jobPlate,
      'jobs.unplate': jobUnplate,
    },
  };
}

module.exports = { createProduction, fitCheck, PRINTER_STATUSES, JOB_KINDS };
