'use strict';
// Filament ve stok. Fiziksel stok yalnızca hareket kayıtlarıyla değişir.
L.pages.stok = async (view, params) => {
  view.innerHTML = `
  <div class="page-head"><div><h1>Filament ve stok</h1><div class="sub">Fiziksel stok, açık siparişlere ayrılan (rezerve) miktar ve kullanılabilir stok</div></div>
    <div class="actions"><button class="btn" id="moveF">${L.icon('plus')} Stok girişi / düzeltme</button><button class="btn primary" id="newF">${L.icon('plus')} Yeni filament</button></div></div>
  <div class="info-box" style="margin-bottom:14px">Rezerve miktar, açık siparişlerde henüz üretilmemiş ürünlerin tahmini gramajıdır; stoktan düşülmez. Siparişte "Üretildi" kaydı girildiğinde gerçek tüketim stoktan düşer. Sipariş iptal edilirse rezerv kendiliğinden serbest kalır.</div>
  <div id="ft"></div>`;
  let rows = [];
  const load = async () => {
    rows = await L.call('filaments.list', { includeInactive: true });
    L.table(L.$('#ft', view), {
      id: 'filaments', rows, onRow: (fl) => L.openFilament(fl, load), empty: 'Henüz filament eklenmedi.',
      footer: { stock_g: L.grams(rows.reduce((a, r) => a + r.stock_g, 0)), value: L.money(rows.reduce((a, r) => a + Math.round((r.stock_g / 1000) * r.price_kg_kurus), 0)) },
      columns: [
        { key: 'name', label: 'Filament', render: (fl) => `<div class="row"><span class="swatch" style="width:22px;height:22px;background:${L.esc(fl.color_hex || '#ddd')}"></span><div><b>${L.esc(fl.name)}</b>${fl.active ? '' : ' <span class="pill nodot" style="--c:var(--slate)">Pasif</span>'}<div class="muted small">${L.esc([fl.material, fl.brand, fl.feature, fl.color].filter(Boolean).join(' · '))}</div></div></div>` },
        { key: 'price_kg_kurus', label: 'Kg fiyatı', cls: 'n', render: (fl) => L.money(fl.price_kg_kurus) },
        { key: 'stock_g', label: 'Fiziksel stok', cls: 'n', render: (fl) => `<b class="${fl.stock_g <= fl.min_g ? 'neg' : ''}">${L.grams(fl.stock_g)}</b>` },
        { key: 'reserved_g', label: 'Rezerve', cls: 'n', render: (fl) => L.grams(fl.reserved_g) },
        { key: 'available_g', label: 'Kullanılabilir', cls: 'n', render: (fl) => `<span class="${fl.available_g < 0 ? 'neg' : ''}">${L.grams(fl.available_g)}</span>` },
        { key: 'level', label: 'Seviye', nosort: true, render: (fl) => { const pct = Math.min(100, (fl.stock_g / Math.max(1000, fl.min_g * 3)) * 100); return `<div class="meter"><i style="width:${pct}%;background:${fl.stock_g <= fl.min_g ? 'var(--red)' : fl.stock_g <= fl.min_g * 2 ? 'var(--orange)' : 'var(--green)'}"></i></div>`; } },
        { key: 'used_30d_g', label: 'Son 30 gün', cls: 'n', render: (fl) => L.grams(fl.used_30d_g) },
        { key: 'value', label: 'Stok değeri', cls: 'n', sort: (fl) => fl.stock_g * fl.price_kg_kurus, render: (fl) => L.money(Math.round((fl.stock_g / 1000) * fl.price_kg_kurus)) },
      ],
    });
  };
  L.$('#newF', view).onclick = () => L.editFilament(null, load);
  L.$('#moveF', view).onclick = () => L.filamentMove(rows, null, load);
  await load();
  if (params[0] === 'giris') { history.replaceState(null, '', '#/stok'); L.filamentMove(rows, null, load); }
};

