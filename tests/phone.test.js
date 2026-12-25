'use strict';
// Sürüm 0.26.0 — telefon bağlantısı: şifreli konuşma, eşleştirme, iki yönlü kayıt, dosya gönderme / indirme, kopya motoru.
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
const post = async (url, body) => { const r = await fetch(url, { method: 'POST', body }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) }; };
const q = () => crypto.randomUUID();

async function setup(t, over = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-tel-'));
  const db = await Database.open(null);
  const api = createServices(db);
  let phone; let actor = null; const calls = []; const seen = [];
  const origSave = db.save && db.save.bind(db);
  db.save = () => { if (origSave && db.file) origSave(); if (phone) phone.changed(actor); };
  const call = async (kind, name, args, io, by) => {
    calls.push(name);
    if (over.call) { const r = await over.call(kind, name, args, io, by); if (r) return r; }
    if (kind !== 'api' || !Object.prototype.hasOwnProperty.call(api, name)) return { ok: false, error: 'yok' };
    actor = by;
    try { return { ok: true, data: api[name](args) }; } catch (e) { if (e instanceof UserError) return { ok: false, error: e.message }; throw e; } finally { actor = null; }
  };
  const images = path.join(dir, 'gorseller'); fs.mkdirSync(images);
  fs.writeFileSync(path.join(images, 'a.png'), 'PNG');
  phone = createPhone({ dir: () => dir, call, ui: () => ui, door: doorFiles, database: () => db.exportBytes(), imagesDir: () => images, version: '9.9.9', name: 'ATOLYE', port: 0, host: '127.0.0.1', hold: over.hold || 5000, wait: over.wait || 400, onDevices: () => seen.push(1), relay: () => over.relay || null, log: over.log || (() => {}), encrypt: (s) => 'x' + s, decrypt: (s) => s.slice(1) });
  t.after(async () => { await phone.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const join = async () => {
    const p = link.readPairing((await phone.add()).url);
    const base = `http://127.0.0.1:${phone.port}`;
    const c = link.createClient({ device: p.d, key: p.k, post });
    return { ...p, base, send: (m) => c.raw(base, m), client: c };
  };
  return { dir, db, api, phone, calls, join, seen, images };
}

test('şifreli zarf: Türkçe metin, sayı dizisi ve dosya baytları bozulmadan gider; yanlış anahtar açamaz', () => {
  const k = new Uint8Array(crypto.randomBytes(32));
  const m = { ad: 'Çiçekli Işık ğüşöç', n: null, dizi: [1, { b: Buffer.from([1, 2, 255]) }], f: new Float32Array([1.5, -2]) };
  const s = link.seal(m, k);
  const o = link.open(s, k);
  assert.equal(o.ad, m.ad);
  assert.deepEqual([...o.dizi[1].b], [1, 2, 255]);
  assert.deepEqual([...o.f], [1.5, -2]);
  assert.equal(Buffer.from(s).includes(Buffer.from('ekli')), false, 'içerik açıkta görünmez');
  assert.equal(link.open(s, new Uint8Array(crypto.randomBytes(32))), null);
  s[40] ^= 1;
  assert.equal(link.open(s, k), null, 'değiştirilmiş zarf kabul edilmez');
});

test('bağlantı varsayılan olarak kapalıdır; telefon eklenince açılır, anahtar diske açık yazılmaz', async (t) => {
  const { phone, dir, join } = await setup(t);
  await phone.resume();
  assert.equal(phone.port, 0);
  assert.equal((await phone.status()).on, false);
  const d = await join();
  assert.ok(phone.port > 0);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'telefon.json'), 'utf8'));
  assert.equal(saved.devices[0].key[0], 'x', 'anahtar şifreleme işlevinden geçer');
  assert.deepEqual((await phone.status()).devices, [], 'bağlanmamış QR listede görünmez');
  const h = await d.send({ t: 'hello', device: 'Pixel 8 <b>' });
  assert.equal(h.version, '9.9.9'); assert.equal(h.name, 'ATOLYE'); assert.equal(h.ui, ui.hash);
  assert.equal((await phone.status()).devices[0].name, 'Pixel 8 b');
  await phone.off();
  assert.equal(phone.port, 0);
  await phone.resume();
  assert.equal(phone.port, 0, 'kapatılan bağlantı program açılınca kendiliğinden açılmaz');
});

