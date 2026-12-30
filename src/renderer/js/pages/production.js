'use strict';
// Üretim: üretim hattı (yazıcı sütunları + atanmayı bekleyenler), yazıcılarım, yazıcı kataloğu.
// İşleri kullanıcı atar; otomatik atama yoktur.

L.PRINTER_COLOR = { bosta: 'var(--green)', basiyor: 'var(--blue)', bakimda: 'var(--orange)', arizali: 'var(--red)' };
L.PRINTER_LABEL = { bosta: 'Boşta', basiyor: 'Basıyor', bakimda: 'Bakımda', arizali: 'Arızalı' };
L.printerPill = (s) => `<span class="pill" style="--c:${L.PRINTER_COLOR[s] || 'var(--slate)'}">${L.esc(L.PRINTER_LABEL[s] || s)}</span>`;
L.RESULT_COLOR = { sorunsuz: 'var(--green)', kusurlu: 'var(--orange)', fire: 'var(--red)' };
L.RESULT_SHORT = { sorunsuz: 'Sorunsuz', kusurlu: 'Kusurlu', fire: 'Fire' };
L.resultPill = (r) => (r ? `<span class="pill nodot" style="--c:${L.RESULT_COLOR[r]}">${L.RESULT_SHORT[r]}</span>` : '<span class="muted small">Kayıt yok</span>');
// Bitir ve Fire pencerelerinde ortak: neden listesi, not ve fotoğraf
L.defectFields = async (label) => {
  const list = await L.call('production.defects');
  return [
    { name: 'reason', label, type: 'select', options: [['', '— Neden seçin —'], ...list.map((x) => [x.key, x.label])], required: true },
    { name: 'note', label: 'Not (isteğe bağlı)', placeholder: 'Örn. sol ön köşe kalktı' },
  ];
};
// Baskı sonucu seçimi: kusurlu seçilince neden alanı görünür (Bitir ve sipariş ekranındaki "Üretildi" ortak)
L.RESULT_FIELD = { name: 'result', label: 'Baskı sonucu', type: 'select', options: [['', '— Sonucu seçin —'], ['sorunsuz', 'Sorunsuz'], ['kusurlu', 'Kusurlu ama kullanılabilir']], required: true, help: 'Danışman bu kayıttan öğrenir: sorunsuz baskının tarifi "kanıtlı tarif" olur.' };
L.bindResultReason = (root) => {
  const res = L.$('[name=result]', root), box = L.$('[name=reason]', root).closest('.field');
  const sync = () => { box.hidden = res.value !== 'kusurlu'; };
  res.addEventListener('change', sync);
  sync();
};
L.bindResultPhoto = (root) => {
  L.$('.form-grid', root).insertAdjacentHTML('beforeend', `<div class="field c12"><span>Fotoğraf (isteğe bağlı)</span><div class="row"><button type="button" class="btn sm" data-ph="pick">${L.icon('image')} Fotoğraf seç</button>
    <img data-ph="img" alt="Seçilen baskı fotoğrafı" class="result-photo" hidden><button type="button" class="btn sm ghost" data-ph="clear" hidden>Kaldır</button></div><input type="hidden" name="photo" value=""></div>`);
  const q = (k) => L.$(`[data-ph=${k}]`, root), inp = L.$('[name=photo]', root);
  const set = (n) => { inp.value = n || ''; q('img').hidden = q('clear').hidden = !n; if (n) q('img').src = L.imgUrl(n); };
  q('pick').onclick = async () => { const n = await L.sys('sys.chooseImage', { title: 'Baskı fotoğrafı seç' }); if (n) set(n); };
  q('clear').onclick = () => set(null);
};
// Basılan işin tahmini bitiş saati (bugünse yalnız saat)
L.jobEta = (start, minutes) => {
  const d = new Date(new Date(start.replace(' ', 'T')).getTime() + minutes * 60000);
  const two = (x) => String(x).padStart(2, '0');
  const hm = `${two(d.getHours())}:${two(d.getMinutes())}`;
  const day = d.toDateString() === new Date().toDateString() ? hm : `${two(d.getDate())}.${two(d.getMonth() + 1)} ${hm}`;
  return d.getTime() < Date.now() ? `${day} (süre doldu)` : day;
};
// Çok tablalı ürünün işi: her tablanın süresi, renk renk gramı ve basılıp basılmadığı. startJob: sıradaki işte tabla seçip başlatma
L.planCurrent = (j) => (j.plan && j.plan.list.find((p) => p.index === j.plan.current)) || null;
L.planHtml = (plan, { startJob = null, open = false } = {}) => `<details class="job-plates" ${open ? 'open' : ''}><summary><b>${plan.done}/${plan.total} tabla basıldı</b><progress value="${plan.done}" max="${plan.total}" aria-hidden="true"></progress></summary>
  <ul>${plan.list.map((p) => {
    const done = p.done >= p.need;
    const cur = p.index === plan.current;
    const k = p.done && p.grams > 0 ? p.actual_grams / p.grams : 1; // basılan tablada renkler de gerçek grama göre
    return `<li class="${done ? 'done' : ''} ${cur ? 'cur' : ''}">${p.image ? `<img src="${L.imgUrl(p.image)}" alt="">` : ''}<div><b>${L.esc(p.label)}</b>${p.need > 1 ? ` <span class="muted">${p.done}/${p.need} kez</span>` : ''}
      <span class="muted">${p.done ? `${L.num(p.actual_grams, 1)} g · ${L.minutes(p.actual_minutes)} (gerçek)` : `${L.num(p.grams, 1)} g · ${p.minutes ? L.minutes(p.minutes) : 'süre yok'}`}</span>
      <span class="job-plate-colors">${p.colors.map((c) => `<span><span class="swatch" style="background:${L.esc(c.color_hex || '#ddd')}"></span> ${L.esc(c.name)} ${L.num(c.grams * k, 1)} g</span>`).join('')}</span></div>
      ${done ? `<span class="job-plate-ok" role="img" aria-label="Basıldı" title="Basıldı">${L.icon('check')}</span>` : cur ? '<b class="job-plate-run">Basılıyor</b>' : startJob ? `<button class="btn sm ghost" data-act="start" data-job="${startJob}" data-part="${p.index}" title="Bu tablayı başlat">Başlat</button>` : ''}</li>`;
  }).join('')}</ul></details>`;
const mm = (v) => (v === null || v === undefined || v === '' ? '—' : L.num(v, 0));
const bedText = (p) => (p.bed_x_mm && p.bed_y_mm && p.bed_z_mm ? `${mm(p.bed_x_mm)} × ${mm(p.bed_y_mm)} × ${mm(p.bed_z_mm)} mm` : 'Baskı alanı girilmemiş');
const JOB_COLOR = { siparis: 'var(--accent)', stok: 'var(--teal)', deneme: 'var(--purple)' };

// Durumu ile üretim kaydı birbirini tutmayan siparişler (0.32.0 ve öncesinden kalan); tıklanınca sipariş açılır, düzeltme oradadır
const mismatchHtml = (list) => [['uretilmis', (n) => `${n} sipariş üretilecek durumda ama ürünleri üretilmiş kayıtlı; bu yüzden hatta görünmüyor`], ['uretilmemis', (n) => `${n} siparişin üretimi bitmiş durumda ama ürünleri üretilmemiş kayıtlı; filamenti stoktan düşmemiş`]].map(([k, text]) => {
  const rows = list.filter((o) => o.kind === k);
  return rows.length ? `<details class="note-box flow-box" data-mismatch="${k}"><summary><b>${text(rows.length)}</b>. Düzeltmek için açın.</summary><div class="flow-actions">${rows.map((o) => `<button type="button" class="btn sm" data-morder="${o.id}">${L.esc(o.order_no)} · ${L.esc(o.ship_name || '')} · ${L.esc(L.statusLabel(o.status))}</button>`).join('')}</div></details>` : '';
}).join('');

