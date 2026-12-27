'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, Tray, nativeTheme, safeStorage, nativeImage, powerMonitor, powerSaveBlocker } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const { Database } = require('./db');
const { createServices, UserError, nowTs, today } = require('./services');
const { buildXlsx, buildCsv, buildReportHtml } = require('./exporter');
const { createModelService } = require('./modelservice');
const stlStore = require('./stlstore');
const { createSlicerView } = require('./slicerview');
const { findExe } = require('./slicer');
const { createPhone } = require('./phone');
const { buildUi, doorFiles } = require('./phoneui');
const { createBridge, HOST } = require('./bridge');
const { install: installRelay, TOKEN_URL } = require('./cloudflare');
const { createMirror, findDrive, inDrive } = require('./drive');
const { setupVersion } = require('./update');
const { createWindowGuard } = require('./windowguard');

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
let phone = null;
let bridge = null; // ev dışından bağlantı
let mirror = null; // ürün dosyalarının Drive yedeği
let tray = null;
let awake = null;
let quitting = false;
let guard = null;   // ekran süreci kapanırsa pencereyi yeniden açar
let wanted = false; // pencere kullanıcının önünde olmalı mı (saatin yanına gizlenmişse hayır)
const phoneActor = new AsyncLocalStorage(); // işlemi yapan telefon (bilgisayardan yapılıyorsa boş)
// Her kayıttan sonra: telefonlara haber gider; kaydı telefon yaptıysa bilgisayardaki ekran da yenilenir
let tellWindow = null;
function dataChanged() {
  const by = phoneActor.getStore() || null;
  if (phone) phone.changed(by);
  if (mirror) mirror.changed();
  if (!by || tellWindow) return;
  tellWindow = setTimeout(() => { tellWindow = null; if (win && !win.isDestroyed()) win.webContents.send('data-changed'); }, 300);
}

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
process.on('uncaughtExceptionMonitor', (e) => log('beklenmeyen hata', e)); // yalnız kayda geçer; Electron'un hata penceresi yine çıkar
process.on('unhandledRejection', (e) => log('yakalanmamış hata', e));
// Windows'ta ayrılabilir bellek (RAM + sayfalama dosyası). Bitince programlar tek tek kapanmaya başlar
const freeGb = () => { try { const m = process.getSystemMemoryInfo(); return (process.platform === 'win32' ? m.swapFree : m.free) / 1048576; } catch (_) { return null; } };
const LOW_GB = 2;

// ---------------------------------------------------------------- veritabanı
// Eldeki kayıt, yenisi sorunsuz açılmadan kapatılmaz: açılamazsa program eskisiyle çalışmayı sürdürür
async function openData(dir) {
  const before = dataDir;
  dataDir = dir;
  try { await openDb(); } catch (e) { dataDir = before; throw e; }
}
async function openDb() {
  fs.mkdirSync(imagesDir(), { recursive: true });
  fs.mkdirSync(modelsDir(), { recursive: true });
  const old = db;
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
  if (old) old.close();
  if (!db.integrityOk()) {
    dialog.showErrorBox('Veritabanı hatası', 'Veritabanı bütünlük kontrolünden geçemedi. Ayarlar > Yedekleme bölümünden bir yedeği geri yükleyin.');
  }
  api = createServices(db);
  // 0.31.0'dan önce eklenmiş ürünlere de barkod. Yazılamazsa program yine açılır, bir sonraki açılışta verilir
  try { api['products.barcodeFill'](); } catch (e) { log('barkodlar verilemedi', e); }
  const origSave = db.save.bind(db);
  db.save = () => {
    origSave();
    try { lastMtime = fs.statSync(dbPath()).mtimeMs; } catch (_) { /* */ }
    try { dataChanged(); } catch (e) { log('değişiklik haberi verilemedi', e); } // kayıt yazıldı; haber verilemedi diye "kaydedilmedi" denmez
  };
  lastMtime = fs.existsSync(dbPath()) ? fs.statSync(dbPath()).mtimeMs : 0;
  if (!fs.existsSync(dbPath())) db.save();
  dataChanged();
}

// Bulut klasöründen (OneDrive vb.) başka bir bilgisayarın yaptığı değişikliği algıla
let reloading = null;
const reloadIfChangedOnDisk = () => reloading || (reloading = reloadNow().finally(() => { reloading = null; }));
async function reloadNow() {
  if (!db || db.inTx || !fs.existsSync(dbPath())) return false;
  const m = fs.statSync(dbPath()).mtimeMs;
  if (Math.abs(m - lastMtime) < 1) return false;
  await openData(dataDir);
  return true;
}
// Eşitleme sürüyorsa dosya o an okunamayabilir: eldeki kayıtla devam edilir, birkaç saniye sonra yeniden bakılır
async function followDisk(tries = 5) {
  try { if (await reloadIfChangedOnDisk()) win.webContents.send('data-reloaded'); } catch (e) {
    log('değişen kayıt dosyası okunamadı', e);
    if (tries > 1) setTimeout(() => followDisk(tries - 1), 3000);
  }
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
    if (!has || !fs.existsSync(backupsDir())) await makeBackup('otomatik'); // veri klasörü bugün değiştiyse yeni klasörde henüz yedek yoktur
    // Son 30 otomatik yedeği tut
    const dir = backupsDir();
    const autos = fs.readdirSync(dir).filter((n) => /^lume-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/.test(n)).sort();
    for (const old of autos.slice(0, Math.max(0, autos.length - 30))) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
  } catch (e) {
    log('Otomatik yedekleme hatası', e);
    try { db.tx(() => db.run('INSERT INTO backup_history(path, kind, ok, note, created_at) VALUES (?,?,?,?,?)', ['-', 'otomatik', 0, String(e.message), nowTs()])); } catch (_) { /* */ }
  }
}

