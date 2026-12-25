'use strict';
// Sürüm 0.27.0 — ev dışından bağlantı: aracı sunucu (src/kopru), bilgisayar tarafı (bridge.js) ve Cloudflare kurulumu.
// Aracının kodu burada bellekteki eş bağlantılarla çalışır; Cloudflare'in kendi motoruyla denemesi TEKNIK.md'de anlatılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { createBridge, HOST } = require('../src/main/bridge');
const { install, TOKEN_URL } = require('../src/main/cloudflare');
const { UserError } = require('../src/main/services');
const link = require('../src/phone/link');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => { setTimeout(r, 10); }); assert.ok(fn(), 'beklenen durum oluşmadı'); };

// Cloudflare ortamının bu testte gereken kadarı
class Sock {
  constructor() { this.readyState = 1; }
  send(m) { const o = this.peer; if (this.readyState !== 1) throw new Error('kapalı'); const d = typeof m === 'string' ? m : new Uint8Array(m).slice().buffer; setImmediate(() => { if (o.readyState === 1) o.got(d); }); }
  close() { if (this.readyState === 3) return; this.readyState = 3; const o = this.peer; setImmediate(() => { if (o.readyState === 1) { o.readyState = 3; if (o.gone) o.gone(); } }); }
}
async function relay(key) {
  const src = read('src/kopru/worker.mjs').replace(/import \{ DurableObject \} from 'cloudflare:workers';/, 'const { DurableObject, WebSocketPair, WebSocketRequestResponsePair, FixedLengthStream, Response } = globalThis.__kopru;');
  class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }
  class WebSocketPair { constructor() { const a = new Sock(); const b = new Sock(); a.peer = b; b.peer = a; this[0] = a; this[1] = b; } }
  class Res extends Response { constructor(b, o = {}) { super(b, o.status === 101 ? {} : o); if (o.webSocket) this.webSocket = o.webSocket; } }
  globalThis.__kopru = { DurableObject, WebSocketPair, WebSocketRequestResponsePair: class {}, FixedLengthStream: class { constructor() { return new TransformStream(); } }, Response: Res };
  const m = await import('data:text/javascript;base64,' + Buffer.from(src + `\n// ${crypto.randomUUID()}`).toString('base64'));
  const socks = []; let obj;
  const ctx = { setWebSocketAutoResponse() {}, getWebSockets: () => socks.filter((s) => s.readyState === 1), acceptWebSocket: (s) => { socks.push(s); s.got = (d) => { if (d === 'ping') s.send('pong'); else obj.webSocketMessage(s, d); }; s.gone = () => obj.webSocketClose(s); } };
  const env = { ANAHTAR: key, KOPRU: { idFromName: (n) => n, get: () => obj } };
  obj = new m.Kopru(ctx, env);
  const ask = (p, o = {}) => m.default.fetch(new Request('https://a.b.workers.dev' + p, o), env);
  const connect = (_h, k) => {
    const ws = { readyState: 0, send: (d) => ws.s.send(d), close: () => { ws.readyState = 3; if (ws.s) ws.s.close(); } };
    m.default.fetch({ url: 'https://a.b.workers.dev/pc', method: 'GET', headers: new Headers({ Authorization: `Bearer ${k}`, Upgrade: 'websocket' }) }, env).then((r) => {
      if (!r.webSocket) { ws.readyState = 3; ws.onerror(); return; }
      ws.s = r.webSocket; ws.s.got = (d) => ws.onmessage({ data: d }); ws.s.gone = () => { ws.readyState = 3; ws.onclose(); }; ws.readyState = 1; ws.onopen();
    });
    return ws;
  };
  return { ask, connect, socks };
}
async function setup(t, handler) {
  const server = http.createServer(handler);
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const r = await relay('gizli');
  const conf = { host: 'a.b.workers.dev', key: 'gizli' };
  const bridge = createBridge({ config: () => (conf.host ? conf : null), port: () => server.address().port, connect: r.connect, first: 10 });
  t.after(() => { bridge.stop(); server.closeAllConnections(); server.close(); });
  bridge.start();
  await until(() => bridge.on);
  return { ...r, bridge, server, conf };
}
const echo = (req, res) => { const c = []; req.on('data', (d) => c.push(d)); req.on('end', () => { const b = Buffer.concat(c); res.writeHead(200, { 'Content-Length': b.length, 'Content-Type': 'application/octet-stream', 'X-Gizli': 'iç bilgi', 'Service-Worker-Allowed': '/' }); res.end(b); }); };