// ---------------------------------------------------------------- üretim hattı
L.pages.uretim = async (view) => {
  const [data, filaments] = await Promise.all([L.call('production.board'), L.call('filaments.list')]);
  const shown = L.state.lineAll ? Infinity : 60; // yüzlerce bekleyen iş ekranı ağırlaştırmasın
  const jobCount = data.printers.reduce((a, p) => a + p.jobs.length, 0);
  const part = L.state.linePart || (jobCount ? 'printers' : 'pending'); // telefonda aynı anda tek bölüm görünür
  view.innerHTML = `
  <div class="page-head"><div><h1>Üretim hattı</h1><div class="sub">${L.phone ? 'Bekleyen ürünü "Ata" düğmesiyle yazıcıya verin.' : 'Bekleyen ürünleri yazıcılara siz atayın: soldan sürükleyip bir yazıcıya bırakın ya da "Ata" düğmesini kullanın.'}</div></div>
    <div class="actions"><button class="btn primary" id="plateBtn" hidden>${L.icon('layersplus')} Tabla yap</button><button class="btn" id="manualJob">${L.icon('plus')} Elle iş ekle</button><a class="btn ghost" href="#/yazicilar">${L.icon('printer3d')} Yazıcılarım</a></div></div>
  ${L.phone ? `<div class="seg line-seg" role="group" aria-label="Üretim hattı bölümü">${[['pending', `Bekleyenler (${data.pending.length})`], ['printers', `Yazıcılar (${jobCount} iş)`]].map(([k, l]) => `<button type="button" data-line="${k}" class="${k === part ? 'on' : ''}" aria-pressed="${k === part}">${l}</button>`).join('')}</div>` : ''}
  ${mismatchHtml(data.mismatch)}
  <div class="line-layout" ${L.phone ? `data-show="${part}"` : ''}>
    <div class="kcol line-pending" id="pendingCol"><div class="kcol-head"><b>Atanmayı bekleyenler</b><b class="muted">${data.pending.reduce((a, p) => a + p.remaining, 0)} adet</b></div>
      <div class="kcol-body">${data.pending.length ? data.pending.slice(0, shown).map((it) => `<div class="kcard" draggable="true" data-item="${it.item_id}" style="--c:${it.priority === 'acil' ? 'var(--red)' : 'var(--accent)'}">
        <div class="top"><span>${L.esc(it.order_no)}</span><span>${it.due_date ? L.date(it.due_date) : ''}</span></div>
        <div class="who with-img">${L.prodImg(it.product_image, 'lg')}<span>${L.esc(it.name)}${it.variant_name ? ` <span class="muted small">· ${L.esc(it.variant_name)}</span>` : ''}${it.priority === 'acil' ? ' <span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}</span></div>
        <div class="items">${L.esc(it.ship_name || '')} · ${L.esc(L.statusLabel(it.order_status))}<br>${L.num(it.weight_g, 1)} g · ${L.minutes(it.print_minutes)} / adet${it.plate_count ? ` · ${it.plate_count} tabla` : ''}${it.filament_name ? ' · ' + L.esc(it.filament_name) : ''}</div>
        <div class="bottom"><b>Kalan ${it.remaining} / ${it.qty} adet</b><button class="btn sm" data-assign="${it.item_id}">Ata</button></div>${it.has_files ? `<div class="job-actions">${L.bambu.button(`data-bitem="${it.item_id}"`, it.name)}</div>` : ''}</div>`).join('') + (data.pending.length > shown ? `<button type="button" class="btn" id="moreLine">Kalan ${data.pending.length - shown} işi göster</button>` : '')
        : '<div class="muted small" style="text-align:center;padding:18px">Atanmayı bekleyen ürün yok.</div>'}</div></div>
    <div class="kanban line-printers">${data.printers.length ? data.printers.map((p) => `<div class="kcol" data-printer="${p.id}">
      <div class="kcol-head printer-head" data-open="${p.id}" title="Yazıcı ayrıntıları"><div style="min-width:0"><b class="ellipsis" style="display:block">${L.esc(p.name)}</b>
        <div class="muted small ellipsis">${L.esc([p.brand, p.model].filter(Boolean).join(' ') || 'Model girilmemiş')}${p.nozzle_mm ? ' · ' + L.num(p.nozzle_mm, 2) + ' mm' : ''}</div>
        <div class="muted small ellipsis">${p.filament_name ? L.esc(p.filament_name) : 'Filament takılı değil'} · ${L.minutes(p.queued_minutes)}</div></div>${p.active ? L.printerPill(p.status) : '<span class="pill nodot" style="--c:var(--slate)">Kullanımda değil</span>'}</div>
      <div class="kcol-body">${p.jobs.length ? jobsHtml(p.jobs) : `<div class="muted small" style="text-align:center;padding:14px">Sıra boş.${L.phone ? '' : ' Buraya iş bırakın.'}</div>`}</div></div>`).join('')
      : `<div class="card" style="grid-column:1/-1">${L.emptyState('Henüz yazıcı eklenmedi', 'Önce Yazıcılarım ekranından yazıcılarınızı ekleyin; katalogdan model seçince teknik bilgiler dolar.', '<a class="btn primary" href="#/yazicilar">Yazıcı ekle</a>', 'printer3d')}</div>`}</div>
  </div>`;

  const reload = () => L.render();
  const printers = data.printers;
  const usable = printers.filter((p) => p.active); // kullanımdan kaldırılmış yazıcı yalnız sırasında iş kaldıysa görünür, yeni iş almaz
  L.$$('[data-morder]', view).forEach((b) => { b.onclick = () => L.openOrder(Number(b.dataset.morder), reload); });
  const byItem = (id) => data.pending.find((x) => x.item_id === id);
  const byJob = (id) => printers.flatMap((p) => p.jobs).find((j) => j.id === id);

  // ---- atama
  const assign = async (it, printerId) => {
    if (!usable.length) { L.toast('Önce bir yazıcı ekleyin.', 'error'); return; }
    let fitMsg = '';
    if (printerId) {
      const p = printers.find((x) => x.id === printerId);
      const fit = await L.call('production.fit', { dims: it, bed: p });
      if (fit.status !== 'sigar') fitMsg = `<div class="note-box" style="margin-bottom:12px">${L.icon('alert')} ${L.esc(fit.message)}${fit.status === 'sigmaz' ? ' Yine de atayabilirsiniz.' : ''}</div>`;
    }
    // Ürünün birden çok tablası varsa hangilerinin üretileceği burada seçilir
    const pl = it.plate_count || it.product_id ? await L.call('production.assignPlates', { item_id: it.item_id }) : null;
    const pick = pl ? `<div class="section-title" style="margin-top:0">Hangileri üretilsin?</div>
      ${L.pickList(pl.list.map((x) => ({ id: x.index, no: x.index, image: x.image, title: x.label, sub: `${L.num(x.grams, 1)} g · ${x.minutes ? L.minutes(x.minutes) : 'süre yok'} · ${x.colors.map((c) => L.esc(c.name)).join(', ')}`, checked: pl.chosen ? pl.chosen.includes(x.index) : !pl.separate })), { locked: pl.locked })}
      <p class="muted small" id="asSum" aria-live="polite" style="margin:8px 0 14px"></p>` : '';
    const mf = L.form({
      title: `Yazıcıya ata — ${it.name}`, submit: 'Ata',
      intro: `${fitMsg}${pick}<p class="muted small" style="margin-top:0">${L.esc(it.order_no)} · ${L.esc(it.ship_name || '')} — kalan ${it.remaining} adet. Adedi bölmek için bir kısmını atayın; kalanını başka yazıcıya veya başka renkle verin.</p>`,
      fields: [
        { name: 'printer_id', label: 'Yazıcı', type: 'select', options: usable.map((p) => [p.id, `${p.name} (${L.PRINTER_LABEL[p.status]})`]), value: printerId || usable[0].id, col: 'c8' },
        { name: 'qty', label: 'Adet', type: 'number', value: it.remaining, col: 'c4' },
      ],
      onSubmit: async (v, root) => {
        if (!Number.isInteger(v.qty) || v.qty <= 0) { L.toast('Adet geçersiz.', 'error'); return false; }
        const plates = pl && !pl.locked ? L.pickRead(root).map((x) => x.id) : null;
        if (plates && !plates.length) { L.toast('Üretilecek en az bir ürün işaretleyin.', 'error'); return false; }
        const j = await L.call('jobs.assign', { item_id: it.item_id, printer_id: Number(v.printer_id), qty: v.qty, plates, colors: box.read() });
        L.toast(`${j.title} × ${j.qty} → ${j.printer_name}`, 'success');
        if (j.warnings.length) L.toast(j.warnings[0], 'warn', 6000);
        reload();
      },
    });
    const box = L.colorBox(mf.root, 'qty', filaments, { title: 'Hangi renkle basılacak?', unit: (g) => `${L.num(g, 1)} g / adet` });
    if (!pl) box.draw([{ id: 0, title: it.name, colors: it.colors }]);
    if (pl) L.pickBind(mf.root, () => {
      const on = new Set(L.pickRead(mf.root).map((x) => x.id));
      const list = pl.list.filter((x) => on.has(x.index));
      box.draw([{ id: 0, title: it.name, colors: L.mergeColors(list, pl.per) }]);
      const g = list.reduce((a, x) => a + x.grams, 0); const min = list.reduce((a, x) => a + x.minutes, 0);
      L.$('#asSum', mf.root).textContent = pl.locked ? 'Bu satırın bir kısmı üretildi veya hatta olduğu için seçim değiştirilemez.'
        : !list.length ? 'Üretilecekleri işaretleyin.'
          : `Seçilen: ${list.length} tabla · ${L.num(g, 1)} g · ${L.minutes(min)}.${list.length < pl.list.length ? ' İşaretsizler bu siparişte üretilmez; satırın gramı ve maliyeti seçime göre yenilenir, satış fiyatı değişmez.' : ' Tabla sırasını üretim hattında seçersiniz.'}`;
    });
  };
  const more = L.$('#moreLine', view);
  if (more) more.onclick = () => { L.state.lineAll = true; reload(); };
  L.$$('[data-line]', view).forEach((b) => { b.onclick = () => {
    L.state.linePart = L.$('.line-layout', view).dataset.show = b.dataset.line;
    L.$$('[data-line]', view).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
  }; });
  L.$$('[data-assign]', view).forEach((b) => { b.onclick = (e) => { e.stopPropagation(); assign(byItem(Number(b.dataset.assign))); }; });
  L.$$('[data-open]', view).forEach((h) => { h.onclick = () => L.openPrinter(Number(h.dataset.open), reload); });

  // ---- sürükle-bırak: bekleyen ürün → yazıcı (ata), iş → yazıcı (taşı) / iş → iş (önüne koy)
  let drag = null;
  L.$$('[data-item]', view).forEach((c) => { c.ondragstart = (e) => { drag = { item: Number(c.dataset.item) }; e.dataTransfer.effectAllowed = 'move'; }; });
  L.$$('.jcard[draggable="true"], .plate-box[draggable="true"]', view).forEach((c) => { c.ondragstart = (e) => { drag = { job: Number(c.dataset.job) }; e.dataTransfer.effectAllowed = 'move'; e.stopPropagation(); }; });
  L.$$('[data-printer]', view).forEach((col) => {
    col.ondragover = (e) => { if (drag) { e.preventDefault(); col.classList.add('over'); } };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const d = drag; drag = null;
      if (!d) return;
      const printerId = Number(col.dataset.printer);
      if (d.item) { assign(byItem(d.item), printerId); return; }
      const before = e.target.closest('.plate-box') || e.target.closest('.jcard');
      const beforeId = before && Number(before.dataset.job) !== d.job && before.dataset.status === 'sirada' ? Number(before.dataset.job) : null;
      try { await L.call('jobs.move', { id: d.job, printer_id: printerId, before_id: beforeId }); } finally { reload(); }
    };
  });

  // ---- tabla: aynı yazıcıdaki sıradaki işleri seçip tek baskıda birleştir
  const sel = new Set();
  const plateBtn = L.$('#plateBtn', view);
  const drawSel = () => { plateBtn.hidden = sel.size < 2; plateBtn.innerHTML = `${L.icon('layersplus')} Seçilenlerden tabla yap (${sel.size})`; };
  L.$$('[data-sel]', view).forEach((c) => {
    c.onclick = (e) => e.stopPropagation();
    c.onchange = () => {
      const j = byJob(Number(c.dataset.sel));
      if (c.checked) {
        const other = [...sel].map(byJob).find((x) => x.printer_id !== j.printer_id);
        if (other) { L.toast('Tablaya yalnızca aynı yazıcıdaki işler konabilir.', 'error'); c.checked = false; return; }
        sel.add(j.id);
      } else sel.delete(j.id);
      drawSel();
    };
  });
  plateBtn.onclick = async () => {
    const jobs = [...sel].map(byJob);
    if (!(await L.confirm(`${jobs.length} iş tek tablada basılsın mı?`, { detail: `${jobs.map((j) => `${j.title} × ${j.qty}`).join(', ')}. Birlikte başlar ve birlikte biter; "Bitir"de gireceğiniz toplam gram ve süre işlere tahmini paylarına göre bölünür.` }))) return;
    await L.call('jobs.plate', { ids: jobs.map((j) => j.id) });
    L.toast('Tabla oluşturuldu.', 'success');
    reload();
  };
  const plateJob = (pid) => L.plateJob(printers.flatMap((p) => p.jobs).filter((x) => x.plate_id === pid));

  // Ürünün dosyasını Bambu Studio'da aç: bekleyen ürün (data-bitem) ve yazıcıdaki iş (data-bjob)
  L.$$('[data-bitem], [data-bjob]', view).forEach((b) => { b.onclick = (e) => {
    e.stopPropagation();
    const x = b.dataset.bitem ? byItem(Number(b.dataset.bitem)) : byJob(Number(b.dataset.bjob));
    return L.bambu.openProduct(x.dims_product_id || x.product_id, x.variant_id, b);
  }; });
  // ---- iş düğmeleri
  const unstart = async (j) => { await L.call('jobs.unstart', { id: j.id }); L.toast(`Başlatma geri alındı; iş ${orderGone(j) ? 'hattan çıktı' : 'sıraya döndü'}, filament düşmedi.`, 'success'); reload(); };
  L.$$('[data-act]', view).forEach((b) => {
    b.onclick = async (e) => {
      e.stopPropagation();
      const act = b.dataset.act;
      if (b.dataset.plate) {
        const pj = plateJob(Number(b.dataset.plate));
        if (act === 'start') { await L.call('jobs.start', { id: pj.id }); L.toast('Tabla başladı.', 'success'); reload(); }
        if (act === 'finish') L.jobFinish(pj, reload);
        if (act === 'waste') L.jobWaste(pj, reload);
        if (act === 'unstart') unstart(pj);
        if (act === 'unplate-all') { for (const x of printers.flatMap((p) => p.jobs).filter((x) => x.plate_id === pj.plate_id && x.status === 'sirada')) await L.call('jobs.unplate', { id: x.id }, { quiet: true }).catch(() => {}); reload(); }
        return;
      }
      const j = byJob(Number(b.dataset.job));
      if (act === 'unplate') { await L.call('jobs.unplate', { id: j.id }); reload(); return; }
      if (act === 'start') {
        const r = await L.call('jobs.start', { id: j.id, ...(b.dataset.part ? { plate: Number(b.dataset.part) } : {}) });
        const part = L.planCurrent(r);
        L.toast(`Başladı: ${j.title}${part ? ` — ${part.label}` : ''}`, 'success');
        reload();
      }
      if (act === 'up' || act === 'down') { await L.call('jobs.step', { id: j.id, dir: act }); reload(); }
      if (act === 'finish') L.jobFinish(j, reload);
      if (act === 'waste') L.jobWaste(j, reload);
      if (act === 'unstart') unstart(j);
      if (act === 'remove') {
        if (!(await L.confirm(`"${j.title}" (${j.qty} adet) ${j.printer_name} sırasından kaldırılsın mı?`, { detail: `${j.kind === 'siparis' ? 'Adetler "Atanmayı bekleyenler" listesine geri döner.' : 'Elle eklenen iş silinir.'}${j.plan && j.plan.done ? ` Basılmış ${j.plan.done} tablanın ilerlemesi kaybolur; harcanan filament stoğa geri dönmez.` : ''}` }))) return;
        await L.call('jobs.remove', { id: j.id }); reload();
      }
      if (act === 'split' || act === 'move') {
        const others = usable.filter((p) => act === 'split' || p.id !== j.printer_id);
        if (!others.length) { L.toast('Taşınacak başka yazıcı yok.', 'error'); return; }
        L.form({
          title: act === 'split' ? `İşi böl — ${j.title}` : `Başka yazıcıya taşı — ${j.title}`, submit: act === 'split' ? 'Böl' : 'Taşı',
          intro: act === 'split' ? `<p class="muted small" style="margin-top:0">Bu işte ${j.qty} adet var. Ayırdığınız adet seçtiğiniz yazıcının sırasına yeni iş olarak eklenir.</p>` : '',
          fields: [
            { name: 'printer_id', label: 'Yazıcı', type: 'select', options: others.map((p) => [p.id, p.name]), value: others.find((p) => p.id !== j.printer_id)?.id || others[0].id, col: act === 'split' ? 'c8' : 'c12' },
            ...(act === 'split' ? [{ name: 'qty', label: 'Ayrılacak adet', type: 'number', value: Math.floor(j.qty / 2) || 1, col: 'c4' }] : []),
          ],
          onSubmit: async (v) => {
            if (act === 'split') await L.call('jobs.split', { id: j.id, qty: v.qty, printer_id: Number(v.printer_id) });
            else await L.call('jobs.move', { id: j.id, printer_id: Number(v.printer_id) });
            reload();
          },
        });
      }
    };
  });
  L.$$('.jcard [data-order]', view).forEach((a) => { a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); L.openOrder(Number(a.dataset.order), reload); }; });

  L.$('#manualJob', view).onclick = () => L.manualJob(usable, filaments, reload);
};

