'use strict';
// Veritabanı şeması. Değişiklikler yalnızca yeni bir migration eklenerek yapılır;
// mevcut migration'lar hiçbir zaman düzenlenmez (kullanıcı verisi korunur).
// Tüm para alanları tam sayı KURUŞ olarak tutulur (*_kurus).

const v1 = `
CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE counters (
  name TEXT NOT NULL,
  year INTEGER NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (name, year)
);

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL DEFAULT 'nakit',
  opening_kurus INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE filaments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  material TEXT NOT NULL DEFAULT 'PLA',
  brand TEXT,
  color TEXT,
  color_hex TEXT,
  price_kg_kurus INTEGER NOT NULL DEFAULT 0,
  stock_g REAL NOT NULL DEFAULT 0,
  min_g REAL NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE filament_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filament_id INTEGER NOT NULL REFERENCES filaments(id),
  kind TEXT NOT NULL,           -- giris | tuketim | fire | duzeltme
  grams REAL NOT NULL,          -- giriş pozitif, çıkış negatif
  cost_kurus INTEGER NOT NULL DEFAULT 0,  -- hareket anındaki değer
  order_id INTEGER REFERENCES orders(id),
  order_item_id INTEGER REFERENCES order_items(id),
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_fmov_filament ON filament_movements(filament_id);

CREATE TABLE products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  sku TEXT,
  name TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id),
  description TEXT,
  image TEXT,
  price_kurus INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  personalized INTEGER NOT NULL DEFAULT 0,
  cost_mode TEXT NOT NULL DEFAULT 'auto',   -- auto | manual
  manual_cost_kurus INTEGER NOT NULL DEFAULT 0,
  filament_id INTEGER REFERENCES filaments(id),
  weight_g REAL NOT NULL DEFAULT 0,
  support_g REAL NOT NULL DEFAULT 0,
  waste_g REAL NOT NULL DEFAULT 0,
  print_minutes INTEGER NOT NULL DEFAULT 0,
  power_w REAL,                 -- boşsa ayarlardaki varsayılan
  labor_minutes INTEGER NOT NULL DEFAULT 0,
  extras_kurus INTEGER NOT NULL DEFAULT 0,
  packaging_kurus INTEGER NOT NULL DEFAULT 0,
  fail_rate REAL,               -- yüzde; boşsa ayarlardaki varsayılan
  width_mm REAL,
  height_mm REAL,
  depth_mm REAL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_products_name ON products(name);

CREATE TABLE product_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  price_kurus INTEGER,          -- boşsa ürün fiyatı
  filament_id INTEGER REFERENCES filaments(id),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_variants_product ON product_variants(product_id);

CREATE TABLE product_cost_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  price_kurus INTEGER NOT NULL,
  unit_cost_kurus INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  last_name TEXT,
  phone TEXT,
  phone_norm TEXT,
  email TEXT,
  instagram TEXT,
  city TEXT,
  district TEXT,
  address TEXT,
  postal_code TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_customers_phone ON customers(phone_norm);
CREATE INDEX idx_customers_insta ON customers(instagram);

CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no TEXT NOT NULL UNIQUE,
  client_ref TEXT UNIQUE,       -- çift kayıt koruması
  customer_id INTEGER REFERENCES customers(id),
  status TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  channel TEXT NOT NULL DEFAULT 'Instagram',
  order_date TEXT NOT NULL,     -- YYYY-MM-DD
  due_date TEXT,
  ship_name TEXT,
  ship_phone TEXT,
  ship_city TEXT,
  ship_district TEXT,
  ship_address TEXT,
  ship_postal TEXT,
  items_subtotal_kurus INTEGER NOT NULL DEFAULT 0,
  order_discount_kurus INTEGER NOT NULL DEFAULT 0,
  shipping_kurus INTEGER NOT NULL DEFAULT 0,
  extra_kurus INTEGER NOT NULL DEFAULT 0,
  extra_label TEXT,
  total_kurus INTEGER NOT NULL DEFAULT 0,
  cost_total_kurus INTEGER NOT NULL DEFAULT 0,
  shipping_cost_kurus INTEGER NOT NULL DEFAULT 0,  -- kargoya ödenen gerçek tutar
  note TEXT,
  cargo_company TEXT,
  tracking_no TEXT,
  shipped_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_orders_date ON orders(order_date);
CREATE INDEX idx_orders_status ON orders(status);
CREATE INDEX idx_orders_customer ON orders(customer_id);

CREATE TABLE order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  product_id INTEGER REFERENCES products(id),
  variant_id INTEGER REFERENCES product_variants(id),
  name TEXT NOT NULL,
  variant_name TEXT,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_kurus INTEGER NOT NULL,
  discount_kurus INTEGER NOT NULL DEFAULT 0,
  line_total_kurus INTEGER NOT NULL,
  unit_cost_kurus INTEGER NOT NULL DEFAULT 0,
  weight_g REAL NOT NULL DEFAULT 0,
  print_minutes INTEGER NOT NULL DEFAULT 0,
  filament_id INTEGER REFERENCES filaments(id),
  cost_snapshot TEXT,           -- sipariş anındaki maliyet parametreleri (JSON)
  produced_qty INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_items_order ON order_items(order_id);
CREATE INDEX idx_items_product ON order_items(product_id);

CREATE TABLE order_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_hist_order ON order_status_history(order_id);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id),
  client_ref TEXT UNIQUE,
  kind TEXT NOT NULL DEFAULT 'tahsilat',   -- tahsilat | iade
  amount_kurus INTEGER NOT NULL CHECK (amount_kurus > 0),
  method TEXT NOT NULL,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  paid_at TEXT NOT NULL,
  note TEXT,
  reversed_by INTEGER,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_pay_order ON payments(order_id);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_ref TEXT UNIQUE,
  kind TEXT NOT NULL,           -- gelir | gider | transfer | sermaye | cekim
  category TEXT,
  amount_kurus INTEGER NOT NULL CHECK (amount_kurus > 0),
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  to_account_id INTEGER REFERENCES accounts(id),
  tx_date TEXT NOT NULL,
  note TEXT,
  reversal_of INTEGER REFERENCES transactions(id),
  reversed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_tx_date ON transactions(tx_date);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT NOT NULL,
  kind TEXT NOT NULL,           -- otomatik | manuel | geri-yukleme-oncesi
  ok INTEGER NOT NULL,
  size_bytes INTEGER,
  note TEXT,
  created_at TEXT NOT NULL
);
`;