// Program açılırken kayıt dosyası okunamıyorsa: yeniden deneme veya son sağlam yedekten açma. Okunamayan dosya silinmez.
async function lastBackup(dir) {
  const extra = readConfig().backupDir;
  for (const root of [...new Set([extra, path.join(dir, BACKUPS)].filter((d) => d && fs.existsSync(d)))]) {
    for (const n of fs.readdirSync(root).filter((x) => /^lume-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}/.test(x)).sort().reverse().slice(0, 10)) {
      const folder = path.join(root, n);
      const v = await verifyBackup(folder).catch(() => ({ ok: false }));
      const t = /^lume-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})/.exec(n);
      if (v.ok) return { folder, note: v.note, when: `${t[3]}.${t[2]}.${t[1]} ${t[4]}:${t[5]}` };
    }
  }
  return null;
}
async function startData(dir) {
  for (;;) {
    try { await openData(dir); return true; } catch (e) {
      log('Veritabanı açılamadı', e);
      const file = path.join(dir, DB_FILE);
      const b = fs.existsSync(file) ? await lastBackup(dir) : null;
      const buttons = ['Yeniden dene', ...(b ? [`Yedekten aç (${b.when})`] : []), 'Kapat'];
      const r = dialog.showMessageBoxSync({
        type: 'error', title: 'Veriler açılamadı', message: 'Kayıt dosyası açılamadı.', buttons, defaultId: 0, cancelId: buttons.length - 1,
        detail: `${e.message}\n\nVeri klasörü: ${dir}\n\nBulut eşitlemesi sürüyorsa biraz bekleyip yeniden deneyin.${b ? `\n\nYedekten açarsanız ${b.when} tarihindeki kayıtlara dönülür (${b.note}); sonrasında girdikleriniz yedekte yoktur. Açılamayan dosya silinmez, aynı klasörde saklanır.` : ''}`,
      });
      if (r === buttons.length - 1) return false;
      if (r === 1) {
        try {
          fs.copyFileSync(file, path.join(dir, `lume-acilamayan-${stamp()}.db`));
          fs.copyFileSync(path.join(b.folder, DB_FILE), file);
          copyDir(path.join(b.folder, IMAGES), path.join(dir, IMAGES), true);
        } catch (x) { log('Yedekten açılamadı', x); dialog.showErrorBox('Yedekten açılamadı', x.message); }
      }
    }
  }
}

// ---------------------------------------------------------------- arka planda çalışma (0.27.0)
// Açıkken: program Windows ile gizli başlar, pencere kapatılınca saatin yanında çalışmayı sürdürür, bilgisayar uykuya geçmez.
const HIDDEN = '--arka-planda';
function showWindow() { if (!win || win.isDestroyed()) return; wanted = true; guard.wake(); if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function applyBackground() {
  const on = !!readConfig().background;
  // Deneme penceresi gerçek programın açılış ayarına dokunmaz
  if (app.isPackaged && !process.env.LUME_DATA_DIR) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN] });
  if (on && !tray) {
    const icon = nativeImage.createFromPath(path.join(__dirname, '../../assets/icon.png')).resize({ width: 32, height: 32, quality: 'best' });
    tray = new Tray(icon);
    tray.setToolTip(app.getName());
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Programı aç', click: showWindow }, { type: 'separator' }, { label: 'Tamamen kapat', click: () => app.quit() }]));
    tray.on('click', showWindow);
  } else if (!on && tray) { tray.destroy(); tray = null; }
  if (on && awake === null) awake = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
}