// Sıradaki tabla üyeleri bir kutuda gösterilir; kutunun tek Başlat / Bitir / Fire düğmesi vardır
function jobsHtml(jobs) {
  const out = [];
  for (let i = 0; i < jobs.length; i++) {
    const j = jobs[i];
    if (!j.plate_id) { out.push(jobCard(j)); continue; }
    const group = [j];
    while (i + 1 < jobs.length && jobs[i + 1].plate_id === j.plate_id) group.push(jobs[++i]);
    if (group.length < 2) { out.push(jobCard(j)); continue; }
    const run = group.some((x) => x.status === 'basiyor');
    const g = group.reduce((a, x) => a + x.est_grams, 0);
    const m = group.reduce((a, x) => a + x.est_minutes, 0);
    out.push(`<div class="plate-box ${run ? 'running' : ''}" data-job="${j.id}" data-status="${j.status}" draggable="${run ? 'false' : 'true'}">
      <div class="plate-head">${L.icon('layersplus')}<b>Tabla</b><span class="muted small">${group.length} iş · ${L.grams(g)} · ${L.minutes(m)}${run && group[0].started_at && m ? ` · bitiş ${L.jobEta(group[0].started_at, m)}` : ''}</span>${run ? '<b style="color:var(--blue);margin-left:auto">BASIYOR</b>' : ''}</div>
      ${group.map((x) => jobCard(x, true)).join('')}
      <div class="job-actions">${run
    ? `<button class="btn sm primary" data-act="finish" data-plate="${j.plate_id}">${L.icon('check')} Tablayı bitir</button><button class="btn sm" data-act="waste" data-plate="${j.plate_id}">Fire</button><button class="btn sm ghost" data-act="unstart" data-plate="${j.plate_id}" title="Yanlışlıkla başlattıysanız: sıraya döner, filament düşmez">Başlatmayı geri al</button>`
    : `<button class="btn sm primary" data-act="start" data-plate="${j.plate_id}">Tablayı başlat</button><button class="btn sm ghost" data-act="unplate-all" data-plate="${j.plate_id}">Tablayı dağıt</button>`}</div></div>`);
  }
  return out.join('');
}