const DEFAULT_SETTINGS = {
  business_name: 'Katman',
  business_tagline: '3D baskı atölyesi',
  business_phone: '',
  business_email: '',
  business_address: '',
  business_instagram: '',
  order_prefix: 'SP',
  product_prefix: 'URN',
  electricity_kwh_kurus: '500',      // 5,00 TL/kWh
  default_power_w: '120',
  machine_hour_kurus: '500',         // amortisman + bakım, saatlik 5,00 TL
  labor_hour_kurus: '15000',         // saatlik işçilik 150,00 TL
  default_fail_rate: '5',            // %
  default_packaging_kurus: '1000',
  default_shipping_kurus: '0',
  target_margin: '40',               // satış fiyatı üzerinden %
  commission_rate: '0',              // satış komisyonu %
  vat_rate: '20',
  theme: 'light',
  cargo_companies: JSON.stringify(['Yurtiçi Kargo', 'Aras Kargo', 'MNG Kargo', 'PTT Kargo', 'Sürat Kargo', 'Kolay Gelsin', 'Elden Teslim']),
  // Stok/yatırım alımları: nakit çıkışıdır ama kâr hesabına gider olarak girmez
  // (tüketilen filament zaten sipariş maliyetinde, makine ise saatlik amortismanda).
  non_pl_categories: JSON.stringify(['Filament alımı', 'Ambalaj', 'Makine alımı']),
  stock_tracking: '1',
  expense_categories: JSON.stringify(['Filament alımı', 'Elektrik', 'Kira', 'İnternet', 'Makine alımı', 'Makine bakımı', 'Yedek parça', 'Ambalaj', 'Kargo', 'Reklam', 'Satış komisyonu', 'Muhasebe', 'Yazılım aboneliği', 'Banka masrafı', 'Diğer']),
  income_categories: JSON.stringify(['Tasarım hizmeti', 'Özel üretim', 'Diğer gelir']),
  channels: JSON.stringify(['Instagram']),
  payment_methods: JSON.stringify(['Nakit', 'Havale/EFT', 'Kredi kartı', 'Kapıda ödeme', 'Diğer']),
};

