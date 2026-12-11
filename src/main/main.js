'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, nativeTheme } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const { Database } = require('./db');
const { createServices, UserError, nowTs, today } = require('./services');
const { buildXlsx, buildCsv, buildReportHtml } = require('./exporter');
const stl = require('./stl');
const stlStore = require('./stlstore');

const DB_FILE = 'lume.db';
const IMAGES = 'gorseller';
const MODELS = 'modeller';
const MODEL_ARCHIVE = 'modeller-arsivi'; // yedek klasöründe ortak; dosyalar içerik özetiyle adlandırıldığı için bir kez kopyalanır
const BACKUPS = 'yedekler';
const LOCK = '.kullanimda.json';
const DEFAULT_LOGO = path.join(__dirname, '../../assets/logo.png');
// İşletmenin kendi logosu (Ayarlar → İşletme → Logo seç) veri klasöründeki görseller arasında durur
const businessLogoPath = (s) => {
  const f = s && s.business_logo;
  if (f && /^[\w-]+\.(png|jpe?g|webp)$/i.test(f) && fs.existsSync(path.join(imagesDir(), f))) return path.join(imagesDir(), f);
  return DEFAULT_LOGO;
};

let win = null;
let db = null;
let api = null;
let dataDir = null;
let lastMtime = 0;
let heartbeat = null;

// ---------------------------------------------------------------- yapılandırma
const configPath = () => path.join(app.getPath('userData'), 'config.json');
function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch (_) { return {}; }
}
function writeConfig(c) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(c, null, 2));
}
// Önceki sürümlerden kalan veri klasörü varsa o kullanılır (program adı değişse de veriler yerinde kalır)
const LEGACY_DATA_DIR = 'Lume Studio Veri';
const defaultDataDir = () => {
  const legacy = path.join(app.getPath('documents'), LEGACY_DATA_DIR);
  return fs.existsSync(legacy) ? legacy : path.join(app.getPath('documents'), 'Katman Veri');
};
const dbPath = () => path.join(dataDir, DB_FILE);
const imagesDir = () => path.join(dataDir, IMAGES);
const modelsDir = () => path.join(dataDir, MODELS);
const backupsDir = () => {
  const extra = readConfig().backupDir;
  return extra && fs.existsSync(extra) ? extra : path.join(dataDir, BACKUPS);
};
const stamp = () => nowTs().replace(' ', '_').replace(/:/g, '-');

function log(...args) {
  try {
    const line = `[${nowTs()}] ${args.map((a) => (a instanceof Error ? a.stack : String(a))).join(' ')}\n`;
    fs.appendFileSync(path.join(app.getPath('userData'), 'hata-kaydi.log'), line);
  } catch (_) { /* yoksay */ }
}

// ---------------------------------------------------------------- veritabanı
async function openData(dir) {
  dataDir = dir;
  fs.mkdirSync(imagesDir(), { recursive: true });
  fs.mkdirSync(modelsDir(), { recursive: true });
  db = await Database.open(dbPath(), {
    // Program güncellemesi veritabanı şemasını değiştirecekse önce eski hâlinin yedeğini al
    beforeMigrate: (from, bytes) => {
      const folder = path.join(backupsDir(), `lume-${stamp()}-surum-${from}-guncelleme-oncesi`);
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, DB_FILE), bytes);
      copyDir(imagesDir(), path.join(folder, IMAGES));
      log('Şema güncellemesi öncesi yedek:', folder);
    },
  });
  if (!db.integrityOk()) {
    dialog.showErrorBox('Veritabanı hatası', 'Veritabanı bütünlük kontrolünden geçemedi. Ayarlar > Yedekleme bölümünden bir yedeği geri yükleyin.');
  }
  api = createServices(db);
  const origSave = db.save.bind(db);
  db.save = () => { origSave(); try { lastMtime = fs.statSync(dbPath()).mtimeMs; } catch (_) { /* */ } };
  lastMtime = fs.existsSync(dbPath()) ? fs.statSync(dbPath()).mtimeMs : 0;
  if (!fs.existsSync(dbPath())) db.save();
}

