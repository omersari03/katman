'use strict';
// Telefon testlerinin ortak parçaları: gerçek bilgisayar sunucusu (pc) ve phone.js'i çalıştıran sahte telefonlar.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { createPhone } = require('../src/main/phone');
const { buildUi, doorFiles } = require('../src/main/phoneui');
const { Database } = require('../src/main/db');
const { createServices, UserError } = require('../src/main/services');
const link = require('../src/phone/link');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ui = buildUi({ icon: path.join(ROOT, 'assets/icon.png'), logo: path.join(ROOT, 'assets/logo.png') });
const later = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what) => { for (let i = 0; i < 300; i++) { if (await fn()) return; await later(10); } assert.fail(`${what} olmadı`); };

async function pc(t, { orders = 0 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-hiz-'));
  const db = await Database.open(null);
  const api = createServices(db);
  for (let i = 0; i < orders; i++) api['orders.create']({ customer: { first_name: `Müşteri ${i}`, phone: `0555000${1000 + i}` }, items: [{ name: 'Vazo', qty: 1, unit_price_kurus: 1000 }] });
  let phone; let actor = null; const calls = [];
  db.save = () => { if (phone) phone.changed(actor); };
  const call = async (kind, name, args, io, by) => {
    calls.push(name); actor = by;
    try { return { ok: true, data: api[name](args) }; } catch (e) { if (e instanceof UserError) return { ok: false, error: e.message }; throw e; } finally { actor = null; }
  };
  phone = createPhone({ dir: () => dir, call, ui: () => ui, door: doorFiles, database: () => db.exportBytes(), imagesDir: () => dir, version: '9.9.9', name: 'ATOLYE', port: 0, host: '127.0.0.1', apk: () => __filename });
  t.after(async () => { await phone.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const pair = link.readPairing((await phone.add()).url);
  return { api, db, phone, calls, pair, base: `http://127.0.0.1:${phone.port}` };
}

/** phone.js'i sahte sayfada açar; bilgisayar gerçek sunucudur. shape(box, st): telefona özel parçalar. */
function open_(s, mem, shape) {
  const files = new Map(); const on = {}; const toasts = []; let changed = 0; const net = []; const st = { down: false, gate: null, warm: 0, ui: ui.hash, shared: '[]', state: 'visible', reloads: 0, tick: null };
  if (!mem.has('katman.telefon')) mem.set('katman.telefon', JSON.stringify({ d: s.pair.d, k: s.pair.k, a: ['10.0.0.1:1'] }));
  const node = () => ({ classList: { add() {}, toggle() {} }, style: {}, dataset: {}, prepend() {}, remove() {}, appendChild() {}, querySelector: () => null });
  const document = { documentElement: node(), body: null, head: node(), createElement: node, getElementById: node, querySelector: () => null, querySelectorAll: () => [], addEventListener: (e, f) => { on[e] = f; }, get visibilityState() { return st.state; }, activeElement: null };
  const post = async (url, body) => {
    if (st.down) throw new Error('ağ yok');
    if (st.hang) await new Promise(() => {});
    const m = link.open(new Uint8Array(body), link.fromUrl(s.pair.k)); net.push(m.t === 'call' ? m.name : m.t);
    const r = await fetch(url.replace(/^(http:\/\/[^/]+)?(?=\/)/, s.base), { method: 'POST', body }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
  };
  const engine = {};
  vm.runInNewContext(ui.files.get('engine.js').toString(), { window: engine, console, crypto: globalThis.crypto, TextEncoder, TextDecoder, Intl, URL, setTimeout, clearTimeout, WebAssembly, performance });
  const wasm = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  const box = {
    document, console: { warn() {}, error() {} }, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout, setInterval: (f) => { st.tick = f; return 0; }, clearInterval() {}, crypto: globalThis.crypto, URLSearchParams, AbortController, structuredClone, history: { length: 1 }, navigator: { userAgent: '' }, innerWidth: 400, innerHeight: 800,
    fetch: async (u) => (u.startsWith('/paylasilan/') ? { ok: await st.file } : { ok: u === 'sql-wasm.wasm', arrayBuffer: async () => new Uint8Array(wasm).slice().buffer }),
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
    location: { hash: '', replace: (u) => { st.left = u; }, reload() { st.reloads += 1; }, protocol: 'https:' }, addEventListener() {}, requestAnimationFrame() {}, MutationObserver: class { observe() {} },
    KatmanEngine: async (...a) => { await st.gate; const e = await engine.KatmanEngine(...a); setTimeout(() => { st.warm += 1; }, 0); return e; },
    L: { today: () => '2026-12-20', state: { cart: { items: [] } }, toast: (m) => toasts.push(m) },
  };
  box.window = box.self = box;
  vm.createContext(box);
  shape(box, { st, files, post });
  vm.runInContext(read('src/phone/phone.js'), box);
  box.lume.onDataChanged(() => { changed += 1; });
  return { share: () => box.katmanShared(), api: box.lume.api, net, st, mem, toasts, files, seen: () => JSON.parse(mem.get('katman.telefon')), held: () => JSON.parse(mem.get('katman.bekleyen') || '[]'), get changed() { return changed; }, wake: () => on.visibilitychange(), hide: () => { st.state = 'hidden'; on.visibilitychange(); st.state = 'visible'; } };
}

/** Android uygulaması: kabuk (KatmanNative) taklididir. */
const android = (s, mem = new Map()) => open_(s, mem, (box, { st, files, post }) => Object.assign(box, {
    KatmanNative: { level: () => 3, device: () => 'Deneme', uiHash: () => st.ui, images: () => '[]', imageBase() {}, clearAll() {}, theme() {}, shared: () => { const s = st.shared; st.shared = '[]'; return s; } },
    KatmanLink: { ...link, nativePost: () => post, nativeScan: async () => [], installUi: async () => { st.ui = 'yeni'; return 'yeni'; }, diskOf: () => ({ put: async (p, b) => files.set(p, b), get: async (p) => files.get(p) || null, images: async () => [], uiHash: async () => st.ui, clear: async () => {} }) },
}));

/** iPhone'un ana ekran uygulamasındaki depo: Cache Storage ve ekranları oradan açan sw.js (ikisi de telefon kapanınca kalır). */
function depot(s) {
  const HOST = 'https://a.b.workers.dev';
  const all = new Map(); const d = { all, down: false, full: false, sw: null, registered: null, asked: [] };
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, HOST).pathname;
  const cache = (m) => ({
    match: async (r) => (m.has(key(r)) ? new Response(m.get(key(r))) : undefined),
    put: async (r, res) => { const b = Buffer.from(await res.arrayBuffer()); if (d.full) throw new Error('yer yok'); m.set(key(r), b); },
    keys: async () => [...m.keys()].map((p) => ({ url: HOST + p })),
  });
  d.caches = { open: async (n) => { if (!all.has(n)) all.set(n, new Map()); return cache(all.get(n)); }, keys: async () => [...all.keys()], delete: async (n) => all.delete(n) };
  const net = async (p) => { if (d.down) throw new TypeError('ağ yok'); d.asked.push(p); return fetch(s.base + p); };
  d.register = async (url, { scope }) => {
    const r = await net(url);
    assert.equal(r.status, 200);
    assert.ok(new URL(scope, HOST).pathname.startsWith(new URL('.', HOST + url).pathname) || r.headers.get('service-worker-allowed') === scope, 'tarayıcı bu kapsamı kabul etmez');
    const on = {};
    vm.runInNewContext(await r.text(), { self: { addEventListener: (e, f) => { on[e] = f; }, location: { origin: HOST }, skipWaiting() {}, clients: { claim() {} } }, caches: d.caches, URL, Response, fetch: (req) => net(new URL(req.url).pathname) });
    d.sw = on; d.registered = scope;
  };
  /** Tarayıcının bir adresi istemesi: önce sw.js'e sorulur, o karışmazsa ağa gidilir. */
  d.get = async (p, { mode = 'no-cors', method = 'GET' } = {}) => {
    let reply = null;
    if (d.sw) d.sw.fetch({ request: { url: HOST + p, method, mode }, respondWith: (x) => { reply = x; } });
    return reply || net(p);
  };
  return d;
}
/** iPhone: link.js'in gerçek depolama koduyla. tab: ana ekrana eklenmemiş sekme; insecure: ev ağı adresi (http). */
const iphone = (s, mem, d, { tab = false, insecure = false, cached = false } = {}) => open_(s, mem, (box, { st, post }) => {
  Object.assign(box, { TextEncoder, TextDecoder, Blob, Response, DecompressionStream, btoa, atob, URL, caches: insecure ? undefined : d.caches, isSecureContext: !insecure, matchMedia: () => ({ matches: false }) });
  box.navigator = { userAgent: 'iPhone', standalone: !tab, serviceWorker: insecure ? undefined : { register: d.register } };
  box.document.currentScript = { src: `https://a.b.workers.dev/app/${cached ? '' : `v${ui.hash}/`}phone.js` };
  box.fetch = async (u, o = {}) => {
    if (o.method === 'POST') { st.down = d.down; const r = await post(u, o.body); return { status: r.status, arrayBuffer: async () => r.bytes.buffer }; }
    return d.get(u.startsWith('/') ? u : `/app/${u}`);
  };
  vm.runInContext(ui.files.get('nacl.js').toString(), box);
  vm.runInContext(read('src/phone/link.js'), box);
});

module.exports = { ROOT, ui, read, later, until, pc, android, iphone, depot };