function seedV1(db) {
  const now = "datetime('now','localtime')";
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    db.db.run('INSERT INTO settings(key, value) VALUES (?, ?)', [k, v]);
  }
  db.db.run(`INSERT INTO accounts(name, type, opening_kurus, created_at) VALUES ('Nakit Kasa','nakit',0,${now}), ('Banka','banka',0,${now})`);
  for (const c of ['Anahtarlık', 'Dekorasyon', 'Vazo', 'Figür', 'Kişiye Özel', 'Boyama Seti', 'Aksesuar']) {
    db.db.run(`INSERT INTO categories(name, created_at) VALUES (?, ${now})`, [c]);
  }
}

// v2: STL dosyasından otomatik analiz
const v2 = `
ALTER TABLE products ADD COLUMN stl_file TEXT;
ALTER TABLE products ADD COLUMN stl_name TEXT;
ALTER TABLE products ADD COLUMN stl_analysis TEXT;
`;
const STL_SETTINGS = {
  slice_layer_mm: '0.2', slice_walls: '2', slice_line_mm: '0.42', slice_top_bottom_layers: '4', slice_infill_pct: '15',
  slice_overhang_deg: '45', slice_support_density_pct: '15', slice_flow_mm3s: '8', slice_layer_change_s: '2',
  slice_weight_factor: '1', slice_time_factor: '1',
};
function seedV2(db) {
  for (const [k, v] of Object.entries(STL_SETTINGS)) db.db.run('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)', [k, v]);
}

// v3: kargo ücretinin kasadan düşmesi, sipariş komisyonu, çift sayım düzeltmeleri
const v3 = `
ALTER TABLE orders ADD COLUMN commission_rate REAL NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN commission_kurus INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN shipping_tx_id INTEGER;
ALTER TABLE transactions ADD COLUMN order_id INTEGER REFERENCES orders(id);
CREATE INDEX idx_tx_order ON transactions(order_id);
`;
// Ürün maliyetinde (elektrik, makine payı) veya siparişte (komisyon) zaten sayılan gider kategorileri.
// Kasadan düşerler ama kâr hesabına ikinci kez gider olarak girmezler. Ayarlardan değiştirilebilir.
const IN_COST_CATEGORIES = ['Elektrik', 'Makine bakımı', 'Satış komisyonu'];
function seedV3(db) {
  const res = db.db.exec("SELECT value FROM settings WHERE key='non_pl_categories'");
  let list = [];
  try { list = JSON.parse(res.length ? res[0].values[0][0] : '[]'); } catch (_) { list = []; }
  if (!Array.isArray(list)) list = [];
  for (const c of IN_COST_CATEGORIES) if (!list.includes(c)) list.push(c);
  db.db.run("INSERT OR REPLACE INTO settings(key, value) VALUES ('non_pl_categories', ?)", [JSON.stringify(list)]);
}