// İş kartında ürünün baskı tarifi: özet satırı, tıklayınca bütün ayarlar. r: jobs[].recipe
L.RECIPE_COLOR = { denenmedi: 'var(--slate)', sorunsuz: 'var(--green)', sorunlu: 'var(--red)' };
L.RECIPE_LABEL = { denenmedi: 'Denenmedi', sorunsuz: 'Sorunsuz', sorunlu: 'Sorunlu' };
L.jobRecipeHtml = (r, open = false) => (r ? `<details class="job-recipe" ${open ? 'open' : ''}><summary><b>Baskı tarifi</b> <span class="pill nodot" style="--c:${L.RECIPE_COLOR[r.result]}">${L.esc(r.result_text)}</span>${r.summary ? `<span class="job-recipe-sum">${L.esc(r.summary)}</span>` : ''}</summary>
    <dl>${r.lines.map(([k, v]) => `<dt>${L.esc(k)}</dt><dd>${L.esc(v)}</dd>`).join('')}</dl></details>
    ${r.notes.map((n) => `<div class="job-warn">${L.icon('alert')} ${L.esc(n)}</div>`).join('')}` : '<div class="job-recipe muted">Tarif yok</div>');

function jobCard(j, inPlate = false) {
  const run = j.status === 'basiyor';
  const part = L.planCurrent(j);
  const multi = !!j.plan;
  return `<div class="kcard jcard ${run ? 'running' : ''} ${inPlate ? 'in-plate' : ''}" data-job="${j.id}" data-status="${j.status}" draggable="${run || inPlate ? 'false' : 'true'}" style="--c:${run ? 'var(--blue)' : JOB_COLOR[j.kind]}">
    <div class="top"><span>${!run && !inPlate && !multi ? `<input type="checkbox" data-sel="${j.id}" title="Tabla için seç" style="width:auto;margin:0 6px 0 0;vertical-align:-2px">` : ''}${j.order_no ? `<a href="#" data-order="${j.order_id}">${L.esc(j.order_no)}</a>` : L.esc(j.kind_label)}</span><span>${run && !inPlate ? '<b style="color:var(--blue)">BASIYOR</b>' : j.due_date ? L.date(j.due_date) : ''}</span></div>
    <div class="who with-img">${L.prodImg(j.product_image, inPlate ? '' : 'lg')}<span>${L.esc(j.title)} <span class="muted">× ${j.qty}</span>${j.priority === 'acil' ? ' <span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}</span></div>
    <div class="items">${j.ship_name ? L.esc(j.ship_name) + ' · ' : ''}${multi && j.plan.done ? 'Kalan: ' : ''}${L.grams(j.left_grams)} · ${L.minutes(j.left_minutes)}${j.filament_name ? ' · ' + L.esc(j.filament_name) : ''}${part ? `<br><b>Basılan: ${L.esc(part.label)}</b>` : ''}${run && j.started_at ? `<br>Başladı: ${L.dateTime(j.started_at)}${!inPlate && (part ? part.minutes : j.est_minutes) ? ` · Tahmini bitiş: <b>${L.jobEta(j.started_at, part ? part.minutes : j.est_minutes)}</b>` : ''}` : ''}${j.fire_grams ? `<br><span class="neg">Fire: ${L.grams(j.fire_grams)}</span>` : ''}</div>
    ${j.warnings.map((w) => `<div class="job-warn">${L.icon('alert')} ${L.esc(w)}</div>`).join('')}
    ${multi ? L.planHtml(j.plan, { startJob: run ? null : j.id, open: run }) : ''}
    ${L.jobRecipeHtml(j.recipe)}
    <div class="job-actions">${inPlate ? (run ? '' : `<button class="btn sm ghost" data-act="unplate" data-job="${j.id}">Tabladan çıkar</button><button class="btn sm ghost icon" data-act="remove" data-job="${j.id}" title="Sıradan kaldır">${L.icon('x')}</button>`) : run
    ? `<button class="btn sm primary" data-act="finish" data-job="${j.id}">${L.icon('check')} ${part ? 'Tablayı bitir' : 'Bitir'}</button><button class="btn sm" data-act="waste" data-job="${j.id}">Fire</button><button class="btn sm ghost" data-act="unstart" data-job="${j.id}" title="Yanlışlıkla başlattıysanız: iş sıraya döner, filament düşmez">Başlatmayı geri al</button>`
    : `<button class="btn sm primary" data-act="start" data-job="${j.id}">${multi ? `Tabla ${j.plan.next} başlat` : 'Başlat'}</button><button class="btn sm ghost icon" data-act="up" data-job="${j.id}" title="Yukarı">↑</button><button class="btn sm ghost icon" data-act="down" data-job="${j.id}" title="Aşağı">↓</button>${j.qty > 1 && !(multi && j.plan.done) ? `<button class="btn sm ghost" data-act="split" data-job="${j.id}" title="Adedi böl">Böl</button>` : ''}<button class="btn sm ghost" data-act="move" data-job="${j.id}" title="Başka yazıcıya taşı">Taşı</button><button class="btn sm ghost icon" data-act="remove" data-job="${j.id}" title="Sıradan kaldır">${L.icon('x')}</button>`}${j.has_files ? L.bambu.button(`data-bjob="${j.id}"`, j.title) : ''}</div></div>`;
}

// Tablanın tamamı için tek "iş" (Bitir / Fire pencerelerinde toplam değerler; members: tabladaki işler)
L.plateJob = (list) => {
  const first = list[0];
  return { ...first, members: list, title: `Tabla (${list.length} iş: ${list.map((x) => x.title).join(', ')})`, qty: list.reduce((a, x) => a + x.qty, 0), est_grams: Math.round(list.reduce((a, x) => a + x.est_grams, 0) * 10) / 10, est_minutes: list.reduce((a, x) => a + x.est_minutes, 0), filament_id: (list.find((x) => x.filament_id) || {}).filament_id || null, kind: list.some((x) => x.kind === 'siparis') ? 'siparis' : first.kind, plate: true };
};
// Bitir / Fire penceresinin renk listesi: tabladaki her iş ayrı; çok tablalı üründe yalnız basılan tabla (all: kalanların hepsi)
const jobColorGroups = (j, all = false) => {
  const part = L.planCurrent(j);
  if (part && !all) return [{ id: j.id, title: part.label, colors: part.colors }];
  return (j.members || [j]).map((x) => ({ id: x.id, title: `${x.title} × ${x.qty}`, colors: x.colors }));
};
const jobColorPicks = (box) => box.read().map(({ group, key, filament_id }) => ({ job_id: group, key, filament_id }));

// Siparişi kapanmış (iptal, iade, kargoda, teslim) iş bitince ya da fire olunca hatta geri dönmez
const orderGone = (j) => (j.members || [j]).every((x) => ['iptal', 'iade', 'kargoda', 'teslim'].includes(x.order_status));
const GONE_TEXT = 'Siparişi kapandığı için iş hattan çıkar, yeniden basılmaz';

