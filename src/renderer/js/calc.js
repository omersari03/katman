'use strict';
// Arka plan hesabı (0.25.0): Bambu Studio dosyaları sırayla dilimlerken program beklemez. Ürün tahmini değerlerle hemen
// kullanılır ve kaydedilir; her sonuç geldiğinde açık formdaki, form kapandıysa kayıtlı üründeki tahminin yerine geçer.
// İş: { file, name, project, plates, rotate, support, filament_id, printer_id, size } — size küçük olan önce yapılır.
L.calc = (() => {
  const groups = new Set(); // her ürün formu bir grup; form kaydedilince ürüne bağlanır
  let active = false; let done = 0; let t0 = 0; let now = null;
  let bar = null; let tick = null;
  const live = (t) => t.state === 'bekliyor' || t.state === 'suruyor';
  const plain = ({ group, state, job, result, saved, size, tell, ...o }) => o; // eslint-disable-line no-unused-vars
  const all = () => [...groups].flatMap((g) => g.tasks.filter(live));

  // ---- durum satırı: ürün formu veya tabla penceresi açıksa onun içinde, değilse ekranın köşesinde
  const draw = () => {
    const list = all();
    if (!list.length) { clearInterval(tick); tick = null; if (bar) bar.remove(); bar = null; return; }
    if (!bar) {
      bar = Object.assign(document.createElement('div'), { className: 'stl-busybar calc-bar' });
      bar.innerHTML = '<span class="spin"></span><div><b role="status"></b><div class="muted small"></div></div><button type="button" class="btn sm" title="Kalan dosyalar tahmini değerleriyle kalır">Hesabı durdur</button>';
      L.$('button', bar).onclick = () => { all().forEach(stop); done = 0; draw(); notify(null); L.toast('Hesap durduruldu; kalan ürünler tahmini değerleriyle duruyor. Ürün formundaki "Kesin hesapla" ile sürdürebilirsiniz.', 'info', 6000); };
      tick = setInterval(draw, 1000);
    }
    const host = L.$$('.calc-host').pop() || document.body;
    if (bar.parentNode !== host) host.appendChild(bar);
    bar.classList.toggle('float', host === document.body);
    const n = done + list.length;
    const text = `Bambu Studio hesaplıyor${n > 1 ? ` · ${done + 1} / ${n}` : ''}${now ? ` · ${now.name}` : ''}`;
    const b = L.$('b', bar);
    if (b.textContent !== text) b.textContent = text;
    L.$('.muted', bar).textContent = `${now ? `${Math.round((Date.now() - t0) / 1000)} sn · ` : ''}${host === document.body ? 'İşinize devam edin; sonuç ürüne kendiliğinden yazılır.' : 'Beklemeyin: ürünü kaydedip işinize devam edebilirsiniz, sonuç kendiliğinden yazılır.'}`;
  };

  const notify = (task) => { for (const g of groups) if (!task || task.group === g) for (const fn of [...g.views]) fn(task); };
  const stop = (t) => {
    if (t.state === 'suruyor') L.sys('sys.stlCancel', { job: t.job }, { quiet: true }).catch(() => {});
    if (live(t)) t.state = 'durdu';
  };
  // Form kapandıysa sonuç kayıtlı ürüne yazılır. Ürün bu arada değiştiyse yeniden okunur.
  const store = async (g, t) => {
    if (!t.result || !t.result.ok || !g.productId) return;
    const filaments = await L.call('filaments.list', { includeInactive: true }, { quiet: true });
    for (let i = 0; i < 4; i++) {
      const p = await L.call('products.get', g.productId, { quiet: true }).catch(() => null); // ürün silinmiş olabilir
      const n = p && L.productCalc(p, t, filaments);
      if (!n) return;
      if (n.sliced) await L.plateImages(n.sliced.plates);
      const r = await L.call('products.calc', { id: p.id, stamp: p.updated_at, ...n }, { quiet: true });
      if (!r.stale) { g.wrote = true; return; }
    }
  };
  const finished = (g) => {
    if (g.tasks.some(live)) return;
    const bad = g.tasks.find((t) => t.state === 'olmadi');
    const ok = g.tasks.some((t) => t.state === 'bitti');
    if (!g.views.size && g.wrote) {
      L.toast(`${g.name || 'Ürün'}: gram ve süre kesinleşti${bad ? '; bazı tablalar tahmin kaldı' : ''}.`, 'success', 6000);
      if (/^#\/urunler/.test(location.hash) && !document.querySelector('.modal-back')) L.render();
    } else if (!g.views.size && bad && bad.tell) { // tell: ürünün dosyası değişti, eski gram ve süre artık yalnız tahmindir
      L.toast(`${g.name || 'Ürün'}: gram ve süre hesaplanamadı (${bad.result.reason}). Eski değerler tahmin olarak duruyor.`, 'warn', 8000);
    } else if (g.views.size && ok) L.toast('Gram ve süreyi Bambu Studio hesapladı.', 'success');
    g.wrote = false;
    if (!g.views.size) groups.delete(g);
  };
  const loop = async () => {
    if (active) return;
    active = true;
    try {
      for (;;) {
        const t = all().sort((a, b) => a.size - b.size)[0];
        if (!t) break;
        now = t; t0 = Date.now(); t.state = 'suruyor'; t.job = L.uuid();
        draw(); notify(t);
        let r;
        try { r = await L.sys('sys.slice', { ...plain(t), job: t.job }, { quiet: true }); } catch (e) { r = { ok: false, reason: e.message }; }
        now = null;
        if (t.state !== 'suruyor') continue; // bu arada durduruldu
        done += 1;
        // Dilimleyici yoksa veya kapalıysa sıradakiler de denenmez
        for (const x of r.missing ? [t, ...all().filter((y) => y !== t)] : [t]) {
          x.state = r.ok ? 'bitti' : 'olmadi'; x.result = r;
          notify(x);
        }
        if (t.saved) await store(t.group, t).catch((e) => console.error(e));
        (r.missing ? [...groups] : [t.group]).forEach(finished);
        draw();
      }
    } finally { active = false; now = null; done = 0; draw(); }
  };

  /** Bir ürün formunun işleri. productId: kayıtlı ürün; o ürünün süren hesabı varsa aynı gruba bağlanır. */
  const group = (productId = null) => {
    let g = productId ? [...groups].find((x) => x.productId === productId) : null;
    if (!g) groups.add(g = { productId, name: '', tasks: [], views: new Set(), wrote: false });
    const mine = (t) => !t.saved;
    return {
      add(list) {
        const added = list.map((t) => ({ size: 0, ...t, group: g, state: 'bekliyor', saved: false, result: null }));
        // Aynı dosyanın yeni işi (yön veya filament değişti) eskisinin yerine geçer
        g.tasks.filter((x) => added.some((t) => t.file === x.file && !!t.project === !!x.project)).forEach(stop);
        g.tasks = [...g.tasks.filter((x) => x.state !== 'durdu'), ...added];
        loop();
        return added;
      },
      drop(list) { list.forEach(stop); g.tasks = g.tasks.filter((t) => !list.includes(t)); draw(); },
      prune(needed) { g.tasks.filter((t) => live(t) && !needed(t)).forEach(stop); draw(); },
      done: () => g.tasks.filter((t) => t.state === 'bitti'),
      pending: () => g.tasks.some(live),
      reason: () => ((g.tasks.filter((t) => t.state === 'olmadi').pop() || {}).result || {}).reason || null,
      listen(fn) { g.views.add(fn); return () => { g.views.delete(fn); }; },
      async saved(p) {
        g.productId = p.id; g.name = p.name;
        const late = g.tasks.filter((t) => mine(t) && t.state === 'bitti');
        g.tasks.forEach((t) => { t.saved = true; });
        for (const t of late) await store(g, t); // kayıt sürerken biten iş forma yetişmemiş olabilir
        g.wrote = false;
        // Telefon cebe konunca sayfa durur; kaydedilen ürünün kalan hesabını bilgisayar kendi sırasında bitirir
        const rest = L.phone ? g.tasks.filter(live) : [];
        if (rest.length && await L.sys('sys.calcTake', { product_id: p.id, name: p.name, tasks: rest.map((t) => ({ ...plain(t), size: t.size })) }, { quiet: true }).catch(() => false)) {
          rest.forEach(stop); g.tasks = g.tasks.filter((t) => !rest.includes(t)); draw();
        }
      },
      adopt(p, list) { g.productId = p.id; g.name = p.name; this.add(list).forEach((t) => { t.saved = true; }); },
      // Form kapandı: kaydedilmeyen işler durur, kaydedilenler arka planda sürer
      leave() { g.tasks.filter(mine).forEach(stop); g.tasks = g.tasks.filter((t) => t.saved); if (!g.tasks.some(live)) groups.delete(g); setTimeout(draw, 0); },
    };
  };
  return {
    group,
    /** Telefonda kaydedilen ürünün bitmemiş hesabı (yalnız bilgisayar) */
    take: ({ product_id, name, tasks }) => group(product_id).adopt({ id: product_id, name }, tasks),
    // Bu tablanın kesin değeri hesaplanıyor veya sırada mı?
    busy: (plate) => !!(plate && plate.calc) && all().some((t) => t.file === plate.calc.file && !!t.project === !!plate.calc.plate),
    refreshBar: () => { if (bar) draw(); },
  };
})();
