'use strict';
L.pages.ayarlar = async (view, params) => {
  const s = await L.call('settings.get');
  const info = L.state.info;
  const tabs = [['isletme', 'İşletme'], ['maliyet', 'Maliyet'], ['listeler', 'Listeler'], ['gorunum', 'Görünüm'], ['veri', 'Veri ve yedekleme']];
  const tabName = tabs.some(([k]) => k === params[0]) ? params[0] : 'isletme';
  view.innerHTML = `
  <div class="page-head"><div><h1>Ayarlar</h1><div class="sub">İşletme bilgileri, maliyet parametreleri, listeler ve yedekleme</div></div></div>
  <div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tabName ? 'on' : ''}">${l}</button>`).join('')}</div>
  <div id="sb"></div>`;
  L.$$('[data-t]', view).forEach((b) => { b.onclick = () => L.go('#/ayarlar/' + b.dataset.t); });
  const sb = L.$('#sb', view);
  const saveBar = '<div class="row mt"><span class="spacer"></span><button class="btn primary" id="saveS">Kaydet</button></div>';
  const save = async (values) => {
    const r = await L.call('settings.set', values);
    L.state.settings = r;
    L.applyBranding();
    L.toast('Ayarlar kaydedildi.', 'success');
  };

  if (tabName === 'isletme') {
    sb.innerHTML = `<div class="card" style="max-width:860px">
      <div class="row" style="gap:14px;margin-bottom:14px"><img id="logoPrev" src="${L.logoUrl()}" style="width:64px;height:64px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px var(--accent-soft)">
        <div><b>Logo</b><div class="muted small">Kenar çubuğunda, sipariş özetinde, kargo etiketinde ve raporlarda görünür. Seçmezseniz programın logosu kullanılır.</div>
        <div class="row mt-s"><button class="btn sm" id="logoPick">${L.icon('image')} Logo seç</button>${s.business_logo ? '<button class="btn sm ghost" id="logoReset">Programın logosuna dön</button>' : ''}</div></div></div>
      <div class="form-grid">
      ${L.fieldHtml({ name: 'business_name', label: 'İşletme adı', value: s.business_name, col: 'c6', required: true })}
      ${L.fieldHtml({ name: 'business_tagline', label: 'Slogan', value: s.business_tagline, col: 'c6' })}
      ${L.fieldHtml({ name: 'business_phone', label: 'Telefon', value: s.business_phone, col: 'c4' })}
      ${L.fieldHtml({ name: 'business_email', label: 'E-posta', value: s.business_email, col: 'c4' })}
      ${L.fieldHtml({ name: 'business_instagram', label: 'Instagram', value: s.business_instagram, col: 'c4', placeholder: '@isletmeniz' })}
      ${L.fieldHtml({ name: 'business_address', label: 'Adres (kargo etiketinde gönderen)', type: 'textarea', value: s.business_address })}
      ${L.fieldHtml({ name: 'order_prefix', label: 'Sipariş numarası ön eki', value: s.order_prefix, col: 'c4', help: 'Örn. SP → SP-2026-000001' })}
      ${L.fieldHtml({ name: 'product_prefix', label: 'Ürün kodu ön eki', value: s.product_prefix, col: 'c4' })}
      ${L.fieldHtml({ name: 'default_shipping_kurus', label: 'Varsayılan kargo ücreti (müşteriden)', type: 'money', value: s.default_shipping_kurus, col: 'c4' })}
    </div>${saveBar}</div>`;
    L.$('#logoPick', sb).onclick = async () => {
      const name = await L.sys('sys.chooseImage');
      if (!name) return;
      L.state.settings = await L.call('settings.set', { business_logo: name });
      L.applyBranding(); L.toast('Logo kaydedildi.', 'success'); L.render();
    };
    const lr = L.$('#logoReset', sb);
    if (lr) lr.onclick = async () => { L.state.settings = await L.call('settings.set', { business_logo: '' }); L.applyBranding(); L.toast('Programın logosu kullanılıyor.', 'success'); L.render(); };
    L.$('#saveS', sb).onclick = async () => { const v = L.readForm(sb); if (!v.business_name.trim()) { L.toast('İşletme adı zorunludur.', 'error'); return; } v.order_prefix = v.order_prefix.trim().toUpperCase() || 'SP'; await save(v); };
  }

  if (tabName === 'maliyet') {
    sb.innerHTML = `<div class="grid g-2-1"><div class="card"><div class="form-grid">
      ${L.fieldHtml({ name: 'electricity_kwh_kurus', label: 'Elektrik birim fiyatı (TL/kWh)', type: 'money', value: s.electricity_kwh_kurus, col: 'c6' })}
      ${L.fieldHtml({ name: 'default_power_w', label: 'Varsayılan yazıcı gücü', type: 'number', suffix: 'W', value: s.default_power_w, col: 'c6', help: 'Ortalama çekilen güç; ürün kartında değiştirilebilir.' })}
      <div class="field c6"><span>Makine saatlik maliyeti (amortisman + bakım)</span><div class="row"><div class="input-suffix" style="flex:1"><input type="text" name="machine_hour_kurus" data-type="money" value="${L.kurusToInput(s.machine_hour_kurus)}"><em>₺/sa</em></div><button class="btn sm" id="calcMachine">${L.icon('calc')} Hesapla</button></div></div>
      ${L.fieldHtml({ name: 'labor_hour_kurus', label: 'Saatlik işçilik maliyeti', type: 'money', value: s.labor_hour_kurus, col: 'c6' })}
      ${L.fieldHtml({ name: 'default_fail_rate', label: 'Varsayılan fire oranı', type: 'number', suffix: '%', value: s.default_fail_rate, col: 'c4' })}
      ${L.fieldHtml({ name: 'default_packaging_kurus', label: 'Yeni ürün varsayılan ambalaj', type: 'money', value: s.default_packaging_kurus, col: 'c4' })}
      ${L.fieldHtml({ name: 'target_margin', label: 'Hedef kâr marjı', type: 'number', suffix: '%', value: s.target_margin, col: 'c4', help: 'Satış fiyatı üzerinden.' })}
      ${L.fieldHtml({ name: 'commission_rate', label: 'Satış / ödeme komisyonu', type: 'number', suffix: '%', value: s.commission_rate, col: 'c4', help: 'Yeni siparişlerde toplam tutar üzerinden hesaplanıp kârdan düşer. Eski siparişler değişmez.' })}
      ${L.fieldHtml({ name: 'stock_tracking', label: 'Üretimde filament stoğundan otomatik düş', type: 'check', value: s.stock_tracking === '1', col: 'c8' })}
    </div>
    <div class="section-title">STL analizi (dilimleme varsayımları)</div>
    <p class="muted small" style="margin-top:-4px">STL yüklediğinizde gramaj, destek ve süre bu ayarlarla tahmin edilir. Dilimleyicinizdeki ayarlarla aynı yapın.</p>
    <div class="form-grid">
      ${L.fieldHtml({ name: 'slice_layer_mm', label: 'Katman yüksekliği', type: 'number', suffix: 'mm', value: s.slice_layer_mm, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_infill_pct', label: 'Dolgu', type: 'number', suffix: '%', value: s.slice_infill_pct, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_walls', label: 'Duvar sayısı', type: 'number', value: s.slice_walls, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_top_bottom_layers', label: 'Üst/alt katman', type: 'number', value: s.slice_top_bottom_layers, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_line_mm', label: 'Çizgi genişliği', type: 'number', suffix: 'mm', value: s.slice_line_mm, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_overhang_deg', label: 'Destek eşiği', type: 'number', suffix: '°', value: s.slice_overhang_deg, col: 'c3', help: 'Dikeyden bu açıdan fazla yatık yüzeylere destek. Baskı riskleri ve yön karşılaştırması da bu açıyla hesaplanır.' })}
      ${L.fieldHtml({ name: 'slice_nozzle_mm', label: 'Nozul çapı', type: 'number', suffix: 'mm', value: s.slice_nozzle_mm ?? '0.4', col: 'c3', help: 'Baskı risklerinde ince duvar sınırı.' })}
      ${L.fieldHtml({ name: 'slice_support_density_pct', label: 'Destek yoğunluğu', type: 'number', suffix: '%', value: s.slice_support_density_pct, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_flow_mm3s', label: 'Ortalama baskı akışı', type: 'number', suffix: 'mm³/s', value: s.slice_flow_mm3s, col: 'c3', help: 'Hızlı yazıcılarda 12–20, klasiklerde 5–8.' })}
      ${L.fieldHtml({ name: 'slice_layer_change_s', label: 'Katman değişim süresi', type: 'number', suffix: 'sn', value: s.slice_layer_change_s, col: 'c3' })}
      <div class="field c9"><span>Kalibrasyon katsayıları</span><div class="row"><input type="hidden" name="slice_weight_factor" value="${L.esc(s.slice_weight_factor || 1)}"><input type="hidden" name="slice_time_factor" value="${L.esc(s.slice_time_factor || 1)}">
        <span class="small">Gramaj ×<b>${L.num(s.slice_weight_factor || 1, 2)}</b> · Süre ×<b>${L.num(s.slice_time_factor || 1, 2)}</b></span><button class="btn sm" id="resetCal">Sıfırla</button></div>
        <small>Ürün formunda STL analizinde "Dilimleyici sonucuyla kalibre et" ile ayarlanır.</small></div>
    </div>${saveBar}</div>
    <div class="card"><h3>Nasıl hesaplanır?</h3><div class="small" style="line-height:1.7">
      <b>Filament</b> = (ağırlık + destek + purge) ÷ 1000 × kg fiyatı<br><b>Elektrik</b> = güç (kW) × süre (sa) × TL/kWh<br><b>Makine</b> = saatlik maliyet × süre<br>
      <b>İşçilik</b> = aktif işçilik (sa) × saatlik ücret<br><b>Fire karşılığı</b> = (filament + elektrik + makine) × fire oranı<br>
      <b>Kâr marjı</b> = kâr ÷ satış fiyatı. Maliyete %30 eklemek ile %30 marj aynı şey değildir.<br><b>Önerilen fiyat</b> = maliyet ÷ (1 − komisyon − hedef marj)
      <p class="muted">Siparişler oluşturulduğu andaki fiyat ve maliyetle kaydedilir; buradaki değişiklikler eski siparişleri etkilemez.</p></div></div></div>`;
    L.$('#saveS', sb).onclick = async () => {
      const v = L.readForm(sb); v.stock_tracking = v.stock_tracking ? '1' : '0';
      for (const k of Object.keys(v)) if (v[k] === null) v[k] = 0;
      if (!(v.slice_layer_mm > 0 && v.slice_layer_mm <= 1)) { L.toast('Katman yüksekliği 0 ile 1 mm arasında olmalı.', 'error'); return; }
      if (!(v.slice_line_mm > 0) || !(v.slice_flow_mm3s > 0) || !(v.slice_walls >= 1)) { L.toast('Çizgi genişliği, akış ve duvar sayısı sıfırdan büyük olmalı.', 'error'); return; }
      if (!(v.slice_overhang_deg >= 10 && v.slice_overhang_deg <= 89)) { L.toast('Destek eşiği 10° ile 89° arasında olmalı.', 'error'); return; }
      if (!(v.slice_nozzle_mm >= 0.1 && v.slice_nozzle_mm <= 2)) { L.toast('Nozul çapı 0,1 ile 2 mm arasında olmalı.', 'error'); return; }
      if (v.slice_infill_pct < 0 || v.slice_infill_pct > 100 || v.slice_support_density_pct > 100) { L.toast('Yüzde değerleri 0–100 arasında olmalı.', 'error'); return; }
      await save(v);
    };
    L.$('#resetCal', sb).onclick = async (e) => { e.preventDefault(); await save({ slice_weight_factor: '1', slice_time_factor: '1' }); L.render(); };
    L.$('#calcMachine', sb).onclick = () => L.form({
      title: 'Makine saatlik maliyeti', submit: 'Hesapla ve uygula',
      intro: '<p class="muted small" style="margin-top:0">Saatlik amortisman = (alış bedeli − kalıntı değer) ÷ ekonomik ömür (saat). Üzerine saatlik bakım payı eklenir.</p>',
      fields: [
        { name: 'price', label: 'Yazıcı alış bedeli', type: 'money', col: 'c6' }, { name: 'residual', label: 'Tahmini kalıntı değeri', type: 'money', col: 'c6' },
        { name: 'life', label: 'Ekonomik çalışma ömrü', type: 'number', suffix: 'saat', value: 5000, col: 'c6' }, { name: 'maint', label: 'Saatlik bakım/yedek parça payı', type: 'money', col: 'c6' },
      ],
      onSubmit: (v) => {
        if (!(v.life > 0)) { L.toast('Ömür saati girin.', 'error'); return false; }
        const hour = Math.round(((v.price || 0) - (v.residual || 0)) / v.life + (v.maint || 0));
        L.$('[name=machine_hour_kurus]', sb).value = L.kurusToInput(Math.max(0, hour));
        L.toast(`Saatlik maliyet: ${L.money(hour)}. Kaydetmeyi unutmayın.`, 'info');
      },
    });
  }

  if (tabName === 'listeler') {
    const lists = [['cargo_companies', 'Kargo firmaları'], ['payment_methods', 'Ödeme yöntemleri'], ['expense_categories', 'Gider kategorileri'], ['income_categories', 'Gelir kategorileri'], ['non_pl_categories', 'Kâr hesabına ikinci kez girmeyen gider kategorileri (stok alımları ve ürün maliyetinde/siparişte zaten sayılanlar)'], ['channels', 'Satış kanalları']];
    sb.innerHTML = `<div class="card"><p class="muted small" style="margin-top:0">Her satıra bir seçenek yazın. Kullanılmış seçenekleri silmek geçmiş kayıtları değiştirmez.</p><div class="grid g3">${lists.map(([k, l]) => `<label class="field"><span>${l}</span><textarea data-list="${k}" style="min-height:170px">${L.esc((s[k] || []).join('\n'))}</textarea></label>`).join('')}</div>
      <div class="row mt"><button class="btn" id="cats2">${L.icon('layers')} Ürün kategorileri</button><span class="spacer"></span><button class="btn primary" id="saveS">Kaydet</button></div></div>`;
    L.$('#saveS', sb).onclick = () => { const v = {}; L.$$('[data-list]', sb).forEach((t) => { v[t.dataset.list] = t.value.split('\n').map((x) => x.trim()).filter(Boolean); }); save(v); };
    L.$('#cats2', sb).onclick = () => L.manageCategories();
  }

  if (tabName === 'gorunum') {
    sb.innerHTML = `<div class="card" style="max-width:640px"><h3>Tema</h3><div class="seg">${[['light', 'Açık'], ['dark', 'Koyu'], ['system', 'Sistem']].map(([k, l]) => `<button data-th="${k}" class="${s.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div>
      <div class="section-title">Klavye kısayolları</div><div class="small" style="line-height:2"><span class="kbd">Ctrl K</span> Genel arama · <span class="kbd">Ctrl N</span> Yeni sipariş · <span class="kbd">Ctrl B</span> Menüyü daralt · <span class="kbd">Esc</span> Pencereyi kapat</div></div>`;
    L.$$('[data-th]', sb).forEach((b) => { b.onclick = async () => { await save({ theme: b.dataset.th }); L.applyTheme(); L.render(); }; });
  }

  if (tabName === 'veri') {
    const backups = await L.sys('sys.backups');
    sb.innerHTML = `<div class="grid g2">
      <div class="card"><h3>Veri klasörü</h3><p class="small" style="word-break:break-all"><b>${L.esc(info.dataDir)}</b></p>
        <p class="muted small">Programı birden fazla bilgisayarda aynı verilerle kullanmak için veri klasörünü OneDrive / Google Drive gibi senkronize bir klasöre taşıyın ve diğer bilgisayarlarda aynı klasörü seçin. Aynı anda iki bilgisayarda kayıt yapmayın; program başka bilgisayarda açıkken uyarır.</p>
        <div class="row wrap"><button class="btn primary" id="chDir">${L.icon('folder')} Veri klasörünü değiştir</button><button class="btn" data-open="data">Klasörü aç</button></div></div>
      <div class="card"><h3>Yedekleme</h3><p class="muted small">Program her gün ilk açılışta otomatik yedek alır (son 30 gün saklanır). Yedek; veritabanını ve ürün görsellerini içerir ve alındıktan sonra açılıp doğrulanır.</p>
        <p class="small">Yedek klasörü: <b style="word-break:break-all">${L.esc(info.backupsDir)}</b></p>
        <div class="row wrap"><button class="btn primary" id="bkNow">${L.icon('shield')} Şimdi yedekle</button><button class="btn" id="restore">${L.icon('refresh')} Yedekten geri yükle</button><button class="btn" id="bkDir">Yedek klasörü seç (harici disk)</button><button class="btn ghost" data-open="backups">Klasörü aç</button></div></div>
    </div>
    <div class="card mt"><h3>Program güncelleme</h3>
      <p class="muted small">Program açılışta İndirilenler ve Masaüstü klasörlerinde (ve aşağıda seçtiğiniz klasörde) daha yeni bir "Kurulum (Setup)" dosyası arar. Bulursa üst çubukta "Güncelleme var" düğmesi çıkar; kurmadan önce verileriniz otomatik yedeklenir. Veriler güncellemede silinmez.</p>
      <p class="small">Kurulu sürüm: <b>${L.esc(info.version)}</b> · Güncelleme klasörü: <b id="updDir">İndirilenler + Masaüstü</b></p>
      <div class="row wrap"><button class="btn primary" id="updCheck">${L.icon('refresh')} Güncellemeleri denetle</button><button class="btn" id="updDirBtn">${L.icon('folder')} Güncelleme klasörü seç</button><button class="btn ghost" id="updDirReset" hidden>Varsayılana dön</button></div></div>
    <div class="section-title">Yedekleme geçmişi</div><div id="bkT"></div>
    <p class="muted small mt">Sürüm ${L.esc(info.version)} · Bilgisayar: ${L.esc(info.host)} · <a href="#" data-open="log">Hata kaydı klasörü</a></p>`;
    L.table(L.$('#bkT', sb), { rows: backups, pageSize: 10, empty: 'Henüz yedek alınmadı.',
      columns: [{ key: 'created_at', label: 'Tarih', render: (b) => L.dateTime(b.created_at) }, { key: 'kind', label: 'Tür' },
        { key: 'ok', label: 'Doğrulama', render: (b) => (b.ok ? '<span class="pill" style="--c:var(--green)">Başarılı</span>' : '<span class="pill" style="--c:var(--red)">Hatalı</span>') },
        { key: 'note', label: 'Not', render: (b) => `<span class="small">${L.esc(b.note || '')}</span>` }, { key: 'size_bytes', label: 'Boyut', cls: 'n', render: (b) => (b.size_bytes ? L.num(b.size_bytes / 1024, 0) + ' KB' : '') },
        { key: 'path', label: 'Konum', render: (b) => `<span class="small muted" style="word-break:break-all">${L.esc(b.path)}</span>` }] });
    L.$('#bkNow', sb).onclick = async (e) => { e.target.disabled = true; try { const r = await L.sys('sys.backupNow'); L.toast(r.ok ? `Yedek alındı ve doğrulandı: ${r.note}` : `Yedek doğrulanamadı: ${r.note}`, r.ok ? 'success' : 'error'); L.render(); } finally { e.target.disabled = false; } };
    L.$('#restore', sb).onclick = async () => { const r = await L.sys('sys.restore'); if (r) { L.toast('Yedek geri yüklendi: ' + r, 'success'); await L.boot(true); } };
    L.$('#chDir', sb).onclick = async () => { const r = await L.sys('sys.changeDataDir'); if (r) { L.toast('Veri klasörü değiştirildi.', 'success'); await L.boot(true); } };
    L.$('#bkDir', sb).onclick = async () => { const r = await L.sys('sys.chooseBackupDir'); if (r) { L.toast('Yedek klasörü ayarlandı.', 'success'); L.state.info = await L.sys('sys.info'); L.render(); } };
    L.$$('[data-open]', sb).forEach((b) => { b.onclick = (e) => { e.preventDefault(); L.sys('sys.openFolder', { which: b.dataset.open }); }; });
    const drawUpd = (r) => { if (!r) return; L.$('#updDir', sb).textContent = r.updateDir ? `${r.updateDir} (+ İndirilenler, Masaüstü)` : 'İndirilenler + Masaüstü'; L.$('#updDirReset', sb).hidden = !r.updateDir; };
    L.sys('sys.updateCheck').then(drawUpd).catch(() => {});
    L.$('#updCheck', sb).onclick = async () => drawUpd(await L.checkUpdate(true));
    L.$('#updDirBtn', sb).onclick = async () => { const d = await L.sys('sys.chooseUpdateDir'); if (d) drawUpd(await L.checkUpdate(true)); };
    L.$('#updDirReset', sb).onclick = async () => { await L.sys('sys.resetUpdateDir'); drawUpd(await L.checkUpdate(true)); };
  }
};