test('telefonun isteği aracıdan bilgisayara gider, yanıt aynen döner; aynı andaki istekler karışmaz', async (t) => {
  const { ask } = await setup(t, echo);
  const id = '/k/' + 'a'.repeat(16);
  const big = crypto.randomBytes(5 * 1024 * 1024);
  const r = await ask(id, { method: 'POST', body: big });
  assert.equal(r.status, 200); assert.ok(Buffer.from(await r.arrayBuffer()).equals(big));
  assert.equal(r.headers.get('x-gizli'), null, 'yalnız bilinen başlıklar geçer');
  assert.equal(r.headers.get('service-worker-allowed'), '/', 'iPhone ekranları telefonda saklayabilsin');
  const all = await Promise.all(Array.from({ length: 25 }, (_, i) => ask(id, { method: 'POST', body: 'istek ' + i }).then((x) => x.text())));
  assert.deepEqual(all, Array.from({ length: 25 }, (_, i) => 'istek ' + i));
});

test('aracıdan yalnız sayfalar ve şifreli kayıt adresi geçer; görsel, indirme ve bilinmeyen adres bilgisayara hiç ulaşmaz', async (t) => {
  const seen = [];
  const { ask } = await setup(t, (req, res) => { seen.push(req.url); res.end('x'); });
  for (const p of [`/g/${'0'.repeat(24)}/a.png`, `/i/${'0'.repeat(32)}/x`, '/lume.db', '/telefon.json', '/app/..%2f..%2fx', '/k/kisa', '//baska.site/', '/app/a?b=%00\\']) { const r = await ask(p); if (p !== '/app/a?b=%00\\') assert.equal(r.status, 404, p); }
  assert.equal((await ask('/k/' + 'a'.repeat(16))).status, 405);
  assert.equal((await ask('/', { method: 'POST', body: 'x' })).status, 405);
  assert.equal((await ask('/k/' + 'a'.repeat(16), { method: 'POST', body: 'x', headers: { 'Content-Length': String(17 * 1024 * 1024) } })).status, 413);
  assert.deepEqual(seen, ['/app/a'], 'soru işaretinden sonrası da iletilmez');
  // İki taraftaki liste aynı olmalı
  const list = (f) => /const PATHS = (.*);/.exec(read(f))[1];
  assert.equal(list('src/kopru/worker.mjs'), list('src/main/bridge.js'));
});

test('parolası yanlış olan bilgisayar yerine geçemez; bilgisayar yokken telefona açık yanıt verilir', async (t) => {
  const { ask, connect } = await relay('gizli'); const conf = { host: 'a.b.workers.dev', key: 'baska' };
  const bridge = createBridge({ config: () => conf, port: () => 1, connect, first: 10 });
  t.after(() => bridge.stop());
  bridge.start();
  await new Promise((r) => { setTimeout(r, 60); });
  assert.equal(bridge.on, false);
  const r = await ask('/');
  assert.equal(r.status, 503); assert.match(await r.text(), /bağlı değil/);
  assert.equal((await ask('/pc')).status, 401);
  conf.key = 'gizli'; bridge.restart();
  await until(() => bridge.on);
});