// v4: üretim hattı — yazıcı kataloğu, yazıcılarım, baskı işleri
const v4 = `
CREATE TABLE printer_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  bed_x_mm REAL, bed_y_mm REAL, bed_z_mm REAL,
  enclosure TEXT,
  max_nozzle_c REAL, max_bed_c REAL, max_chamber_c REAL,
  note TEXT,
  source_type TEXT,
  source_url TEXT,
  origin TEXT NOT NULL DEFAULT 'csv',   -- csv | elle
  edited INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_catalog_model ON printer_catalog(brand COLLATE NOCASE, model COLLATE NOCASE);

CREATE TABLE printers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  catalog_id INTEGER REFERENCES printer_catalog(id),
  brand TEXT, model TEXT,
  bed_x_mm REAL, bed_y_mm REAL, bed_z_mm REAL,
  enclosure TEXT,
  max_nozzle_c REAL, max_bed_c REAL, max_chamber_c REAL,
  nozzle_mm REAL,
  filament_id INTEGER REFERENCES filaments(id),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'bosta',  -- bosta | basiyor | bakimda | arizali
  active INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE print_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  printer_id INTEGER NOT NULL REFERENCES printers(id),
  kind TEXT NOT NULL,                     -- siparis | stok | deneme
  order_item_id INTEGER REFERENCES order_items(id),
  product_id INTEGER REFERENCES products(id),
  title TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  filament_id INTEGER REFERENCES filaments(id),
  grams_per REAL NOT NULL DEFAULT 0,      -- tahmini, adet başına
  minutes_per INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'sirada',  -- sirada | basiyor | bitti | iptal
  started_at TEXT,
  finished_at TEXT,
  actual_grams REAL,
  actual_minutes INTEGER,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX idx_jobs_printer ON print_jobs(printer_id, status);
CREATE INDEX idx_jobs_item ON print_jobs(order_item_id);

ALTER TABLE filament_movements ADD COLUMN job_id INTEGER REFERENCES print_jobs(id);
`;
// Programla birlikte gelen katalog (kullanıcının yazici-katalogu.csv dosyası) ilk kurulumda içe aktarılır.
function seedV4(db) {
  const fs = require('fs');
  const path = require('path');
  const { parseCatalogCsv } = require('./catalog');
  const file = path.join(__dirname, '../../assets/yazici-katalogu.csv');
  if (!fs.existsSync(file)) return;
  const { rows } = parseCatalogCsv(fs.readFileSync(file, 'utf8'));
  for (const r of rows) {
    db.db.run(`INSERT OR IGNORE INTO printer_catalog(brand, model, bed_x_mm, bed_y_mm, bed_z_mm, enclosure, max_nozzle_c, max_bed_c, max_chamber_c, note, source_type, source_url, origin, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'csv',datetime('now','localtime'),datetime('now','localtime'))`,
    [r.brand, r.model, r.bed_x_mm, r.bed_y_mm, r.bed_z_mm, r.enclosure, r.max_nozzle_c, r.max_bed_c, r.max_chamber_c, r.note, r.source_type, r.source_url]);
  }
}

// v5: yazıcı gücü (katalog ve yazıcılarım) ve ürünün bağlı olduğu yazıcı (güç otomatik dolsun diye)
const v5 = `
ALTER TABLE printer_catalog ADD COLUMN power_w REAL;
ALTER TABLE printers ADD COLUMN power_w REAL;
ALTER TABLE products ADD COLUMN printer_id INTEGER REFERENCES printers(id);
`;

// v6: filament özelliği (Mat, Silk, Parlak…) — ürün formunda malzeme → marka → özellik → renk seçimi için
const v6 = `
ALTER TABLE filaments ADD COLUMN feature TEXT;
`;

// v7: montaj ürünleri için ürün başına birden çok STL parçası (JSON dizi: file, name, qty, no_support, analysis).
// Eski tek STL sütunları (stl_file, stl_name, stl_analysis) ilk parçayı tutmaya devam eder.
const v7 = `
ALTER TABLE products ADD COLUMN stl_parts TEXT;
`;