// ---------------------------------------------------------------- pencere
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 680,
    title: 'Katman', icon: path.join(__dirname, '../../assets/icon.png'),
    backgroundColor: '#F6F5FB', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const hidden = process.argv.includes(HIDDEN) && !!readConfig().background;
  wanted = !hidden;
  const wc = win.webContents;
  // home değilse kullanıcının kaldığı sayfaya dönülür. "yeniden" ekranda kısa bir açıklama gösterir (app.js)
  const load = (again = null) => {
    const hash = again && !again.home ? (/#(.*)$/.exec(wc.getURL()) || [])[1] : '';
    const low = again && freeGb() !== null && freeGb() < LOW_GB;
    win.loadFile(path.join(__dirname, '../renderer/index.html'), again ? { query: { yeniden: low ? 'bellek' : '1' }, hash: hash || undefined } : {}).catch(() => { /* did-fail-load kayda geçirir */ });
  };
  guard = createWindowGuard({ wanted: () => wanted, reload: load, ask: askReload });
  wc.on('render-process-gone', (_e, d) => {
    if (quitting || d.reason === 'clean-exit') return;
    log('ekran süreci kapandı:', d.reason, 'kod', d.exitCode, '· boş bellek GB', (freeGb() || 0).toFixed(1));
    guard.gone();
  });
  wc.on('did-fail-load', (_e, code, text, _url, main) => { if (!main || code === -3 || quitting) return; log('ekran yüklenemedi:', code, text); guard.gone(); });
  wc.on('did-finish-load', () => guard.loaded());
  let waiting = null; // "yanıt vermiyor" sorusu; ekran kendine gelirse kendiliğinden kapanır
  win.on('unresponsive', async () => {
    if (waiting || quitting || !wanted) return;
    log('ekran yanıt vermiyor · boş bellek GB', (freeGb() || 0).toFixed(1));
    waiting = new AbortController();
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning', title: 'Ekran yanıt vermiyor', buttons: ['Bekle', 'Ekranı yeniden aç'], defaultId: 0, cancelId: 0, signal: waiting.signal,
      message: 'Programın ekranı yanıt vermiyor.', detail: 'Büyük bir model hesaplanıyorsa beklemek yeterlidir. Ekran yeniden açılırsa kaydettikleriniz durur, açık formda kaydedilmemiş bilgi silinir.',
    });
    waiting = null;
    if (response === 1 && !win.isDestroyed()) wc.forcefullyCrashRenderer(); // render-process-gone ekranı yeniden açar
  });
  win.on('responsive', () => { if (waiting) waiting.abort(); });
  load();
  if (process.env.LUME_DATA_DIR) {
    // Deneme modunda gerçek programla karıştırılmasın diye belirgin uyarı
    win.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle('Katman — DENEME MODU (gerçek veriler değil)'); });
    win.webContents.on('did-finish-load', () => {
      win.webContents.executeJavaScript(`{const b=document.createElement('div'); b.textContent='DENEME MODU — örnek veriler, gerçek kayıtlarınız değil'; b.style.cssText='position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:99999;background:#b3261e;color:#fff;padding:6px 14px;border-radius:999px;font:600 12px system-ui;pointer-events:none;opacity:.92'; document.body.appendChild(b);}`).catch(() => {});
    });
  }
  win.once('ready-to-show', () => { if (hidden) return; win.maximize(); win.show(); if (process.env.LUME_SHOTS) require('./devshots')(win, process.env.LUME_SHOTS); });
  if (hidden) win.once('show', () => win.maximize());
  win.on('query-session-end', () => { quitting = true; });
  win.on('close', (e) => {
    if (quitting || !tray) return;
    e.preventDefault();
    wanted = false;
    win.hide();
    const c = readConfig();
    if (!c.trayTold) { writeConfig({ ...c, trayTold: true }); tray.displayBalloon({ iconType: 'info', title: 'Program arka planda çalışıyor', content: 'Telefonunuz bağlı kalsın diye kapanmadı. Açmak veya tamamen kapatmak için saatin yanındaki simgeyi kullanın.' }); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('focus', () => followDisk());
}
// Ekran art arda kapandı: pencerenin içi çizilemediği için soru Windows penceresiyle sorulur
async function askReload() {
  const gb = freeGb();
  const { response } = await dialog.showMessageBox({
    type: 'error', title: app.getName(), buttons: ['Yeniden dene', 'Programı kapat'], defaultId: 0, cancelId: 0,
    message: 'Programın ekranı açılamıyor.',
    detail: `${gb !== null && gb < LOW_GB ? `Bilgisayarın belleği dolmuş (${gb.toFixed(1).replace('.', ',')} GB boş). Çok bellek kullanan programları (ör. Bambu Studio) işinizi kaydedip kapatın, sonra yeniden deneyin.` : 'Yeniden denemek işe yaramazsa programı kapatıp açın.'}\n\nKaydettiğiniz bilgiler duruyor.`,
  });
  if (response === 0) return true;
  app.quit();
  return false;
}

// Telefondan gelen belge: görsel adresleri bu bilgisayardaki dosyalara çevrilir; belge yalnız metin ve görsel gösterebilir
function phoneDoc(html) {
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src file: data:; style-src \'unsafe-inline\'">';
  return `<!DOCTYPE html>${csp}${html.replace(/^\s*<!DOCTYPE[^>]*>/i, '')}`.replace(/src="(?:logo\.png|(?:data:,g|\/g)\/([\w-]+\.(?:png|jpe?g|webp)))"/gi, (_m, f) => `src="${pathToFileURL(f ? path.join(imagesDir(), f) : DEFAULT_LOGO).href}"`);
}

async function renderHidden(html, fn) {
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  const tmp = path.join(app.getPath('temp'), `lume-${crypto.randomUUID()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  // Belgeyi hazırlayan süreç de bellek yetmeyince kapanabilir
  const broken = (...why) => { log('belge hazırlanamadı:', ...why); return new UserError('Belge hazırlanamadı. Bilgisayarın belleği dolmuş olabilir; açık programları kapatıp yeniden deneyin.'); };
  const gone = new Promise((_ok, fail) => { w.webContents.once('render-process-gone', (_e, d) => fail(broken(d.reason, d.exitCode))); });
  try {
    return await Promise.race([w.loadFile(tmp).catch((e) => { throw broken(e); }).then(() => fn(w)), gone]);
  } finally {
    setTimeout(() => { try { w.destroy(); fs.unlinkSync(tmp); } catch (_) { /* */ } }, 1500);
  }
}

// ---------------------------------------------------------------- IPC
// Dosya seçme / kaydetme pencereleri. Telefondan gelen işlemde bunların yerini phone.js'teki karşılıkları alır.
const desk = {
  phone: false,
  path: (p) => String(p || ''),
  open: async (o) => { const r = await dialog.showOpenDialog(win, o); return r.canceled || !r.filePaths.length ? null : r.filePaths; },
  save: async (o) => { const r = await dialog.showSaveDialog(win, o); return r.canceled || !r.filePath ? null : r.filePath; },
  done: (p) => shell.showItemInFolder(p),
};
const channels = new Map();
async function guarded(channel, fn, args, io) {
  try {
    return { ok: true, data: await fn(args || {}, io) };
  } catch (err) {
    if (err instanceof UserError) return { ok: false, error: err.message };
    log(channel, err);
    if (err && err.unsaved) return { ok: false, error: 'Kayıt dosyasına yazılamadı, işlem kaydedilmedi. Disk dolu olabilir veya dosya başka bir programda açık olabilir; yeniden deneyin.' };
    return { ok: false, error: 'Beklenmeyen bir hata oluştu. İşlem kaydedilmedi. Ayrıntı hata kaydına yazıldı.' };
  }
}
function handle(channel, fn) {
  channels.set(channel, fn);
  ipcMain.handle(channel, (_e, args) => guarded(channel, fn, args, desk));
}
// Telefonun kullanabildiği bilgisayar işlemleri. Klasör değiştirme, geri yükleme, kurulum ve telefon ekleme burada yoktur.
const PHONE_SYS = new Set(['sys.info', 'sys.fileImport', 'sys.slice', 'sys.calcTake', 'sys.slicerStatus', 'sys.slicedStore', 'sys.imageExport', 'sys.catalogExport', 'sys.catalogImport', 'sys.chooseImage', 'sys.saveImageData',
  'sys.stlAnalyze', 'sys.stlThumb', 'sys.stlCancel', 'sys.stlAdvise', 'sys.stlRisk', 'sys.stlExport', 'sys.modelColors', 'sys.export', 'sys.print', 'sys.backupNow', 'sys.backups']);
function phoneCall(kind, name, args, io, actor) {
  const fn = kind === 'api' ? channels.get('api') : PHONE_SYS.has(name) ? channels.get(name) : null;
  if (!fn) return Promise.resolve({ ok: false, error: 'Bu işlem yalnız bilgisayardan yapılır.' });
  return phoneActor.run(actor, () => guarded(name, fn, kind === 'api' ? { method: name, args } : args, io));
}

function registerIpc() {
  handle('api', async ({ method, args }) => {
    const fn = Object.prototype.hasOwnProperty.call(api, method) ? api[method] : null;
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

  handle('sys.info', (_a, io) => (io.phone ? { version: app.getVersion(), host: os.hostname() } : {
    version: app.getVersion(),
    dataDir, dbFile: dbPath(),
    imagesUrl: pathToFileURL(imagesDir()).href + '/',
    logoUrl: pathToFileURL(DEFAULT_LOGO).href,
    backupsDir: backupsDir(),
    host: os.hostname(),
    shouldUseDark: nativeTheme.shouldUseDarkColors,
    bambu: !!findExe(), // yoksa "Bambu Studio'da aç" düğmeleri çıkmaz
  }));

  // Okuma ve hesaplar ayrı iş parçacığında yapılır (modelservice.js); büyük modellerde pencere donmaz.
  const models = createModelService({ modelsDir, thumbsDir: () => path.join(app.getPath('userData'), 'onizleme'), slicesDir: () => path.join(app.getPath('userData'), 'dilimleme'), log });
  app.once('will-quit', () => models.stopAll());
  const jobOf = (o) => (o && o.job ? String(o.job) : null);
  // Tek dosya düğmesi (0.23.0): modeller ve dilimlenmiş dosyalar aynı yerden seçilir, türü içeriğinden anlaşılır
  handle('sys.filePick', (_a, io) => io.open({ title: 'Ürün dosyalarını seçin (birden çok seçebilirsiniz)', properties: ['openFile', 'multiSelections'], filters: [{ name: '3B model ve dilimlenmiş dosyalar', extensions: ['3mf', 'stl', 'step', 'stp', 'gcode', 'gco', 'g'] }] }));
  // { model, sliced }: model = 3B model (saklanır ve ölçülür), sliced = dosyada hazır duran dilimleyici sonucu. İkisi birden olabilir.
  handle('sys.fileImport', async (opts, io) => {
    const src = io.path(opts.path);
    const base = path.basename(src);
    const gcode = /\.(gcode|gco|g)$/i.test(src);
    if (!gcode && !/\.(3mf|stl|step|stp)$/i.test(src)) throw new UserError(`${base}: yalnızca .3mf, .stl, .step, .stp ve .gcode dosyası eklenebilir.`);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new UserError(`${base}: dosya bulunamadı.`);
    if (fs.statSync(src).size > stlStore.MAX_SLICED) throw new UserError(`${base}: dosya çok büyük (1 GB üstü).`);
    let sliced = null; let model = null;
    if (gcode || /\.3mf$/i.test(src)) {
      try { sliced = await models.sliced(src, base); } catch (e) { if (gcode || e.code !== 'UNSLICED') throw e; }
      if (sliced && !sliced.plates.length) { if (gcode) throw new UserError(`${base}: dosyada dilimlenmiş tabla bulunamadı.`); sliced = null; }
    }
    if (!gcode) {
      try { model = await models.importFile(src, api['stl.params'](opts), jobOf(opts), { small: !!opts.small }); } catch (e) { if (!sliced || e.cancelled || e.code !== 'NO_MODEL') throw e; }
    }
    if (sliced) sliced.files = [model ? { name: base, file: model.file } : { name: base, path: opts.path }];
    return { name: base, model, sliced };
  });
  // Gram ve süreyi dilimleyiciye hesaplatır. Yapılamazsa { ok: false, reason }; çağıran tahmini gösterir.
  handle('sys.slice', async (o) => {
    const s = models.slicer();
    if (!s.available) return { ok: false, reason: `Bu bilgisayarda ${s.name} bulunamadı`, missing: true };
    if (api['settings.get']().slice_engine === 'off') return { ok: false, reason: 'Dilimleyiciyle hesaplama Ayarlar\'dan kapatılmış', missing: true };
    try {
      if (o.project) return { ok: true, ...(await models.sliceProject(o.file, { name: String(o.name || o.file), plates: (Array.isArray(o.plates) ? o.plates : []).map(Number).filter((n) => n > 0), job: jobOf(o) })) };
      const list = api['printers.list']({ includeInactive: true });
      const printer = list.find((p) => p.id === Number(o.printer_id)) || list.find((p) => p.active);
      if (!printer) return { ok: false, reason: 'Yazıcı seçilmemiş' };
      return { ok: true, ...(await models.sliceModel(o.file, { params: api['stl.params'](o), printer, support: !!o.support, name: String(o.name || 'model'), job: jobOf(o) })) };
    } catch (e) {
      if (e.cancelled) throw new UserError(e.message);
      log('dilimleyici sonucu alınamadı', o.file, e.message);
      return { ok: false, reason: e.message };
    }
  });
  handle('sys.slicerStatus', () => models.slicer());
  // Dilimlenmiş dosyanın özgün hâlini ürünle saklar (yol verilmezse seçtirir); sys.stlExport ile geri indirilir
  handle('sys.slicedStore', async (opts, io) => {
    const file = opts.path ? io.path(opts.path) : (await io.open({ title: 'Ürünle saklanacak dilimlenmiş dosyayı seç', properties: ['openFile'], filters: [{ name: 'Dilimlenmiş dosya (G-code, .gcode.3mf)', extensions: ['gcode', 'gco', 'g', '3mf'] }] }) || [])[0];
    return file ? stlStore.storeSliced(file, modelsDir()) : null;
  });
  // Yüklenmiş görseli kullanıcının seçtiği yere kopyalar
  handle('sys.imageExport', async ({ file, name }, io) => {
    const src = stlStore.imagePath(file, imagesDir());
    const ext = path.extname(src).toLowerCase();
    const to = await io.save({ title: 'Görseli kaydet', defaultPath: path.join(app.getPath('downloads'), stlStore.safeName(String(name || 'görsel').replace(/[\\/]/g, '-'), ext)), filters: [{ name: 'Görsel', extensions: [ext.slice(1)] }] });
    if (!to) return null;
    if (path.resolve(to) !== path.resolve(src)) fs.copyFileSync(src, to);
    return to;
  });
  // Yazıcı kataloğunu içe aktarılabilir CSV olarak kaydeder
  handle('sys.catalogExport', async (_a, io) => {
    const to = await io.save({ title: 'Yazıcı kataloğunu kaydet', defaultPath: path.join(app.getPath('downloads'), 'yazici-katalogu.csv'), filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (!to) return null;
    fs.writeFileSync(to, require('./catalog').toCatalogCsv(api['printerCatalog.list']({})), 'utf8');
    return to;
  });
  // ---- güncelleme: İndirilenler / Masaüstü / seçilen klasörde daha yeni kurulum dosyası var mı?
  const verGt = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
  const productName = () => { try { const pj = require(path.join(app.getAppPath(), 'package.json')); return (pj.build && pj.build.productName) || pj.productName || app.getName(); } catch (_) { return app.getName(); } };
  function findUpdate() {
    const pn = productName();
    const dirs = [...new Set([readConfig().updateDir, app.getPath('downloads'), app.getPath('desktop')].filter(Boolean))];
    let best = null;
    for (const d of dirs) {
      let names = [];
      try { names = fs.readdirSync(d); } catch (_) { continue; }
      for (const n of names) {
        const v = setupVersion(n, pn);
        if (v && verGt(v, app.getVersion()) && (!best || verGt(v, best.version))) best = { version: v, file: path.join(d, n), dir: d };
      }
    }
    return best;
  }
  handle('sys.updateCheck', () => ({ current: app.getVersion(), update: findUpdate(), updateDir: readConfig().updateDir || null }));
  handle('sys.updateInstall', async ({ file }) => {
    const u = findUpdate();
    if (!u || u.file !== file) throw new UserError('Kurulum dosyası bulunamadı. Klasörü yeniden kontrol edin.');
    await makeBackup('guncelleme');
    const err = await shell.openPath(u.file);
    if (err) throw new UserError('Kurulum başlatılamadı: ' + err);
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
  handle('sys.chooseImage', async (o, io) => {
    const src = (await io.open({ title: o.title || 'Ürün görseli seç', properties: ['openFile'], filters: [{ name: 'Görseller', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] }) || [])[0];
    if (!src) return null;
    const ext = path.extname(src).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) throw new UserError('Yalnızca JPG, PNG veya WEBP görsel yüklenebilir.');
    if (fs.statSync(src).size > 15 * 1024 * 1024) throw new UserError('Görsel 15 MB\'tan büyük olamaz.');
    const name = `${crypto.randomUUID()}${ext}`;
    fs.copyFileSync(src, path.join(imagesDir(), name));
    return name;
  });

  // ------------------------------------------------ STL
  handle('sys.stlAnalyze', (opts) => models.analyze(opts.file, api['stl.params'](opts), jobOf(opts)));
  handle('sys.stlThumb', (opts) => models.thumb(opts.file, opts.rotate || 'none'));
  // Arayüzün başlattığı bir model işini durdurur (pencere kapandı, başka yön seçildi, vazgeçildi)
  handle('sys.stlCancel', ({ job }) => { if (job) models.cancel(String(job)); return true; });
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
  handle('sys.stlRisk', (opts) => models.risk(opts.file, api['stl.riskParams'](opts), jobOf(opts)));
  // Renklendirme: modelin tamamı (döndürülmüş), gövde etiketleri ve 3MF'teki filament/boyama bilgisi
  handle('sys.modelColors', (opts) => models.colors(opts.file, opts.rotate || 'none', jobOf(opts)));
  // Kayıtlı STL'yi kullanıcının seçtiği yere orijinal adıyla kopyalar (programdaki dosya silinmez)
  const storedDirs = () => ({ modelsDir: modelsDir(), archiveDirs: [path.join(backupsDir(), MODEL_ARCHIVE), path.join(dataDir, BACKUPS, MODEL_ARCHIVE)] });
  handle('sys.stlExport', async ({ file, name }, io) => {
    const dirs = storedDirs();
    stlStore.locateStl(file, dirs); // dosya yoksa pencere açılmadan söylenir
    const ext = path.extname(String(file)).slice(1).toLowerCase() || 'stl';
    const label = { stl: 'STL', '3mf': '3MF', step: 'STEP', stp: 'STEP', gcode: 'G-code', gco: 'G-code', g: 'G-code' }[ext] || 'Model';
    const to = await io.save({ title: `${label} dosyasını kaydet`, defaultPath: path.join(app.getPath('downloads'), stlStore.safeName(name, '.' + ext)), filters: [{ name: `${label} modeli`, extensions: [ext] }] });
    if (!to) return null;
    const res = stlStore.exportStl(file, to, dirs);
    log('Dosya indirildi', file, '→', io.phone ? 'telefon' : to, '(' + res.source + ')');
    return res;
  });
  // Bambu Studio'nun penceresinde açma ve orada kaydedilen projeyi alma (slicerview.js). Telefona kapalıdır: pencere bu bilgisayarda açılır.
  const view = createSlicerView({ dir: path.join(app.getPath('userData'), 'bambu'), locate: (f) => stlStore.locateStl(f, storedDirs()), log });
  handle('sys.bambuOpen', (o) => view.open(o));
  handle('sys.bambuChanges', () => view.changes());
  handle('sys.bambuSettle', (o) => view.settle(o));
  // Yazıcı kataloğu CSV'si seç ve içe aktar (yalnızca katalogda olmayan modeller eklenir)
  handle('sys.catalogImport', async (_a, io) => {
    const src = (await io.open({ title: 'Yazıcı kataloğu CSV dosyası seç', properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv'] }] }) || [])[0];
    if (!src) return null;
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

  handle('sys.export', async ({ type, from, to, format }, io) => {
    const table = api['reports.table']({ type, from, to });
    const s = api['settings.get']();
    const base = `${table.title} ${from} ${to}`.replace(/[\\/:*?"<>|]/g, '-');
    const ext = { xlsx: 'xlsx', csv: 'csv', pdf: 'pdf' }[format];
    if (!ext) throw new UserError('Geçersiz dosya biçimi.');
    const file = await io.save({ title: 'Raporu kaydet', defaultPath: path.join(app.getPath('documents'), `${base}.${ext}`), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (!file) return null;
    const meta = { business: s.business_name, from, to, created: nowTs(), logoPath: businessLogoPath(s) };
    if (format === 'xlsx') await buildXlsx(table, meta, file);
    else if (format === 'csv') fs.writeFileSync(file, buildCsv(table, meta), 'utf8');
    else {
      const html = buildReportHtml(table, meta);
      const pdf = await renderHidden(html, (w) => w.webContents.printToPDF({
        pageSize: 'A4', landscape: table.columns.length > 6, printBackground: true, displayHeaderFooter: true,
        headerTemplate: '<span></span>',
        footerTemplate: `<div style="font-size:8px;width:100%;text-align:center;color:#5E1FB8">${meta.business} — Sayfa <span class="pageNumber"></span> / <span class="totalPages"></span></div>`,
        margins: { top: 0.4, bottom: 0.6, left: 0.4, right: 0.4 },
      }));
      fs.writeFileSync(file, pdf);
    }
    io.done(file);
    return file;
  });

  handle('sys.print', async ({ html, pdf, filename }, io) => {
    if (typeof html !== 'string' || html.length > 5_000_000) throw new UserError('Yazdırılacak belge geçersiz.');
    if (io.phone) html = phoneDoc(html);
    // Telefonda "Yazdır" da PDF verir; oradan paylaşılır veya yazdırılır
    if (pdf || io.phone) {
      const to = await io.save({ title: 'PDF kaydet', defaultPath: path.join(app.getPath('documents'), String(filename || 'belge').replace(/[\\/:*?"<>|]/g, '-') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (!to) return null;
      const buf = await renderHidden(html, (w) => w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } }));
      fs.writeFileSync(to, buf);
      io.done(to);
      return to;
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
    try { await openData(target); } catch (e) { checkLock(); throw e; } // yeni klasör açılamadı: eskisiyle devam
    writeConfig({ ...readConfig(), dataDir: target });
    checkLock();
    return dataDir;
  });

  // Telefonda kaydedilen ürünün bitmemiş dilimleme işleri bilgisayardaki sıraya geçer (calc.js)
  handle('sys.calcTake', ({ product_id, name, tasks }) => {
    if (!Number.isInteger(product_id) || !Array.isArray(tasks) || !tasks.length || tasks.length > 200 || !tasks.every((t) => t && typeof t.file === 'string')) throw new UserError('Hesap işi geçersiz.');
    if (!win || win.isDestroyed()) return false;
    win.webContents.send('calc-take', { product_id, name: String(name || ''), tasks });
    return true;
  });

  // ---- ürün dosyalarının Drive yedeği (Ayarlar → Veri ve yedekleme)
  const driveStatus = () => ({ ...mirror.status(), found: findDrive(os.homedir()) });
  handle('sys.driveStatus', driveStatus);
  handle('sys.driveChoose', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Ürün dosyalarının yedekleneceği klasörü seçin', defaultPath: readConfig().driveDir || findDrive(os.homedir()) || undefined, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const dir = inDrive(path.resolve(r.filePaths[0])); const own = path.resolve(dataDir);
    if (dir === own || dir.startsWith(own + path.sep)) throw new UserError('Bu klasör programın kendi veri klasörünün içinde. Google Drive\'dan başka bir klasör seçin.');
    // Yazılamayan yer (ör. Drive'ın üst dizini) kopyalama başlamadan söylenir
    try { fs.rmdirSync(fs.mkdtempSync(path.join(dir, '~katman-'))); } catch (e) { log('Drive klasörüne yazılamadı', dir, e); throw new UserError('Bu klasöre dosya yazılamıyor. Google Drive\'da "Drive\'ım" klasörünü veya onun içindeki bir klasörü seçin.'); }
    writeConfig({ ...readConfig(), driveDir: dir });
    mirror.now();
    return dir;
  });
  handle('sys.driveNow', async () => { await mirror.now(); return driveStatus(); });
  handle('sys.driveOff', () => { const c = readConfig(); delete c.driveDir; writeConfig(c); mirror.now(); return true; });

  // ---- telefon bağlantısı (Ayarlar → Telefon)
  handle('sys.phoneStatus', async () => ({ ...(await phone.status()), background: !!readConfig().background, tokenUrl: TOKEN_URL }));
  handle('sys.background', ({ on }) => { writeConfig({ ...readConfig(), background: !!on }); applyBackground(); return !!on; });
  handle('sys.relayInstall', async ({ token }) => {
    const name = (readConfig().relay || {}).name || `atolye-${crypto.randomBytes(5).toString('hex')}`;
    const key = crypto.randomBytes(32).toString('base64url');
    const host = await installRelay({ token: String(token || '').trim(), name, key, random: crypto.randomBytes(4).toString('hex'), code: fs.readFileSync(path.join(__dirname, '../kopru/worker.mjs'), 'utf8') });
    if (!HOST.test(host)) throw new UserError('Cloudflare beklenmeyen bir adres verdi: ' + host);
    writeConfig({ ...readConfig(), relay: { name, host, key: lockText(key) }, background: true });
    applyBackground();
    await phone.enable();
    bridge.restart();
    phone.changed(null); // bağlı telefonlar yeni adresi öğrensin
    return host;
  });
  handle('sys.relayOff', () => { const c = readConfig(); writeConfig({ ...c, relay: c.relay ? { name: c.relay.name } : undefined }); bridge.restart(); return true; });
  handle('sys.phoneAdd', async () => {
    const r = await phone.add();
    bridge.start();
    const qr = require('qrcode-generator')(0, 'M');
    qr.addData(r.url);
    qr.make();
    return { ...r, qr: qr.createSvgTag({ cellSize: 4, margin: 16, scalable: true }) };
  });
  handle('sys.phoneRemove', ({ id }) => { phone.remove(String(id || '')); return true; });
  handle('sys.phoneOff', async () => { await phone.off(); bridge.stop(); });
  handle('sys.openFolder', ({ which }) => {
    const drive = inDrive(readConfig().driveDir);
    if (which === 'drive' && !(drive && fs.existsSync(drive))) throw new UserError('Klasöre ulaşılamıyor. Google Drive programı açık mı?');
    const p = which === 'backups' ? backupsDir() : which === 'log' ? app.getPath('userData') : which === 'drive' ? drive : dataDir;
    if (which !== 'drive') fs.mkdirSync(p, { recursive: true });
    shell.openPath(p);
    return true;
  });
  handle('sys.openExternal', ({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
}

// ---------------------------------------------------------------- telefon
// iPhone ana ekranı saydam köşeleri siyah gösterir: telefon simgesi beyaz zemine oturtulur
function whiteIcon(file) {
  const img = nativeImage.createFromPath(file);
  const b = img.toBitmap(); // BGRA, saydamlıkla çarpılmış
  for (let i = 0; i < b.length; i += 4) { const w = 255 - b[i + 3]; for (let k = 0; k < 3; k++) b[i + k] = Math.min(255, b[i + k] + w); b[i + 3] = 255; }
  return nativeImage.createFromBitmap(b, img.getSize()).toPNG();
}
// Telefon anahtarları ve aracı sunucunun parolası bu Windows kullanıcısına bağlı şifrelenir; dosya başka bilgisayara kopyalanırsa işe yaramaz
const sealed = () => { try { return safeStorage.isEncryptionAvailable(); } catch (_) { return false; } };
const lockText = (s) => (sealed() ? 'win:' + safeStorage.encryptString(s).toString('base64') : 'acik:' + s);
const openText = (s) => (s.startsWith('win:') ? safeStorage.decryptString(Buffer.from(s.slice(4), 'base64')) : s.replace(/^acik:/, ''));
const phonesChanged = () => { if (win && !win.isDestroyed()) win.webContents.send('phone-changed'); };
function startMirror() {
  mirror = createMirror({
    dir: () => inDrive(readConfig().driveDir || null), log,
    stateFile: () => path.join(dataDir, 'drive-yedegi.json'),
    products: () => db.all('SELECT p.id, p.code, p.name, c.name AS category, p.stl_file, p.stl_name, p.stl_parts, p.sliced, p.image FROM products p LEFT JOIN categories c ON c.id = p.category_id'),
    models: () => [modelsDir(), path.join(backupsDir(), MODEL_ARCHIVE), path.join(dataDir, BACKUPS, MODEL_ARCHIVE)],
    images: imagesDir,
    onStatus: () => { if (win && !win.isDestroyed()) win.webContents.send('drive-changed', mirror ? mirror.status() : null); },
  });
  mirror.now();
  app.once('will-quit', () => { mirror.stop(); });
}
function startPhone() {
  let ui = null;
  let secret = null; // çözülmüş parola; her denemede yeniden çözülmez
  const relayConfig = () => {
    const r = readConfig().relay;
    if (!r || !r.host || !HOST.test(r.host)) return null;
    if (!secret || secret.locked !== r.key) { try { secret = { locked: r.key, key: openText(r.key) }; } catch (e) { log('aracı sunucunun parolası okunamadı', e); return null; } }
    return { host: r.host, key: secret.key };
  };
  bridge = createBridge({ config: relayConfig, port: () => phone.port, log, onState: phonesChanged });
  phone = createPhone({
    dir: () => app.getPath('userData'), imagesDir, log, version: app.getVersion(), call: phoneCall,
    ui: () => ui || (ui = buildUi({ icon: whiteIcon(path.join(__dirname, '../../assets/icon.png')), logo: DEFAULT_LOGO })),
    door: doorFiles,
    database: () => db.exportBytes(),
    apk: () => [path.join(process.resourcesPath || '', 'telefon', 'Katman.apk'), path.join(__dirname, '../../dist/telefon/Katman.apk')].find((p) => fs.existsSync(p)) || null,
    encrypt: lockText, decrypt: openText, onDevices: phonesChanged,
    relay: () => (bridge.host ? { host: bridge.host, on: bridge.on } : null),
  });
  phone.resume().then(() => { if (phone.port) bridge.start(); }).catch((e) => { log('Telefon bağlantısı açılamadı', e); });
  powerMonitor.on('resume', () => bridge.restart());
  app.once('will-quit', () => { bridge.stop(); phone.stop(); });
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
app.on('child-process-gone', (_e, d) => { if (!quitting && d.reason !== 'clean-exit' && d.reason !== 'killed') log('yardımcı süreç kapandı:', d.type, d.name || '', d.reason, d.exitCode); });
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const cfg = readConfig();
    // LUME_DATA_DIR yalnızca geliştirme/test içindir (gerçek veriye dokunmadan deneme)
    if (process.env.LUME_DATA_DIR) cfg.dataDir = process.env.LUME_DATA_DIR;
    const dir = cfg.dataDir && fs.existsSync(cfg.dataDir) ? cfg.dataDir : defaultDataDir();
    if (cfg.dataDir && !fs.existsSync(cfg.dataDir)) {
      dialog.showMessageBoxSync({ type: 'warning', title: 'Veri klasörü bulunamadı', message: `Ayarlanan veri klasörüne ulaşılamıyor:\n${cfg.dataDir}`, detail: `Geçici olarak varsayılan klasör kullanılacak:\n${dir}\nBulut klasörünüz senkronize olduktan sonra programı yeniden açın.` });
    }
    if (!(await startData(dir))) { app.exit(1); return; }
    if (!checkLock()) return;
    registerIpc();
    startPhone();
    startMirror();
    applyBackground();
    createWindow();
    autoBackup();
    setInterval(autoBackup, 60 * 60 * 1000); // günlerce açık kalan program da her gün bir kez yedek alır
  });
  app.on('window-all-closed', () => { releaseLock(); app.quit(); });
}