test('telefondan girilen kayıt bilgisayarda, bilgisayarda girilen telefonda görünür; diğer telefona da haber gider', async (t) => {
  const { api, phone, join } = await setup(t, { wait: 3000 });
  const a = await join(); const b = await join();
  const ha = await a.send({ t: 'hello', device: 'A' }); const hb = await b.send({ t: 'hello', device: 'B' });
  const waitB = b.send({ t: 'wait', rev: hb.rev });
  const w = await a.send({ t: 'call', q: q(), kind: 'api', name: 'products.save', args: { name: 'Telefondan Işık', price_kurus: 35000 } });
  assert.equal(w.r.ok, true);
  assert.ok(api['products.list']({}).some((p) => p.name === 'Telefondan Işık'), 'bilgisayarda görünür');
  assert.equal((await waitB).foreign, true, 'diğer telefon hemen haber alır');
  assert.equal((await a.send({ t: 'wait', rev: ha.rev })).foreign, false, 'kendi kaydı için yeniden çizmez');
  // Bilgisayardaki değişiklik iki telefona da gider
  const rev = phone.rev;
  const waitA = a.send({ t: 'wait', rev });
  setTimeout(() => api['products.save']({ name: 'Bilgisayardan', price_kurus: 100 }), 50);
  assert.equal((await waitA).foreign, true);
  const list = await a.send({ t: 'call', q: q(), kind: 'api', name: 'products.list', args: {} });
  assert.ok(list.r.data.some((p) => p.name === 'Bilgisayardan'));
});

test('yanıtı kaybolan istek yinelenince kayıt ikinci kez yapılmaz', async (t) => {
  const { api, join } = await setup(t);
  const a = await join();
  await a.send({ t: 'hello', device: 'A' });
  const m = { t: 'call', q: q(), kind: 'api', name: 'products.save', args: { name: 'Tek', price_kurus: 1 } };
  const r1 = await a.send(m); const r2 = await a.send(m);
  assert.equal(r1.r.data.id, r2.r.data.id);
  assert.equal(api['products.list']({}).filter((p) => p.name === 'Tek').length, 1);
});

test('uzun iş "sürüyor" yanıtı verir, aynı numarayla sorulunca sonucu döner', async (t) => {
  let n = 0;
  const { join } = await setup(t, { hold: 60, call: async (k, name) => { if (name !== 'sys.slice') return null; n += 1; await new Promise((r) => { setTimeout(r, 250); }); return { ok: true, data: { mesh: new Float32Array(90), light: new Float32Array(9) } }; } });
  const a = await join();
  const m = { t: 'call', q: q(), kind: 'sys', name: 'sys.slice', args: {} };
  assert.equal((await a.send(m)).pending, true);
  let r; for (let i = 0; i < 12 && !(r && r.r); i++) r = await a.send(m);
  assert.equal(r.r.ok, true); assert.equal(n, 1);
  assert.equal(r.r.data.mesh.length, 9, 'telefona hafif model gider');
});

test('yakalanan istek yeniden gönderilemez; yabancı, yanlış anahtarlı ve kaldırılmış telefon kayıtlara ulaşamaz', async (t) => {
  const { phone, join, calls } = await setup(t);
  let last;
  const p = link.readPairing((await phone.add()).url);
  const base = `http://127.0.0.1:${phone.port}`;
  const c = link.createClient({ device: p.d, key: p.k, post: (u, b) => { last = [u, b]; return post(u, b); } });
  await c.raw(base, { t: 'hello', device: 'A' });
  await c.raw(base, { t: 'call', q: q(), kind: 'api', name: 'settings.get' });
  const n = calls.length;
  assert.equal((await post(...last)).status, 403);
  assert.equal(calls.length, n);
  // Yanlış anahtar / olmayan cihaz
  const bad = link.createClient({ device: p.d, key: link.toUrl(new Uint8Array(32)), post });
  await assert.rejects(bad.raw(base, { t: 'database' }), (e) => e.code === 'BAD');
  const none = link.createClient({ device: '0'.repeat(16), key: p.k, post });
  await assert.rejects(none.raw(base, { t: 'database' }), (e) => e.code === 'UNKNOWN');
  // Kaldırılan telefon: veri yerine "kaldırıldın" yanıtı alır (kendi kopyasını siler)
  const b = await join();
  const h = await b.send({ t: 'hello', device: 'B' });
  assert.equal((await fetch(`${base}/g/${h.images}/a.png`)).status, 200);
  phone.remove(b.d);
  await assert.rejects(b.send({ t: 'database' }), (e) => e.code === 'REMOVED');
  assert.equal((await fetch(`${base}/g/${h.images}/a.png`)).status, 404, 'görsel adresi de geçersiz olur');
  assert.equal((await phone.status()).devices.some((d) => d.id === b.d), false);
});