L.editFilament = async (fl, after) => {
  fl = fl || { material: 'PLA', color_hex: '#B8863B', min_g: 200 };
  const printers = await L.call('printers.list', { includeInactive: true });
  const dec = (v) => (v === null || v === undefined ? '' : String(v).replace('.', ','));
  const CAL = 'Anycubic Slicer Next → Kalibrasyon menüsünden bulunur.';
  const m = L.form({
    title: fl.id ? 'Filamenti düzenle' : 'Yeni filament', size: 'wide',
    intro: fl.id ? '<p class="muted small" style="margin-top:0">Kg fiyatı değişikliği yalnızca yeni siparişleri etkiler; geçmiş siparişlerin maliyeti korunur.</p>' : '',
    fields: [
      { name: 'name', label: 'Ad', value: fl.name, required: true, placeholder: 'Örn. Elegoo PLA Matte Siyah', col: 'c8' },
      { name: 'material', label: 'Malzeme', type: 'select', options: ['PLA', 'PLA+', 'PLA Matte', 'PLA Silk', 'High-Speed PLA', 'PETG', 'PETG+', 'ABS', 'ABS+', 'ASA', 'TPU', 'PA', 'Reçine', 'Kompozit', 'Diğer'], value: fl.material, col: 'c4' },
      { name: 'brand', label: 'Marka', value: fl.brand, col: 'c4', placeholder: 'Örn. Filamix' },
      { name: 'feature', label: 'Özellik', value: fl.feature, col: 'c4', placeholder: 'Örn. Mat, Silk, Parlak' },
      { name: 'color', label: 'Renk adı', value: fl.color, col: 'c4', placeholder: 'Örn. Siyah' },
      { name: 'color_hex', label: 'Renk', type: 'color', value: fl.color_hex || '#B8863B', col: 'c4' },
      { name: 'price_kg_kurus', label: 'Kilogram alış fiyatı', type: 'money', value: fl.price_kg_kurus || '', required: true, col: 'c4' },
      { name: 'min_g', label: 'Minimum stok (uyarı)', type: 'number', suffix: 'g', value: fl.min_g ?? 200, col: 'c4' },
      { type: 'section', label: 'Baskı değerleri (makara etiketi — isteğe bağlı, Baskı Danışmanı kullanır)' },
      { name: 'nozzle_min_c', label: 'Nozul en düşük', type: 'number', suffix: '°C', value: fl.nozzle_min_c ?? '', col: 'c3' },
      { name: 'nozzle_max_c', label: 'Nozul en yüksek', type: 'number', suffix: '°C', value: fl.nozzle_max_c ?? '', col: 'c3' },
      { name: 'bed_min_c', label: 'Tabla en düşük', type: 'number', suffix: '°C', value: fl.bed_min_c ?? '', col: 'c3' },
      { name: 'bed_max_c', label: 'Tabla en yüksek', type: 'number', suffix: '°C', value: fl.bed_max_c ?? '', col: 'c3' },
      { name: 'dry_c', label: 'Kurutma sıcaklığı', type: 'number', suffix: '°C', value: fl.dry_c ?? '', col: 'c3' },
      { name: 'dry_h', label: 'Kurutma süresi', type: 'number', suffix: 'sa', value: fl.dry_h ?? '', col: 'c3' },
      { type: 'section', label: 'Kalibrasyon (isteğe bağlı — yazıcıya özeldir; danışman yalnız seçtiğiniz yazıcıda kullanır)' },
      { name: 'calib_printer_id', label: 'Hangi yazıcıda kalibre edildi?', type: 'select', options: [['', '— Seçilmedi —'], ...printers.filter((x) => x.active || x.id === fl.calib_printer_id).map((x) => [x.id, x.name])], value: fl.calib_printer_id || '', col: 'c6', help: printers.length ? 'Aynı filament başka yazıcıda farklı değer ister.' : 'Önce Üretim → Yazıcılarım\'dan yazıcı ekleyin.' },
      { name: 'calib_date', label: 'Kalibrasyon tarihi', type: 'date', value: fl.calib_date || '', col: 'c6', help: 'Testi yaptığınız gün.' },
      { name: 'calib_nozzle_c', label: 'Nozul sıcaklığı', type: 'number', suffix: '°C', value: dec(fl.calib_nozzle_c), col: 'c4', help: `En temiz basılan sıcaklık (sıcaklık kulesi). ${CAL}` },
      { name: 'calib_bed_c', label: 'Tabla sıcaklığı', type: 'number', suffix: '°C', value: dec(fl.calib_bed_c), col: 'c4', help: 'İlk katmanın iyi yapıştığı sıcaklık. Deneme baskısıyla bulunur.' },
      { name: 'calib_fan_pct', label: 'Fan', type: 'number', suffix: '%', value: dec(fl.calib_fan_pct), col: 'c4', help: 'Sarkma ve katman bağı için en iyi fan hızı. Deneme baskısıyla bulunur.' },
      { name: 'flow_ratio', label: 'Akış oranı', type: 'number', value: dec(fl.flow_ratio), placeholder: 'Örn. 0,98', col: 'c4', help: `Filamentin fazla veya eksik akmasını düzeltir. ${CAL}` },
      { name: 'pressure_advance', label: 'Basınç ilerlemesi (PA)', type: 'number', value: dec(fl.pressure_advance), placeholder: 'Örn. 0,025', col: 'c4', help: `Köşelerin keskin çıkmasını sağlar. ${CAL}` },
      { name: 'max_flow_mm3s', label: 'En çok akış', type: 'number', suffix: 'mm³/s', value: dec(fl.max_flow_mm3s), placeholder: 'Örn. 18', col: 'c4', help: `Filamentin yetişebildiği en yüksek hız sınırı. ${CAL}` },
      { name: 'calib_note', label: 'Kalibrasyon notu', value: fl.calib_note || '', placeholder: 'Örn. 0,4 mm nozul, 0,20 mm katman' },
      { name: 'calibrated', label: 'Kalibre edildi (önce nozul sıcaklığını girin)', type: 'check', value: fl.calibrated && fl.calib_nozzle_c, col: 'c6' },
      ...(fl.id ? [{ name: 'active', label: 'Aktif', type: 'check', value: fl.active, col: 'c4' }] : [{ name: 'initial_g', label: 'Mevcut stok (açılış)', type: 'number', suffix: 'g', value: 1000, col: 'c4' }]),
    ],
    onSubmit: async (v) => { await L.call('filaments.save', { ...v, calibrated: v.calibrated ? 1 : 0, id: fl.id || null, active: fl.id ? (v.active ? 1 : 0) : 1 }); L.toast('Filament kaydedildi.', 'success'); if (after) after(); },
  });
  // İşaret yalnız kalibre nozul sıcaklığı girilince açılır
  const noz = L.$('[name=calib_nozzle_c]', m.root), chk = L.$('[name=calibrated]', m.root);
  const sync = () => { const ok = L.parseNum(noz.value) > 0; chk.disabled = !ok; if (!ok) chk.checked = false; chk.closest('label').style.opacity = ok ? '' : '.55'; };
  noz.addEventListener('input', sync);
  sync();
};