test('bağlantı kopunca bekleyen istek hemen biter, bilgisayar kendiliğinden yeniden bağlanır; durdurulunca bağlanmaz', async (t) => {
  const { ask, bridge, socks } = await setup(t, (req, res) => { if (req.url === '/icon.png') res.end('ok'); });
  const slow = ask('/');
  await new Promise((r) => { setTimeout(r, 30); });
  for (const s of [socks[0], socks[0].peer]) { s.readyState = 3; s.gone(); } // ağ koptu: iki uç da haber alır
  assert.equal((await slow).status, 504);
  await until(() => !bridge.on || socks.length > 1);
  await until(() => bridge.on && socks.length > 1);
  assert.equal(await (await ask('/icon.png')).text(), 'ok');
  bridge.stop();
  await new Promise((r) => { setTimeout(r, 80); });
  assert.equal(bridge.on, false); assert.equal((await ask('/icon.png')).status, 503);
});

test('yavaş telefon bilgisayarın belleğini doldurmaz: onay gelmeden en çok sekiz parça gönderilir', async () => {
  const server = http.createServer((q, r) => { r.writeHead(200, { 'Content-Length': 20 * 1024 * 1024 }); r.end(Buffer.alloc(20 * 1024 * 1024)); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const sent = []; const ws = { readyState: 1, send: (b) => sent.push(b), close() {} };
  const b = createBridge({ config: () => ({ host: 'a.b.workers.dev', key: 'x' }), port: () => server.address().port, connect: () => ws });
  b.start(); ws.onopen();
  const f = (type, id, d = '') => { const h = Buffer.alloc(5); h[0] = type; h.writeUInt32LE(id, 1); const x = Buffer.concat([h, Buffer.from(d)]); return { data: x.buffer.slice(x.byteOffset, x.byteOffset + x.length) }; };
  ws.onmessage(f(1, 7, JSON.stringify({ m: 'GET', p: '/katman.apk', n: 0 })));
  await until(() => sent.length >= 9);
  await new Promise((r) => { setTimeout(r, 100); });
  assert.equal(sent.filter((x) => x[0] === 6).length, 8);
  ws.onmessage(f(3, 7));
  await until(() => sent.filter((x) => x[0] === 6).length === 9);
  b.stop(); server.closeAllConnections(); server.close();
});

// ---------------------------------------------------------------- Cloudflare kurulumu
function cloudflare(over = {}) {
  const log = [];
  const fetch = async (url, o) => {
    const p = url.replace('https://cf', ''); log.push({ p, m: o.method, body: o.body, auth: o.headers.Authorization });
    const key = `${o.method} ${p}`;
    const v = over[key] || { 'GET /accounts?per_page=50': { result: [{ id: 'hesap' }] }, 'GET /accounts/hesap/workers/subdomain': { result: { subdomain: 'lume' } }, 'GET /accounts/hesap/workers/scripts': { result: [] } }[key] || { result: {} };
    return new Response(JSON.stringify({ success: !v.status, ...v }), { status: v.status || 200 });
  };
  return { log, run: (more = {}) => install({ token: 't'.repeat(40), name: 'atolye-1', key: 'gizli', code: 'kod', random: 'ab12', api: 'https://cf', fetch, ...more }) };
}

test('aracı sunucu kullanıcının hesabına yüklenir ve açılır', async () => {
  const c = cloudflare();
  const host = await c.run();
  assert.equal(host, 'atolye-1.lume.workers.dev'); assert.match(host, HOST);
  const put = c.log.find((x) => x.m === 'PUT');
  assert.equal(put.p, '/accounts/hesap/workers/scripts/atolye-1'); assert.equal(put.auth, 'Bearer ' + 't'.repeat(40));
  const meta = JSON.parse(await put.body.get('metadata').text());
  assert.equal(meta.main_module, 'worker.mjs');
  assert.deepEqual(meta.migrations, { new_tag: 'v1', new_sqlite_classes: ['Kopru'] });
  assert.deepEqual(meta.bindings.map((b) => [b.type, b.name]), [['durable_object_namespace', 'KOPRU'], ['secret_text', 'ANAHTAR']]);
  const file = put.body.get('worker.mjs');
  assert.equal(file.type, 'application/javascript+module'); assert.equal(await file.text(), 'kod');
  assert.equal(c.log.at(-1).p, '/accounts/hesap/workers/scripts/atolye-1/subdomain');
  assert.deepEqual(JSON.parse(c.log.at(-1).body), { enabled: true, previews_enabled: false });
});

test('yeniden kurulumda göç adımı yinelenmez; hesabın adresi yoksa alınır', async () => {
  const c = cloudflare({ 'GET /accounts/hesap/workers/scripts': { result: [{ id: 'atolye-1', migration_tag: 'v1' }] }, 'GET /accounts/hesap/workers/subdomain': { status: 404, errors: [{ code: 10007, message: 'yok' }] }, 'PUT /accounts/hesap/workers/subdomain': { result: { subdomain: 'atolye-ab12' } } });
  assert.equal(await c.run(), 'atolye-1.atolye-ab12.workers.dev');
  assert.equal(JSON.parse(await c.log.find((x) => x.p.endsWith('/scripts/atolye-1')).body.get('metadata').text()).migrations, undefined);
});

test('Cloudflare hataları Türkçe ve ne yapılacağını söyleyerek döner', async () => {
  const at = async (over, more) => { try { await cloudflare(over).run(more); } catch (e) { assert.ok(e instanceof UserError, e.stack); return e.message; } return assert.fail('hata beklenirdi'); };
  assert.match(await at({}, { token: 'kısa' }), /benzemiyor/);
  assert.match(await at({ 'GET /accounts?per_page=50': { status: 401 } }), /kabul etmedi/);
  // Cloudflare yanlış kopyalanan belgeye 403 ile de yanıt veriyor (24.12.2026'da gerçek API'de görüldü)
  assert.match(await at({ 'GET /accounts?per_page=50': { status: 403, errors: [{ code: 9109, message: 'Invalid access token' }] } }), /kabul etmedi/);
  assert.match(await at({ 'GET /accounts?per_page=50': { result: [] } }), /hesap görünmüyor/);
  assert.match(await at({ 'PUT /accounts/hesap/workers/scripts/atolye-1': { status: 403 } }), /yetkisi/);
  assert.match(await at({ 'PUT /accounts/hesap/workers/scripts/atolye-1': { status: 500, errors: [{ message: 'iç hata' }] } }), /iç hata/);
  assert.match(await at({}, { fetch: async () => { throw new Error('ağ'); } }), /ulaşılamadı/);
  const u = new URL(TOKEN_URL);
  assert.equal(u.hostname, 'dash.cloudflare.com');
  assert.deepEqual(JSON.parse(u.searchParams.get('permissionGroupKeys')), [{ key: 'workers_scripts', type: 'edit' }, { key: 'account_settings', type: 'read' }]);
});

test('QR koddaki aracı adresi yalnız workers.dev olabilir; Android kabuğu aynı kuralı uygular', () => {
  const at = (r) => link.readPairing(`#d=${'a'.repeat(16)}&k=${link.toUrl(new Uint8Array(32))}&a=192.168.1.20:4780&r=${encodeURIComponent(r)}`).r;
  assert.equal(at('atolye-1.lume.workers.dev'), 'atolye-1.lume.workers.dev');
  for (const bad of ['', 'kotu.site', 'a.b.workers.dev.kotu.site', 'a.b.workers.dev/x', 'a.b.workers.dev:80', 'x@a.b.workers.dev', 'workers.dev', 'a.workers.dev']) assert.equal(at(bad), null, bad);
  const java = read('telefon/android/java/tr/katman/telefon/MainActivity.java');
  assert.match(java, /RELAY = "https:\/\/\[a-z0-9-\]\{1,63\}\\\\\.\[a-z0-9-\]\{1,63\}\\\\\.workers\\\\\.dev"/);
});
