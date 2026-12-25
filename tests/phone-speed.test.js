'use strict';
// Sürüm 0.28.0 — telefon: sıkıştırılmış yanıt, saklanan sorular, telefondaki kopyadan okuma, bağlantı yokken alınan sipariş.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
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
const until = async (fn, what) => { for (let i = 0; i < 200; i++) { if (fn()) return; await later(10); } assert.fail(`${what} olmadı`); };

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

test('uzun liste sıkıştırılarak gelir ve bozulmaz; eski telefon sıkıştırılmamış yanıt alır', async (t) => {
  const s = await pc(t, { orders: 60 });
  let size = 0;
  const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body }); const bytes = new Uint8Array(await r.arrayBuffer()); size = bytes.length; return { status: r.status, bytes }; };
  const c = link.createClient({ device: s.pair.d, key: s.pair.k, post });
  const m = await c.raw(s.base, { t: 'call', q: crypto.randomUUID(), kind: 'api', name: 'orders.list', args: {} });
  assert.equal(JSON.stringify(m.r.data), JSON.stringify(s.api['orders.list']({})));
  const plain = JSON.stringify(m.r.data).length;
  assert.ok(size < plain / 4, `${size} bayt, sıkıştırılmamışı ${plain}`);
  // 0.27 telefonu "z" göndermez: yanıtın içinde sıkıştırılmış alan olmamalı
  const key = link.fromUrl(s.pair.k);
  const old = link.open((await post(`${s.base}/k/${s.pair.d}`, link.seal({ t: 'call', q: crypto.randomUUID(), kind: 'api', name: 'orders.list', args: {}, boot: c.boot }, key))).bytes, key);
  assert.equal(old.z, undefined);
  assert.equal(old.r.data.length, 60);
});

test('açık bağlantı yeniden kullanılır (her istekte baştan bağlanılmaz)', async (t) => {
  const s = await pc(t);
  const http = require('node:http');
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  t.after(() => agent.destroy());
  const ports = new Set(); let keep = '';
  const post = (url, body) => new Promise((ok, no) => {
    const r = http.request(url, { method: 'POST', agent, headers: { 'Content-Length': body.length } }, (res) => { const b = []; keep = res.headers['keep-alive']; ports.add(res.socket.localPort); res.on('data', (x) => b.push(x)); res.on('end', () => ok({ status: res.statusCode, bytes: new Uint8Array(Buffer.concat(b)) })); });
    r.on('error', no); r.end(Buffer.from(body));
  });
  const c = link.createClient({ device: s.pair.d, key: s.pair.k, post });
  for (let i = 0; i < 4; i++) await c.raw(s.base, { t: 'hello' });
  assert.equal(ports.size, 1);
  assert.ok(Number(/timeout=(\d+)/.exec(keep)[1]) >= 300, `sunucu bağlantıyı ${keep} sonra kapatıyor`);
});

test('telefonda saklanan yanıt yalnız kayıtlar değişmediyse kullanılır; soranlar birbirinin verisini değiştiremez', async () => {
  let at = 'a'; let n = 0;
  const get = link.createCache(() => at, 2);
  const ask = async () => ({ ok: true, data: [++n] });
  const [x, y] = await Promise.all([get('k', ask), get('k', ask)]);
  x.data.push('bozuk');
  assert.deepEqual([y.data, (await get('k', ask)).data, n], [[1], [1], 1], 'aynı anda ve art arda sorulan tek istek olur');
  at = 'b';
  assert.deepEqual((await get('k', ask)).data, [2], 'kayıt değişti: yeniden sorulur');
  // Soru sorulduktan sonra kayıt değiştiyse yanıt eskidir, saklanmaz
  await get('eski', async () => { at = 'c'; return ask(); });
  assert.deepEqual((await get('eski', ask)).data, [4]);
  at = null;
  await get('k', ask); await get('k', ask);
  assert.equal(n, 6, 'bağlantı yokken saklanmaz');
  at = 'd';
  await assert.rejects(get('h', async () => { throw new Error('koptu'); }));
  assert.equal((await get('h', async () => ({ ok: false, error: 'x' }))).ok, false);
  assert.equal((await get('h', ask)).ok, true, 'hatalı yanıt saklanmaz');
});