L.filamentMove = async (rows, preset, after) => {
  if (!rows.length) { L.toast('Önce filament ekleyin.', 'error'); return; }
  const accounts = (await L.call('accounts.list')).filter((a) => a.active);
  const m = L.form({
    title: 'Stok hareketi',
    intro: '<p class="muted small" style="margin-top:0">Giriş: yeni makara/satın alma. Düzeltme: sayım farkı (eksi değer girebilirsiniz). Fire: siparişe bağlı olmayan başarısız baskı. Düzeltme ve firede açıklama zorunludur.</p>',
    fields: [
      { name: 'filament_id', label: 'Filament', type: 'select', options: rows.filter((r) => r.active || r.id === preset).sort(L.filamentSort).map((r) => L.filamentOption(r)), value: preset || '' },
      { name: 'kind', label: 'Hareket türü', type: 'select', options: [['giris', 'Stok girişi'], ['duzeltme', 'Stok düzeltmesi / sayım farkı'], ['fire', 'Fire / hurda']], col: 'c6' },
      { name: 'grams', label: 'Miktar', type: 'number', suffix: 'g', col: 'c6', placeholder: '1000' },
      { name: 'note', label: 'Açıklama' },
      { name: 'paid_kurus', label: 'Ödenen tutar (satın alma)', type: 'money', col: 'c4', help: 'Girerseniz Finans\'a "Filament alımı" gideri olarak yazılır. Boş bırakılırsa yalnızca stok artar.' },
      { name: 'account_id', label: 'Ödeme hesabı', type: 'select', options: accounts.map((a) => [a.id, a.name]), col: 'c4' },
      { name: 'update_price', label: 'Kilogram fiyatını bu alımla güncelle', type: 'check', value: true, col: 'c4' },
    ],
    onSubmit: async (v) => {
      if (!v.grams) { L.toast('Miktar girin.', 'error'); return false; }
      const buy = v.kind === 'giris' && v.paid_kurus > 0;
      await L.call('filaments.move', { ...v, filament_id: Number(v.filament_id), paid_kurus: buy ? v.paid_kurus : null, account_id: buy ? Number(v.account_id) : null, update_price: buy && !!v.update_price });
      L.toast(buy ? 'Stok girişi ve Finans\'a filament alımı gideri kaydedildi.' : 'Stok hareketi kaydedildi.', 'success');
      if (after) after();
    },
  });
  L.filamentSelectInfo(m.root, 'filament_id', rows);
  // Satın alma alanları yalnızca "Stok girişi"nde görünür
  const kindSel = L.$('[name=kind]', m.root);
  const buyFields = ['paid_kurus', 'account_id', 'update_price'].map((n) => L.$(`[name=${n}]`, m.root).closest('.field, .check, label'));
  const sync = () => buyFields.forEach((el) => { if (el) el.hidden = kindSel.value !== 'giris'; });
  kindSel.addEventListener('change', sync);
  sync();
};