L.jobFinish = async (j, done) => {
  const [defect, filaments] = await Promise.all([L.defectFields('Kusurun nedeni'), L.call('filaments.list')]);
  const elapsed = j.started_at ? Math.max(1, Math.round((Date.now() - new Date(j.started_at.replace(' ', 'T')).getTime()) / 60000)) : null;
  // Çok tablalı üründe yalnız basılan tabla biter; istenirse kalanların hepsi tek kayıtla
  const part = L.planCurrent(j);
  const left = part ? j.plan.total - j.plan.done : 0;
  const est = part ? { grams: part.grams, minutes: part.minutes } : { grams: j.est_grams, minutes: j.est_minutes };
  const m = L.form({
    title: part ? `Tablayı bitir — ${j.title} · ${part.label}` : `Bitir — ${j.title} × ${j.qty}`, submit: 'Bitti olarak kaydet',
    intro: part ? `<p class="muted small" style="margin-top:0">${L.esc(part.label)} için yazıcının gösterdiği gerçek değerleri girin; filament aşağıda seçili renklerden bir kez düşer. ${left > 1 ? (orderGone(j) ? `${GONE_TEXT}.` : `Sonra iş sıranın başına döner, geriye ${left - 1} tabla kalır.`) : `Bu son tabla: iş biter${j.kind === 'siparis' ? ', siparişte ürün "Üretildi" olur' : j.kind === 'stok' ? ' ve ürün rafa girer' : ''}.`} Tahmin: ${L.num(est.grams, 1)} g · ${L.minutes(est.minutes)}${elapsed ? ` · Başlangıçtan beri ${L.minutes(elapsed)}` : ''}.</p>` : `<p class="muted small" style="margin-top:0">Dilimleyicinin veya yazıcının gösterdiği gerçek değerleri girin. ${j.plate ? 'Tablanın toplam gramını ve süresini girin; işlere tahmini paylarına göre bölünür. Seçtiğiniz sonuç tabladaki bütün işlere yazılır. ' : ''}${j.kind === 'siparis' ? 'Siparişte bu adetler "Üretildi" olarak kaydedilir ve filament' : j.kind === 'stok' ? 'Basılan ürünler rafa (hazır ürün stoğuna) girer ve filament' : 'Filament'} stoktan bir kez düşer. Tahmin: ${L.grams(j.est_grams)} · ${L.minutes(j.est_minutes)}${elapsed ? ` · Başlangıçtan beri ${L.minutes(elapsed)}` : ''}.</p>`,
    fields: [
      { name: 'grams', label: part ? 'Gerçek filament' : 'Gerçek filament (toplam)', type: 'number', suffix: 'g', placeholder: L.num(est.grams, 1), col: 'c6' },
      { name: 'minutes', label: part ? 'Gerçek baskı süresi' : 'Gerçek baskı süresi (toplam)', type: 'number', suffix: 'dk', placeholder: String(est.minutes), col: 'c6' },
      ...(left > 1 ? [{ name: 'all', label: `Kalan ${left} tablanın hepsi basıldı; toplamlarını tek kayıtla gireceğim`, type: 'check', value: false }] : []),
      L.RESULT_FIELD,
      ...defect,
      { name: 'deduct', label: 'Filament stoğundan düş', type: 'check', value: jobColorGroups(j).some((g) => g.colors.some((c) => c.filament_id)) },
    ],
    onSubmit: async (v) => {
      if (!(v.grams > 0)) { L.toast('Gerçek filament miktarını girin.', 'error'); return false; }
      if (!(v.minutes > 0)) { L.toast('Gerçek baskı süresini girin.', 'error'); return false; }
      if (!v.result) { L.toast('Baskı sonucunu seçin.', 'error'); return false; }
      if (v.result === 'kusurlu' && !v.reason) { L.toast('Kusurun nedenini seçin.', 'error'); return false; }
      const r = await L.call('jobs.finish', { id: j.id, grams: v.grams, minutes: v.minutes, deduct_stock: v.deduct, result: v.result, reason: v.reason, note: v.note, photo: v.photo, colors: jobColorPicks(box), ...(part ? { all: !!v.all } : {}) });
      const next = r.plan && r.status === 'sirada' && r.plan.list.find((p) => p.index === r.plan.next);
      L.toast(next ? `${part.label} bitti. Sırada: ${next.label} (${r.plan.done}/${r.plan.total})` : `Bitti: ${j.title} × ${j.qty}`, 'success');
      done();
    },
  });
  L.bindResultPhoto(m.root);
  L.bindResultReason(m.root);
  const box = L.colorBox(m.root, 'minutes', filaments, { title: 'Hangi renkle basıldı?', unit: (g) => `≈ ${L.num(g, 1)} g` });
  box.draw(jobColorGroups(j));
  L.colorDeduct(box, m.root);
  const all = L.$('[name=all]', m.root);
  if (all) all.addEventListener('change', () => {
    box.draw(jobColorGroups(j, all.checked));
    L.$('[name=grams]', m.root).placeholder = L.num(all.checked ? j.left_grams : est.grams, 1);
    L.$('[name=minutes]', m.root).placeholder = String(all.checked ? j.left_minutes : est.minutes);
  });
};
L.jobWaste = async (j, done) => {
  const [defect, filaments] = await Promise.all([L.defectFields('Neden'), L.call('filaments.list')]);
  const part = L.planCurrent(j);
  const m = L.form({
  title: `Fire / başarısız baskı — ${j.title}${part ? ` · ${part.label}` : ''}`, submit: 'Fireyi kaydet',
  intro: `<p class="muted small" style="margin-top:0">Harcanan filament fire olarak stoktan düşer${j.kind === 'siparis' ? ' ve siparişin gerçek maliyetine yazılır' : ''}. ${orderGone(j) ? `${GONE_TEXT};` : `${part ? 'Yalnız bu tabla yeniden basılır; biten tablalar durur. ' : ''}İş yeniden basılmak üzere sıranın başına döner;`} yazıcı "Boşta" olur.</p>`,
  fields: [
    { name: 'grams', label: 'Harcanan filament', type: 'number', suffix: 'g', required: true },
    ...defect,
  ],
  onSubmit: async (v) => {
    if (!(v.grams > 0)) { L.toast('Fire gramını girin.', 'error'); return false; }
    if (!v.reason) { L.toast('Fire nedenini seçin.', 'error'); return false; }
    await L.call('jobs.waste', { id: j.id, grams: v.grams, reason: v.reason, note: v.note, photo: v.photo, colors: jobColorPicks(box) });
    L.toast(orderGone(j) ? 'Fire kaydedildi; iş hattan çıktı.' : 'Fire kaydedildi; iş sıraya döndü.', 'success');
    done();
  },
  });
  L.bindResultPhoto(m.root);
  const box = L.colorBox(m.root, 'grams', filaments, { title: 'Hangi renkle basıldı?', unit: (g) => `≈ ${L.num(g, 1)} g` });
  box.draw(jobColorGroups(j));
};

L.manualJob = async (printers, filaments, done) => {
  if (!printers.length) { L.toast('Önce bir yazıcı ekleyin.', 'error'); return; }
  const products = await L.call('products.list', {});
  const m = L.form({
    title: 'Elle iş ekle (siparişe bağlı olmayan)', submit: 'Sıraya ekle',
    intro: '<p class="muted small" style="margin-top:0">Stok için baskı veya deneme baskısı. Ürün seçerseniz gram, süre ve filament üründen gelir. "Stok için baskı" bitince ürün rafa (hazır ürün stoğuna) girer.</p>',
    fields: [
      { name: 'kind', label: 'İş türü', type: 'select', options: [['stok', 'Stok için baskı'], ['deneme', 'Deneme baskısı']], col: 'c6' },
      { name: 'printer_id', label: 'Yazıcı', type: 'select', options: printers.map((p) => [p.id, p.name]), col: 'c6' },
      { name: 'product_id', label: 'Ürün (isteğe bağlı)', type: 'select', options: [['', '— Ürün seçmeden —'], ...products.map((p) => [p.id, p.name])], col: 'c6' },
      { name: 'variant_id', label: 'Varyasyon / renk kombinasyonu', type: 'select', options: [['', '— Ana ürün —']], col: 'c6' },
      { name: 'title', label: 'İş adı', placeholder: 'Örn. kalibrasyon küpü', col: 'c6' },
      { name: 'qty', label: 'Adet', type: 'number', value: 1, col: 'c4' },
      { name: 'grams_per', label: 'Tahmini gram / adet', type: 'number', suffix: 'g', col: 'c4' },
      { name: 'minutes_per', label: 'Tahmini süre / adet', type: 'number', suffix: 'dk', col: 'c4' },
      { name: 'filament_id', label: 'Filament', type: 'select', options: [['', '— Seçilmedi —'], ...filaments.filter((f) => f.active).sort(L.filamentSort).map((f) => L.filamentOption(f))] },
      { name: 'note', label: 'Not' },
    ],
    onSubmit: async (v) => {
      if (!Number.isInteger(v.qty) || v.qty <= 0) { L.toast('Adet geçersiz.', 'error'); return false; }
      const picks = kind ? L.pickRead(m.root) : null;
      if (picks && !picks.length) { L.toast('Üretilecek en az bir ürün işaretleyin.', 'error'); return false; }
      const colors = box.read();
      const r = await L.call('jobs.manual', { ...v, printer_id: Number(v.printer_id), product_id: v.product_id ? Number(v.product_id) : null, variant_id: !kind && v.product_id && v.variant_id ? Number(v.variant_id) : null, filament_id: !v.product_id && v.filament_id ? Number(v.filament_id) : null, colors: kind === 'urun' ? null : colors,
        ...(kind === 'urun' ? { lines: picks.map((x) => ({ variant_id: x.id, qty: x.qty, colors: colors.filter((c) => c.group === x.id) })), title: '', grams_per: null, minutes_per: null } : kind === 'tabla' ? { plates: picks.map((x) => x.id) } : {}) });
      const jobs = Array.isArray(r) ? r : [r];
      L.toast(`Sıraya eklendi: ${jobs.map((j) => j.title).join(', ')} → ${jobs[0].printer_name}`, 'success');
      const warn = jobs.find((j) => j.warnings.length);
      if (warn) L.toast(warn.warnings[0], 'warn', 6000);
      done();
    },
  });
  // Ürün seçilince varyasyon listesini doldur
  const pSel = L.$('[name=product_id]', m.root);
  const vSel = L.$('[name=variant_id]', m.root);
  const vField = vSel.closest('.field');
  let kind = null; // 'urun': dosyadaki ürünlerden seçilir · 'tabla': tek ürünün tablalarından seçilir
  const pickBox = document.createElement('div');
  pickBox.className = 'c12';
  vField.after(pickBox);
  const fieldOf = (n) => L.$(`[name=${n}]`, m.root).closest('.field');
  // Ürün seçilince filament alanının yerini ürünün renk listesi alır
  const box = L.colorBox(m.root, 'filament_id', filaments, { title: 'Hangi renkle basılacak?', unit: (g) => `${L.num(g, 1)} g / adet` });
  let sets = []; // ürünün ve varyasyonlarının renkleri
  let plates = null; // tek ürünün tablaları
  const drawColors = () => {
    const on = new Set([...pickBox.querySelectorAll('[data-pid]:checked')].map((b) => Number(b.dataset.pid)));
    const vid = Number(vSel.value) || null;
    box.draw(kind === 'tabla' ? [{ id: vid || 0, title: vid ? vSel.selectedOptions[0].textContent : pSel.selectedOptions[0].textContent, colors: L.mergeColors(plates.list.filter((x) => on.has(x.index)), plates.per) }]
      : sets.filter((s) => (kind === 'urun' ? on.has(s.variant_id) : s.variant_id === vid)).map((s) => ({ id: s.variant_id || 0, title: s.title, colors: s.colors })));
  };
  const fillVariants = async () => {
    const pr = products.find((x) => x.id === Number(pSel.value));
    const vs = pr ? pr.variants || [] : [];
    vSel.innerHTML = `<option value="">— Ana ürün —</option>${vs.map((v) => `<option value="${v.id}">${L.esc(v.name)}</option>`).join('')}`;
    fieldOf('filament_id').hidden = !!pr;
    sets = [];
    box.draw([]);
    fillPlates(pr);
    if (!pr) return;
    const got = await L.call('production.productColors', { product_id: pr.id });
    if (Number(pSel.value) !== pr.id || !pickBox.isConnected) return;
    sets = got;
    drawColors();
  };
  const fillPlates = async (pr) => {
    const items = L.plateRows(pr);
    kind = items.length ? 'urun' : null;
    pickBox.innerHTML = items.length ? `<div class="section-title" style="margin-top:0">Hangileri üretilsin?</div>${L.pickList(items, { qty: true })}` : '';
    vField.hidden = !pr || !(pr.variants || []).length || !!kind;
    // Her ürünün adedi, gramı ve süresi kendi satırından gelir
    ['title', 'qty', 'grams_per', 'minutes_per'].forEach((n) => { fieldOf(n).hidden = kind === 'urun'; });
    if (kind) { L.pickBind(pickBox, drawColors); return; }
    if (!pr || pr.plate_count < 2) return;
    const pl = await L.call('production.productPlates', { product_id: pr.id, variant_id: Number(vSel.value) || null });
    if (!pl || Number(pSel.value) !== pr.id || !pickBox.isConnected) return;
    kind = 'tabla';
    plates = pl;
    pickBox.innerHTML = `<div class="section-title" style="margin-top:0">Hangi tablalar basılsın?</div>${L.pickList(pl.list.map((x) => ({ id: x.index, no: x.index, image: x.image, title: x.label, sub: `${L.num(x.grams, 1)} g · ${x.minutes ? L.minutes(x.minutes) : 'süre yok'}`, checked: true })))}<p class="muted small" data-part style="margin:6px 0 0" hidden>Ürünün yalnız bir kısmı basılıyor: iş "Deneme baskısı" olarak eklenir, bitince rafa hazır ürün girmez.</p>`;
    L.pickBind(pickBox, () => { const n = L.pickRead(pickBox).length; L.$('[data-part]', pickBox).hidden = n === 0 || n === pl.list.length; drawColors(); });
  };
  pSel.addEventListener('change', fillVariants);
  // Çok tablalı üründe tablaların rengi varyasyona göre değişir
  vSel.addEventListener('change', () => { const pr = products.find((x) => x.id === Number(pSel.value)); if (kind === 'tabla') fillPlates(pr); else drawColors(); });
  fillVariants();
  return m;
};