test('görsel şifreli alınır; klasör dışındaki dosya verilmez', async (t) => {
  const { join } = await setup(t);
  const a = await join();
  await a.send({ t: 'hello', device: 'A' });
  const m = await a.send({ t: 'image', n: 'a.png' });
  assert.equal(Buffer.from(m.data).toString(), 'PNG'); assert.equal(m.type, 'image/png');
  for (const n of ['../telefon.json', 'yok.png', '', 'a.png/../../telefon.json']) assert.match((await a.send({ t: 'image', n })).error, /bulunamadı/, n);
});

test('aracı sunucu açıkken QR onun adresini, kapalıyken ev ağı adresini açar; bağlı telefon yeni adresi öğrenir', async (t) => {
  const relay = { host: 'atolye-1.lume.workers.dev', on: false };
  const { phone, join } = await setup(t, { relay });
  let r = await phone.add();
  assert.match(r.url, /^http:\/\/\d/); assert.equal(r.far, false); assert.equal(link.readPairing(r.url).r, relay.host);
  relay.on = true;
  r = await phone.add();
  assert.ok(r.url.startsWith('https://atolye-1.lume.workers.dev/#d=')); assert.equal(r.far, true);
  assert.ok(link.readPairing(r.url).a.length > 0, 'evde yine doğrudan bağlanabilir');
  assert.equal((await (await join()).send({ t: 'hello', device: 'A' })).r, relay.host);
});

test('açık adreslerden kayıt sızmaz; klasör dışına çıkılamaz', async (t) => {
  const { phone, join } = await setup(t);
  const a = await join();
  const get = (p) => new Promise((resolve, reject) => { require('node:http').get({ host: '127.0.0.1', port: phone.port, path: p }, (r) => { r.resume(); resolve(r); }).on('error', reject); });
  for (const p of ['/', '/app/index.html', '/app/js/core.js', '/app/engine.js', '/app/sql-wasm.wasm', '/giris.js', '/icon.png']) assert.equal((await get(p)).statusCode, 200, p);
  assert.equal((await get('/app/giris.html')).statusCode, 404, 'giriş sayfası yalnız güvenlik başlığıyla verilir');
  for (const p of ['/app/../../package.json', '/app/%2e%2e/%2e%2e/package.json', '/app/..%5c..%5cpackage.json', '/telefon.json', '/lume.db', '/g/x/a.png', `/g/${'0'.repeat(24)}/a.png`, `/i/${'0'.repeat(32)}/x`, '/katman.apk']) assert.equal((await get(p)).statusCode, 404, p);
  assert.equal((await get(`/k/${a.d}`)).statusCode, 405);
  const h = (await get('/app/index.html')).headers;
  assert.match(h['content-security-policy'], /default-src 'self'/);
  assert.match(h['content-security-policy'], /frame-ancestors 'none'/);
  assert.doesNotMatch(h['content-security-policy'].split('script-src')[1].split(';')[0], /unsafe-inline|'unsafe-eval'/);
});