// Filament kartında kalibrasyon özeti (girilmemişse boş)
L.calibHtml = (f) => {
  const parts = [['Nozul', f.calib_nozzle_c, ' °C'], ['Tabla', f.calib_bed_c, ' °C'], ['Fan %', f.calib_fan_pct, ''], ['Akış oranı', f.flow_ratio, ''], ['PA', f.pressure_advance, ''], ['En çok akış', f.max_flow_mm3s, ' mm³/s']]
    .filter((x) => x[1] !== null && x[1] !== undefined).map(([l, v, u]) => `${l} <b>${L.num(v, 4)}${u}</b>`);
  if (!parts.length && !f.calibrated) return '';
  return `<div class="section-title">Kalibrasyon <span class="pill nodot" style="--c:${f.calibrated ? 'var(--green)' : 'var(--slate)'}">${f.calibrated ? 'Kalibre edildi' : 'İşaretlenmedi'}</span></div>
    <p class="small" style="margin:0 0 10px">${parts.join(' · ') || 'Değer girilmemiş; Düzenle → Kalibrasyon bölümünü doldurun.'}<br><span class="muted">Yazıcı: ${L.esc(f.calib_printer_name || 'seçilmedi')}${f.calib_date ? ` · ${L.date(f.calib_date)}` : ''}${f.calib_note ? ` · ${L.esc(f.calib_note)}` : ''}</span></p>`;
};
L.openFilament = async (fl, after) => {
  const [mv, ps] = await Promise.all([L.call('filaments.movements', fl.id), L.call('filaments.printStats', { filament_id: fl.id })]);
  const KIND = { giris: ['Giriş', 'var(--green)'], tuketim: ['Üretim tüketimi', 'var(--blue)'], fire: ['Fire', 'var(--red)'], duzeltme: ['Düzeltme', 'var(--slate)'] };
  const m = L.modal({
    title: fl.name, size: 'wide', onClose: after,
    body: `<div class="grid g3"><div class="card stat"><div class="lbl">Fiziksel stok</div><div class="val">${L.grams(fl.stock_g)}</div></div><div class="card stat"><div class="lbl">Rezerve</div><div class="val">${L.grams(fl.reserved_g)}</div></div><div class="card stat"><div class="lbl">Kullanılabilir</div><div class="val">${L.grams(fl.available_g)}</div></div></div>
      ${L.calibHtml(fl)}
      <div class="section-title">Baskı sonuçları</div>
      <p class="small" style="margin:0 0 10px">${ps.ok + ps.defective + ps.fire ? `Sorunsuz <b class="pos">${ps.ok}</b> · Kusurlu <b>${ps.defective}</b> · Fire <b class="neg">${ps.fire}</b>${ps.top_reason ? `<br><span class="muted">En sık fire nedeni: <b>${L.esc(ps.top_reason)}</b> (${ps.top_count} kez)</span>` : ''}` : '<span class="muted">Henüz sonucu kayıtlı baskı yok. Üretim hattında "Bitir" ve "Fire" ile kaydedilir.</span>'}</p>
      <div class="section-title">Stok hareketleri</div><div id="mv"></div>`,
    actions: [{ label: `${L.icon('trash')} Kalıcı sil`, cls: 'ghost danger', onClick: async (root, close) => {
      await L.deleteRecord('filaments', fl.id, { onDone: () => { close(); if (after) after(); }, alt: fl.active ? { label: 'Pasife al', run: async () => { await L.call('filaments.save', { ...fl, active: 0 }); L.toast('Filament pasife alındı.', 'success'); } } : null });
      return false;
    } }, { label: 'Stok hareketi ekle', cls: 'ghost', onClick: () => { L.filamentMove([fl], fl.id, after); } }, { label: `${L.icon('edit')} Düzenle`, cls: 'primary', onClick: () => { L.editFilament(fl, after); } }],
  });
  L.table(L.$('#mv', m.root), {
    rows: mv, pageSize: 15, empty: 'Hareket yok.',
    columns: [{ key: 'created_at', label: 'Tarih', render: (r) => L.dateTime(r.created_at) }, { key: 'kind', label: 'Tür', render: (r) => { const [label, color] = r.kind === 'tuketim' && r.grams > 0 ? ['Üretim geri alındı', 'var(--green)'] : KIND[r.kind]; return `<span class="pill" style="--c:${color}">${label}</span>`; } },
      { key: 'grams', label: 'Miktar', cls: 'n', render: (r) => `<span class="${r.grams < 0 ? 'neg' : 'pos'}">${r.grams > 0 ? '+' : ''}${L.num(r.grams, 1)} g</span>` }, { key: 'cost_kurus', label: 'Değer', cls: 'n', render: (r) => L.money(r.cost_kurus) },
      { key: 'order_no', label: 'Sipariş', render: (r) => L.esc(r.order_no || '') }, { key: 'note', label: 'Açıklama', render: (r) => `<span class="small">${L.esc(r.note || '')}</span>` }],
  });
};