// Elle seçilebilen durumlar: "Basıyor" yalnız iş başlatılınca olur
const printerStates = (p) => Object.entries(L.PRINTER_LABEL).filter(([k]) => k !== 'basiyor' || p.status === 'basiyor');

// ---------------------------------------------------------------- yazıcı ayrıntısı
L.openPrinter = async (id, onChange) => {
  let p = await L.call('printers.get', id);
  const changed = () => { if (onChange) onChange(); };
  const m = L.modal({ title: p.name, size: 'xwide', body: '<div id="pd"></div>', onClose: changed });
  const root = m.root;
  const reload = async () => { p = await L.call('printers.get', id); draw(); };
  const draw = () => {
    root.querySelector('.modal-head h2').innerHTML = `${L.esc(p.name)} <span style="font-size:14px">${L.printerPill(p.status)}</span>`;
    const jobRow = (j) => `<tr><td>${j.order_no ? `<b>${L.esc(j.order_no)}</b> · ` : `<span class="muted">${L.esc(j.kind_label)}</span> · `}${L.esc(j.title)}</td><td class="n">${j.qty}</td><td class="n">${L.grams(j.left_grams)}</td><td class="n">${L.minutes(j.left_minutes)}</td><td>${j.plan ? `<span class="small">${j.plan.done}/${j.plan.total} tabla basıldı</span> ` : ''}${j.warnings.length ? `<span class="neg small">${L.icon('alert')} ${L.esc(j.warnings[0])}</span>` : ''}</td></tr>`;
    L.$('#pd', root).innerHTML = `
    <div class="row wrap" style="margin-bottom:12px"><span class="muted small">Durum:</span>${printerStates(p).map(([k, l]) => `<button class="btn sm ${p.status === k ? 'primary' : ''}" data-st="${k}">${l}</button>`).join('')}<span class="spacer"></span><button class="btn sm ghost danger" id="delPrinter">${L.icon('trash')} Kalıcı sil</button><button class="btn sm" id="editPrinter">${L.icon('edit')} Düzenle</button></div>
    <div class="grid g-2-1">
      <div>
        <div class="card" style="padding:14px"><h3>Şu an basılan</h3>${p.current ? `<dl class="kv"><dt>İş</dt><dd><b>${L.esc(p.current.title)}</b> × ${p.current.qty}${p.current.order_no ? ` · ${L.esc(p.current.order_no)}` : ` · ${L.esc(p.current.kind_label)}`}</dd>
          <dt>Başladı</dt><dd>${L.dateTime(p.current.started_at)}</dd><dt>Tahmin</dt><dd>${(() => { const c = L.planCurrent(p.current) || { grams: p.current.est_grams, minutes: p.current.est_minutes }; return `${L.grams(c.grams)} · ${L.minutes(c.minutes)}${c.minutes ? ` · bitiş ${L.jobEta(p.current.started_at, c.minutes)}` : ''}`; })()}</dd></dl>
          ${p.current.plan ? L.planHtml(p.current.plan, { open: true }) : ''}
          ${L.jobRecipeHtml(p.current.recipe, true)}
          <div class="row mt-s"><button class="btn sm primary" id="curFinish">${L.icon('check')} Bitir</button><button class="btn sm" id="curWaste">Fire</button></div>` : '<div class="muted small">Şu an basılan iş yok.</div>'}</div>
        <div class="card mt" style="padding:14px"><h3>Sıradaki işler <small>${p.queue.length} iş · ${L.minutes(p.queue.reduce((a, j) => a + j.left_minutes, 0))}</small></h3>
          ${p.queue.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>İş</th><th class="n">Adet</th><th class="n">Tahmini g</th><th class="n">Süre</th><th></th></tr></thead><tbody>${p.queue.map(jobRow).join('')}</tbody></table></div>` : '<div class="muted small">Sıra boş.</div>'}</div>
        <div class="card mt" style="padding:14px"><h3>Geçmiş <small>son ${p.history.length} iş</small></h3>
          ${p.history.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Bitiş</th><th>İş</th><th class="n">Adet</th><th class="n">Gerçek g</th><th class="n">Gerçek süre</th><th class="n">Tahmin</th><th>Sonuç</th></tr></thead><tbody>
          ${p.history.map((j) => `<tr style="${j.status === 'iptal' ? 'opacity:.55' : ''}"><td>${L.dateTime(j.finished_at)}</td><td>${j.order_no ? `<b>${L.esc(j.order_no)}</b> · ` : ''}${L.esc(j.title)}${j.status === 'iptal' ? ` <span class="muted small">(${j.actual_grams !== null ? 'üretim kaydı geri alındı' : 'sıradan kaldırıldı'})</span>` : ''}${j.plan ? L.planHtml(j.plan) : ''}</td><td class="n">${j.qty}</td><td class="n">${j.actual_grams !== null ? L.grams(j.actual_grams) : '—'}</td><td class="n">${j.actual_minutes !== null ? L.minutes(j.actual_minutes) : '—'}</td><td class="n muted">${L.grams(j.est_grams)} · ${L.minutes(j.est_minutes)}</td><td>${j.status === 'iptal' ? '' : L.resultPill(j.result)}${j.reason_label ? `<div class="small muted">${L.esc(j.reason_label)}</div>` : ''}</td></tr>`).join('')}
          </tbody></table></div>` : '<div class="muted small">Henüz biten iş yok.</div>'}</div>
        ${p.fires.length ? `<div class="card mt" style="padding:14px"><h3>Fireler <small>${L.grams(p.fires.reduce((a, f) => a - f.grams, 0))} · ${L.money(p.fires.reduce((a, f) => a + f.cost_kurus, 0))}</small></h3><div class="table-wrap"><table class="t"><thead><tr><th>Tarih</th><th>Açıklama</th><th class="n">Gram</th><th class="n">Değer</th></tr></thead><tbody>
          ${p.fires.map((f) => `<tr><td>${L.dateTime(f.created_at)}</td><td class="small">${L.esc(f.note || '')}</td><td class="n">${L.grams(-f.grams)}</td><td class="n">${L.money(f.cost_kurus)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
      </div>
      <div><div class="card" style="padding:14px"><h3>Yazıcı bilgileri</h3><dl class="kv">
        <dt>Marka / model</dt><dd>${L.esc([p.brand, p.model].filter(Boolean).join(' ') || '—')}</dd>
        <dt>Baskı alanı</dt><dd>${bedText(p)}</dd>
        <dt>Kasa</dt><dd>${L.esc(p.enclosure || '—')}</dd>
        <dt>Maks. nozzle</dt><dd>${p.max_nozzle_c ? mm(p.max_nozzle_c) + ' °C' : '—'}</dd>
        <dt>Maks. tabla</dt><dd>${p.max_bed_c ? mm(p.max_bed_c) + ' °C' : '—'}</dd>
        <dt>Maks. oda</dt><dd>${p.max_chamber_c ? mm(p.max_chamber_c) + ' °C' : '—'}</dd>
        <dt>Ortalama güç</dt><dd>${p.power_w ? L.num(p.power_w, 0) + ' W' : '—'}</dd>
        <dt>Nozzle çapı</dt><dd>${p.nozzle_mm ? L.num(p.nozzle_mm, 2) + ' mm' : '—'}</dd>
        <dt>Çok renk birimi</dt><dd>${L.esc(p.multi_unit || '—')}</dd>
        <dt>Test edilmiş sarkma</dt><dd>${L.esc(Object.entries(L.printerTests(p)).map(([k, x]) => `${k} ${L.num(x)}°`).join(' · ') || '—')}</dd>
        <dt>Takılı filament</dt><dd>${L.esc(p.filament_name || '—')}</dd></dl>
        ${p.note ? `<div class="note-box mt-s">${L.esc(p.note)}</div>` : ''}</div></div>
    </div>`;
    L.$$('[data-st]', root).forEach((b) => { b.onclick = async () => { if (b.dataset.st === p.status) return; await L.call('printers.setStatus', { id: p.id, status: b.dataset.st }); reload(); }; });
    L.$('#editPrinter', root).onclick = () => L.printerForm(p, reload);
    L.$('#delPrinter', root).onclick = () => L.deleteRecord('printers', p.id, { onDone: () => m.close(), alt: p.active ? { label: 'Kullanımdan kaldır', run: async () => { await L.call('printers.save', { ...p, active: 0 }); L.toast('Yazıcı kullanımdan kaldırıldı; üretim hattında görünmez.', 'success'); } } : null });
    const running = () => (p.running.length > 1 ? L.plateJob(p.running) : p.current);
    const cf = L.$('#curFinish', root);
    if (cf) cf.onclick = () => L.jobFinish(running(), reload);
    const cw = L.$('#curWaste', root);
    if (cw) cw.onclick = () => L.jobWaste(running(), reload);
  };
  draw();
};

// ---------------------------------------------------------------- yazıcılarım
L.MULTI_UNITS = ['Yok', 'ACE Pro', 'ACE 2 Pro', 'AMS', 'AMS lite', 'AMS 2 Pro', 'CFS', 'MMU3', 'Diğer'];
L.TESTED_MATERIALS = ['PLA', 'PETG', 'ABS', 'ASA', 'TPU'];
L.printerTests = (p) => { try { return (p && p.overhang_tests && JSON.parse(p.overhang_tests)) || {}; } catch (_) { return {}; } };
L.printerForm = async (p, done) => {
  const [catalog, filaments] = await Promise.all([L.call('printerCatalog.list'), L.call('filaments.list')]);
  const v = p || { status: 'bosta' };
  const m = L.form({
    title: p ? `Yazıcıyı düzenle — ${p.name}` : 'Yazıcı ekle', size: 'wide', submit: 'Kaydet',
    intro: '<p class="muted small" style="margin-top:0">Katalogdan model seçince teknik bilgiler dolar; isterseniz değiştirebilir ya da hepsini elle girebilirsiniz. Katalogda boş olan değerler boş kalır.</p>',
    fields: [
      { name: 'catalog_id', label: 'Katalogdan model', type: 'select', options: [['', '— Elle gireceğim —'], ...catalog.map((c) => [c.id, `${c.brand} ${c.model}`])], value: v.catalog_id || '', col: 'c6' },
      { name: 'name', label: 'Yazıcı adı', value: v.name || '', required: true, col: 'c6', placeholder: 'Örn. A1 mini – sol masa' },
      { name: 'brand', label: 'Marka', value: v.brand || '', col: 'c6' },
      { name: 'model', label: 'Model', value: v.model || '', col: 'c6' },
      { name: 'bed_x_mm', label: 'Baskı alanı X', type: 'number', suffix: 'mm', value: v.bed_x_mm ?? '', col: 'c4' },
      { name: 'bed_y_mm', label: 'Baskı alanı Y', type: 'number', suffix: 'mm', value: v.bed_y_mm ?? '', col: 'c4' },
      { name: 'bed_z_mm', label: 'Baskı alanı Z', type: 'number', suffix: 'mm', value: v.bed_z_mm ?? '', col: 'c4' },
      { name: 'enclosure', label: 'Kasa', type: 'select', options: [['', '—'], 'Açık', 'Kapalı'], value: v.enclosure || '', col: 'c3' },
      { name: 'max_nozzle_c', label: 'Maks. nozzle', type: 'number', suffix: '°C', value: v.max_nozzle_c ?? '', col: 'c3' },
      { name: 'max_bed_c', label: 'Maks. tabla', type: 'number', suffix: '°C', value: v.max_bed_c ?? '', col: 'c3' },
      { name: 'max_chamber_c', label: 'Maks. oda', type: 'number', suffix: '°C', value: v.max_chamber_c ?? '', col: 'c3' },
      { name: 'power_w', label: 'Ortalama güç', type: 'number', suffix: 'W', value: v.power_w ?? '', col: 'c4', help: 'Baskı sırasındaki ortalama çekiş (adaptörün en yüksek gücü değil). Ürün kartında bu yazıcı seçilince "Yazıcı gücü" bundan dolar.' },
      { name: 'nozzle_mm', label: 'Nozzle çapı', type: 'number', suffix: 'mm', value: v.nozzle_mm ?? '0.4', col: 'c4' },
      { name: 'filament_id', label: 'Takılı filament', type: 'select', options: [['', '— Takılı değil —'], ...filaments.filter((f) => f.active || f.id === v.filament_id).sort(L.filamentSort).map((f) => L.filamentOption(f))], value: v.filament_id || '', col: 'c4' },
      { name: 'status', label: 'Durum', type: 'select', options: printerStates(v), value: v.status || 'bosta', col: 'c4', help: '"Basıyor" iş başlatılınca kendiliğinden olur.' },
      { name: 'note', label: 'Not', value: v.note || '' },
      { type: 'section', label: 'Baskı Danışmanı için (isteğe bağlı)' },
      { name: 'multi_unit', label: 'Çok renk birimi', type: 'select', options: [['', '— Belirtilmedi (markadan tahmin) —'], ...L.MULTI_UNITS], value: v.multi_unit || '', col: 'c4', help: 'Danışman kurutma ve TPU uyarılarını bu birime göre verir.' },
      { type: 'section', label: 'Test edilmiş sarkma açısı (dikeyden °; sarkma testiyle bulduğunuz, desteksiz temiz basılan en büyük açı). Doluysa danışman bu yazıcı + malzeme için bunu kullanır.' },
      ...L.TESTED_MATERIALS.map((mt) => ({ name: `ot_${mt}`, label: mt, type: 'number', suffix: '°', value: L.printerTests(v)[mt] ?? '', col: 'c2' })),
      ...(p ? [{ name: 'active', label: 'Kullanımda (pasif yazıcı üretim hattında görünmez)', type: 'check', value: p.active !== 0 }] : []),
    ],
    onSubmit: async (f) => {
      if (!String(f.name || '').trim()) { L.toast('Yazıcı adı zorunludur.', 'error'); return false; }
      const overhang_tests = {};
      for (const mt of L.TESTED_MATERIALS) { if (f[`ot_${mt}`] !== null && f[`ot_${mt}`] !== '') overhang_tests[mt] = f[`ot_${mt}`]; delete f[`ot_${mt}`]; }
      const saved = await L.call('printers.save', { ...f, overhang_tests, id: p ? p.id : null, catalog_id: f.catalog_id ? Number(f.catalog_id) : null, filament_id: f.filament_id ? Number(f.filament_id) : null, active: p ? (f.active ? 1 : 0) : 1 });
      L.toast(`${saved.name} kaydedildi.`, 'success');
      if (done) done(saved);
    },
  });
  // Katalog seçilince teknik alanları doldur (katalogda boş olan alan boş kalır)
  const sel = L.$('[name=catalog_id]', m.root);
  sel.onchange = () => {
    const c = catalog.find((x) => x.id === Number(sel.value));
    if (!c) return;
    const set = (n, val) => { const el = L.$(`[name=${n}]`, m.root); el.value = val === null || val === undefined ? '' : String(val).replace('.', ','); };
    for (const k of ['brand', 'model', 'bed_x_mm', 'bed_y_mm', 'bed_z_mm', 'enclosure', 'max_nozzle_c', 'max_bed_c', 'max_chamber_c', 'power_w']) set(k, c[k]);
    const nameEl = L.$('[name=name]', m.root);
    if (!nameEl.value.trim()) nameEl.value = `${c.brand} ${c.model}`;
  };
  return m;
};

L.pages.yazicilar = async (view) => {
  const printers = await L.call('printers.list', { includeInactive: true });
  view.innerHTML = `
  <div class="page-head"><div><h1>Yazıcılarım</h1><div class="sub">Yazıcılarınız, durumları, nozzle ve takılı filament</div></div>
    <div class="actions"><a class="btn ghost" href="#/yazici-katalogu">${L.icon('list')} Yazıcı kataloğu</a><button class="btn primary" id="addPrinter">${L.icon('plus')} Yazıcı ekle</button></div></div>
  <div id="pT"></div>`;
  L.table(L.$('#pT', view), {
    id: 'printers', rows: printers, onRow: (p) => L.openPrinter(p.id, () => L.render()),
    empty: 'Henüz yazıcı yok. "Yazıcı ekle" ile başlayın; katalogdan model seçince teknik bilgiler dolar.',
    columns: [
      { key: 'name', label: 'Yazıcı', render: (p) => `<b>${L.esc(p.name)}</b>${p.active ? '' : ' <span class="muted small">(pasif)</span>'}<div class="muted small">${L.esc([p.brand, p.model].filter(Boolean).join(' ') || '—')}</div>` },
      { key: 'status', label: 'Durum', render: (p) => L.printerPill(p.status) },
      { key: 'bed', label: 'Baskı alanı', render: (p) => `<span class="small">${bedText(p)}</span>`, sort: (p) => (p.bed_x_mm || 0) * (p.bed_y_mm || 0) * (p.bed_z_mm || 0) },
      { key: 'power_w', label: 'Güç', cls: 'n', render: (p) => (p.power_w ? L.num(p.power_w, 0) + ' W' : '<span class="muted">—</span>') },
      { key: 'nozzle_mm', label: 'Nozzle', cls: 'n', render: (p) => (p.nozzle_mm ? L.num(p.nozzle_mm, 2) + ' mm' : '—') },
      { key: 'filament_name', label: 'Takılı filament', render: (p) => L.esc(p.filament_name || '—') },
      { key: 'queued_count', label: 'Sırada', cls: 'n', render: (p) => `${p.queued_count} iş<div class="muted small">${L.minutes(p.queued_minutes)}</div>` },
      { key: 'note', label: 'Not', render: (p) => `<span class="small">${L.esc(p.note || '')}</span>` },
    ],
  });
  L.$('#addPrinter', view).onclick = () => L.printerForm(null, () => L.render());
};

// ---------------------------------------------------------------- yazıcı kataloğu
L.pages['yazici-katalogu'] = async (view) => {
  const st = L.state.catSearch || (L.state.catSearch = { q: '' });
  view.innerHTML = `
  <div class="page-head"><div><h1>Yazıcı kataloğu</h1><div class="sub">Model teknik bilgileri. Boş alanlar bilinmeyen değerlerdir. Güç W: baskı sırasındaki ortalama çekiş; ölçüm mü, üretici değeri mi, tahmin mi olduğu Not sütununda yazar.</div></div>
    <div class="actions"><button class="btn" id="catImport">${L.icon('file')} CSV'den içe aktar</button><button class="btn" id="catExport">${L.icon('download')} CSV indir</button><button class="btn primary" id="catAdd">${L.icon('plus')} Model ekle</button></div></div>
  <div class="card" style="padding:14px 16px;margin-bottom:14px"><input type="search" id="catQ" placeholder="Marka, model veya not ile ara…" value="${L.esc(st.q)}" style="max-width:380px"></div>
  <div id="catT"></div>`;
  const load = async () => {
    const rows = await L.call('printerCatalog.list', { search: st.q });
    const t = (v, s = '') => (v === null || v === undefined ? '<span class="muted">—</span>' : L.num(v, 0) + s);
    L.table(L.$('#catT', view), {
      id: 'catalog', rows, onRow: (c) => catalogForm(c), pageSize: 100, empty: 'Katalogda eşleşen model yok.',
      footer: { brand: `${rows.length} model` },
      columns: [
        { key: 'brand', label: 'Marka', render: (c) => `<b>${L.esc(c.brand)}</b>` },
        { key: 'model', label: 'Model', render: (c) => `${L.esc(c.model)}${c.origin === 'elle' ? ' <span class="pill nodot" style="--c:var(--purple)">elle eklendi</span>' : c.edited ? ' <span class="pill nodot" style="--c:var(--teal)">düzenlendi</span>' : ''}` },
        { key: 'bed', label: 'Baskı alanı (mm)', render: (c) => `<span class="nowrap">${t(c.bed_x_mm)} × ${t(c.bed_y_mm)} × ${t(c.bed_z_mm)}</span>`, sort: (c) => (c.bed_x_mm || 0) * (c.bed_y_mm || 0) * (c.bed_z_mm || 0) },
        { key: 'enclosure', label: 'Kasa', render: (c) => L.esc(c.enclosure || '—') },
        { key: 'max_nozzle_c', label: 'Nozzle °C', cls: 'n', render: (c) => t(c.max_nozzle_c) },
        { key: 'max_bed_c', label: 'Tabla °C', cls: 'n', render: (c) => t(c.max_bed_c) },
        { key: 'max_chamber_c', label: 'Oda °C', cls: 'n', render: (c) => t(c.max_chamber_c) },
        { key: 'power_w', label: 'Güç W', cls: 'n', render: (c) => t(c.power_w) },
        { key: 'note', label: 'Not', render: (c) => `<span class="small">${L.esc(c.note || '')}</span>` },
        { key: 'source_type', label: 'Kaynak', render: (c) => (c.source_url ? `<a href="${L.esc(c.source_url)}" target="_blank" rel="noopener" data-ext class="small">${L.esc(c.source_type || 'bağlantı')}</a>` : `<span class="small muted">${L.esc(c.source_type || '—')}</span>`) },
        { key: 'printer_count', label: 'Yazıcım', cls: 'n', render: (c) => (c.printer_count ? c.printer_count : '<span class="muted">—</span>') },
      ],
    });
    L.$$('[data-ext]', view).forEach((a) => { a.onclick = (e) => e.stopPropagation(); });
  };
  const catalogForm = (c) => { const f = L.form({
    title: c ? `${c.brand} ${c.model}` : 'Kataloğa model ekle', size: 'wide', submit: 'Kaydet',
    intro: '<p class="muted small" style="margin-top:0">Bilmediğiniz alanları boş bırakın.</p>',
    fields: [
      { name: 'brand', label: 'Marka', value: c?.brand || '', required: true, col: 'c6' },
      { name: 'model', label: 'Model', value: c?.model || '', required: true, col: 'c6' },
      { name: 'bed_x_mm', label: 'Baskı alanı X', type: 'number', suffix: 'mm', value: c?.bed_x_mm ?? '', col: 'c4' },
      { name: 'bed_y_mm', label: 'Baskı alanı Y', type: 'number', suffix: 'mm', value: c?.bed_y_mm ?? '', col: 'c4' },
      { name: 'bed_z_mm', label: 'Baskı alanı Z', type: 'number', suffix: 'mm', value: c?.bed_z_mm ?? '', col: 'c4' },
      { name: 'enclosure', label: 'Kasa', type: 'select', options: [['', '—'], 'Açık', 'Kapalı'], value: c?.enclosure || '', col: 'c3' },
      { name: 'max_nozzle_c', label: 'Maks. nozzle', type: 'number', suffix: '°C', value: c?.max_nozzle_c ?? '', col: 'c3' },
      { name: 'max_bed_c', label: 'Maks. tabla', type: 'number', suffix: '°C', value: c?.max_bed_c ?? '', col: 'c3' },
      { name: 'max_chamber_c', label: 'Maks. oda', type: 'number', suffix: '°C', value: c?.max_chamber_c ?? '', col: 'c3' },
      { name: 'power_w', label: 'Ortalama güç', type: 'number', suffix: 'W', value: c?.power_w ?? '', col: 'c4', help: 'Baskı sırasındaki ortalama çekiş. Bilmiyorsanız boş bırakın.' },
      { name: 'note', label: 'Not', value: c?.note || '', col: 'c8' },
      { name: 'source_type', label: 'Kaynak türü', type: 'select', options: [['', '—'], 'Üretici', 'Üçüncü taraf', 'Kendi ölçümüm'], value: c?.source_type || '', col: 'c4' },
      { name: 'source_url', label: 'Kaynak bağlantısı', value: c?.source_url || '', col: 'c8' },
    ],
    onSubmit: async (v) => { await L.call('printerCatalog.save', { ...v, id: c ? c.id : null }); L.toast('Katalog kaydı kaydedildi.', 'success'); load(); },
  });
    // Kayıtlı modelde kalıcı silme (bağlı yazıcı varsa silinmez)
    if (c) {
      const foot = L.$('.modal-foot', f.root);
      const b = document.createElement('button');
      b.className = 'btn ghost danger'; b.id = 'catDel'; b.style.marginRight = 'auto';
      b.innerHTML = `${L.icon('trash')} Kalıcı sil`;
      b.onclick = () => L.deleteRecord('printerCatalog', c.id, { onDone: () => { f.close(); load(); } });
      foot.prepend(b);
    }
    return f;
  };
  L.$('#catQ', view).oninput = L.debounce((e) => { st.q = e.target.value; load(); }, 200);
  L.$('#catAdd', view).onclick = () => catalogForm(null);
  L.$('#catExport', view).onclick = async () => { if (await L.sys('sys.catalogExport')) L.toast('Katalog kaydedildi.', 'success'); };
  L.$('#catImport', view).onclick = async () => {
    const r = await L.sys('sys.catalogImport');
    if (!r) return;
    L.modal({
      title: 'CSV içe aktarma sonucu',
      body: `<p><b>${r.added}</b> yeni model eklendi. ${r.skipped.length ? `<b>${r.skipped.length}</b> model katalogda zaten olduğu için değiştirilmedi (elle yaptığınız düzeltmeler korunur).` : ''}</p>
        ${r.errors.length ? `<div class="note-box">${r.errors.length} satır aktarılamadı:<br>${r.errors.map((e) => `${e.line}. satır: ${L.esc(e.message)}`).join('<br>')}</div>` : ''}`,
      actions: [{ label: 'Tamam', cls: 'primary' }],
    });
    load();
  };
  await load();
};