// Bulut klasöründen (OneDrive vb.) başka bir bilgisayarın yaptığı değişikliği algıla
async function reloadIfChangedOnDisk() {
  if (!db || db.inTx || !fs.existsSync(dbPath())) return false;
  const m = fs.statSync(dbPath()).mtimeMs;
  if (Math.abs(m - lastMtime) < 1) return false;
  db.close();
  await openData(dataDir);
  return true;
}

function checkLock() {
  const p = path.join(dataDir, LOCK);
  try {
    const l = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (l.host !== os.hostname() && Date.now() - l.at < 3 * 60 * 1000) {
      const r = dialog.showMessageBoxSync({
        type: 'warning', buttons: ['Yine de aç', 'Kapat'], defaultId: 1, cancelId: 1, title: 'Veriler başka bilgisayarda açık',
        message: `Veriler şu anda "${l.host}" bilgisayarında açık görünüyor.`,
        detail: 'Aynı anda iki bilgisayardan kayıt yapmak, son kaydedilenin diğerini ezmesine yol açabilir. Diğer bilgisayarda programı kapatmanız önerilir.',
      });
      if (r === 1) { app.exit(0); return false; }
    }
  } catch (_) { /* kilit yok */ }
  const write = () => { try { fs.writeFileSync(p, JSON.stringify({ host: os.hostname(), at: Date.now() })); } catch (_) { /* */ } };
  write();
  clearInterval(heartbeat);
  heartbeat = setInterval(write, 60 * 1000);
  return true;
}
function releaseLock() {
  clearInterval(heartbeat);
  try {
    const p = path.join(dataDir, LOCK);
    const l = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (l.host === os.hostname()) fs.unlinkSync(p);
  } catch (_) { /* */ }
}

// ---------------------------------------------------------------- yedekleme
function copyDir(src, dst, onlyMissing = false) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) copyDir(s, d, onlyMissing);
    else if (!onlyMissing || !fs.existsSync(d) || fs.statSync(d).size !== fs.statSync(s).size) fs.copyFileSync(s, d);
  }
}
async function verifyBackup(folder) {
  const file = path.join(folder, DB_FILE);
  if (!fs.existsSync(file)) return { ok: false, note: 'Yedek klasöründe lume.db bulunamadı.' };
  const test = await Database.openBytes(fs.readFileSync(file));
  try {
    if (!test.integrityOk()) return { ok: false, note: 'Bütünlük kontrolü başarısız.' };
    const orders = test.value('SELECT COUNT(*) FROM orders');
    const products = test.value('SELECT COUNT(*) FROM products');
    return { ok: true, note: `${orders} sipariş, ${products} ürün doğrulandı.`, orders, products };
  } finally { test.close(); }
}
async function makeBackup(kind) {
  const folder = path.join(backupsDir(), `lume-${stamp()}${kind === 'otomatik' ? '' : '-' + kind}`);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, DB_FILE), db.exportBytes());
  copyDir(imagesDir(), path.join(folder, IMAGES));
  copyDir(modelsDir(), path.join(backupsDir(), MODEL_ARCHIVE), true);
  const v = await verifyBackup(folder);
  // Doğrulama: yedeği ayrı bir bellek veritabanına açıp kayıt sayılarını canlı veriyle karşılaştır
  if (v.ok) {
    const live = db.value('SELECT COUNT(*) FROM orders');
    if (live !== v.orders) { v.ok = false; v.note = 'Yedekteki sipariş sayısı canlı veriyle uyuşmuyor.'; }
  }
  const size = fs.statSync(path.join(folder, DB_FILE)).size;
  db.tx(() => db.run('INSERT INTO backup_history(path, kind, ok, size_bytes, note, created_at) VALUES (?,?,?,?,?,?)', [folder, kind, v.ok ? 1 : 0, size, v.note, nowTs()]));
  return { folder, ...v };
}
async function autoBackup() {
  try {
    const has = db.value(`SELECT COUNT(*) FROM backup_history WHERE kind='otomatik' AND ok=1 AND substr(created_at,1,10)=?`, [today()]);
    if (!has) await makeBackup('otomatik');
    // Son 30 otomatik yedeği tut
    const dir = backupsDir();
    const autos = fs.readdirSync(dir).filter((n) => /^lume-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(n)).sort();
    for (const old of autos.slice(0, Math.max(0, autos.length - 30))) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
  } catch (e) {
    log('Otomatik yedekleme hatası', e);
    try { db.tx(() => db.run('INSERT INTO backup_history(path, kind, ok, note, created_at) VALUES (?,?,?,?,?)', ['-', 'otomatik', 0, String(e.message), nowTs()])); } catch (_) { /* */ }
  }
}