// v8: çok renkli / çok malzemeli ürünler. Ürünün ana filamentine ek olarak renk ve destek malzemeleri
// (JSON dizi: filament_id, grams, role 'renk' | 'destek'). Sipariş satırı ve baskı işi, malzeme dağılımının
// anlık görüntüsünü tutar (JSON dizi: filament_id, grams, role — adet başına, ana filament dahil).
const v8 = `
ALTER TABLE products ADD COLUMN materials TEXT;
ALTER TABLE order_items ADD COLUMN materials TEXT;
ALTER TABLE print_jobs ADD COLUMN materials TEXT;
`;

// v9: hazır ürün (raf) stoğu, tabla işi (birden çok iş tek baskıda), renk kombinasyonlu varyasyon,
// stok için basılan işin varyasyonu
const v9 = `
CREATE TABLE product_stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  variant_id INTEGER REFERENCES product_variants(id),
  kind TEXT NOT NULL,              -- uretim | satis | duzeltme | iade
  qty INTEGER NOT NULL,            -- giriş pozitif, çıkış negatif
  order_id INTEGER REFERENCES orders(id),
  order_item_id INTEGER REFERENCES order_items(id),
  job_id INTEGER REFERENCES print_jobs(id),
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_pstock_product ON product_stock_moves(product_id, variant_id);
ALTER TABLE order_items ADD COLUMN from_stock_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE print_jobs ADD COLUMN plate_id INTEGER;
ALTER TABLE print_jobs ADD COLUMN variant_id INTEGER REFERENCES product_variants(id);
ALTER TABLE product_variants ADD COLUMN materials TEXT;
`;

// v10: katalogdaki yazıcıların ortalama baskı gücü (W). Programla gelen katalog dosyasından doldurulur;
// kullanıcının girdiği güç değerine dokunulmaz, kullanıcının düzenlemediği kayıtların notuna gücün kaynağı eklenir.
// Kataloğa bağlı, gücü boş yazıcılar katalog değerini alır.
function seedV10(db) {
  const fs = require('fs');
  const path = require('path');
  const { parseCatalogCsv } = require('./catalog');
  const file = path.join(__dirname, '../../assets/yazici-katalogu.csv');
  if (!fs.existsSync(file)) return;
  const { rows } = parseCatalogCsv(fs.readFileSync(file, 'utf8'));
  for (const r of rows) {
    if (!r.power_w) continue;
    db.db.run(`INSERT OR IGNORE INTO printer_catalog(brand, model, bed_x_mm, bed_y_mm, bed_z_mm, enclosure, max_nozzle_c, max_bed_c, max_chamber_c, power_w, note, source_type, source_url, origin, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'csv',datetime('now','localtime'),datetime('now','localtime'))`,
    [r.brand, r.model, r.bed_x_mm, r.bed_y_mm, r.bed_z_mm, r.enclosure, r.max_nozzle_c, r.max_bed_c, r.max_chamber_c, r.power_w, r.note, r.source_type, r.source_url]);
    db.db.run(`UPDATE printer_catalog SET note=CASE WHEN edited=0 THEN ? ELSE note END, power_w=?, updated_at=datetime('now','localtime')
      WHERE brand=? COLLATE NOCASE AND model=? COLLATE NOCASE AND power_w IS NULL`, [r.note, r.power_w, r.brand, r.model]);
  }
  db.db.run(`UPDATE printers SET power_w=(SELECT c.power_w FROM printer_catalog c WHERE c.id=printers.catalog_id)
    WHERE power_w IS NULL AND catalog_id IS NOT NULL`);
}

// v11: filament kartında isteğe bağlı baskı değerleri (makara etiketi / kalibrasyon) — Baskı Danışmanı (0.16.0)
// için. Hepsi boş olabilir; boşsa danışman marka tablosuna veya malzeme genel aralığına düşer.
const v11 = `
ALTER TABLE filaments ADD COLUMN nozzle_min_c REAL;
ALTER TABLE filaments ADD COLUMN nozzle_max_c REAL;
ALTER TABLE filaments ADD COLUMN bed_min_c REAL;
ALTER TABLE filaments ADD COLUMN bed_max_c REAL;
ALTER TABLE filaments ADD COLUMN dry_c REAL;
ALTER TABLE filaments ADD COLUMN dry_h REAL;
ALTER TABLE filaments ADD COLUMN calibrated INTEGER NOT NULL DEFAULT 0;
`;

