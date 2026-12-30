'use strict';
// Telefon ile bilgisayar arasındaki dil (iki tarafta aynı dosya kullanılır).
// Paket: her nesne JSON'a çevrilir, içindeki ikili veriler (model noktaları, dosya parçaları) sona eklenir.
// Zarf: paket, telefona özel 256 bit anahtarla şifrelenir ve imzalanır (NaCl secretbox). Anahtar ağdan geçmez,
// yalnız QR kodla telefona aktarılır; anahtarı olmayan ne okuyabilir ne de işlem yaptırabilir.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('tweetnacl'));
  else root.KatmanLink = factory(root.nacl);
})(typeof self !== 'undefined' ? self : this, (nacl) => {
  const TYPES = { Float32Array, Float64Array, Int32Array, Uint32Array, Int16Array, Uint16Array, Int8Array, Uint8Array, Uint8ClampedArray };
  const utf8 = new TextEncoder();
  const text = new TextDecoder();

  function pack(value) {
    const bins = [];
    const walk = (v) => {
      if (v === null || typeof v !== 'object') return typeof v === 'function' ? undefined : v;
      if (v instanceof ArrayBuffer) v = new Uint8Array(v);
      if (ArrayBuffer.isView(v)) {
        const type = Object.keys(TYPES).find((t) => v.constructor.name === t) || 'Uint8Array'; // Buffer → Uint8Array
        bins.push(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
        return { $bin: bins.length - 1, t: type, n: v.byteLength };
      }
      if (Array.isArray(v)) return v.map(walk);
      const o = {};
      for (const k of Object.keys(v)) o[k] = walk(v[k]);
      return o;
    };
    const json = utf8.encode(JSON.stringify(walk(value)) ?? 'null');
    const out = new Uint8Array(4 + json.length + bins.reduce((a, b) => a + b.length, 0));
    new DataView(out.buffer).setUint32(0, json.length, true);
    out.set(json, 4);
    let at = 4 + json.length;
    for (const b of bins) { out.set(b, at); at += b.length; }
    return out;
  }

  function unpack(bytes) {
    const len = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);
    const value = JSON.parse(text.decode(bytes.subarray(4, 4 + len)));
    let at = 4 + len;
    // İkili veriler yazıldıkları sırayla gelir; her biri kendi belleğine kopyalanır
    const walk = (v) => {
      if (v === null || typeof v !== 'object') return v;
      if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = walk(v[i]); return v; }
      if (Number.isInteger(v.$bin) && TYPES[v.t]) {
        if (!Number.isInteger(v.n) || v.n < 0 || at + v.n > bytes.length) throw new Error('Eksik veri');
        const part = bytes.slice(at, at + v.n);
        at += v.n;
        return new TYPES[v.t](part.buffer, part.byteOffset, v.n / TYPES[v.t].BYTES_PER_ELEMENT);
      }
      for (const k of Object.keys(v)) v[k] = walk(v[k]);
      return v;
    };
    return walk(value);
  }

  const seal = (value, key) => {
    const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
    const box = nacl.secretbox(pack(value), nonce, key);
    const out = new Uint8Array(nonce.length + box.length);
    out.set(nonce);
    out.set(box, nonce.length);
    return out;
  };
  // Anahtar yanlışsa veya veri yolda değiştirildiyse null
  const open = (bytes, key) => {
    const n = nacl.secretbox.nonceLength;
    if (!bytes || bytes.length < n + nacl.secretbox.overheadLength) return null;
    const plain = nacl.secretbox.open(bytes.subarray(n), bytes.subarray(0, n), key);
    if (!plain) return null;
    try { return unpack(plain); } catch (_) { return null; }
  };

  const toB64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const fromB64 = (s) => { const b = atob(s); const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return out; };
  const toUrl = (bytes) => toB64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromUrl = (s) => fromB64(String(s).replace(/-/g, '+').replace(/_/g, '/'));

  // QR kodundaki bağlantı bilgisi: d=cihaz, k=anahtar, a=bilgisayarın adresleri
  // Yalnız ev / işyeri ağı (ve Tailscale) adresleri: bir web sayfası telefonu internetteki bir sunucuya bağlayamasın
  const LAN = /^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|127\.0)\.\d{1,3}\.\d{1,3}:\d{2,5}$/;
  // Ev dışından bağlantı: kullanıcının kendi aracı sunucusu (src/kopru). Telefon buna bağlanmadan önce sorar (giris.js)
  const RELAY = /^[a-z0-9-]{1,63}\.[a-z0-9-]{1,63}\.workers\.dev$/;
  const readPairing = (s) => {
    const q = new URLSearchParams(String(s || '').replace(/^[^#?]*[#?]/, ''));
    const d = q.get('d') || ''; const k = q.get('k') || '';
    if (!/^[a-f0-9]{16}$/.test(d) || !/^[\w-]{43}$/.test(k)) return null;
    const r = q.get('r') || '';
    return { d, k, a: (q.get('a') || '').split(',').filter((x) => LAN.test(x)), r: RELAY.test(r) ? r : null };
  };

  const PART = 512 * 1024; // dosyalar bu boyda parçalarla gönderilir

  // Kayıt değiştirmeyen işlemler. Yalnız bunların yanıtı telefonda saklanır veya telefondaki kopyadan verilir.
  const READS = /^(?:meta\.statuses|dashboard|settings\.(?:get|preview)|categories\.list|accounts\.(?:list|movements)|transactions\.list|reports\.\w+|customers\.(?:list|get|findByPhone)|orders\.(?:list|get|cartTotals|flowPlan)|products\.(?:list|get|printHistory|recipeOutcome|recipeText|costPreview|skuSuggest|stock)|filaments\.(?:list|movements|printStats)|production\.(?:board|pending|productPlates|productColors|defects|workshop|fit)|printers\.(?:list|get|statuses)|printerCatalog\.list|market\.(?:meta|config|quote|products)|stl\.(?:params|riskParams)|\w+\.deleteCheck)$/;

  /**
   * Kayıtlar değişmediği sürece aynı soru bilgisayara ikinci kez sorulmaz.
   * stamp(): kayıtların bilinen son sürümü; null ise saklanmaz. Her soran kendi kopyasını alır, birinin değişikliği ötekine geçmez.
   */
  function createCache(stamp, max = 60) {
    const map = new Map();
    return async (key, ask) => {
      const at = stamp();
      let hit = at === null ? null : map.get(key);
      if (!hit || hit.at !== at) {
        hit = { at, value: ask() };
        if (at !== null) {
          map.set(key, hit);
          if (map.size > max) map.delete(map.keys().next().value);
          const drop = () => { if (map.get(key) === hit) map.delete(key); };
          hit.value.then((r) => { if (!r.ok || stamp() !== at) drop(); }, drop);
        }
      }
      return structuredClone(await hit.value);
    };
  }

  /**
   * Telefon tarafı: isteği şifreler, yanıtı doğrular. post(adres, baytlar, { timeout }) → { status, bytes }
   * Yanıt gelmezse aynı işlem numarasıyla yeniden sorulur; bilgisayar o işlemi ikinci kez yapmaz.
   */
  function createClient({ device, key, post, boot = null }) { // boot: önceki oturum numarası; hâlâ geçerliyse ilk istek yinelenmez
    const secret = typeof key === 'string' ? fromUrl(key) : key;
    const raw = async (base, msg, opts = {}) => {
      for (let i = 0; i < 3; i++) {
        const body = seal({ ...msg, boot, z: SMALL ? 1 : 0 }, secret);
        const r = await post(`${base}/k/${device}`, body, opts);
        if (r.status === 404) throw Object.assign(new Error('Bilgisayar bu telefonu tanımıyor.'), { code: 'UNKNOWN' });
        const m = r.status === 200 ? open(r.bytes, secret) : null;
        const mine = toB64(body.subarray(0, 24));
        if (!m || m.re !== mine) throw Object.assign(new Error('Bilgisayardan geçersiz yanıt geldi.'), { code: 'BAD' });
        if (m.removed) throw Object.assign(new Error('Bu telefonun bağlantısı bilgisayardan kaldırılmış.'), { code: 'REMOVED' });
        if (m.boot !== boot) boot = m.boot;
        if (m.again) continue; // program yeniden başlamış: yeni oturum numarasıyla bir kez daha
        return m.z ? { ...m, ...unpack(await gunzip(m.z)) } : m;
      }
      throw new Error('Bilgisayarla oturum açılamadı.');
    };
    return { raw, get boot() { return boot; } };
  }

  // ---- Android uygulamasının kabuğu ile konuşma (KatmanNative: telefon/android/…/MainActivity.java)
  const waiting = new Map(); let seq = 0;
  if (typeof window !== 'undefined') window.__net = (id, status) => { const w = waiting.get(id); waiting.delete(id); if (w) w(status); };
  const ask = (fn) => new Promise((resolve) => { const id = `${Date.now().toString(36)}-${++seq}`; waiting.set(id, (status) => resolve({ id, status })); fn(id); });
  const body = async (id) => new Uint8Array(await (await fetch(`/net/${id}`)).arrayBuffer());
  const nativePost = (native) => async (url, bytes, { timeout = 15000 } = {}) => {
    const r = await ask((id) => native.post(id, url, toB64(bytes), timeout));
    if (r.status <= 0) throw new Error('Bilgisayara ulaşılamadı.');
    return { status: r.status, bytes: await body(r.id) };
  };
  // Aynı ağda telefon bağlantısı açık bilgisayarlar: ["192.168.1.20:4780", …]
  const nativeScan = async (native, port) => { const r = await ask((id) => native.scan(id, port)); return JSON.parse(text.decode(await body(r.id)) || '[]'); };
  const SMALL = typeof DecompressionStream !== 'undefined'; // sıkıştırılmış yanıt açılabiliyor
  const gunzip = async (bytes) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
  const putFile = (native, path, bytes) => {
    let ok = true;
    for (let at = 0; ok && (at === 0 || at < bytes.length); at += PART) ok = native.putFile(`${path}.yeni`, toB64(bytes.subarray(at, at + PART)), at > 0);
    if (!ok || !native.commitFile(path)) throw new Error('Telefonda yer kalmamış olabilir; dosya yazılamadı.');
  };
  // ---- telefonda saklama: Android'de uygulamanın kendi klasörü, iPhone'da ana ekran uygulamasının kendi deposu
  const nativeDisk = (native) => ({
    put: async (path, bytes) => putFile(native, path, bytes),
    get: async (path) => { const r = await fetch(`/dosya/${path}`); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; },
    images: async () => JSON.parse(native.images()),
    uiHash: async () => native.uiHash(),
    putUi: async (hash, files) => { for (const f of files) putFile(native, `ui/${hash}/${f.p}`, f.d); native.setUi(hash); },
    clear: async () => native.clearAll(),
  });
  const UI = 'katman-ekran-'; const DATA = 'katman-kayit';
  const webDisk = () => {
    const screens = async () => (await caches.keys()).filter((k) => k.startsWith(UI));
    return {
      put: async (path, bytes) => (await caches.open(DATA)).put(`/dosya/${path}`, new Response(bytes)),
      get: async (path) => { const r = await (await caches.open(DATA)).match(`/dosya/${path}`); return r ? new Uint8Array(await r.arrayBuffer()) : null; },
      images: async () => (await (await caches.open(DATA)).keys()).map((r) => new URL(r.url).pathname).filter((p) => p.startsWith('/dosya/gorsel/')).map((p) => p.slice(14)),
      uiHash: async () => { for (const k of await screens()) if (await (await caches.open(k)).match('/app/hazir')) return k.slice(UI.length); return ''; },
      async putUi(hash, files) {
        await navigator.serviceWorker.register('/app/sw.js', { scope: '/' }); // ekranları saklanan kopyadan açan dosya
        const c = await caches.open(UI + hash);
        await Promise.all(files.map((f) => c.put(`/app/${f.p}`, new Response(f.d))));
        await c.put('/app/hazir', new Response('1')); // en son yazılır: yarım kalan kurulum kullanılmaz
        for (const k of await screens()) if (k !== UI + hash) await caches.delete(k);
        if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // telefon yer açarken bunları silmesin
      },
      clear: async () => { await caches.delete(DATA); }, // ekranlarda kayıt yoktur; kalırlar ki "bağlantı kaldırıldı" sayfası da açılabilsin
    };
  };
  // Ana ekrana eklenmiş sayfa mı? Sıradan sekmede müşteri kaydı saklanmaz
  const installed = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  /** Telefonda saklama yeri; yoksa null (ev ağı adresinden eklenen iPhone: tarayıcı orada saklamaya izin vermez). */
  const diskOf = (native) => (native ? nativeDisk(native) : window.isSecureContext && navigator.serviceWorker && window.caches && SMALL && installed() ? webDisk() : null);
  /** Bilgisayardaki programın ekranlarını telefona kurar (yalnız sürüm değiştiyse çağrılır). */
  async function installUi({ client, base, disk }) {
    const m = await client.raw(base, { t: 'ui' }, { timeout: 60000 });
    if (!m.gz || !/^[a-f0-9]{16}$/.test(m.hash)) throw new Error(m.error || 'Ekranlar alınamadı.');
    await disk.putUi(m.hash, unpack(await gunzip(m.gz)));
    return m.hash;
  }

  return { pack, unpack, seal, open, toB64, fromB64, toUrl, fromUrl, readPairing, createClient, nativePost, nativeScan, installUi, diskOf, installed, gunzip, createCache, READS, PART };
});
