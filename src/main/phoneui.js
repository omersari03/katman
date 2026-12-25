'use strict';
// Telefona giden arayüz: programın kendi ekranları (src/renderer) + telefon düzeni ve köprüsü (src/phone).
// Tek kaynak vardır; bilgisayardaki program güncellenince telefon da yeni ekranları kendiliğinden alır.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { pack } = require('../phone/link');

const RENDERER = path.join(__dirname, '../renderer');
const PHONE = path.join(__dirname, '../phone');
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

const PAGE_CSP = `${CSP}; frame-ancestors 'none'`; // başlıkla gönderilen; frame-ancestors sayfanın içine yazılamaz

const walk = (dir, base = '') => fs.readdirSync(path.join(dir, base), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(dir, `${base}${e.name}/`) : [`${base}${e.name}`]));

/** Bağlantı yokken telefonda çalışan, yalnız okuyan kayıt motoru: bilgisayardaki iş kuralları dosyalarının aynısı. */
function engineSource() {
  const skip = new Set(['./threemf', './step']); // model dosyası okumak yalnız bilgisayarda
  const defs = new Map();
  const add = (id) => {
    if (defs.has(id) || skip.has(id)) return;
    const file = path.join(__dirname, id.endsWith('.json') ? id : `${id}.js`);
    const src = fs.readFileSync(file, 'utf8');
    if (id.endsWith('.json')) { defs.set(id, `module.exports = ${JSON.stringify(JSON.parse(src))};`); return; }
    defs.set(id, src);
    for (const m of src.matchAll(/require\('(\.\/[\w.-]+)'\)/g)) add(m[1]);
  };
  add('./db'); add('./services');
  const sql = fs.readFileSync(require.resolve('sql.js'), 'utf8');
  const mods = [...defs].map(([id, src]) => `${JSON.stringify(id)}: function (module, exports, require) {\n${src}\n}`);
  return `(function () {
const defs = {\n${mods.join(',\n')},\n"sql.js": function (module, exports, require) {\n${sql}\n}\n};
let wasm = null;
const none = (what) => () => { throw new Error(what + ' yalnız bilgisayarda yapılır.'); };
const shims = {
  fs: { readFileSync: () => wasm, existsSync: () => false },
  path: { join: (...a) => a.join('/'), dirname: () => '', basename: (p) => String(p).split(/[\\\\/]/).pop() },
};
const cache = {};
const load = (id) => {
  if (shims[id]) return shims[id];
  if (!defs[id]) return new Proxy({}, { get: () => none('Bu işlem') });
  if (!cache[id]) { const m = cache[id] = { exports: {} }; const r = (x) => load(x); r.resolve = (x) => x; defs[id](m, m.exports, r); }
  return cache[id].exports;
};
/** Kayıtların kopyasını açar; kopyaya yazılamaz (PRAGMA query_only). */
window.KatmanEngine = async (bytes, wasmBytes) => {
  wasm = wasmBytes;
  const db = await load('./db').Database.openBytes(bytes);
  db.db.run('PRAGMA query_only = ON;');
  const api = load('./services').createServices(db);
  // İşlemi bütün kurallarıyla dener ve geri alır: bekletilecek sipariş hatalıysa hemen anlaşılır, kopya değişmez
  const check = (name, args) => {
    db.db.run('PRAGMA query_only = OFF; BEGIN IMMEDIATE;'); db.inTx = true;
    try { return api[name](args); } finally { db.db.run('ROLLBACK; PRAGMA query_only = ON;'); db.inTx = false; }
  };
  return { api, check, UserError: load('./services').UserError, close: () => db.close() };
};
})();\n`;
}

/** index.html'in telefon hâli: ekran ölçüsü, telefon stili ve köprüsü eklenir. */
function phoneHtml() {
  let h = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
  const put = (re, to) => { if (!re.test(h)) throw new Error('index.html beklenen biçimde değil: ' + re); h = h.replace(re, to); };
  put(/<meta http-equiv="Content-Security-Policy"[^>]*>/, `<meta http-equiv="Content-Security-Policy" content="${CSP}">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="default">
  <meta name="theme-color" content="#F6F5FB">
  <meta name="format-detection" content="telephone=no">
  <link rel="apple-touch-icon" href="icon.png">`);
  put(/<link rel="stylesheet" href="app\.css">/, '<link rel="stylesheet" href="app.css">\n  <link rel="stylesheet" href="phone.css">');
  put(/<script src="js\/core\.js"><\/script>/, '<script src="nacl.js"></script>\n  <script src="link.js"></script>\n  <script src="phone.js"></script>\n  <script src="js/core.js"></script>');
  return h;
}

/**
 * @param {{ icon: string|Buffer, logo: string }} o  program simgesi (yol veya PNG) ve logosu (yol)
 * @returns {{ hash: string, files: Map<string, Buffer>, gz: Buffer }}
 */
function buildUi({ icon, logo }) {
  const files = new Map();
  for (const f of walk(RENDERER)) if (f !== 'index.html') files.set(f, fs.readFileSync(path.join(RENDERER, f)));
  for (const f of ['link.js', 'phone.js', 'phone.css']) files.set(f, fs.readFileSync(path.join(PHONE, f)));
  for (const [n, d] of doorFiles()) files.set(n, d); // iPhone'da simge bu sayfayı açar; bağlantı yokken de bulunmalı
  files.set('sw.js', Buffer.from(fs.readFileSync(path.join(PHONE, 'sw.js'), 'utf8').replace("'@@CSP@@'", () => JSON.stringify(PAGE_CSP))));
  files.set('index.html', Buffer.from(phoneHtml()));
  files.set('nacl.js', fs.readFileSync(path.join(path.dirname(require.resolve('tweetnacl')), 'nacl-fast.min.js')));
  files.set('icon.png', Buffer.isBuffer(icon) ? icon : fs.readFileSync(icon));
  files.set('logo.png', fs.readFileSync(logo));
  files.set('engine.js', Buffer.from(engineSource()));
  files.set('sql-wasm.wasm', fs.readFileSync(path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm')));
  const hash = crypto.createHash('sha256');
  for (const [n, b] of [...files].sort((a, b) => (a[0] < b[0] ? -1 : 1))) hash.update(n).update('\0').update(b);
  return { hash: hash.digest('hex').slice(0, 16), files, gz: zlib.gzipSync(pack([...files].map(([p, d]) => ({ p, d })))) };
}

/** Bağlantı (QR) sayfası; adresi bilen herkes açabilir, içinde hiçbir kayıt yoktur. */
const doorFiles = () => new Map([['giris.html', 'giris.html'], ['giris.js', 'giris.js'], ['giris.css', 'giris.css']].map(([n, f]) => [n, fs.readFileSync(path.join(PHONE, f))]));

module.exports = { buildUi, doorFiles, PAGE_CSP };