// v12: yazıcıda isteğe bağlı çok renk birimi ve malzeme başına test edilmiş sarkma açısı
// (JSON: {"PLA":60,...}; dikeyden °) — Baskı Danışmanı (0.16.1). Boşsa danışman tahmin/kurallarla devam eder.
const v12 = `
ALTER TABLE printers ADD COLUMN multi_unit TEXT;
ALTER TABLE printers ADD COLUMN overhang_tests TEXT;
`;

// v13: filament kalibrasyonu (yazıcıya özel) ve ürün baskı tarifi (JSON) — 0.17.0. Hepsi isteğe bağlı.
const v13 = `
ALTER TABLE filaments ADD COLUMN calib_nozzle_c REAL;
ALTER TABLE filaments ADD COLUMN calib_bed_c REAL;
ALTER TABLE filaments ADD COLUMN calib_fan_pct REAL;
ALTER TABLE filaments ADD COLUMN flow_ratio REAL;
ALTER TABLE filaments ADD COLUMN pressure_advance REAL;
ALTER TABLE filaments ADD COLUMN max_flow_mm3s REAL;
ALTER TABLE filaments ADD COLUMN calib_printer_id INTEGER REFERENCES printers(id);
ALTER TABLE filaments ADD COLUMN calib_date TEXT;
ALTER TABLE filaments ADD COLUMN calib_note TEXT;
ALTER TABLE products ADD COLUMN print_recipe TEXT;
`;

// v14: baskı sonucu ve tarif fotoğrafı — 0.18.0. Fire olan her deneme ayrı satırdır (status='fire', attempt_of=asıl iş);
// asıl iş sıraya döner, böylece yeniden basılınca önceki denemenin ayarı ve nedeni silinmez.
const v14 = `
ALTER TABLE print_jobs ADD COLUMN recipe_snapshot TEXT;  -- iş başlarken ürün tarifinin kopyası (JSON)
ALTER TABLE print_jobs ADD COLUMN result TEXT;           -- sorunsuz | kusurlu | fire | NULL (kayıtsız)
ALTER TABLE print_jobs ADD COLUMN defect_reason TEXT;    -- advisor-rules.json → workshop.reasons[].key
ALTER TABLE print_jobs ADD COLUMN result_note TEXT;
ALTER TABLE print_jobs ADD COLUMN result_photo TEXT;     -- gorseller klasöründeki dosya adı
ALTER TABLE print_jobs ADD COLUMN attempt_of INTEGER REFERENCES print_jobs(id);
CREATE INDEX idx_jobs_product ON print_jobs(product_id, status);
CREATE INDEX idx_jobs_filament ON print_jobs(filament_id, printer_id);
`;

// v15: dilimlenmiş dosyadan okunan tabla / renk bilgisi (JSON, sliced.js) — 0.20.2. Ürün sonradan dosya olmadan düzenlenir.
const v15 = `
ALTER TABLE products ADD COLUMN sliced TEXT;
`;

// v16: çok tablalı ürün üretim hattında tabla tabla izlenir — 0.21.0. İş açılırken ürünün tablaları kopyalanır (JSON):
// { per, current, list: [{ index, name, image, minutes, grams, materials, need, log: [{ g, m, at, r, why, note, photo }] }] }
const v16 = `
ALTER TABLE print_jobs ADD COLUMN plates TEXT;
`;

// v17: Trendyol fiyat hesabı için ürüne özel değerler (JSON, market.js): komisyon %, paket desisi, Trendyol'daki fiyat — 0.22.0
const v17 = `
ALTER TABLE products ADD COLUMN trendyol TEXT;
`;

