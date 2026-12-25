'use strict';
// Telefondaki program ile bilgisayar arasındaki köprü. Ekranlar bilgisayardakinin aynısıdır; bu dosya
// preload.js'in yerini tutar: işlemleri bilgisayara gönderir, dosya seçme / kaydetme işini telefonda yapar.
// Kayıtların kopyası telefonda durur (Android uygulaması ve aracı üzerinden ana ekrana eklenen iPhone): kopya güncelken
// ekranlar ağa sorulmadan açılır; bağlantı yoksa son kopya gösterilir, yeni sipariş telefonda bekler ve bağlantı gelince
// bilgisayara kaydedilir.
(() => {
  const K = window.KatmanLink;
  const native = window.KatmanNative || null;
  const disk = K.diskOf(native); // telefonda saklama yeri; null: her şey bilgisayardan gelir
  const CFG = 'katman.telefon';
  const QUEUE = 'katman.bekleyen'; // bağlantı yokken alınan siparişler
  const load = () => { try { return JSON.parse(localStorage.getItem(CFG)); } catch (_) { return null; } };
  const cfg = load();
  if (!cfg || !cfg.k) { location.replace('/'); return; }
  let gone = false; // bağlantı kaldırıldı: sayfa kapanana kadar telefona artık hiçbir şey yazılmaz
  const store = () => { if (!gone) localStorage.setItem(CFG, JSON.stringify(cfg)); };
  const uid = () => K.toUrl(crypto.getRandomValues(new Uint8Array(12)));
  const later = (ms) => new Promise((r) => setTimeout(r, ms));
  document.documentElement.classList.add('phone');
  if (native) document.documentElement.classList.add('android');

  const webPost = async (url, bytes, { timeout = 15000 } = {}) => {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), timeout);
    try { const r = await fetch(url, { method: 'POST', body: bytes, signal: c.signal, cache: 'no-store' }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) }; } finally { clearTimeout(t); }
  };
  const client = K.createClient({ device: cfg.d, key: cfg.k, boot: cfg.b || null, post: native ? K.nativePost(native) : webPost });

  // ---------------------------------------------------------------- bağlantı durumu
  let base = null;         // bilgisayarın adresi; bağlantı yoksa null (iPhone'da sayfa zaten bilgisayardan geldiği için '')
  let rev = 0; let boot = null; let shown = false;
  let seen = 0;            // bilgisayarın bildirdiği en yeni kayıt sürümü
  const saw = (m) => { if (m.rev > seen) seen = m.rev; };
  // Telefondaki kopya, bilgisayardaki kayıtların şu anki hâli mi?
  const current = () => on() && !!cfg.copy && cfg.copy.boot === boot && cfg.copy.rev === seen;
  const IMG = 'data:,g/';  // görsel adresi yerine geçer; gerçek görsel şifreli alınıp yerine konur (aşağıda "görseller")
  const HERE = ((document.currentScript || {}).src || '').replace(/[^/]*$/, ''); // iPhone'da sürümlü adres: dosyalar yeniden inmez
  const info = cfg.info = { version: '', host: '', ...cfg.info, logoUrl: `${HERE}logo.png`, imagesUrl: IMG };
  const level = native && native.level ? native.level() : native ? 1 : 0; // kabuğun sürümü: 2 = ev dışı bağlantı ve görsel saklama, 3 = arama, paylaşılan dosya, kısayol, güncelleme
  let changedFn = () => {};
  const on = () => base !== null;
  const far = () => (native ? /^https:/.test(base || '') : location.protocol === 'https:'); // aracı üzerinden mi bağlı

  const wipe = async (why) => {
    gone = true; base = null;
    localStorage.removeItem(CFG); localStorage.removeItem(QUEUE);
    if (disk) await disk.clear().catch(() => {});
    location.replace('/#mesaj=' + encodeURIComponent(why));
    await later(60000);
  };
  const failed = (e) => { const all = e && e.errors ? e.errors.flatMap((x) => (x && x.errors) || [x]) : [e]; const r = all.find((x) => x && x.code === 'REMOVED'); if (r) return wipe(r.message); return null; };
  const hello = (b, timeout = 4000) => client.raw(b, { t: 'hello', device: native ? native.device() : /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Tarayıcı' }, { timeout }).then((m) => ({ b, m }));
  const tryAll = (list) => (list.length ? Promise.any(list.map((a) => hello(`http://${a}`))) : Promise.reject(new Error('adres yok')));
  const near = () => [...new Set([cfg.last, ...(cfg.a || [])].filter(Boolean))];
  async function find() {
    if (!native) { try { return await hello('', 10000); } catch (e) { await failed(e); throw e; } }
    const known = near();
    // Önce ev ağı; kısa sürede yanıt gelmezse aynı anda aracı sunucu da denenir
    const all = [tryAll(known)];
    if (cfg.r && level > 1) all.push(later(500).then(() => hello(`https://${cfg.r}`, 12000)));
    try { return await Promise.any(all); } catch (e) { await failed(e); }
    // Bilgisayarın adresi değişmiş olabilir: aynı ağda aranır, doğru bilgisayar anahtarından anlaşılır
    const port = Number((known[0] || '').split(':')[1]) || 4780;
    const found = (await K.nativeScan(native, port)).filter((a) => !known.includes(a));
    try { return await tryAll(found); } catch (e) { await failed(e); throw new Error('Bilgisayar bulunamadı'); }
  }

  let connecting = null; let retry = null; let wait = 3000;
  function connect() {
    if (gone) return Promise.resolve(false);
    if (on()) return Promise.resolve(true);
    if (connecting) return connecting;
    clearTimeout(retry);
    connecting = (async () => {
      try {
        const { b, m } = await find();
        if (m.error) throw new Error(m.error);
        base = b; wait = 3000;
        boot = client.boot; rev = seen = m.rev; newShell = m.shell > level;
        info.version = m.version; info.host = m.name;
        if (native && !far()) cfg.last = b.slice(7);
        if (level === 1) native.imageBase(`${b}/g/${m.images}/`);
        cfg.a = m.a; cfg.r = m.r; cfg.b = boot; store(); homeAt = Date.now();
        if (dead) { location.reload(); return true; }
        draw(); loop();
        if (shown && !current()) changedFn(); // bağlantı yokken gösterilen kayıtlar yenilenir
        keepCopy(m.ui);
        flush();
        return true;
      } catch (_) {
        draw();
        if (document.visibilityState === 'visible') { retry = setTimeout(connect, wait); wait = Math.min(20000, wait * 1.5); }
        return false;
      } finally { connecting = null; }
    })();
    return connecting;
  }
  function lost() { if (!on()) return; base = null; draw(); connect(); }
  // Dışarıdan bağlıyken eve dönüldü: ev ağı daha hızlıdır ve internet kotası harcamaz
  let homeAt = 0;
  function home() {
    if (!native || !far() || Date.now() - homeAt < 60000) return;
    homeAt = Date.now();
    tryAll(near()).then(({ b }) => { if (on() && far()) { base = b; cfg.last = b.slice(7); store(); } }).catch(() => {});
  }
  let looping = false;
  // Bilgisayar, başka biri kayıt değiştirdiği anda yanıt verir
  async function loop() {
    if (looping) return;
    looping = true;
    let bad = 0;
    while (on() && document.visibilityState === 'visible') {
      try {
        const m = await client.raw(base, { t: 'wait', rev }, { timeout: 40000 });
        bad = 0;
        if (m.error) throw new Error(m.error);
        if (client.boot !== boot) { boot = client.boot; base = null; connect(); break; } // program yeniden başlamış
        rev = m.rev; saw(m); home();
        if (m.foreign) { changedFn(); keepCopy(); }
      } catch (e) { await failed(e); bad += 1; if (bad >= 2) { looping = false; lost(); return; } await later(700); }
    }
    looping = false;
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { copyNow(); return; } wait = 3000; homeAt = 0; if (on()) { home(); loop(); } else connect(); });
  window.addEventListener('online', () => { wait = 3000; homeAt = 0; if (on()) home(); else connect(); });

  // ---------------------------------------------------------------- bağlantı yokken: son kopya
  let engine = null; let warm = null; // warm: açılmış ve kullanıma hazır motor
  const closeEngine = () => { const old = engine; engine = null; warm = null; if (old) old.then((e) => e && e.close()).catch(() => {}); };
  const script = (src) => new Promise((ok, no) => { if (window.KatmanEngine) { ok(); return; } const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Kayıt motoru açılamadı')); document.head.appendChild(s); });
  const openEngine = () => { if (!engine) { const p = engine = startEngine(); p.then((e) => { if (engine === p) warm = e; }); } return engine; };
  const startEngine = () => (async () => {
    if (!disk || !cfg.copy) return null;
    const copy = await disk.get('kopya.gz');
    if (!copy) { cfg.copy = null; store(); keepCopy(); return null; } // telefon yer açmak için silmiş olabilir: yeniden alınır
    const wasm = await fetch('sql-wasm.wasm');
    if (!wasm.ok) throw new Error('sql-wasm.wasm');
    await script('engine.js');
    return window.KatmanEngine(await K.gunzip(copy), new Uint8Array(await wasm.arrayBuffer()));
  })().catch((e) => { console.error(e); return null; });
  const how = () => (cfg.r ? 'Bilgisayar açık, internete bağlı ve program çalışıyor olmalı.' : 'Bilgisayarda program açık ve telefon aynı Wi-Fi ağında olmalı.');
  const NEED = `Bunun için bilgisayara bağlı olmanız gerekir. ${how()}`;
  // Ekranın sorusu telefondaki kopyadan yanıtlanabiliyorsa ağa hiç çıkılmaz. Çok büyük kopyada bilgisayar daha hızlıdır.
  const COPY_FAST = 1.5 * 1024 * 1024;
  async function local(name, args) {
    if (!disk || !cfg.copy || gone) return null;
    // Düzenlenecek kayıt eski kopyadan açılmasın: bağlantı kurulmak üzereyse kısa süre beklenir
    if (!on() && connecting && /\.get$/.test(name) && name !== 'settings.get') await Promise.race([connecting, later(1500)]);
    if (on() && (!current() || cfg.copy.size > COPY_FAST)) return null;
    // Açılışta hangisi önce hazırsa: motor mu, bağlantı mı? Biri öbürünü bekletmez
    if (!warm) { const e = openEngine(); if (!on() && connecting) await Promise.race([e, connecting]); if (on() && !warm) return null; }
    const e = await openEngine();
    if (!e || (on() && !current())) return null;
    shown = true;
    try { return { ok: true, data: structuredClone(e.api[name](args || {})) }; } catch (x) {
      if (x instanceof e.UserError) return { ok: false, error: x.message };
      console.error(x);
      return on() ? null : { ok: false, error: NEED };
    }
  }
  async function offline(kind, name, args, sent) {
    if (kind === 'sys') return { ok: false, error: sent ? 'Bağlantı koptu. İşlem tamamlanmamış olabilir; bağlantı gelince kontrol edin.' : NEED };
    const e = await openEngine();
    if (!e) return { ok: false, error: NEED };
    try {
      if (name === 'orders.create' && args.client_ref) { const r = e.check(name, args); return r.duplicate ? { ok: true, data: r } : hold(args, sent); }
      const fn = Object.prototype.hasOwnProperty.call(e.api, name) ? e.api[name] : null;
      return fn ? { ok: true, data: fn(args || {}) } : { ok: false, error: NEED };
    } catch (x) {
      if (/readonly database/.test(x.message)) return { ok: false, error: sent ? 'Bağlantı koptu. İşlem kaydedilmemiş olabilir; bağlantı gelince listeden kontrol edin.' : `Kaydedilmedi: bilgisayara bağlı değilsiniz. ${how()}` };
      if (x instanceof e.UserError) return { ok: false, error: x.message };
      console.error(x);
      return { ok: false, error: NEED };
    }
  }
  let copyTimer = null; let copying = false; let copyAt = 0; let copyBad = 0; let wantUi = null;
  // Küçük kopya hemen, büyüğü aralıklı yenilenir (dışarıdayken internet kotası için daha seyrek)
  const pause = () => { const kb = ((cfg.copy || {}).size || 0) / 1024; if (copyBad) return Math.min(300000, 1500 * 2 ** copyBad); return far() ? Math.min(300000, 4000 + kb * 200) : Math.min(30000, 1500 + kb * 15); };
  function keepCopy(ui) { if (!disk) return; if (ui) wantUi = ui; if (!copyTimer) copyTimer = setTimeout(copyNow, Math.max(1500, copyAt + pause() - Date.now())); }
  async function copyNow() {
    clearTimeout(copyTimer); copyTimer = null;
    if (!disk || copying || !on()) return;
    copying = true;
    try {
      if (wantUi && wantUi !== await disk.uiHash()) { const h = await K.installUi({ client, base, disk }); if (!HERE.includes(h)) fresh(); } // iPhone'un ilk açılışında ekranlar zaten bu sürümdür
      wantUi = null;
      if (!current()) {
        const m = await client.raw(base, { t: 'database' }, { timeout: 60000 });
        if (m.gz && !gone) {
          await disk.put('kopya.gz', m.gz);
          cfg.copy = { at: Date.now(), rev: m.rev, boot, size: m.gz.length }; store(); copyAt = Date.now();
          saw(m); closeEngine(); openEngine();
          if (!current()) keepCopy(); // kopya alınırken yeni kayıt yapılmış
        }
      } else { cfg.copy.at = Date.now(); store(); }
      copyBad = 0;
      if (far()) return; // dışarıdayken bütün görseller indirilmez; açılan sayfadakiler gelir
      const have = new Set(await disk.images());
      for (const n of (await client.raw(base, { t: 'images' })).list || []) if (!have.has(n)) await (level === 1 ? fetch('/g/' + n) : picture(n)).catch(() => {});
    } catch (e) { console.warn('kopya alınamadı', e); copyBad += 1; copyAt = Date.now(); keepCopy(); } finally { copying = false; if (gone) await disk.clear().catch(() => {}); }
  }
  // Bilgisayardaki program güncellendi: yeni ekranlar, yarım iş yoksa hemen açılır
  function fresh() { const t = setInterval(() => { if (idle()) { clearInterval(t); location.reload(); } }, 1500); }
  const idle = () => !taking && !document.querySelector('.modal-back') && !/^#\/(yeni-siparis|siparis-duzenle|ayarlar|pazaryeri)/.test(location.hash) && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '');

  // ---------------------------------------------------------------- bağlantı yokken alınan siparişler
  // Sipariş telefonda bekler, bağlantı gelince aynı numarayla (client_ref) gönderilir; bilgisayar onu ikinci kez kaydetmez.
  const held = () => { try { return JSON.parse(localStorage.getItem(QUEUE)) || []; } catch (_) { return []; } };
  const keepHeld = (list) => { if (gone) return; if (list.length) localStorage.setItem(QUEUE, JSON.stringify(list)); else localStorage.removeItem(QUEUE); draw(); };
  function hold(args, sent) {
    const x = { q: uid(), at: Date.now(), args: { ...args, order_date: args.order_date || window.L.today() }, cart: window.L.state.cart || null, sent: !!sent, error: null };
    keepHeld([...held().filter((o) => o.args.client_ref !== args.client_ref), x]);
    return { ok: true, data: { queued: true } };
  }
  const put = (q, v) => keepHeld(held().map((o) => (o.q === q ? { ...o, ...v } : o)));
  let flushing = false;
  async function flush(again = false) {
    if (flushing) return;
    flushing = true;
    let done = 0;
    try {
      for (const { q } of held()) {
        const o = held().find((x) => x.q === q); // bu arada düzenlenmiş veya silinmiş olabilir
        if (!o || (o.error && !again) || !on()) continue;
        put(q, { sent: true, error: null });
        const m = await client.raw(base, { t: 'call', q, kind: 'api', name: 'orders.create', args: o.args }, { timeout: 40000 });
        if (m.pending) { setTimeout(() => flush(again), 1500); break; }
        saw(m);
        const r = m.r || { ok: false, error: m.error || 'Bilgisayar yanıt vermedi.' };
        if (r.ok) { done += 1; keepHeld(held().filter((x) => x.q !== q)); window.L.toast(`Bekleyen sipariş bilgisayara kaydedildi${r.data.order_no ? `: ${r.data.order_no}` : ''}.`, 'success'); } else put(q, { q: uid(), sent: false, error: r.error });
      }
    } catch (e) { await failed(e); } finally { flushing = false; }
    if (done) { keepCopy(); if (shown) changedFn(); }
  }
  function showHeld() {
    const L = window.L;
    const w = L.modal({ title: 'Bekleyen siparişler', body: '<div data-held></div>', actions: [{ label: 'Kapat' }] });
    const box = document.querySelector('[data-held]');
    const paint = () => {
      const list = held();
      if (!list.length) { w.close(); return; }
      box.innerHTML = `<p class="muted small" style="margin-top:0">Bu siparişler yalnız telefonda. Bilgisayara bağlanınca kendiliğinden kaydedilir.</p>
        <div class="list">${list.map((o) => `<div class="list-item"><div class="li-main"><div class="li-top"><b>${esc((o.args.ship || {}).name || 'Sipariş')}</b><span class="small muted nowrap">${when(o.at)}</span></div>
          <div class="li-text">${esc((((o.cart || {}).items) || []).map((i) => `${i.qty}× ${i.name}`).join(', '))}</div>
          ${o.error ? `<div class="small neg">Kaydedilemedi: ${esc(o.error)}</div>` : ''}
          <div class="li-tags">${o.cart && !o.sent ? `<button type="button" class="btn sm" data-edit="${o.q}">Düzenle</button>` : ''}<button type="button" class="btn sm ghost danger" data-drop="${o.q}">Sil</button></div></div></div>`).join('')}</div>
        ${on() ? '<button type="button" class="btn primary mt" data-send>Şimdi gönder</button>' : ''}`;
      const send_ = box.querySelector('[data-send]');
      if (send_) send_.onclick = async () => { send_.disabled = true; await flush(true); paint(); };
      box.querySelectorAll('[data-edit]').forEach((b) => { b.onclick = async () => {
        const o = held().find((x) => x.q === b.dataset.edit); if (!o) { paint(); return; }
        const cart = L.state.cart;
        if (cart && cart.items.length && !(await L.confirm('Yarım kalan yeni sipariş silinsin mi?', { ok: 'Sil ve düzenle', danger: true, detail: 'Yeni sipariş ekranında kaydedilmemiş ürünler var.' }))) return;
        L.state.cart = { ...o.cart, client_ref: o.args.client_ref };
        keepHeld(held().filter((x) => x.q !== o.q)); w.close(); L.go('#/yeni-siparis');
      }; });
      box.querySelectorAll('[data-drop]').forEach((b) => { b.onclick = async () => {
        const o = held().find((x) => x.q === b.dataset.drop);
        if (o && await L.confirm('Bekleyen sipariş silinsin mi?', { ok: 'Sil', danger: true, detail: o.sent ? 'Bağlantı gönderirken koptu; sipariş bilgisayara kaydedilmiş olabilir. Bağlanınca listeden kontrol edin.' : 'Sipariş bilgisayara kaydedilmedi; silinirse geri getirilemez.' })) keepHeld(held().filter((x) => x.q !== o.q));
        paint();
      }; });
    };
    paint();
  }

  // ---------------------------------------------------------------- görseller
  const pics = new Map(); // ad -> sayfada kullanılacak adres (söz)
  const kept = new Set(level > 1 ? JSON.parse(native.images()) : []); // Android'de saklananlar bağlantı yokken de görünür
  let busy = 0; const queue = [];
  const turn = async (fn) => { if (busy >= 6) await new Promise((go) => { queue.push(go); }); busy += 1; try { return await fn(); } finally { busy -= 1; const go = queue.shift(); if (go) go(); } };
  function picture(name) {
    if (level === 1 || kept.has(name)) return Promise.resolve('/g/' + name);
    const file = 'gorsel/' + name;
    const url = (data) => URL.createObjectURL(new Blob([data], { type: `image/${name.split('.').pop().toLowerCase().replace('jpg', 'jpeg')}` }));
    if (!pics.has(name)) pics.set(name, turn(async () => {
      const own = disk && !native ? await disk.get(file).catch(() => null) : null;
      if (own) return url(own);
      if (!on() && !(await connect())) throw new Error(NEED);
      const m = await client.raw(base, { t: 'image', n: name }, { timeout: 30000 });
      if (!m.data || gone) throw new Error(m.error || 'Görsel alınamadı.');
      if (native) { await disk.put(file, m.data); kept.add(name); return '/g/' + name; }
      if (disk) disk.put(file, m.data).catch(() => {}); // telefonda yer yoksa görsel yine gösterilir
      return url(m.data);
    }).catch((e) => { pics.delete(name); throw e; }));
    return pics.get(name);
  }
  const show = (img) => {
    const src = img.getAttribute('src') || '';
    if (src.startsWith(IMG)) picture(decodeURIComponent(src.slice(IMG.length))).then((u) => { if (img.getAttribute('src') === src) img.src = u; }).catch(() => {});
  };
  document.addEventListener('DOMContentLoaded', () => {
    // Yalnız ekrana gelen görsel istenir
    const eye = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting) { eye.unobserve(x.target); show(x.target); } }), { rootMargin: '300px' });
    let due = 0;
    const look = () => { if (!due) due = requestAnimationFrame(() => { due = 0; document.querySelectorAll(`img[src^="${IMG}"]`).forEach((i) => { eye.unobserve(i); eye.observe(i); }); }); };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    look();
  });

  // ---------------------------------------------------------------- işlemler
  let first = null;
  const ready = () => first || (first = disk && cfg.copy ? Promise.race([connect(), later(1500)]) : connect());
  const asked = K.createCache(() => (on() ? `${boot}:${seen}:${Math.floor(Date.now() / 60000)}` : null));
  async function call(kind, name, args, files) {
    const read = kind === 'api' && K.READS.test(name);
    if (!first) ready();
    if (read) {
      const r = await local(name, args);
      if (r) return r;
      await ready();
      if (on()) return asked(`${name} ${JSON.stringify(args || null)}`, () => send(kind, name, args));
    } else { await ready(); if (!on()) await Promise.race([connect(), later(kind === 'api' ? 8000 : 3000)]); } // bağlantı kurulmak üzereyse beklenir
    return send(kind, name, args, files);
  }
  async function send(kind, name, args, files) {
    const q = uid();
    let sent = false;
    for (let bad = 0; on() && bad < 3;) {
      try {
        const m = await client.raw(base, { t: 'call', q, kind, name, args, files, web: !native && !window.isSecureContext }, { timeout: 40000 });
        if (m.error) return { ok: false, error: m.error };
        bad = 0; sent = true; shown = true; saw(m);
        if (m.pending) continue;
        if (cfg.copy && !current()) keepCopy();
        // Sonuç penceresini telefon kendisi gösterir; bilgisayar için yazılmış "kaydedildi" bildirimi çıkmaz
        if (m.r.files) { await deliver(m.r.files); return { ok: m.r.ok, data: null }; }
        return m.r;
      } catch (e) { await failed(e); sent = true; bad += 1; if (bad >= 3) lost(); else await later(500); }
    }
    shown = true;
    return offline(kind, name, args, sent);
  }

  // ---------------------------------------------------------------- dosya gönderme
  let filtersOpen = false;
  const picked = new Map(); // "telefon/<numara>/<ad>" -> { file, id, sent }
  const stopped = new Set();
  const keep = (file, name) => { const id = uid(); const token = `telefon/${id}/${(name || file.name || 'dosya').replace(/[\\/]/g, '-')}`; picked.set(token, { file, id, name: name || file.name, sent: false }); return token; };
  let handed = null; // başka uygulamadan "Paylaş" ile gelen dosyalar: seçici açılmadan forma verilir
  const pick = ({ accept = '', multiple = false } = {}) => new Promise((resolve) => {
    if (handed) { const f = handed; handed = null; resolve(f); return; }
    const i = Object.assign(document.createElement('input'), { type: 'file', multiple, accept, hidden: true });
    const end = (v) => { i.remove(); resolve(v); };
    i.onchange = () => end(i.files.length ? [...i.files] : null);
    i.addEventListener('cancel', () => end(null));
    document.body.appendChild(i);
    i.click();
  });
  async function upload(token, job) {
    const p = picked.get(token);
    if (!p || p.sent) return;
    const size = p.file.size;
    const bar = progress(`${p.name} bilgisayara gönderiliyor`);
    try {
      for (let at = 0; at === 0 || at < size; at += K.PART) {
        if (job && stopped.has(job)) throw new Error('İşlemden vazgeçildi.');
        const data = new Uint8Array(await p.file.slice(at, at + K.PART).arrayBuffer());
        for (let bad = 0; ; bad++) {
          if (!on()) throw new Error(NEED);
          try {
            const m = await client.raw(base, { t: 'part', id: p.id, name: p.name, at, data }, { timeout: 30000 });
            if (m.error) throw Object.assign(new Error(m.error), { stop: true });
            break;
          } catch (e) { if (e.stop) throw e; await failed(e); if (bad >= 2) { lost(); throw new Error('Dosya gönderilirken bağlantı koptu. Yeniden deneyin.'); } await later(500); }
        }
        bar.set(size ? Math.min(1, (at + data.length) / size) : 1);
      }
      p.sent = true;
    } finally { bar.end(); }
  }
  // Telefon fotoğrafı küçültülür; konum bilgisi gibi gizli etiketler de böylece gitmez
  async function photo(file) {
    if (/\.(png|webp)$/i.test(file.name) && file.size < 2 * 1024 * 1024) return keep(file);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url;
      await img.decode().catch(() => { throw new Error('Bu görsel açılamadı. JPG veya PNG seçin.'); });
      const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
      const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
      return keep(blob, `${(file.name || 'gorsel').replace(/\.[^.]*$/, '')}.jpg`);
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------------------------------------------------------------- dosya alma
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
  const esc = (s) => window.L.esc(s);
  async function deliver(files) {
    for (const f of files) {
      if (!native && window.isSecureContext) { await share(f); continue; }
      if (!native) {
        const { close } = window.L.modal({ title: 'Dosya hazır', body: `<p style="margin-top:0;overflow-wrap:anywhere"><b>${esc(f.name)}</b></p><a class="btn primary" target="_blank" rel="noopener" data-open href="/i/${f.id}/${encodeURIComponent(f.name)}">Aç veya kaydet</a><p class="muted small">Açılan sayfadaki paylaş düğmesiyle Dosyalar'a kaydedebilir veya gönderebilirsiniz. Bağlantı 5 dakika geçerlidir.</p>` });
        document.querySelector('[data-open]').addEventListener('click', () => setTimeout(close, 500));
        continue;
      }
      const bar = progress(`${f.name} indiriliyor`);
      const id = native.saveBegin(f.name, f.mime);
      try {
        if (!id) throw new Error('Dosya telefona yazılamadı.');
        for (let at = 0; at === 0 || at < f.size;) {
          const m = await client.raw(base, { t: 'read', id: f.id, at }, { timeout: 30000 });
          if (m.error) throw new Error(m.error);
          if (!native.savePart(id, K.toB64(m.data))) throw new Error('Dosya telefona yazılamadı; yer kalmamış olabilir.');
          at += m.data.length; bar.set(f.size ? at / f.size : 1);
          if (!m.data.length) break;
        }
        native.saveEnd(id, true);
      } catch (e) { if (id) native.saveEnd(id, false); window.L.toast(e.message, 'error'); continue; } finally { bar.end(); }
      window.L.modal({ title: 'Dosya indirildi', body: `<p style="margin:0;overflow-wrap:anywhere"><b>${esc(f.name)}</b><br><span class="muted small">Telefonun İndirilenler klasörüne kaydedildi.</span></p>`,
        actions: [{ label: 'Paylaş', onClick: () => { native.openSaved(id, true); return false; } }, { label: 'Aç', cls: 'primary', onClick: () => { native.openSaved(id, false); return false; } }] });
    }
  }
  // iPhone, aracı üzerinden: dosya şifreli alınır, telefonda açılır ve paylaş penceresine verilir
  async function share(f) {
    const bar = progress(`${f.name} indiriliyor`); const parts = [];
    try {
      for (let at = 0; at < f.size;) {
        const m = await client.raw(base, { t: 'read', id: f.id, at }, { timeout: 60000 });
        if (m.error || !m.data.length) throw new Error(m.error || 'Dosya eksik geldi. Yeniden deneyin.');
        parts.push(m.data); at += m.data.length; bar.set(at / f.size);
      }
    } catch (e) { window.L.toast(e.message, 'error'); return; } finally { bar.end(); }
    const file = new File(parts, f.name, { type: f.mime });
    const can = navigator.canShare && navigator.canShare({ files: [file] });
    const url = can ? '' : URL.createObjectURL(file);
    window.L.modal({ title: 'Dosya hazır', body: `<p style="margin-top:0;overflow-wrap:anywhere"><b>${esc(f.name)}</b></p>${can ? '<button type="button" class="btn primary" data-open>Kaydet veya paylaş</button>' : `<a class="btn primary" data-open href="${url}" download="${esc(f.name)}">Kaydet</a>`}`, onClose: () => { if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); } });
    if (can) document.querySelector('[data-open]').onclick = () => navigator.share({ files: [file] }).catch((e) => { if (e.name !== 'AbortError') window.L.toast('Dosya paylaşılamadı.', 'error'); });
  }
  function progress(text) {
    const b = el('<div class="phone-progress" role="status"><span></span><i><u></u></i></div>');
    b.firstElementChild.textContent = text;
    document.body.appendChild(b);
    return { set(k) { b.querySelector('u').style.width = `${Math.round(k * 100)}%`; b.firstElementChild.textContent = `${text} · %${Math.round(k * 100)}`; }, end() { b.remove(); } };
  }

  // ---------------------------------------------------------------- bilgisayar işlemlerinin telefondaki karşılığı
  const fail = (e) => ({ ok: false, error: e.message || String(e) });
  const withFile = async (channel, args, token) => { if (!token) return { ok: true, data: null }; await upload(token); return call('sys', channel, args, [token]); };
  const SYS = {
    'sys.info': async () => { // programın ilk isteği: buradan veri çıkmazsa hiçbir sayfa açılamaz
      ready();
      if (await Promise.race([openEngine(), connecting]) || on() || await openEngine() || await connect()) return { ok: true, data: info };
      closed();
      return { ok: false, error: NEED };
    },
    'sys.updateCheck': async () => ({ ok: true, data: null }),
    'sys.openExternal': async ({ url }) => { if (/^https:\/\//.test(url)) { if (native) native.openUrl(url); else window.open(url, '_blank', 'noopener'); } return { ok: true, data: true }; },
    'sys.filePick': async () => { const f = await pick({ multiple: true }); return { ok: true, data: f && f.map((x) => keep(x)) }; },
    'sys.fileImport': async (o) => { await ready(); if (picked.has(o.path)) await upload(o.path, o.job); return call('sys', 'sys.fileImport', o); },
    'sys.slicedStore': async (o) => {
      if (o && o.path) { if (picked.has(o.path)) await upload(o.path); return call('sys', 'sys.slicedStore', o); }
      const f = await pick(); return withFile('sys.slicedStore', {}, f && keep(f[0]));
    },
    'sys.chooseImage': async (o) => { const f = await pick({ accept: 'image/*' }); return withFile('sys.chooseImage', o, f && await photo(f[0])); },
    'sys.catalogImport': async () => { const f = await pick(); return withFile('sys.catalogImport', {}, f && keep(f[0])); },
    'sys.stlCancel': async (o) => { if (o && o.job) stopped.add(o.job); return on() ? call('sys', 'sys.stlCancel', o) : { ok: true, data: true }; },
  };

  let dead = false; // ne bilgisayar ne kopya var: açıklama gösterilir, bağlantı gelince sayfa kendiliğinden açılır
  function closed() {
    dead = true;
    document.getElementById('view').innerHTML = `<div class="card">${window.L.emptyState('Bilgisayara ulaşılamıyor', how(), '<button type="button" class="btn primary" data-again>Yeniden dene</button>', 'printer3d')}</div>`;
    document.querySelector('[data-again]').onclick = () => location.reload();
  }

  // ---------------------------------------------------------------- telefon düzeni: alt menü, bağlantı satırı
  let bar = null; let heldBar = null; let newShell = false;
  const born = Date.now();
  const when = (t) => new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  function draw() {
    document.documentElement.classList.toggle('offline', !on());
    if (!document.body) return;
    drawHeld();
    if (on()) { if (bar) bar.remove(); bar = null; return; }
    if (!shown && !cfg.copy) return; // ilk açılış: sayfanın kendi hata ekranı yeter
    if (Date.now() - born < 2000) { if (!bar) setTimeout(draw, 2100 - (Date.now() - born)); return; } // açılırken bağlanma payı: satır bir görünüp kaybolmasın
    if (!bar) {
      bar = el('<div class="phone-off" role="status"><span></span><button type="button" class="btn sm">Yeniden dene</button></div>');
      bar.lastElementChild.onclick = async (e) => { e.target.disabled = true; wait = 3000; if (!(await connect())) window.L.toast(`Bilgisayar bulunamadı. ${how()}`, 'error'); if (bar) e.target.disabled = false; };
      document.body.prepend(bar);
    }
    bar.firstElementChild.textContent = disk && cfg.copy ? `Bilgisayara bağlı değil. ${when(cfg.copy.at)} kayıtları gösteriliyor. Yeni sipariş alabilirsiniz; bağlanınca kaydedilir.` : `Bilgisayara ulaşılamıyor. ${how()}`;
  }
  function drawHeld() {
    const n = held().length;
    if (!n) { if (heldBar) heldBar.remove(); heldBar = null; return; }
    if (!heldBar) {
      heldBar = el('<div class="phone-off held" role="status"><span></span><button type="button" class="btn sm">Göster</button></div>');
      heldBar.lastElementChild.onclick = showHeld;
      document.body.prepend(heldBar);
    }
    const bad = held().filter((o) => o.error).length;
    heldBar.firstElementChild.textContent = bad ? `${bad} sipariş bilgisayara kaydedilemedi.` : `${n} sipariş bilgisayara kaydedilmeyi bekliyor.`;
  }
  // Klavye açıkken alt menü yer kaplamaz
  const tall = {};
  window.addEventListener('resize', () => { const w = innerWidth; tall[w] = Math.max(tall[w] || 0, innerHeight); document.documentElement.classList.toggle('typing', innerHeight < tall[w] * 0.75); });
  tall[innerWidth] = innerHeight;
  const TABS = [['panel', 'Panel', 'home'], ['siparisler', 'Siparişler', 'list'], ['yeni-siparis', 'Yeni', 'plus'], ['uretim', 'Üretim', 'layers'], ['menu', 'Menü', 'menu']];
  let sheet = null;
  const closeSheet = () => { if (sheet) sheet.remove(); sheet = null; mark(); };
  const mark = () => {
    const page = location.hash.replace(/^#\/?/, '').split('/')[0] || 'panel';
    const own = TABS.some(([k]) => k === page) ? page : page === 'siparis-duzenle' ? 'siparisler' : 'menu';
    document.querySelectorAll('.phone-tabs [data-tab]').forEach((b) => { const cur = b.dataset.tab === (sheet ? 'menu' : own); b.classList.toggle('on', cur); if (cur) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  };
  function openSheet() {
    const L = window.L;
    const dark = document.documentElement.dataset.theme === 'dark';
    // Menünün kendisi (NAV) programla ortaktır; alt çubukta olanlar burada yinelenmez
    const nav = NAV.map(([g, items], i) => [g, items.filter(([k]) => !TABS.some(([t]) => t === k)), i + 1]).filter(([, items]) => items.length); // eslint-disable-line no-undef
    sheet = el(`<div class="phone-sheet"><div class="phone-sheet-in">
      ${nav.map(([g, items, i]) => `<div class="nav-grp" data-sec="${i}"><div class="nav-label">${g}</div>${items.map(([k, l, ic]) => `<a href="#/${k}">${L.icon(ic)}<span>${esc(l)}</span></a>`).join('')}</div>`).join('')}
      <div class="phone-sheet-foot"><span class="phone-dot ${on() ? 'on' : ''}"></span><span class="small">${on() ? `${esc(info.host)} bilgisayarına ${far() ? 'internet üzerinden ' : ''}bağlı` : 'Bilgisayara bağlı değil'}<br><span class="muted">Sürüm ${esc(info.version)}${disk && cfg.copy ? `<br>Bağlantı yokken de açılır (kopya: ${when(cfg.copy.at)})` : ''}</span>${native && newShell && (level > 2 ? on() : cfg.r) ? '<br><button type="button" class="btn sm mt" data-newapp>Uygulamayı güncelle</button>' : ''}</span><span class="spacer"></span>
        <button type="button" class="btn sm" data-theme-btn>${L.icon(dark ? 'sun' : 'moon')} ${dark ? 'Açık tema' : 'Koyu tema'}</button></div></div></div>`);
    sheet.onclick = (e) => {
      if (e.target.closest('[data-newapp]')) { if (level > 2) native.update(base); else native.openUrl(`https://${cfg.r}/katman.apk`); return; }
      if (e.target.closest('[data-theme-btn]')) { document.getElementById('themeBtn').click(); closeSheet(); return; }
      if (e.target === sheet || e.target.closest('a')) closeSheet();
    };
    document.body.appendChild(sheet);
    mark();
  }
  document.addEventListener('DOMContentLoaded', () => {
    const L = window.L;
    const tabs = el(`<nav class="phone-tabs" aria-label="Ana menü">${TABS.map(([k, l, ic]) => `<button type="button" data-tab="${k}" class="${k === 'yeni-siparis' ? 'plus' : ''}">${L.icon(ic)}<span>${l}</span></button>`).join('')}</nav>`);
    tabs.onclick = (e) => { const b = e.target.closest('[data-tab]'); if (!b) return; if (b.dataset.tab === 'menu') { if (sheet) closeSheet(); else openSheet(); return; } closeSheet(); L.go('#/' + b.dataset.tab); };
    document.body.appendChild(tabs);
    window.addEventListener('hashchange', () => { closeSheet(); document.getElementById('view').scrollTop = 0; });
    mark(); draw();
    if (level > 2) shared();
  });
  // Başka uygulamadan (WhatsApp, Dosyalar, Galeri) "Paylaş" ile gelen dosyalar: hangi ürüne ekleneceği sorulur
  const MODEL = /\.(stl|3mf|step|stp|gcode|gco|g)$/i;
  let taking = false; // paylaşılan dosya alınırken sayfa yenilenirse dosya kaybolur
  async function shared() { taking = true; try { await take(); } finally { taking = false; } }
  async function take() {
    const list = JSON.parse(native.shared());
    if (!list.length) return;
    const L = window.L;
    const unread = () => L.toast('Paylaşılan dosya okunamadı. Yeniden paylaşın.', 'error', 6000);
    const image = list.every((x) => /^image\//.test(x.type));
    if (!image && list.some((x) => !x.name)) { unread(); return; }
    if (!image && !list.every((x) => MODEL.test(x.name))) { L.toast('Yalnızca fotoğraf veya 3MF, STL, STEP ve G-code dosyası eklenebilir.', 'error', 6000); return; }
    const files = [];
    try {
      for (const x of image ? list.slice(0, 1) : list) { const r = await fetch(`/paylasilan/${x.id}`); if (!r.ok) throw new Error(); files.push(new File([await r.blob()], x.name || 'foto.jpg', { type: x.type })); }
    } catch (_) { unread(); return; }
    if (!L.state.settings) await new Promise((r) => { const t = setInterval(() => { if (L.state.settings) { clearInterval(t); r(); } }, 200); });
    const put_ = async (id) => {
      if (!on() && !(await connect())) { L.toast(NEED, 'error', 6000); return; }
      await L.editProduct(id, () => { if (/urunler/.test(location.hash)) L.render(); });
      const b = document.querySelector(image ? '.modal-back #imgBox' : '.modal-back #filePick');
      if (!b) return;
      handed = files; b.click();
      setTimeout(() => { handed = null; }, 3000); // form dosyayı almadıysa sonraki seçime karışmasın
    };
    const w = L.modal({
      title: image ? 'Fotoğrafı ürüne ekle' : files.length > 1 ? `${files.length} dosyayı ekle` : 'Dosyayı ekle',
      body: `<p style="margin-top:0;overflow-wrap:anywhere"><b>${esc(files.map((f) => f.name).join(', '))}</b></p><button type="button" class="btn primary" data-newp>Yeni ürün olarak ekle</button>
        <div class="section-title">Var olan ürüne ekle</div><input type="search" data-find placeholder="Ürün adı veya kodu" aria-label="Ürün ara"><div class="mt" data-found></div>`,
    });
    const box = document.querySelector('[data-found]');
    const find_ = L.latest(() => L.call('products.list', { search: document.querySelector('[data-find]').value }), (rows) => L.table(box, {
      rows, pageSize: 10, empty: 'Ürün bulunamadı.', onRow: (p) => { w.close(); put_(p.id); }, columns: [{ key: 'name', label: 'Ürün' }],
      card: (p) => `${L.prodImg(p.image, 'lg')}<div class="li-main"><div class="li-top"><b>${esc(p.name)}</b></div><div class="li-sub">${esc(p.code || '')}</div></div>`,
    }));
    document.querySelector('[data-newp]').onclick = () => { w.close(); put_(null); };
    document.querySelector('[data-find]').oninput = L.debounce(find_);
    find_();
  }
  window.katmanShared = () => shared();
  // Uygulama simgesine basılı tutunca çıkan kısayollar; yarım kalmış bir pencere varsa kapatılmaz
  window.katmanGo = (page) => {
    if (sheet) closeSheet();
    const m = [...document.querySelectorAll('.modal-back')];
    if (m.some((x) => x.querySelector('input, textarea, select'))) return;
    m.reverse().forEach((x) => { const c = x.querySelector('[data-close]'); if (c) c.click(); });
    window.L.go('#/' + page);
  };
  // Elle yazılmış geniş tablolar da kart olur: sütun adı hücreye etiket olarak geçer (L.table bunu kendisi yapar)
  const labelTables = () => document.querySelectorAll('table.t').forEach((t) => {
    if (!t.tHead || !t.querySelector('tbody td:not([data-l]):not([colspan]), tfoot td:not([data-l]):not([colspan])')) return;
    t.classList.add('cards');
    const heads = [...t.tHead.rows[0].cells].flatMap((h) => Array(h.colSpan).fill({ text: h.innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().replace(/&amp;/g, '&'), color: (h.querySelector('.swatch') || { style: {} }).style.background }));
    for (const r of [...t.rows]) {
      if (r.parentNode === t.tHead) continue;
      let i = 0;
      for (const c of r.cells) { const h = heads[i]; i += c.colSpan; if (c.colSpan > 1 || !h || c.dataset.l !== undefined) continue; c.dataset.l = h.text; if (h.color) c.style.setProperty('--sw', h.color); }
    }
  });
  let labelling = 0;
  new MutationObserver(() => { if (!labelling) labelling = requestAnimationFrame(() => { labelling = 0; labelTables(); }); }).observe(document.documentElement, { childList: true, subtree: true });
  // Android geri tuşu: önce açık pencere, sonra önceki sayfa. false: uygulama arka plana alınır
  window.katmanBack = () => {
    if (sheet) { closeSheet(); return true; }
    const m = [...document.querySelectorAll('.modal-back [data-close]')].pop();
    if (m) { m.click(); return true; }
    if (!/^(#\/?(panel)?)?$/.test(location.hash)) { if (history.length > 1) history.back(); else location.hash = '#/panel'; return true; }
    return false;
  };

  window.lume = {
    api: (method, args) => call('api', method, args).catch(fail),
    sys: (channel, args) => (SYS[channel] ? SYS[channel](args || {}) : call('sys', channel, args)).catch(fail),
    pathForFile: (file) => keep(file),
    onDataReloaded() {},
    onDataChanged: (fn) => { changedFn = fn; },
    onPhoneChanged() {},
    onDriveChanged() {},
    onCalcTake() {},
    phone: {
      dial: !native || level > 2 ? (no) => { if (native) native.dial(no); else location.href = `tel:${no}`; } : null,
      held: () => held().length,
      // Tema telefona özeldir; bilgisayarınkini değiştirmez
      theme: () => localStorage.getItem('katman.tema') || 'system',
      setTheme: (t) => { localStorage.setItem('katman.tema', t); },
      themed: (dark) => { if (native) native.theme(dark); const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = dark ? '#211C33' : '#F6F5FB'; },
      // Süzgeçler telefonda kapalı durur; yalnız arama kutusu görünür
      arrange: (view) => view.querySelectorAll('.filters').forEach((f) => {
        if (f.querySelector('.filters-more') || !f.querySelector('input[type=search]')) return;
        const b = el(`<button type="button" class="btn filters-more">${window.L.icon('sliders')} <span></span></button>`);
        const set = (open) => { f.classList.toggle('open', open); b.setAttribute('aria-expanded', String(open)); b.lastElementChild.textContent = open ? 'Süzgeçleri gizle' : 'Süz'; };
        b.onclick = () => { filtersOpen = !f.classList.contains('open'); set(filtersOpen); };
        f.appendChild(b); set(filtersOpen);
      }),
      forget: () => wipe('Telefonun bağlantısı kaldırıldı. Yeniden bağlamak için bilgisayardaki QR kodu okutun.'),
    },
  };
})();
