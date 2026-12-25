'use strict';
// Telefon bağlantısı (0.26.0): bilgisayardaki program, aynı ağdaki telefona programın ekranlarını ve kayıtlarını verir.
// Kayıtlar tek yerde (bu bilgisayarda) durur. Her telefonun kendi 256 bit anahtarı vardır; anahtar QR kodla aktarılır,
// ağdan geçmez. İstek ve yanıtlar bu anahtarla şifrelidir (src/phone/link.js). Varsayılan olarak kapalıdır.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const dgram = require('dgram');
const zlib = require('zlib');
const crypto = require('crypto');
const { promisify } = require('util');
const { pack, seal, open, toUrl, fromUrl, toB64 } = require('../phone/link');
const { UserError } = require('./services');

const PORT = 4780;
const gzip = promisify(zlib.gzip);
const SHELL = 3;                           // bu programla gelen Android uygulamasının kabuk sürümü (MainActivity.level)
const BODY_MAX = 16 * 1024 * 1024;
const FILE_MAX = 1024 * 1024 * 1024;
const TEMP_MAX = 3 * 1024 * 1024 * 1024;   // bir telefonun gönderdiği geçici dosyaların toplamı
const HOLD_MS = 20000;                     // uzun iş bitmediyse "sürüyor" yanıtı; telefon aynı numarayla yeniden sorar
const WAIT_MS = 25000;
const KEEP_MS = 5 * 60 * 1000;
const TEMP_MS = 6 * 60 * 60 * 1000;
const PAIR_MS = 30 * 60 * 1000;            // kullanılmamış QR kodunun ömrü
const NONCES_MAX = 50000;
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2', wasm: 'application/wasm', json: 'application/json', pdf: 'application/pdf', csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', apk: 'application/vnd.android.package-archive' };
const mimeOf = (n) => MIME[path.extname(n).slice(1).toLowerCase()] || 'application/octet-stream';
const cleanName = (n) => path.basename(String(n || 'dosya')).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').slice(0, 150).trim() || 'dosya';

/** Telefonun ulaşabileceği adresler; asıl ağ bağdaştırıcısı başta. */
async function addresses() {
  const all = Object.values(os.networkInterfaces()).flat().filter((x) => x && (x.family === 'IPv4' || x.family === 4) && !x.internal && !/^169\.254\./.test(x.address)).map((x) => x.address);
  // Bağlantı kurulmaz, paket gönderilmez: yalnız işletim sistemine "dışarı hangi adresten çıkılır" diye sorulur
  const main = await new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const end = (v) => { try { s.close(); } catch (_) { /* kapalı */ } resolve(v); };
    s.once('error', () => end(null));
    try { s.connect(53, '192.0.2.1', () => end(s.address().address)); } catch (_) { end(null); }
  });
  return [...new Set([...all.filter((a) => a === main), ...all])];
}

/**
 * @param {object} o
 * @param {() => string} o.dir        program ayar klasörü (telefon.json ve geçici dosyalar)
 * @param {(kind, name, args, io, actor) => Promise<object>} o.call  bilgisayardaki işlemi yapar: { ok, data | error }
 * @param {() => { hash, files, gz }} o.ui
 * @param {() => Map} o.door
 * @param {() => {host: string, on: boolean}|null} o.relay  ev dışından bağlantı (bridge.js); kurulmadıysa null
 * @param {() => Buffer} o.database   veritabanının anlık kopyası (bağlantı yokken telefonda gösterilir)
 */