test('model telefondan parça parça yüklenir, olduğu gibi geri indirilir; telefon bilgisayardaki dosyayı gösteremez', async (t) => {
  const data = crypto.randomBytes(1300 * 1024);
  let got = null;
  const { join, dir } = await setup(t, { call: async (k, name, args, io) => {
    if (name === 'sys.fileImport') { got = fs.readFileSync(io.path(args.path)); return { ok: true, data: path.basename(io.path(args.path)) }; }
    if (name === 'sys.stlExport') { const to = await io.save({ defaultPath: 'C:\\Users\\biri\\Downloads\\Çiçek (1).3mf' }); fs.writeFileSync(to, data); return { ok: true, data: to }; }
    if (name === 'sys.chooseImage') return { ok: true, data: await io.open({}) };
    return null;
  } });
  const a = await join(); const b = await join();
  const id = q();
  for (let at = 0; at < data.length; at += link.PART) await a.send({ t: 'part', id, name: 'Çiçek ışığı.3mf', at, data: new Uint8Array(data.subarray(at, at + link.PART)) });
  await a.send({ t: 'part', id, name: 'Çiçek ışığı.3mf', at: 0, data: new Uint8Array(data.subarray(0, link.PART)) }); // yinelenen parça zarar vermez
  const token = `telefon/${id}/Çiçek ışığı.3mf`;
  const r = await a.send({ t: 'call', q: q(), kind: 'sys', name: 'sys.fileImport', args: { path: token } });
  assert.equal(r.r.data, 'Çiçek ışığı.3mf');
  assert.ok(got.equals(data));
  assert.match((await a.send({ t: 'part', id, name: 'x', at: data.length + 5, data: new Uint8Array(3) })).error, /eksik/);
  // Bilgisayardaki bir dosyanın yolu veya başka telefonun dosyası verilemez
  for (const [c, p] of [[a, path.join(dir, 'telefon.json')], [a, '../../telefon.json'], [b, token]]) {
    const x = await c.send({ t: 'call', q: q(), kind: 'sys', name: 'sys.fileImport', args: { path: p } });
    assert.equal(x.r.ok, false, p);
  }
  assert.equal((await a.send({ t: 'call', q: q(), kind: 'sys', name: 'sys.chooseImage', args: {}, files: [] })).r.data, null, 'dosya seçilmediyse vazgeçilmiş sayılır');
  // İndirme: Android parça parça, iPhone kısa ömürlü adresle
  const out = (await a.send({ t: 'call', q: q(), kind: 'sys', name: 'sys.stlExport', args: {}, web: true })).r.files[0];
  assert.equal(out.name, 'Çiçek (1).3mf'); assert.equal(out.size, data.length);
  const parts = [];
  for (let at = 0; at < out.size;) { const m = await a.send({ t: 'read', id: out.id, at }); parts.push(Buffer.from(m.data)); at += m.data.length; }
  assert.ok(Buffer.concat(parts).equals(data));
  assert.match((await b.send({ t: 'read', id: out.id, at: 0 })).error, /süresi/, 'başka telefon indiremez');
  const web = await fetch(`${a.base}/i/${out.id}/x`);
  assert.ok(Buffer.from(await web.arrayBuffer()).equals(data));
  const shut = (await a.send({ t: 'call', q: q(), kind: 'sys', name: 'sys.stlExport', args: {} })).r.files[0];
  assert.equal((await fetch(`${a.base}/i/${shut.id}/x`)).status, 404, 'Android indirmesi açık adres üretmez');
});

test('bağlantı yokken kopya: telefondaki motor aynı kayıtları gösterir, değişiklik yapamaz', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  api['orders.create']({ customer: { first_name: 'Ayşe', last_name: 'Işık' }, items: [{ name: 'Vazo', qty: 2, unit_price_kurus: 1000 }] });
  const box = vm.createContext({ window: {}, console, crypto: globalThis.crypto, TextEncoder, TextDecoder, Intl, URL, setTimeout, clearTimeout, WebAssembly, performance });
  vm.runInContext(ui.files.get('engine.js').toString(), box);
  const e = await box.window.KatmanEngine(new Uint8Array(db.exportBytes()), new Uint8Array(fs.readFileSync(require.resolve('sql.js/dist/sql-wasm.wasm'))));
  const same = (name, args) => assert.equal(JSON.stringify(e.api[name](args)), JSON.stringify(api[name](args)), name);
  same('orders.list', {}); same('settings.get'); same('filaments.list', {}); same('products.list', {});
  assert.throws(() => e.api['orders.create']({ customer: { first_name: 'X' }, items: [{ name: 'Y', qty: 1, unit_price_kurus: 1 }] }), /readonly database/);
  assert.equal(e.api['orders.list']({}).length ?? e.api['orders.list']({}).rows.length, api['orders.list']({}).length ?? api['orders.list']({}).rows.length);
  e.close();
});