test('okuma sayılan işlemlerin hiçbiri kayıt değiştirmez; hepsi gerçekten vardır', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const f = api['filaments.save']({ name: 'Siyah', material: 'PLA', color_hex: '#111111', price_kurus: 50000, spool_g: 1000, stock_g: 500 });
  const p = api['products.save']({ name: 'Vazo', price_kurus: 5000, weight_g: 20, print_minutes: 60, filament_id: f.id });
  const pr = api['printers.save']({ name: 'P1' });
  const o = api['orders.create']({ customer: { first_name: 'Ayşe', phone: '05551112233' }, items: [{ product_id: p.id, name: 'Vazo', qty: 1, unit_price_kurus: 5000 }] });
  const reads = Object.keys(api).filter((k) => link.READS.test(k));
  assert.ok(reads.length > 45, `${reads.length} okuma işlemi`);
  for (const w of ['orders.create', 'settings.set', 'products.calc', 'production.assignPlates', 'jobs.start', 'printerCatalog.import', 'market.saveConfig', 'printers.setStatus']) assert.equal(link.READS.test(w), false, w);
  db.db.run('PRAGMA query_only = ON;');
  const range = { from: '2026-01-01', to: '2026-12-31', year: 2026 };
  const ids = { product_id: p.id, order_id: o.id, printer_id: pr.id, filament_id: f.id, account_id: 1, item_id: 1, market: 'trendyol', type: 'ozet', items: [], ...range };
  for (const name of reads) {
    const id = { printers: pr.id, products: p.id, orders: o.id, customers: 1, filaments: f.id, accounts: 1, printerCatalog: 1 }[name.split('.')[0]];
    for (const args of [{ ...ids, id }, id]) {
      try { api[name](args); } catch (e) { assert.doesNotMatch(String(e.message || e), /readonly database/, `${name} kayıt yazmaya çalışıyor`); }
    }
  }
});

test('iPhone ekran dosyalarını bir kez indirir: adreste sürüm vardır; Android paketinde adresler yalındır', async (t) => {
  const s = await pc(t);
  const get = async (p) => { const r = await fetch(s.base + p); return { status: r.status, cache: r.headers.get('cache-control'), text: await r.text() }; };
  const page = await get('/app/index.html');
  assert.equal(page.cache, 'no-store');
  const refs = [...page.text.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 20);
  for (const r of refs) {
    assert.ok(r.startsWith(`v${ui.hash}/`), r);
    const f = await get('/app/' + r);
    assert.equal(f.status, 200, r); assert.match(f.cache, /immutable/, r);
  }
  assert.equal((await get('/app/v0123456789abcdef/js/core.js')).cache, 'no-cache', 'başka sürümün adresi saklanmaz');
  assert.equal((await get(`/app/v${ui.hash}/index.html`)).status, 404);
  assert.match(ui.files.get('index.html').toString(), /<script src="phone\.js">/);
  // Aracı sunucu ve bilgisayardaki köprü bu adresleri geçirir
  for (const src of ['src/main/bridge.js', 'src/kopru/worker.mjs']) assert.match(read(src), /app\\\/\[\\w\.\/-\]\+/);
});