function createPhone({ dir, call, ui, door, database, imagesDir, apk = () => null, relay = () => null, version = '0', name = os.hostname(), encrypt = (s) => s, decrypt = (s) => s, log = () => {}, onDevices = () => {}, port = PORT, host = '0.0.0.0', hold = HOLD_MS, wait = WAIT_MS }) {
  const file = () => path.join(dir(), 'telefon.json');
  const temp = () => path.join(dir(), 'telefon-gecici');
  const read = () => { try { const r = JSON.parse(fs.readFileSync(file(), 'utf8')); return { enabled: !!r.enabled, port: r.port || port, devices: Array.isArray(r.devices) ? r.devices : [] }; } catch (_) { return { enabled: false, port, devices: [] }; } };
  let reg = null;
  const save = () => {
    fs.mkdirSync(dir(), { recursive: true });
    fs.writeFileSync(file() + '.tmp', JSON.stringify(reg, null, 1));
    fs.renameSync(file() + '.tmp', file());
  };
  const R = () => reg || (reg = read());
  const keys = new Map(); // cihaz -> çözülmüş anahtar
  const keyOf = (d) => {
    if (!keys.has(d.id)) { try { keys.set(d.id, fromUrl(decrypt(d.key))); } catch (e) { log('telefon anahtarı okunamadı', d.id, e); return null; } }
    return keys.get(d.id);
  };
  const live = (d) => !d.removed;

  let server = null; let listening = 0; let sweeper = null; let built = null;
  let boot = crypto.randomBytes(8).toString('hex');
  let nonces = new Set();
  const imageToken = new Map(); // cihaz -> görsel adresi parçası (program her açılışta yeniler)

  // ---------------------------------------------------------------- değişiklik haberi
  let rev = 1; let log2 = []; const waiters = new Set();
  const changed = (by = null) => {
    rev += 1;
    log2.push({ rev, by });
    if (log2.length > 300) log2 = log2.slice(-200);
    for (const w of [...waiters]) if (w.device !== by) w.done();
    return rev;
  };
  // Verilen sürümden sonra bu telefonun kendisinden başkası bir şey değiştirdi mi?
  const foreign = (since, device) => since < (log2.length ? log2[0].rev - 1 : rev) || log2.some((c) => c.rev > since && c.by !== device);

  // ---------------------------------------------------------------- gelen / giden dosyalar
  const uploads = new Map(); // cihaz/numara -> { path, name, size, at }
  const outs = new Map();    // numara -> { path, name, size, device, at, web }
  const drop = (p) => { try { fs.rmSync(path.dirname(p), { recursive: true, force: true }); } catch (e) { log('geçici dosya silinemedi', e); } };
  const sweep = () => {
    const old = Date.now() - TEMP_MS;
    for (const map of [uploads, outs]) for (const [k, u] of map) if (u.at < old) { drop(u.path); map.delete(k); }
    for (const [q, j] of jobs) if (j.end && j.end < Date.now() - KEEP_MS) jobs.delete(q);
  };
  const part = (device, m) => {
    if (!/^[\w-]{8,64}$/.test(String(m.id || '')) || !(m.data instanceof Uint8Array) || !Number.isInteger(m.at) || m.at < 0) throw new UserError('Dosya parçası geçersiz.');
    const key = `${device.id}/${m.id}`;
    let u = uploads.get(key);
    if (!u) {
      const used = [...uploads].filter(([k]) => k.startsWith(device.id + '/')).reduce((a, [, x]) => a + x.size, 0);
      if (used > TEMP_MAX) throw new UserError('Telefondan gönderilen dosyalar çok yer tutuyor. Programı bilgisayarda kapatıp açın.');
      const p = path.join(temp(), crypto.randomUUID(), cleanName(m.name));
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, '');
      uploads.set(key, u = { path: p, name: path.basename(p), size: 0, at: Date.now() });
    }
    // Yanıtı kaybolan parça yeniden gelebilir: aynı yere yazılır, araya boşluk girmez
    if (m.at > u.size) throw new UserError('Dosya eksik geldi. Yeniden deneyin.');
    if (m.at + m.data.length > FILE_MAX) throw new UserError('Dosya çok büyük (1 GB üstü).');
    const f = fs.openSync(u.path, 'r+');
    try { fs.writeSync(f, m.data, 0, m.data.length, m.at); } finally { fs.closeSync(f); }
    u.size = Math.max(u.size, m.at + m.data.length);
    u.at = Date.now();
    return { size: u.size };
  };
  const TOKEN = /^telefon\/([\w-]{8,64})\//;
  /** Telefonun işlemlerinde "dosya seç" ve "kaydet" pencerelerinin karşılığı. Telefon yalnız kendi gönderdiği dosyayı gösterebilir. */
  const ioFor = (device, m) => {
    const made = [];
    const pathOf = (token) => {
      const id = (TOKEN.exec(String(token || '')) || [])[1];
      const u = id && uploads.get(`${device.id}/${id}`);
      if (!u) throw new UserError('Dosya telefondan gelmedi. Yeniden seçin.');
      return u.path;
    };
    return {
      phone: true, made, path: pathOf,
      open: async () => (Array.isArray(m.files) && m.files.length ? m.files.map(pathOf) : null),
      save: async (o) => {
        const p = path.join(temp(), crypto.randomUUID(), cleanName(o.defaultPath));
        fs.mkdirSync(path.dirname(p), { recursive: true });
        made.push(p);
        return p;
      },
      done() {},
    };
  };

  // ---------------------------------------------------------------- işlemler
  const jobs = new Map(); // cihaz/numara -> { promise, end }: yanıtı kaybolan istek yinelenirse işlem ikinci kez yapılmaz
  const start = (device, m) => {
    const key = `${device.id}/${m.q}`;
    if (jobs.has(key)) return jobs.get(key);
    const io = ioFor(device, m);
    const job = { end: 0 };
    jobs.set(key, job);
    job.promise = (async () => {
      const r = await call(m.kind, String(m.name || ''), m.args, io, device.id);
      // Telefonda çizilecek model: ekran için hafif kopya yeter
      const d = r.data;
      if (d && d.mesh && d.light && d.mesh.length > d.light.length) d.mesh = d.light;
      if (d && d.model && d.model.mesh && d.model.light && d.model.mesh.length > d.model.light.length) d.model.mesh = d.model.light;
      const files = r.ok ? io.made.filter((p) => fs.existsSync(p)).map((p) => {
        const id = crypto.randomBytes(16).toString('hex');
        const x = { path: p, name: path.basename(p), size: fs.statSync(p).size, device: device.id, at: Date.now(), web: !!m.web };
        outs.set(id, x);
        return { id, name: x.name, size: x.size, mime: mimeOf(x.name) };
      }) : [];
      return { ...r, ...(files.length ? { files } : {}) };
    })().catch((e) => { log('telefon işlemi', m.name, e); return { ok: false, error: 'Beklenmeyen bir hata oluştu. İşlem kaydedilmedi. Ayrıntı bilgisayardaki hata kaydına yazıldı.' }; })
      .finally(() => { job.end = Date.now(); });
    return job;
  };
  const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });
  const handlers = {
    async hello(device, m) {
      const label = String(m.device || '').replace(/[<>\x00-\x1f]/g, '').slice(0, 60);
      if (label && label !== device.name) { device.name = label; save(); onDevices(); }
      if (!imageToken.has(device.id)) imageToken.set(device.id, crypto.randomBytes(12).toString('hex'));
      return { rev, version, name, ui: ui().hash, images: imageToken.get(device.id), shell: apk() ? SHELL : 0, a: (await addresses()).map((x) => `${x}:${listening}`), r: (relay() || {}).host || null };
    },
    async call(device, m) {
      if (!/^[\w-]{8,64}$/.test(String(m.q || '')) || !['api', 'sys'].includes(m.kind)) throw new UserError('İstek geçersiz.');
      const job = start(device, m);
      const r = await Promise.race([job.promise, sleep(hold).then(() => null)]);
      return r ? { r, rev } : { pending: true, rev };
    },
    async wait(device, m) {
      const since = Number(m.rev) || 0;
      if (!foreign(since, device.id)) {
        await new Promise((resolve) => {
          const w = { device: device.id, done: () => { clearTimeout(t); waiters.delete(w); resolve(); } };
          const t = setTimeout(() => w.done(), wait);
          waiters.add(w);
        });
      }
      return { rev, foreign: foreign(since, device.id) };
    },
    part: async (device, m) => part(device, m),
    async read(device, m) {
      const o = outs.get(String(m.id || ''));
      if (!o || o.device !== device.id) throw new UserError('Dosyanın süresi doldu. Yeniden indirin.');
      const at = Number(m.at) || 0; const len = Math.min(1024 * 1024, Math.max(0, o.size - at));
      const data = Buffer.alloc(len);
      const f = fs.openSync(o.path, 'r');
      try { fs.readSync(f, data, 0, len, at); } finally { fs.closeSync(f); }
      return { data, size: o.size };
    },
    async database() { const at = rev; return { gz: await gzip(database(), { level: 4 }), rev: at }; }, // sıkıştırılırken yapılan kayıt bu kopyada yok
    async ui() { return { gz: ui().gz, hash: ui().hash }; },
    // Görsel de şifreli gider: ne ağdaki başkası ne de aracı sunucu görebilir
    async image(device, m) {
      const n = String(m.n || '');
      if (!/^[\w-]+\.(png|jpe?g|webp)$/i.test(n) || !fs.existsSync(path.join(imagesDir(), n))) throw new UserError('Görsel bulunamadı.');
      return { data: fs.readFileSync(path.join(imagesDir(), n)), type: mimeOf(n) };
    },
    async images() { try { return { list: fs.readdirSync(imagesDir()).filter((n) => /^[\w-]+\.(png|jpe?g|webp)$/i.test(n)) }; } catch (_) { return { list: [] }; } },
  };

  // ---------------------------------------------------------------- web sunucusu
  const send = (res, status, body = '', type = 'text/plain; charset=utf-8', extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  };
  const stream = (res, p, type, extra = {}) => {
    const size = fs.statSync(p).size;
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', ...extra });
    fs.createReadStream(p).on('error', () => res.destroy()).pipe(res);
  };
  const body = (req) => new Promise((resolve, reject) => {
    const chunks = []; let n = 0;
    req.on('data', (c) => { n += c.length; if (n > BODY_MAX) { reject(new Error('çok büyük')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    req.on('error', reject);
  });
  async function secure(req, res, id) {
    const device = R().devices.find((d) => d.id === id);
    const key = device && keyOf(device);
    if (!key) { req.resume(); send(res, 404); return; }
    const raw = await body(req);
    const m = open(raw, key);
    if (!m || typeof m !== 'object') { send(res, 403); return; }
    const nonce = toB64(raw.subarray(0, 24));
    // Listeler şifrelenmeden önce sıkıştırılır (şifreli veri yolda sıkışmaz); dosya ve görsel zaten sıkışıktır
    const reply = async (o) => {
      let x = o;
      if (m.z && !o.data && !o.gz) { const p = pack(o); if (p.length > 1024) x = { z: await gzip(p, { level: 4 }) }; }
      send(res, 200, Buffer.from(seal({ re: nonce, boot, ...x }, key)), 'application/octet-stream');
    };
    if (device.removed) { await reply({ removed: true }); return; }
    // Yakalanmış bir isteğin yeniden gönderilmesi işlemi yinelemesin: her istek numarası bir kez geçerlidir
    if (m.boot !== boot) { await reply({ again: true }); return; }
    if (nonces.has(nonce)) { send(res, 403); return; }
    nonces.add(nonce);
    if (nonces.size > NONCES_MAX) { nonces = new Set(); boot = crypto.randomBytes(8).toString('hex'); }
    const first = !device.seen;
    device.seen = Date.now();
    if (first) { save(); onDevices(); }
    const fn = Object.prototype.hasOwnProperty.call(handlers, m.t) ? handlers[m.t] : null;
    let r;
    try { if (!fn) throw new UserError('Bilinmeyen istek.'); r = await fn(device, m); } catch (e) {
      if (!(e instanceof UserError)) log('telefon isteği', m.t, e);
      r = { error: e instanceof UserError ? e.message : 'Bilgisayarda beklenmeyen bir hata oluştu.' };
    }
    await reply(r);
  }
  // iPhone ekranları her açılışta yeniden indirmesin: dosyaların adresinde sürüm vardır, telefon onları saklar
  const pageOf = new Map();
  const page = () => {
    const { hash, files } = ui();
    if (!pageOf.has(hash)) { pageOf.clear(); pageOf.set(hash, String(files.get('index.html')).replace(/(<(?:script|link|img)\b[^>]*?\b(?:src|href)=")(?=[\w-][\w./-]*")/g, `$1v${hash}/`)); }
    return pageOf.get(hash);
  };
  const pages = () => built || (built = { door: door() });
  async function route(req, res) {
    const url = new URL(req.url, 'http://x');
    let p;
    try { p = decodeURIComponent(url.pathname); } catch (_) { send(res, 400); return; }
    const k = /^\/k\/([a-f0-9]{16})$/.exec(p);
    if (k) { if (req.method !== 'POST') { send(res, 405); return; } await secure(req, res, k[1]); return; }
    if (req.method !== 'GET' && req.method !== 'HEAD') { send(res, 405); return; }
    const html = { 'Content-Security-Policy': require('./phoneui').PAGE_CSP };
    if (p === '/') { send(res, 200, pages().door.get('giris.html'), MIME.html, html); return; }
    if (p === '/app' || p === '/app/') { send(res, 302, '', undefined, { Location: '/app/index.html' }); return; }
    if (p === '/katman.apk') {
      const a = apk();
      if (!a) { send(res, 404, 'Android uygulaması bu kurulumda bulunamadı.'); return; }
      stream(res, a, MIME.apk, { 'Content-Disposition': 'attachment; filename="Katman.apk"' });
      return;
    }
    if (p === '/app/index.html') { send(res, 200, page(), MIME.html, html); return; }
    // iPhone'un ekranları saklanan kopyadan açan dosyası; giriş sayfasını da kapsadığı ayrıca bildirilmelidir
    if (p === '/app/sw.js') { send(res, 200, ui().files.get('sw.js'), MIME.js, { 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }); return; }
    const app = /^\/app\/(?:v([a-f0-9]{16})\/)?(.+)$/.exec(p);
    if (app && !/\.html$/.test(app[2]) && ui().files.has(app[2])) { send(res, 200, ui().files.get(app[2]), mimeOf(app[2]), { 'Cache-Control': app[1] === ui().hash ? 'public, max-age=31536000, immutable' : 'no-cache' }); return; }
    if (pages().door.has(p.slice(1))) { send(res, 200, pages().door.get(p.slice(1)), mimeOf(p)); return; }
    if (['/nacl.js', '/link.js', '/icon.png', '/logo.png'].includes(p) && ui().files.has(p.slice(1))) { send(res, 200, ui().files.get(p.slice(1)), mimeOf(p)); return; }
    // Görseller: adresin içindeki parçayı yalnız eşleşmiş telefon bilir
    const g = /^\/g\/([a-f0-9]{24})\/([\w-]+\.(?:png|jpe?g|webp))$/i.exec(p);
    if (g) {
      const f = path.join(imagesDir(), g[2]);
      if (![...imageToken.values()].includes(g[1]) || !fs.existsSync(f)) { send(res, 404); return; }
      stream(res, f, mimeOf(g[2]), { 'Cache-Control': 'private, max-age=604800, immutable' });
      return;
    }
    // iPhone'un indireceği hazır dosya: tahmin edilemeyen adres, kısa ömürlü
    const i = /^\/i\/([a-f0-9]{32})\//.exec(p);
    const o = i && outs.get(i[1]);
    if (o && o.web && o.at > Date.now() - KEEP_MS) {
      stream(res, o.path, mimeOf(o.name), { 'Content-Disposition': `${/\.pdf$/i.test(o.name) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(o.name)}` });
      return;
    }
    send(res, 404, 'Bulunamadı.');
  }

  const listen = (p) => new Promise((resolve, reject) => {
    const s = http.createServer((req, res) => { route(req, res).catch((e) => { if (e.message !== 'çok büyük') log('telefon sunucusu', e); if (!res.headersSent) { try { send(res, 500); } catch (_) { /* bağlantı kapandı */ } } else res.destroy(); }); });
    s.maxConnections = 100; s.headersTimeout = 15000; s.requestTimeout = 180000;
    s.keepAliveTimeout = 330000; // telefon açtığı bağlantıyı yeniden kullanır; her istekte baştan bağlanmak yavaştır (Android 5 dk saklar)
    s.once('error', reject);
    s.listen(p, host, () => { s.off('error', reject); s.on('error', (e) => log('telefon sunucusu', e)); resolve(s); });
  });
  async function begin() {
    if (server) return;
    ui(); // eksik dosya varsa şimdi anlaşılsın
    fs.rmSync(temp(), { recursive: true, force: true }); // önceki çalışmadan kalan geçici dosyalar
    const from = R().port;
    for (let i = 0; !server; i++) {
      try { server = await listen(from ? from + i : 0); } catch (e) { if (!['EADDRINUSE', 'EACCES'].includes(e.code) || i >= 9) throw e.code === 'EADDRINUSE' ? new UserError('Telefon bağlantısı açılamadı: gereken bağlantı noktası başka bir programda. Bilgisayarı yeniden başlatıp deneyin.') : e; }
    }
    listening = server.address().port;
    if (from && listening !== R().port) { R().port = listening; save(); }
    sweeper = setInterval(sweep, 60000);
    if (sweeper.unref) sweeper.unref();
  }
  async function stop() {
    clearInterval(sweeper);
    for (const w of [...waiters]) w.done();
    const s = server; server = null; listening = 0;
    if (s) { s.closeAllConnections(); await new Promise((r) => { s.close(r); }); }
    try { fs.rmSync(temp(), { recursive: true, force: true }); } catch (_) { /* dosya kullanımda: sonraki açılışta silinir */ }
    uploads.clear(); outs.clear();
  }
  const prune = () => {
    const keep = R().devices.filter((d) => d.seen || d.created > Date.now() - PAIR_MS);
    if (keep.length !== R().devices.length) { R().devices = keep; save(); }
  };
  const online = (d) => [...waiters].some((w) => w.device === d.id) || (d.seen || 0) > Date.now() - 45000;

  return {
    changed,
    get rev() { return rev; },
    get port() { return listening; },
    /** Program açılırken: kullanıcı açtıysa bağlantıyı başlatır. */
    async resume() { if (R().enabled) await begin(); },
    async enable() { R().enabled = true; save(); await begin(); },
    stop,
    async status() {
      prune();
      return { on: !!server, enabled: R().enabled, port: listening, addresses: await addresses(), apk: !!apk(), name, relay: relay(), devices: R().devices.filter((d) => live(d) && d.seen).map((d) => ({ id: d.id, name: d.name || 'Telefon', seen: d.seen, created: d.created, online: !!server && online(d) })) };
    },
    /** Yeni telefon için QR kodu. Bağlantı kapalıysa açar. */
    async add() {
      await this.enable();
      prune();
      const key = toUrl(new Uint8Array(crypto.randomBytes(32)));
      const d = { id: crypto.randomBytes(8).toString('hex'), key: encrypt(key), name: null, created: Date.now(), seen: null };
      R().devices.push(d);
      save();
      const list = await addresses();
      if (!list.length) throw new UserError('Bilgisayar bir ağa bağlı değil. Wi-Fi veya kabloyla modeme bağlanıp yeniden deneyin.');
      // Aracı bağlıysa QR onun adresini açar: iPhone sayfası hangi adresten açıldıysa hep oraya bağlanır
      const far = relay();
      const base = far && far.on ? `https://${far.host}` : `http://${list[0]}:${listening}`;
      return { id: d.id, far: !!(far && far.on), url: `${base}/#d=${d.id}&k=${key}&a=${list.map((x) => `${x}:${listening}`).join(',')}${far ? `&r=${far.host}` : ''}` };
    },
    /** Telefon bir daha kayıtlara ulaşamaz; bağlanmayı denediğinde kendi kopyasını da siler. */
    remove(id) {
      const d = R().devices.find((x) => x.id === id);
      if (!d) throw new UserError('Telefon bulunamadı.');
      d.removed = Date.now();
      imageToken.delete(id);
      for (const w of [...waiters]) if (w.device === id) w.done();
      R().devices = R().devices.filter((x) => !x.removed || x.removed > Date.now() - 180 * 86400000);
      save();
    },
    async off() { R().enabled = false; save(); await stop(); },
  };
}

module.exports = { createPhone, addresses, PORT };