test('telefona izin verilen işlemler: klasör, geri yükleme, güncelleme ve telefon yönetimi dışarıda', () => {
  const src = read('src/main/main.js');
  const list = new Set([.../PHONE_SYS = new Set\(\[([\s\S]*?)\]\)/.exec(src)[1].matchAll(/'(sys\.\w+)'/g)].map((m) => m[1]));
  const all = new Set([...src.matchAll(/handle\('(sys\.\w+)'/g)].map((m) => m[1]));
  for (const x of list) assert.ok(all.has(x), `${x} tanımlı`);
  for (const x of ['sys.restore', 'sys.changeDataDir', 'sys.chooseBackupDir', 'sys.resetBackupDir', 'sys.openFolder', 'sys.installUpdate', 'sys.updateInstall', 'sys.chooseUpdateDir', 'sys.phoneAdd', 'sys.phoneRemove', 'sys.phoneOff', 'sys.phoneStatus', 'sys.relayInstall', 'sys.relayOff', 'sys.background', 'sys.driveStatus', 'sys.driveChoose', 'sys.driveNow', 'sys.driveOff', 'sys.bambuOpen', 'sys.bambuChanges', 'sys.bambuSettle']) assert.equal(list.has(x), false, x);
  // Telefonda ekranı olan her işlem ya bilgisayarda izinli ya da telefonda karşılığı var
  const local = new Set([...read('src/phone/phone.js').matchAll(/^ {4}'(sys\.\w+)':/gm)].map((m) => m[1]));
  const desk = new Set(['sys.restore', 'sys.changeDataDir', 'sys.chooseBackupDir', 'sys.resetBackupDir', 'sys.openFolder', 'sys.updateInstall', 'sys.chooseUpdateDir', 'sys.resetUpdateDir', 'sys.phoneAdd', 'sys.phoneRemove', 'sys.phoneOff', 'sys.phoneStatus', 'sys.relayInstall', 'sys.relayOff', 'sys.background', 'sys.driveStatus', 'sys.driveChoose', 'sys.driveNow', 'sys.driveOff', 'sys.bambuOpen', 'sys.bambuChanges', 'sys.bambuSettle']);
  for (const f of ['core.js', 'app.js', 'calc.js', 'bambu.js', 'print.js', 'stlview.js', ...fs.readdirSync(path.join(ROOT, 'src/renderer/js/pages')).map((x) => 'pages/' + x)]) {
    const p = path.join(ROOT, 'src/renderer/js', f);
    if (!fs.existsSync(p)) continue;
    for (const m of fs.readFileSync(p, 'utf8').matchAll(/L\.sys\('(sys\.\w+)'/g)) assert.ok(list.has(m[1]) || local.has(m[1]) || desk.has(m[1]), `${f}: ${m[1]} telefonda karşılıksız`);
  }
});

test('telefon arayüzü bilgisayardakiyle aynı ekranlardır; köprü önce yüklenir', () => {
  const html = ui.files.get('index.html').toString();
  const order = ['nacl.js', 'link.js', 'phone.js', 'js/core.js', 'js/app.js'].map((f) => html.indexOf(`src="${f}"`));
  assert.ok(order.every((x) => x > 0) && order.every((x, i) => !i || x > order[i - 1]), order.join());
  for (const m of read('src/renderer/index.html').matchAll(/<script src="([^"]+)"/g)) assert.ok(ui.files.has(m[1]), m[1]);
  assert.match(html, /viewport-fit=cover/);
  assert.ok(ui.files.has('phone.css'));
  assert.equal(ui.files.get('js/core.js').toString(), read('src/renderer/js/core.js'));
  assert.match(ui.hash, /^[a-f0-9]{16}$/);
});

test('QR bağlantısı okunur; yabancı adres kabul edilmez', () => {
  const k = link.toUrl(new Uint8Array(32).fill(7));
  const p = link.readPairing(`http://192.168.1.20:4780/#d=${'a'.repeat(16)}&k=${k}&a=192.168.1.20:4780,100.64.0.2:4780`);
  assert.deepEqual(p.a, ['192.168.1.20:4780', '100.64.0.2:4780']);
  for (const bad of ['', 'https://ornek.com', `#d=${'a'.repeat(16)}&k=kisa&a=1.1.1.1:1`]) assert.equal(link.readPairing(bad), null, bad);
  // Bir web sayfası telefonu internetteki bir sunucuya bağlayamaz: yalnız ev / işyeri ağı adresleri alınır
  const only = (a) => link.readPairing(`#d=${'a'.repeat(16)}&k=${k}&a=${a}`).a;
  assert.deepEqual(only('kotu.site/x,8.8.8.8:4780,192.168.1.20.kotu.site:80,172.32.0.1:1,100.128.0.1:1,http://10.0.0.1:1'), []);
  assert.deepEqual(only('10.0.2.2:4780,172.16.5.5:4780,172.31.0.9:4780,100.127.1.1:4780'), ['10.0.2.2:4780', '172.16.5.5:4780', '172.31.0.9:4780', '100.127.1.1:4780']);
});

test('bağlantı kaldırılınca telefonda anahtar ve kopya kalmaz; kapanan sayfa bunları geri yazamaz', async () => {
  const run = async (how) => {
    const mem = new Map([['katman.telefon', JSON.stringify({ d: 'a'.repeat(16), k: link.toUrl(crypto.randomBytes(32)), a: ['192.168.1.5:4780'] })]]);
    const files = new Set(); const on = {}; let left = null; let removed = false; let release = null; let state = 'visible';
    const node = () => ({ classList: { add() {}, toggle() {} }, style: {}, dataset: {}, prepend() {}, remove() {}, appendChild() {}, querySelector: () => null });
    const document = { documentElement: node(), body: null, head: node(), createElement: node, getElementById: node, querySelector: () => null, querySelectorAll: () => [], addEventListener: (e, f) => { on[e] = f; }, get visibilityState() { return state; } };
    const answer = async (base, m) => {
      if (removed) throw Object.assign(new Error('kaldırıldı'), { code: 'REMOVED' });
      if (m.t === 'hello') return { rev: 1, info: {}, ui: 'x' };
      if (m.t === 'database') { if (how === 'telefon') await new Promise((r) => { release = r; }); return { gz: new Uint8Array(8), rev: 1 }; }
      if (m.t === 'wait') return new Promise(() => {});
      return { r: { ok: true, data: null }, list: [], rev: 1 };
    };
    const box = {
      document, console: { warn() {}, error() {} }, setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout, setInterval: () => 0, clearInterval() {}, crypto, URLSearchParams, AbortController, fetch: async () => ({ ok: true }), history: {}, navigator: { userAgent: '' }, innerWidth: 360, innerHeight: 700,
      localStorage: { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
      location: { hash: '', replace: (u) => { left = u; }, reload() {} }, addEventListener() {}, requestAnimationFrame() {}, MutationObserver: class { observe() {} },
      KatmanNative: { device: () => 'Deneme', uiHash: () => 'x', images: () => '[]', imageBase() {}, clearAll: () => files.clear(), theme() {}, putFile: (p) => { files.add(p); return true; }, commitFile: () => true },
      KatmanLink: { ...link, nativeScan: async () => [], installUi: async () => {}, createClient: () => ({ raw: answer, boot: 'b' }) },
    };
    box.window = box;
    vm.runInNewContext(read('src/phone/phone.js'), box);
    await box.lume.api('orders.list', {});
    assert.ok(mem.has('katman.telefon'));
    const hide = () => { state = 'hidden'; on.visibilitychange(); };
    if (how === 'telefon') { hide(); await new Promise((r) => setTimeout(r, 20)); assert.ok(release, 'kopya alınıyor olmalı'); box.lume.phone.forget(); release(); } else { hide(); await new Promise((r) => setTimeout(r, 20)); assert.ok(files.size, 'kopya telefona yazılmış olmalı'); state = 'visible'; removed = true; box.lume.api('customers.save', {}); }
    await new Promise((r) => setTimeout(r, 20));
    hide();
    await new Promise((r) => setTimeout(r, 20));
    assert.match(left, /^\/#mesaj=/);
    assert.equal(mem.has('katman.telefon'), false, `${how}: anahtar telefonda kaldı`);
    assert.equal(files.size, 0, `${how}: kopya telefonda kaldı`);
  };
  await run('telefon');
  await run('bilgisayar');
});
