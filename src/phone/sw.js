'use strict';
// iPhone'da ana ekrana eklenen sayfa: programın ekranları telefonda saklanan kopyadan açılır, bağlantı olmasa da çalışır.
// Kopyayı link.js (webDisk) yazar; burası yalnız okur. Kopya yoksa veya eksikse istek eskisi gibi bilgisayara gider.
// Kayıtlar buradan geçmez: onlar şifreli /k/ iletisiyle gelir ve bu dosya o isteklere karışmaz.
const UI = 'katman-ekran-';
const CSP = '@@CSP@@';
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', wasm: 'application/wasm', json: 'application/json' };
const DOOR = /^\/(?:giris\.(?:js|css)|nacl\.js|link\.js|icon\.png|logo\.png)$/;

// Bir sayfanın bütün dosyaları aynı sürümden gelsin: hangi kopyanın kullanılacağına sayfa açılırken karar verilir
let chosen = null;
const choose = async () => {
  for (const k of await caches.keys()) {
    if (!k.startsWith(UI)) continue;
    const c = await caches.open(k);
    if (await c.match('/app/hazir')) return c;
  }
  return null;
};
async function kept(path, page) {
  if (page || !chosen) chosen = choose().catch(() => null);
  const c = await chosen;
  const hit = c && await c.match(path);
  if (!hit) { if (!c) chosen = null; return null; }
  const type = TYPE[path.split('.').pop()] || 'application/octet-stream';
  return new Response(await hit.arrayBuffer(), { headers: { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...(type === TYPE.html ? { 'Content-Security-Policy': CSP } : {}) } });
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== self.location.origin) return;
  const p = u.pathname;
  const path = p === '/' ? '/app/giris.html' : DOOR.test(p) ? `/app${p}` : p;
  // Sürümlü adresler (/app/v…/) bilgisayardan açılmış sayfanındır; tarayıcı onları zaten saklar
  if (!/^\/app\/[\w.-]/.test(path) || /^\/app\/v[a-f0-9]{16}\//.test(path) || path === '/app/sw.js') return;
  e.respondWith(kept(path, e.request.mode === 'navigate').catch(() => null).then((r) => r || fetch(e.request)));
});