// v18 (0.23.0): dosyadaki her tabla ayrı satılıp üretilebilir → varyasyon hangi tablayı bastığını bilir (products.sliced içindeki
// tabla no; boş = ürünün tamamı). Süre tahmini gerçek dilimleyici sonuçlarına göre yenilendi: eski varsayılanlar yeni değere geçer,
// elle ayarlanmış veya kalibre edilmiş ayar aynı süreyi verecek karşılığına çevrilir (duvar payı 0,55 ve %15 gezinme payı kalktı).
const v18 = `
ALTER TABLE product_variants ADD COLUMN plate INTEGER;
ALTER TABLE order_items ADD COLUMN plates TEXT; -- üretime verirken seçilen tablalar (JSON tabla no listesi); boş = hepsi
`;
const TIME_SETTINGS = { slice_flow_mm3s: '12', slice_layer_change_s: '9' };
function seedV18(db) {
  const get = (k) => { const r = db.db.exec('SELECT value FROM settings WHERE key = ?', [k]); return r.length ? Number(r[0].values[0][0]) : null; };
  const flow = get('slice_flow_mm3s'); const layer = get('slice_layer_change_s'); const factor = get('slice_time_factor');
  if (flow === null && layer === null) return;
  const old = flow === 8 && layer === 2 && (factor === null || factor === 1);
  const next = old ? TIME_SETTINGS : { slice_flow_mm3s: String(Math.round(((flow || 8) * 0.55 / 1.15) * 100) / 100), slice_layer_change_s: String(Math.round((layer || 0) * 1.15 * 100) / 100) };
  for (const [k, v] of Object.entries(next)) db.db.run('UPDATE settings SET value = ? WHERE key = ?', [v, k]);
}

// v19 (0.24.0): Dolap fiyat hesabı için ürüne özel değerler (JSON, trendyol sütunuyla aynı biçim)
const v19 = `
ALTER TABLE products ADD COLUMN dolap TEXT;
`;

// v20 (0.25.0): siparişin işlem ücreti (sabit). commission_kurus içindedir; sipariş düzenlenince kendi ücretiyle yeniden hesaplanır
const v20 = `
ALTER TABLE orders ADD COLUMN sale_fee_kurus INTEGER NOT NULL DEFAULT 0;
`;

// v21 (0.31.0): ürünün ve her varyasyonun barkodu (barcode.js). Büyük/küçük harf ayrımı yoktur; boş olabilir, iki kayıtta aynı olamaz.
// Var olan kayıtların barkodunu program açılırken products.barcodeFill verir.
const v21 = `
ALTER TABLE products ADD COLUMN barcode TEXT COLLATE NOCASE;
ALTER TABLE product_variants ADD COLUMN barcode TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX idx_products_barcode ON products(barcode) WHERE barcode IS NOT NULL;
CREATE UNIQUE INDEX idx_variants_barcode ON product_variants(barcode) WHERE barcode IS NOT NULL;
`;

const migrations = [
  { version: 1, sql: v1, seed: seedV1 },
  { version: 2, sql: v2, seed: seedV2 },
  { version: 3, sql: v3, seed: seedV3 },
  { version: 4, sql: v4, seed: seedV4 },
  { version: 5, sql: v5 },
  { version: 6, sql: v6 },
  { version: 7, sql: v7 },
  { version: 8, sql: v8 },
  { version: 9, sql: v9 },
  { version: 10, sql: '', seed: seedV10 },
  { version: 11, sql: v11 },
  { version: 12, sql: v12 },
  { version: 13, sql: v13 },
  { version: 14, sql: v14 },
  { version: 15, sql: v15 },
  { version: 16, sql: v16 },
  { version: 17, sql: v17 },
  { version: 18, sql: v18, seed: seedV18 },
  { version: 19, sql: v19 },
  { version: 20, sql: v20 },
  { version: 21, sql: v21 },
];

module.exports = { migrations, DEFAULT_SETTINGS, STL_SETTINGS, IN_COST_CATEGORIES };