// ---------------------------------------------------------------- pencere
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 680,
    title: 'Katman', icon: path.join(__dirname, '../../assets/icon.png'),
    backgroundColor: '#F6EEE4', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.loadFile(path.join(__dirname, '../renderer/index.html'));
  if (process.env.LUME_DATA_DIR) {
    // Deneme modunda gerçek programla karıştırılmasın diye belirgin uyarı
    win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('Katman — DENEME MODU (gerçek veriler değil)'); });
    win.webContents.on('did-finish-load', () => {
      win.webContents.executeJavaScript(`{const b=document.createElement('div'); b.textContent='DENEME MODU — örnek veriler, gerçek kayıtlarınız değil'; b.style.cssText='position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:99999;background:#b3261e;color:#fff;padding:6px 14px;border-radius:999px;font:600 12px system-ui;pointer-events:none;opacity:.92'; document.body.appendChild(b);}`).catch(() => {});
    });
  }
  win.once('ready-to-show', () => { win.maximize(); win.show(); if (process.env.LUME_SHOTS) require('./devshots')(win, process.env.LUME_SHOTS); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('focus', async () => {
    try { if (await reloadIfChangedOnDisk()) win.webContents.send('data-reloaded'); } catch (e) { log(e); }
  });
}

async function renderHidden(html, fn) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const tmp = path.join(app.getPath('temp'), `lume-${crypto.randomUUID()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  try {
    await w.loadFile(tmp);
    return await fn(w);
  } finally {
    setTimeout(() => { try { w.destroy(); fs.unlinkSync(tmp); } catch (_) { /* */ } }, 1500);
  }
}

// ---------------------------------------------------------------- IPC
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, args) => {
    try {
      return { ok: true, data: await fn(args || {}) };
    } catch (err) {
      if (err instanceof UserError) return { ok: false, error: err.message };
      log(channel, err);
      return { ok: false, error: 'Beklenmeyen bir hata oluştu. İşlem kaydedilmedi. Ayrıntı hata kaydına yazıldı.' };
    }
  });
}

function registerIpc() {
  handle('api', async ({ method, args }) => {
    const fn = api[method];
    if (typeof fn !== 'function') throw new UserError('Bilinmeyen işlem: ' + method);
    // Kalıcı silme: önce engel kontrolü, sonra silme öncesi yedek; yedek doğrulanamazsa silinmez.
    if (/\.delete$/.test(method)) {
      const check = api[method + 'Check'](args || {});
      if (!check.ok) throw new UserError(`"${check.label}" silinemez: ${check.reasons.join(' ')}`);
      const bk = await makeBackup('silme-oncesi');
      if (!bk.ok) throw new UserError('Silme öncesi yedek doğrulanamadı, kayıt silinmedi: ' + (bk.note || ''));
      return { ...fn(args || {}), backup: bk.folder };
    }
    return fn(args || {});
  });

  handle('sys.info', () => ({
    version: app.getVersion(),
    dataDir, dbFile: dbPath(),
    imagesUrl: pathToFileURL(imagesDir()).href + '/',
    logoUrl: pathToFileURL(DEFAULT_LOGO).href,
    backupsDir: backupsDir(),
    host: os.hostname(),
    shouldUseDark: nativeTheme.shouldUseDarkColors,
  }));

  // ---- dilimlenmiş dosya (G-code / .gcode.3mf): dilimleyicinin süre ve gram sonuçları (isteğe bağlı)
  handle('sys.slicedImport', async (opts) => {
    let file = opts && opts.path;
    if (!file) {
      const r = await dialog.showOpenDialog(win, { title: 'Dilimlenmiş dosya seç (G-code veya .gcode.3mf)', properties: ['openFile'], filters: [{ name: 'Dilimlenmiş dosya (G-code, .gcode.3mf)', extensions: ['gcode', 'gco', 'g', '3mf'] }, { name: 'Tüm dosyalar', extensions: ['*'] }] });
      if (r.canceled || !r.filePaths[0]) return null;
      file = r.filePaths[0];
    }
    const size = fs.statSync(file).size;
    if (size > 1024 * 1024 * 1024) throw new UserError('Dosya çok büyük (1 GB üstü).');
    let buf;
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(Math.min(4, size));
      fs.readSync(fd, head, 0, head.length, 0);
      const zip = head.length === 4 && head.readUInt32LE(0) === 0x04034b50;
      // Düz G-code'da bilgiler baştaki ve sondaki yorumlardadır; dev dosyanın tamamı okunmaz
      if (zip || size <= 6e6) buf = fs.readFileSync(file);
      else {
        const a = Buffer.alloc(3e6); const b = Buffer.alloc(3e6);
        fs.readSync(fd, a, 0, a.length, 0); fs.readSync(fd, b, 0, b.length, size - b.length);
        buf = Buffer.concat([a, Buffer.from('\n'), b]);
      }
    } finally { fs.closeSync(fd); }
    let res;
    try { res = require('./gcode').parseSliced(buf, path.basename(file)); } catch (e) { throw new UserError(e.message); }
    if (!res.plates.length) throw new UserError('Dosyada dilimlenmiş plaka bulunamadı.');
    return { ...res, plates: res.plates.map((p) => ({ ...p, thumbnail: p.thumbnail ? 'data:image/png;base64,' + p.thumbnail.toString('base64') : null })) };
  });
  // ---- güncelleme: İndirilenler / Masaüstü / seçilen klasörde daha yeni kurulum dosyası var mı?
  const verGt = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  const productName = () => { try { const pj = require(path.join(app.getAppPath(), 'package.json')); return (pj.build && pj.build.productName) || pj.productName || app.getName(); } catch (_) { return app.getName(); } };
  function findUpdate() {
    const pn = productName().normalize('NFC').toLocaleLowerCase('tr-TR');
    const dirs = [...new Set([readConfig().updateDir, app.getPath('downloads'), app.getPath('desktop')].filter(Boolean))];
    let best = null;
    for (const d of dirs) {
      let names = [];
      try { names = fs.readdirSync(d); } catch (_) { continue; }
      for (const n of names) {
        const m = /^(.*) Setup (\d+\.\d+\.\d+)\.exe$/i.exec(n.normalize('NFC'));
        if (!m || m[1].toLocaleLowerCase('tr-TR') !== pn) continue;
        if (verGt(m[2], app.getVersion()) && (!best || verGt(m[2], best.version))) best = { version: m[2], file: path.join(d, n), dir: d };
      }
    }
    return best;
  }
  handle('sys.updateCheck', () => ({ current: app.getVersion(), update: findUpdate(), updateDir: readConfig().updateDir || null }));
  handle('sys.updateInstall', async ({ file }) => {
    const u = findUpdate();
    if (!u || u.file !== file) throw new Error('Kurulum dosyası bulunamadı. Klasörü yeniden kontrol edin.');
    await makeBackup('guncelleme');
    const err = await shell.openPath(u.file);
    if (err) throw new Error('Kurulum başlatılamadı: ' + err);
    setTimeout(() => app.quit(), 1200);
    return true;
  });
  handle('sys.chooseUpdateDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Güncelleme klasörü seç (kurulum dosyalarının bulunduğu yer)', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    writeConfig({ ...readConfig(), updateDir: r.filePaths[0] });
    return r.filePaths[0];
  });
  handle('sys.resetUpdateDir', () => { const c = readConfig(); delete c.updateDir; writeConfig(c); return null; });
  handle('sys.chooseImage', async (o) => {
    const r = await dialog.showOpenDialog(win, { title: (o && o.title) || 'Ürün görseli seç', properties: ['openFile'], filters: [{ name: 'Görseller', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    const ext = path.extname(src).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) throw new UserError('Yalnızca JPG, PNG veya WEBP görsel yüklenebilir.');
    if (fs.statSync(src).size > 15 * 1024 * 1024) throw new UserError('Görsel 15 MB\'tan büyük olamaz.');
    const name = `${crypto.randomUUID()}${ext}`;
    fs.copyFileSync(src, path.join(imagesDir(), name));
    return name;
  });

  // ------------------------------------------------ STL
  let meshCache = null; // { file, mesh }
  // STEP'in üçgenlere çevrilmiş hali "<dosya>.mesh" olarak saklanır: ürün her açıldığında
  // (büyük dosyalarda dakikalar sürebilen) STEP okuması tekrarlanmaz. Silinirse yeniden üretilir.
  const isStep = (f) => /\.(step|stp)$/i.test(String(f));
  const meshCachePath = (file) => path.join(modelsDir(), file + '.mesh');
  const readMeshCache = (file) => {
    try {
      const b = fs.readFileSync(meshCachePath(file));
      if (b.length < 36 || b.length % 36) return null;
      const pos = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
      return { triangles: pos.length / 9, pos };
    } catch (_) { return null; }
  };
  const writeMeshCache = (file, mesh) => {
    try { fs.writeFileSync(meshCachePath(file), Buffer.from(mesh.pos.buffer, mesh.pos.byteOffset, mesh.pos.byteLength)); } catch (e) { log('mesh önbelleği yazılamadı', file, e); }
  };
  const loadMesh = async (file) => {
    if (!/^[a-f0-9]{64}\.(stl|3mf|step|stp)$/.test(String(file || ''))) throw new UserError('Geçersiz model dosyası.');
    if (meshCache && meshCache.file === file) return meshCache.mesh;
    const p = path.join(modelsDir(), file);
    if (!fs.existsSync(p)) throw new UserError('Ürünün model dosyası (STL/3MF/STEP) veri klasöründe bulunamadı. Dosyayı yeniden yükleyin.');
    let mesh = isStep(file) ? readMeshCache(file) : null;
    if (!mesh) {
      try { mesh = await stl.parseModelAsync(fs.readFileSync(p), file); } catch (e) { throw new UserError(e.message); }
      if (isStep(file)) writeMeshCache(file, mesh);
    }
    meshCache = { file, mesh };
    return mesh;
  };
  const stlResult = (file, mesh, opts) => {
    const params = api['stl.params'](opts || {});
    let analysis;
    try { analysis = stl.analyze(mesh, params); } catch (e) { throw new UserError(e.message); }
    return { file, analysis, mesh: stl.previewPositions(stl.rotate(mesh.pos, params.rotate)) };
  };
  const importOneStl = async (src, opts) => {
    const base = typeof src === 'string' ? path.basename(src) : 'dosya';
    const ext = typeof src === 'string' ? path.extname(src).toLowerCase() : '';
    if (!stl.MODEL_EXTS.includes(ext)) throw new UserError(`${base}: yalnızca .stl, .3mf, .step veya .stp dosyası yüklenebilir.`);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new UserError(`${base}: dosya bulunamadı.`);
    if (fs.statSync(src).size > 400 * 1024 * 1024) throw new UserError(`${base}: model dosyası 400 MB'tan büyük olamaz.`);
    const buf = fs.readFileSync(src);
    let mesh;
    try { mesh = await stl.parseModelAsync(buf, ext); } catch (e) { throw new UserError(`${base}: ${e.message}`); }
    // Dosya içerik özetiyle ve kendi uzantısıyla saklanır (3MF/STEP dosyası olduğu gibi korunur)
    const file = crypto.createHash('sha256').update(buf).digest('hex') + ext;
    const dst = path.join(modelsDir(), file);
    if (!fs.existsSync(dst)) fs.copyFileSync(src, dst);
    if (isStep(file)) writeMeshCache(file, mesh);
    meshCache = { file, mesh };
    return { ...stlResult(file, mesh, opts), name: base };
  };
  // Bir veya birden çok STL (montaj parçaları). Her zaman dizi döner; vazgeçilirse null.
  handle('sys.stlImport', async (opts) => {
    let srcs = Array.isArray(opts.paths) ? opts.paths : (opts.path ? [opts.path] : null);
    if (!srcs) {
      const r = await dialog.showOpenDialog(win, { title: 'STL, 3MF veya STEP dosyası seç (birden çok seçebilirsiniz)', properties: ['openFile', 'multiSelections'], filters: [{ name: '3B model (STL, 3MF, STEP)', extensions: ['stl', '3mf', 'step', 'stp'] }] });
      if (r.canceled || !r.filePaths.length) return null;
      srcs = r.filePaths;
    }
    if (srcs.length > 60) throw new UserError('Bir seferde en fazla 60 model dosyası eklenebilir.');
    const out = [];
    for (const src of srcs) out.push(await importOneStl(src, opts));
    return out;
  });
  handle('sys.stlAnalyze', async (opts) => {
    const mesh = await loadMesh(opts && opts.file);
    return stlResult(opts.file, mesh, opts);
  });
  // Baskı Danışmanı (0.16.0): risk ölçümü + yazıcı + filament + hedef/kullanım → ayar önerisi. Hiçbir şey kaydedilmez.
  handle('sys.stlAdvise', async (o) => {
    o = o || {};
    const printers = api['printers.list']({ includeInactive: true });
    const printer = printers.find((p) => p.id === Number(o.printer_id)) || {};
    const filament = api['filaments.list']({ includeInactive: true }).find((f) => f.id === Number(o.filament_id)) || {};
    const { line_mm } = api['stl.riskParams']({});
    // Atölye kaydı (0.18.0): kanıtlı tarif ve tekrar eden baskı sorunları
    const workshop = api['production.workshop']({ product_id: Number(o.product_id) || null, printer_id: printer.id, filament_id: filament.id });
    try {
      return require('./advisor').advise({ workshop, risk: o.risk || {}, dims: o.dims || {}, printer, filament, goal: o.goal, usage: o.usage, multicolor: !!o.multicolor, line_mm });
    } catch (e) { throw new UserError(e.message); }
  });
  // Baskı riskleri (salt ölçüm + uyarı; ürüne kaydedilmez). Seçili yöne göre hesaplanır.
  handle('sys.stlRisk', async (opts) => {
    const mesh = await loadMesh(opts && opts.file);
    const params = api['stl.riskParams'](opts || {});
    try { return require('./printrisk').analyzeRisk(mesh, params); } catch (e) { throw new UserError(e.message); }
  });
  // Renklendirme: modelin tamamı (döndürülmüş), gövde etiketleri ve 3MF'teki filament/boyama bilgisi
  const COLOR_MAX_TRIANGLES = 1500000;
  handle('sys.modelColors', async (opts) => {
    const mesh = await loadMesh(opts && opts.file);
    if (mesh.pos.length / 9 > COLOR_MAX_TRIANGLES) throw new UserError(`Model renklendirme için çok büyük (${Math.round(mesh.pos.length / 9).toLocaleString('tr-TR')} üçgen; en fazla 1,5 milyon). Parçaları ayrı dosyalar olarak ekleyin veya renk gramlarını elle girin.`);
    const params = api['stl.params'](opts || {});
    const cd = stl.colorData(mesh);
    return { pos: stl.rotate(mesh.pos, params.rotate), ...cd };
  });
  // Kayıtlı STL'yi kullanıcının seçtiği yere orijinal adıyla kopyalar (programdaki dosya silinmez)
  handle('sys.stlExport', async ({ file, name }) => {
    const dirs = { modelsDir: modelsDir(), archiveDirs: [path.join(backupsDir(), MODEL_ARCHIVE), path.join(dataDir, BACKUPS, MODEL_ARCHIVE)] };
    stlStore.locateStl(file, dirs); // dosya yoksa pencere açılmadan söylenir
    const ext = path.extname(String(file)).slice(1).toLowerCase() || 'stl';
    const label = { stl: 'STL', '3mf': '3MF', step: 'STEP', stp: 'STEP' }[ext] || 'Model';
    const r = await dialog.showSaveDialog(win, { title: `${label} dosyasını kaydet`, defaultPath: path.join(app.getPath('downloads'), stlStore.safeName(name, '.' + ext)), filters: [{ name: `${label} modeli`, extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    const res = stlStore.exportStl(file, r.filePath, dirs);
    log('STL indirildi', file, '→', r.filePath, '(' + res.source + ')');
    return res;
  });
  // Yazıcı kataloğu CSV'si seç ve içe aktar (yalnızca katalogda olmayan modeller eklenir)
  handle('sys.catalogImport', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Yazıcı kataloğu CSV dosyası seç', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const src = r.filePaths[0];
    if (fs.statSync(src).size > 5 * 1024 * 1024) throw new UserError('CSV dosyası 5 MB\'tan büyük olamaz.');
    return api['printerCatalog.import']({ text: fs.readFileSync(src, 'utf8') });
  });
  handle('sys.saveImageData', ({ dataUrl }) => {
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
    if (!m) throw new UserError('Görsel verisi geçersiz.');
    const buf = Buffer.from(m[1], 'base64');
    if (buf.length > 10 * 1024 * 1024) throw new UserError('Görsel çok büyük.');
    const name = `${crypto.randomUUID()}.png`;
    fs.writeFileSync(path.join(imagesDir(), name), buf);
    return name;
  });

  handle('sys.export', async ({ type, from, to, format }) => {
    const table = api['reports.table']({ type, from, to });
    const s = api['settings.get']();
    const base = `${table.title} ${from} ${to}`.replace(/[\\/:*?"<>|]/g, '-');
    const ext = { xlsx: 'xlsx', csv: 'csv', pdf: 'pdf' }[format];
    if (!ext) throw new UserError('Geçersiz dosya biçimi.');
    const r = await dialog.showSaveDialog(win, { title: 'Raporu kaydet', defaultPath: path.join(app.getPath('documents'), `${base}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    const meta = { business: s.business_name, from, to, created: nowTs(), logoPath: businessLogoPath(s) };
    if (format === 'xlsx') await buildXlsx(table, meta, r.filePath);
    else if (format === 'csv') fs.writeFileSync(r.filePath, buildCsv(table, meta), 'utf8');
    else {
      const html = buildReportHtml(table, meta);
      const pdf = await renderHidden(html, (w) => w.webContents.printToPDF({
        pageSize: 'A4', landscape: table.columns.length > 6, printBackground: true, displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#8A5A2B">${meta.business} — Sayfa <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
        margins: { top: 0.4, bottom: 0.6, left: 0.4, right: 0.4 },
      }));
      fs.writeFileSync(r.filePath, pdf);
    }
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  handle('sys.print', async ({ html, pdf, filename }) => {
    if (typeof html !== 'string' || html.length > 5_000_000) throw new UserError('Yazdırılacak belge geçersiz.');
    if (pdf) {
      const r = await dialog.showSaveDialog(win, { title: 'PDF kaydet', defaultPath: path.join(app.getPath('documents'), (filename || 'belge').replace(/[\\/:*?"<>|]/g, '-') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return null;
      const buf = await renderHidden(html, (w) => w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } }));
      fs.writeFileSync(r.filePath, buf);
      shell.showItemInFolder(r.filePath);
      return r.filePath;
    }
    return renderHidden(html, (w) => new Promise((resolve) => w.webContents.print({ printBackground: true }, (ok, reason) => resolve(ok || reason === 'cancelled'))));
  });

  handle('sys.backupNow', () => makeBackup('manuel'));
  handle('sys.backups', () => db.all('SELECT * FROM backup_history ORDER BY id DESC LIMIT 60'));
  handle('sys.chooseBackupDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Yedekleme klasörü seç (ör. harici disk)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    writeConfig({ ...readConfig(), backupDir: r.filePaths[0] });
    return r.filePaths[0];
  });
  handle('sys.resetBackupDir', () => { const c = readConfig(); delete c.backupDir; writeConfig(c); return backupsDir(); });

  handle('sys.restore', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Geri yüklenecek yedek klasörünü seçin (lume-... klasörü)', defaultPath: backupsDir(), properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const folder = r.filePaths[0];
    const v = await verifyBackup(folder);
    if (!v.ok) throw new UserError('Bu yedek geri yüklenemez: ' + v.note);
    const c = dialog.showMessageBoxSync(win, {
      type: 'warning', buttons: ['Geri yükle', 'Vazgeç'], defaultId: 1, cancelId: 1, title: 'Yedeği geri yükle',
      message: 'Mevcut veriler seçilen yedekle değiştirilecek.', detail: `${v.note}\nÖnce mevcut verilerin güvenlik yedeği alınacak.`,
    });
    if (c !== 0) return null;
    await makeBackup('geri-yukleme-oncesi');
    db.close();
    fs.copyFileSync(path.join(folder, DB_FILE), dbPath());
    copyDir(path.join(folder, IMAGES), imagesDir());
    copyDir(path.join(path.dirname(folder), MODEL_ARCHIVE), modelsDir(), true);
    await openData(dataDir);
    return v.note;
  });

  handle('sys.changeDataDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Veri klasörünü seçin (ör. OneDrive içindeki bir klasör)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const target = r.filePaths[0];
    if (path.resolve(target) === path.resolve(dataDir)) return dataDir;
    const hasData = fs.existsSync(path.join(target, DB_FILE));
    const c = dialog.showMessageBoxSync(win, hasData ? {
      type: 'question', buttons: ['O klasördeki verileri kullan', 'Vazgeç'], defaultId: 0, cancelId: 1, title: 'Veri klasörü',
      message: 'Seçilen klasörde zaten bu programın verileri var.', detail: 'Program bundan sonra o klasördeki verileri kullanacak. Bu bilgisayardaki mevcut veriler silinmez, eski klasörde kalır.',
    } : {
      type: 'question', buttons: ['Verileri taşı', 'Vazgeç'], defaultId: 0, cancelId: 1, title: 'Veri klasörü',
      message: 'Mevcut veriler seçilen klasöre kopyalanacak.', detail: 'Eski klasördeki veriler silinmez (güvenlik için yerinde kalır).',
    });
    if (c !== 0) return null;
    await makeBackup('klasor-degisimi-oncesi');
    if (!hasData) {
      fs.writeFileSync(path.join(target, DB_FILE), db.exportBytes());
      copyDir(imagesDir(), path.join(target, IMAGES));
      copyDir(modelsDir(), path.join(target, MODELS), true);
    }
    releaseLock();
    db.close();
    writeConfig({ ...readConfig(), dataDir: target });
    await openData(target);
    checkLock();
    return dataDir;
  });

  handle('sys.openFolder', ({ which }) => {
    const p = which === 'backups' ? backupsDir() : which === 'log' ? app.getPath('userData') : dataDir;
    fs.mkdirSync(p, { recursive: true });
    shell.openPath(p);
    return true;
  });
  handle('sys.openExternal', ({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
}

// ---------------------------------------------------------------- başlatma
// Deneme modu: ayrı veri klasörü verildiyse program ayarları (config) ve tek-pencere kilidi de ayrılır.
// Böylece deneme penceresi açık olan gerçek programla karışmaz ve gerçek ayarlara yazmaz.
if (process.env.LUME_DATA_DIR) app.setPath('userData', path.join(process.env.LUME_DATA_DIR, '.program-ayarlari'));
else {
  // Program adı değişti: önceki sürümün ayar klasörü (veri klasörü yolu, yedek klasörü) varsa onu kullanmaya devam et
  const legacy = path.join(app.getPath('appData'), 'Lumé Studio Sipariş');
  if (fs.existsSync(legacy)) app.setPath('userData', legacy);
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const cfg = readConfig();
    // LUME_DATA_DIR yalnızca geliştirme/test içindir (gerçek veriye dokunmadan deneme)
    if (process.env.LUME_DATA_DIR) cfg.dataDir = process.env.LUME_DATA_DIR;
    const dir = cfg.dataDir && fs.existsSync(cfg.dataDir) ? cfg.dataDir : defaultDataDir();
    if (cfg.dataDir && !fs.existsSync(cfg.dataDir)) {
      dialog.showMessageBoxSync({ type: 'warning', title: 'Veri klasörü bulunamadı', message: `Ayarlanan veri klasörüne ulaşılamıyor:\n${cfg.dataDir}`, detail: `Geçici olarak varsayılan klasör kullanılacak:\n${dir}\nBulut klasörünüz senkronize olduktan sonra programı yeniden açın.` });
    }
    try {
      await openData(dir);
    } catch (e) {
      log('Veritabanı açılamadı', e);
      dialog.showErrorBox('Veriler açılamadı', `Veritabanı açılamadı:\n${e.message}\n\nVeri klasörü: ${dir}`);
      app.exit(1);
      return;
    }
    if (!checkLock()) return;
    registerIpc();
    createWindow();
    autoBackup();
  });
  app.on('window-all-closed', () => { releaseLock(); app.quit(); });
}
