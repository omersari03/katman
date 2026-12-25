'use strict';
// Sürüm 0.29.0 — iPhone'da ana ekrana eklenen sayfa: ekranlar ve kayıtların kopyası telefonda durur, bağlantı yokken açılır.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { ui, read, later, until, pc, iphone, depot } = require('./phone-box');

const CFG = 'katman.telefon';
const order = (ref, name) => ({ client_ref: ref, customer: { first_name: name }, items: [{ name: 'Vazo', qty: 2, unit_price_kurus: 1500 }] });
/** İlk açılış: ekranlar ve kopya telefona alınana kadar bekler. */
async function first(t, o) {
  const s = await pc(t, o); const mem = new Map(); const d = depot(s);
  const a = iphone(s, mem, d);
  assert.equal((await a.api('orders.list', {})).ok, true);
  a.hide(); // uygulamadan çıkılırken kopya hemen alınır
  await until(() => a.seen().copy && a.st.warm, 'kopya');
  return { s, mem, d, a };
}

test('iPhone: ilk açılıştan sonra uygulama bağlantı olmadan açılır; ekranların hepsi telefondadır', async (t) => {
  const { d, a } = await first(t, { orders: 2 });
  assert.equal(d.registered, '/', 'simgenin açtığı giriş sayfası da kapsanmalı');
  assert.equal(a.st.tick, null, 'ekranlar zaten yeni: ilk açılışta sayfa yenilenmez');
  d.down = true; d.asked.length = 0;
  const door = await d.get('/', { mode: 'navigate' });
  assert.match(door.headers.get('content-type'), /^text\/html/);
  assert.match(door.headers.get('content-security-policy'), /default-src 'self'.*frame-ancestors 'none'/);
  const seen = new Set();
  const load = async (page, html) => {
    for (const m of html.matchAll(/<(?:script|link|img)\b[^>]*?(?:src|href)="([^"#]+)"/g)) {
      const p = new URL(m[1], 'https://x' + page).pathname;
      const r = await d.get(p); assert.equal(r.status, 200, p); seen.add(p);
      if (/\.css$/.test(p)) { assert.match(r.headers.get('content-type'), /^text\/css/, p); for (const f of (await r.text()).matchAll(/url\(["']?([^"')]+\.woff2)/g)) { const q = new URL(f[1], 'https://x' + p).pathname; assert.equal((await d.get(q)).status, 200, q); } }
      if (/\.js$/.test(p)) assert.match(r.headers.get('content-type'), /^text\/javascript/, p);
    }
  };
  await load('/', await door.text());
  await load('/app/index.html', await (await d.get('/app/index.html', { mode: 'navigate' })).text());
  assert.ok(seen.has('/giris.js') && seen.has('/app/phone.js') && seen.has('/app/js/core.js') && seen.size > 25, [...seen].join());
  for (const p of ['/app/engine.js', '/app/sql-wasm.wasm']) assert.equal((await d.get(p)).status, 200, p);
  assert.deepEqual(d.asked, [], 'ağa hiç çıkılmadı');
});

test('iPhone: kayıtlar ve sürümlü adresler saklanan ekranlara karışmaz; saklanmayan sayfa bilgisayardan istenir', async (t) => {
  const { d } = await first(t);
  let mixed = 0;
  const ask = (url, method = 'GET') => d.sw.fetch({ request: { url, method, mode: 'cors' }, respondWith: (p) => { mixed += 1; p.catch(() => {}); } });
  ask('https://a.b.workers.dev/k/' + 'a'.repeat(16), 'POST');
  ask('https://baska.site/app/index.html');
  ask(`https://a.b.workers.dev/app/v${ui.hash}/js/core.js`);
  ask('https://a.b.workers.dev/app/sw.js');
  ask('https://a.b.workers.dev/katman.apk');
  assert.equal(mixed, 0);
  assert.equal((await d.get('/app/yok.js')).status, 404);
  assert.equal(d.asked.at(-1), '/app/yok.js');
});

test('iPhone: bağlantı yokken alınan sipariş bekler, bağlanınca bir kez kaydedilir', async (t) => {
  const { s, mem, d } = await first(t, { orders: 1 });
  d.down = true;
  const b = iphone(s, mem, d, { cached: true });
  assert.equal((await b.api('orders.list', {})).data.length, 1, 'son kopya görünür');
  assert.deepEqual({ ...(await b.api('orders.create', order('ip-1', 'Deniz'))).data }, { queued: true });
  assert.match((await b.api('orders.create', { ...order('ip-2', 'X'), items: [] })).error, /ürün/i);
  assert.equal((await b.api('customers.save', { first_name: 'X' })).ok, false, 'başka kayıt bağlantı ister');
  // Uygulama kapatılıp yeniden açılsa da sipariş durur
  const c = iphone(s, mem, d, { cached: true });
  assert.equal((await c.api('orders.list', {})).data.length, 1);
  assert.equal(c.held().length, 1);
  d.down = false; c.st.down = false; c.wake();
  await until(() => !c.held().length, 'gönderme');
  assert.deepEqual(s.api['orders.list']({}).map((o) => o.ship_name).filter((n) => n === 'Deniz'), ['Deniz']);
  // Bağlantı gelince kopya yenilenir, sonraki sorular ağa çıkmaz
  await until(async () => (await c.api('orders.list', {})).data.length === 2 && c.seen().copy.rev === s.phone.rev, 'yeni kopya');
  s.calls.length = 0;
  assert.equal((await c.api('orders.list', {})).data.length, 2);
  assert.deepEqual(s.calls, []);
});

test('iPhone: müşteri kayıtları yalnız ana ekran uygulamasında saklanır; sekmede ve ev ağı adresinde saklanmaz', async (t) => {
  for (const how of [{ tab: true }, { insecure: true }]) {
    const s = await pc(t, { orders: 1 }); const mem = new Map(); const d = depot(s);
    const a = iphone(s, mem, d, how);
    assert.equal((await a.api('orders.list', {})).data.length, 1);
    a.wake(); await later(60);
    assert.equal(a.seen().copy, undefined);
    assert.deepEqual([d.all.size, d.registered], [0, null]);
    assert.ok(!a.net.includes('database'));
  }
});

test('iPhone: telefon kopyayı silmişse uygulama takılmaz, kopya yeniden alınır', async (t) => {
  const { s, mem, d } = await first(t, { orders: 1 });
  d.all.delete('katman-kayit');
  const b = iphone(s, mem, d, { cached: true });
  assert.equal((await b.api('orders.list', {})).data.length, 1);
  await until(() => b.st.warm, 'yeni kopya');
  assert.ok(d.all.get('katman-kayit').size);
  s.calls.length = 0;
  assert.equal((await b.api('orders.list', {})).data.length, 1);
  assert.deepEqual(s.calls, []);
});

test('iPhone: program güncellenince yeni ekranlar alınır, eskisi silinir; yarım kalan kurulum kullanılmaz', async (t) => {
  const { s, mem, d } = await first(t);
  const old = 'katman-ekran-0123456789abcdef';
  d.all.set(old, new Map([...d.all.get('katman-ekran-' + ui.hash)].map(([k, v]) => [k, k === '/app/index.html' ? Buffer.from('eski') : v])));
  d.all.delete('katman-ekran-' + ui.hash);
  assert.equal(await (await d.get('/app/index.html', { mode: 'navigate' })).text(), 'eski');
  // Yarım kurulum: işareti olmayan kopya seçilmez
  d.all.set('katman-ekran-' + ui.hash, new Map([['/app/index.html', Buffer.from('yarım')]]));
  assert.equal(await (await d.get('/app/index.html', { mode: 'navigate' })).text(), 'eski');
  const b = iphone(s, mem, d, { cached: true });
  await b.api('orders.list', {});
  await until(() => b.st.tick, 'yeni ekranlar');
  assert.deepEqual([...d.all.keys()].filter((k) => /ekran/.test(k)), ['katman-ekran-' + ui.hash]);
  b.st.tick();
  assert.equal(b.st.reloads, 1, 'yeni ekranlar için sayfa yenilenir');
  assert.equal(await (await d.get('/app/index.html', { mode: 'navigate' })).text(), ui.files.get('index.html').toString());
});

test('iPhone: telefonda yer yoksa program çalışmayı sürdürür, ekranlar art arda yeniden indirilmez', async (t) => {
  const s = await pc(t, { orders: 1 }); const mem = new Map(); const d = depot(s); d.full = true;
  const a = iphone(s, mem, d);
  assert.equal((await a.api('orders.list', {})).data.length, 1);
  a.wake();
  await until(() => a.net.includes('ui'), 'deneme');
  await later(2200);
  assert.ok(a.net.filter((x) => x === 'ui').length <= 2, a.net.join());
  assert.equal((await a.api('orders.create', order('dolu', 'Ece'))).ok, true);
  assert.equal((await d.get('/app/index.html', { mode: 'navigate' })).status, 200, 'eksik kopya yerine bilgisayardan açılır');
  // Yer açılınca kurulum kaldığı yerden değil, baştan ve eksiksiz yapılır
  d.full = false; a.hide();
  await until(() => a.seen().copy, 'kurulum');
  d.down = true;
  assert.equal((await d.get('/app/js/core.js')).status, 200);
});

test('iPhone: bağlantı kaldırılınca kayıtların kopyası ve anahtar silinir', async (t) => {
  const { s, mem, d } = await first(t, { orders: 1 });
  s.phone.remove(s.pair.d);
  const b = iphone(s, mem, d, { cached: true });
  b.api('orders.list', {});
  await until(() => b.st.left, 'çıkış');
  assert.match(decodeURIComponent(b.st.left), /^\/#mesaj=.*kaldırılmış/);
  assert.equal(mem.has(CFG), false);
  assert.equal(d.all.has('katman-kayit'), false);
  for (const [n, m] of d.all) for (const v of m.values()) assert.ok(!v.includes('Müşteri 0'), n);
});

test('iPhone: ana ekran simgesi her açılışta aynı bağlantıyı verir; kopya bilgisi silinmez, yeni QR kod eskisinin yerine geçer', () => {
  const run = (saved, d) => {
    const mem = new Map(saved ? [[CFG, JSON.stringify(saved)]] : []); let left = null;
    const el = { set textContent(v) {}, hidden: false, innerHTML: '' };
    const box = { document: { getElementById: () => el }, localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) }, navigator: { standalone: true, userAgent: 'iPhone' }, matchMedia: () => ({ matches: false }), CSS: { supports: () => true }, Promise, URLSearchParams, TextEncoder, TextDecoder, location: { hash: `#d=${d}&k=${'A'.repeat(43)}&a=192.168.1.5:4780&r=a.b.workers.dev`, replace: (u) => { left = u; } }, nacl: {} };
    box.window = box.self = box;
    vm.createContext(box);
    vm.runInContext(read('src/phone/link.js'), box);
    vm.runInContext(read('src/phone/giris.js'), box);
    assert.equal(left, '/app/index.html');
    return JSON.parse(mem.get(CFG));
  };
  const a = 'a'.repeat(16); const b = 'b'.repeat(16);
  assert.deepEqual(run(null, a), { d: a, k: 'A'.repeat(43), a: ['192.168.1.5:4780'], r: 'a.b.workers.dev' });
  const saved = { d: a, k: 'A'.repeat(43), b: 'oturum', copy: { rev: 5, at: 1 } };
  assert.deepEqual(run(saved, a), saved);
  assert.equal(run(saved, b).copy, undefined);
});