test('Android kabuğu ile bilgisayarın bildirdiği kabuk sürümü aynıdır; kısayollar programda olan sayfalara gider', () => {
  const java = read('telefon/android/java/tr/katman/telefon/MainActivity.java');
  assert.equal(/int level\(\) \{ return (\d+); \}/.exec(java)[1], /const SHELL = (\d+)/.exec(read('src/main/phone.js'))[1]);
  const pages = [...read('telefon/android/res/xml/kisayollar.xml').matchAll(/katman:\/\/git\/([\w-]+)"/g)].map((m) => m[1]);
  assert.equal(/PAGE = Pattern\.compile\("([^"]+)"\)/.exec(java)[1], pages.join('|'));
  for (const p of pages) assert.match(read('src/renderer/js/app.js'), new RegExp(`'${p}'`));
  assert.match(java, /"content"\.equals\(u\.getScheme\(\)\)/, 'paylaşılan dosyada yalnız izin verilen içerik okunur');
});

/** phone.js'i Android kabuğu taklidiyle açar; bilgisayar gerçek sunucudur. */
function android(s, mem = new Map()) {
  const files = new Map(); const on = {}; const toasts = []; let changed = 0; const net = []; const st = { down: false, gate: null, warm: 0, ui: ui.hash, shared: '[]', reloads: 0, tick: null };
  if (!mem.has('katman.telefon')) mem.set('katman.telefon', JSON.stringify({ d: s.pair.d, k: s.pair.k, a: ['10.0.0.1:1'] }));
  const node = () => ({ classList: { add() {}, toggle() {} }, style: {}, dataset: {}, prepend() {}, remove() {}, appendChild() {}, querySelector: () => null });
  const document = { documentElement: node(), body: null, head: node(), createElement: node, getElementById: node, querySelector: () => null, querySelectorAll: () => [], addEventListener: (e, f) => { on[e] = f; }, visibilityState: 'visible', activeElement: null };
  const post = async (url, body) => {
    if (st.down) throw new Error('ağ yok');
    if (st.hang) await new Promise(() => {});
    const m = link.open(body, link.fromUrl(s.pair.k)); net.push(m.t === 'call' ? m.name : m.t);
    const r = await fetch(url.replace(/^http:\/\/[^/]+/, s.base), { method: 'POST', body }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) };
  };
  const engine = {};
  vm.runInNewContext(ui.files.get('engine.js').toString(), { window: engine, console, crypto: globalThis.crypto, TextEncoder, TextDecoder, Intl, URL, setTimeout, clearTimeout, WebAssembly, performance });
  const wasm = fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'));
  const box = {
    document, console: { warn() {}, error() {} }, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout, setInterval: (f) => { st.tick = f; return 0; }, clearInterval() {}, crypto: globalThis.crypto, URLSearchParams, AbortController, structuredClone, history: { length: 1 }, navigator: { userAgent: '' }, innerWidth: 400, innerHeight: 800,
    fetch: async (u) => (u.startsWith('/paylasilan/') ? { ok: await st.file } : { ok: true, arrayBuffer: async () => new Uint8Array(u === 'sql-wasm.wasm' ? wasm : files.get('kopya.gz')).slice().buffer }),
    localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
    location: { hash: '', replace() {}, reload() { st.reloads += 1; }, protocol: 'https:' }, addEventListener() {}, requestAnimationFrame() {}, MutationObserver: class { observe() {} },
    KatmanNative: { level: () => 3, device: () => 'Deneme', uiHash: () => st.ui, images: () => '[]', imageBase() {}, clearAll() {}, theme() {}, shared: () => { const s = st.shared; st.shared = '[]'; return s; } },
    KatmanEngine: async (...a) => { await st.gate; const e = await engine.KatmanEngine(...a); setTimeout(() => { st.warm += 1; }, 0); return e; },
    KatmanLink: { ...link, nativePost: () => post, nativeScan: async () => [], installUi: async () => { st.ui = 'yeni'; }, putFile: (n, p, b) => files.set(p, b) },
    L: { today: () => '2026-12-20', state: { cart: { items: [] } }, toast: (m) => toasts.push(m) },
  };
  box.window = box;
  vm.runInNewContext(read('src/phone/phone.js'), box);
  box.lume.onDataChanged(() => { changed += 1; });
  return { share: () => box.katmanShared(), api: box.lume.api, net, st, mem, toasts, files, seen: () => JSON.parse(mem.get('katman.telefon')), held: () => JSON.parse(mem.get('katman.bekleyen') || '[]'), get changed() { return changed; }, wake: () => on.visibilitychange() };
}

test('kopya güncelken ekranlar ağa sorulmadan açılır; kayıt yapılınca eski kopya gösterilmez', async (t) => {
  const s = await pc(t, { orders: 3 });
  const a = android(s);
  assert.equal((await a.api('orders.list', {})).data.length, 3);
  await until(() => a.seen().copy && a.st.warm, 'kopya');
  s.calls.length = 0;
  assert.equal((await a.api('orders.list', {})).data.length, 3);
  assert.equal((await a.api('dashboard', { from: '2026-01-01', to: '2026-12-31' })).ok, true);
  assert.deepEqual(s.calls, [], 'bilgisayara soru gitmedi');
  // Telefonun kendi kaydı
  const r = await a.api('orders.create', { client_ref: 'r1', customer: { first_name: 'Can' }, items: [{ name: 'Kupa', qty: 1, unit_price_kurus: 500 }] });
  assert.ok(r.data.id);
  assert.equal((await a.api('orders.list', {})).data.length, 4);
  // Bilgisayarda yapılan kayıt: telefon haber alınca açık sayfa yenilenir ve yeni kayıt görünür
  const before = a.changed;
  s.api['orders.create']({ customer: { first_name: 'Ece' }, items: [{ name: 'Saksı', qty: 1, unit_price_kurus: 700 }] });
  await until(() => a.changed > before, 'haber');
  assert.equal((await a.api('orders.list', {})).data.length, 5);
});

test('açılışta kayıt motoru yavaşsa ekran onu beklemez, bilgisayardan gelir; bağlantı yavaşsa kopyadan gelir', async (t) => {
  const s = await pc(t, { orders: 2 });
  const mem = new Map();
  const a = android(s, mem);
  await a.api('orders.list', {});
  await until(() => a.seen().copy && a.st.warm, 'kopya');
  const again = () => { const x = android(s, mem); x.files.set('kopya.gz', a.files.get('kopya.gz')); return x; };
  // Motor hiç açılmıyor: yanıt bağlantıdan gelir
  const b = again(); b.st.gate = new Promise(() => {});
  s.calls.length = 0;
  assert.equal((await b.api('orders.list', {})).data.length, 2);
  assert.deepEqual(s.calls, ['orders.list']);
  // Bağlantı hiç kurulmuyor (ne yanıt ne hata): yanıt kopyadan gelir
  const c = again(); c.st.hang = true;
  s.calls.length = 0;
  assert.equal((await c.api('orders.list', {})).data.length, 2);
  assert.deepEqual(s.calls, []);
});

test('paylaşılan dosya alınırken yeni ekranlar sayfayı yenilemez; okunamayan dosyada nedeni söylenir', async (t) => {
  const s = await pc(t);
  const a = android(s); a.st.ui = 'eski';
  let done; a.st.file = new Promise((r) => { done = r; });
  a.st.shared = JSON.stringify([{ id: '1', name: 'kup.stl', type: '' }]);
  await a.api('orders.list', {});
  const p = a.share();
  await until(() => a.st.ui === 'yeni' && a.st.tick, 'ekran güncellemesi');
  a.st.tick();
  assert.equal(a.st.reloads, 0, 'dosya alınırken sayfa yenilenmez');
  done(false); await p;
  assert.match(a.toasts.at(-1), /okunamadı/);
  a.st.tick();
  assert.equal(a.st.reloads, 1);
  a.st.shared = JSON.stringify([{ id: '2', name: '', type: '' }]); await a.share();
  assert.match(a.toasts.at(-1), /okunamadı/, 'adı bile okunamayan dosyaya "türü yanlış" denmez');
  a.st.shared = JSON.stringify([{ id: '3', name: 'liste.pdf', type: 'application/pdf' }]); await a.share();
  assert.match(a.toasts.at(-1), /Yalnızca fotoğraf/);
});

test('bilgisayar kapalıyken alınan sipariş telefonda bekler, bağlanınca bir kez kaydedilir', async (t) => {
  const s = await pc(t, { orders: 1 });
  const mem = new Map();
  const a = android(s, mem);
  await a.api('orders.list', {});
  await until(() => a.seen().copy, 'kopya');
  const copy = a.files.get('kopya.gz');
  // Uygulama bağlantısız yeniden açılır
  const b = android(s, mem); b.st.down = true; b.files.set('kopya.gz', copy);
  assert.equal((await b.api('orders.list', {})).data.length, 1, 'son kopya görünür');
  const order = { client_ref: 'cevrimdisi-1', customer: { first_name: 'Deniz' }, items: [{ name: 'Vazo', qty: 2, unit_price_kurus: 1500 }], initial_payment: { amount_kurus: 1000, method: 'Nakit', account_id: 1 } };
  const bos = await b.api('orders.create', { ...order, items: [] });
  assert.match(bos.error, /ürün/i, 'eksik sipariş bekletilmez, hata hemen görünür');
  const r = await b.api('orders.create', order);
  assert.deepEqual({ ...r.data }, { queued: true });
  assert.equal((await b.api('customers.save', { first_name: 'X' })).ok, false, 'başka kayıt bağlantı ister');
  assert.equal(b.held().length, 1);
  assert.equal((await b.api('orders.list', {})).data.length, 1, 'deneme kopyada iz bırakmaz');
  assert.equal(s.api['orders.list']({}).length, 1);
  // Bağlantı geldi
  b.st.down = false; b.wake();
  await until(() => !b.held().length, 'gönderme');
  const list = s.api['orders.list']({});
  assert.equal(list.length, 2);
  const o = s.api['orders.get'](list.find((x) => x.ship_name === 'Deniz').id);
  assert.deepEqual([o.total_kurus, o.paid_kurus, o.order_date], [3000, 1000, '2026-12-20'], 'sipariş alındığı günün tarihiyle kaydedilir');
  assert.match(b.toasts.join(), /kaydedildi/);
  // Yanıtı kaybolmuş gönderim yinelenirse ikinci sipariş oluşmaz
  mem.set('katman.bekleyen', JSON.stringify([{ q: crypto.randomUUID(), at: 1, args: order, sent: true, error: null }]));
  const c = android(s, mem);
  await c.api('orders.list', {});
  await until(() => !c.held().length, 'yeniden gönderme');
  assert.equal(s.api['orders.list']({}).length, 2);
});

test('bilgisayarın kabul etmediği bekleyen sipariş silinmez, nedeni saklanır', async (t) => {
  const s = await pc(t);
  const mem = new Map([['katman.bekleyen', JSON.stringify([{ q: crypto.randomUUID(), at: 1, args: { client_ref: 'z', customer: { first_name: 'A' }, items: [{ product_id: 999, qty: 1 }] }, error: null }])]]);
  const a = android(s, mem);
  await a.api('orders.list', {});
  await until(() => a.held()[0] && a.held()[0].error, 'hata');
  assert.equal(s.api['orders.list']({}).length, 0);
  await later(50);
  assert.equal(s.calls.filter((x) => x === 'orders.create').length, 1, 'reddedilen sipariş kendiliğinden yeniden gönderilmez');
});
