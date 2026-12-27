'use strict';
L.pages.ayarlar = async (view, params) => {
  const s = await L.call('settings.get');
  const info = L.state.info;
  const tabs = [['isletme', 'İşletme'], ['maliyet', 'Maliyet'], ['listeler', 'Listeler'], ['gorunum', 'Görünüm'], ...(L.phone ? [] : [['telefon', 'Telefon']]), ['veri', 'Veri ve yedekleme']];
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
        <div class="row mt-s"><button class="btn sm" id="logoPick">${L.icon('image')} Logo seç</button>${s.business_logo ? `<button class="btn sm" id="logoDown">${L.icon('download')} İndir</button><button class="btn sm ghost" id="logoReset">Programın logosuna dön</button>` : ''}</div></div></div>
      <div class="form-grid">
      ${L.fieldHtml({ name: 'business_name', label: 'İşletme adı', value: s.business_name, col: 'c6', required: true })}
      ${L.fieldHtml({ name: 'business_tagline', label: 'Slogan', value: s.business_tagline, col: 'c6' })}
      ${L.fieldHtml({ name: 'business_phone', label: 'Telefon', value: s.business_phone, col: 'c4' })}
      ${L.fieldHtml({ name: 'business_email', label: 'E-posta', value: s.business_email, col: 'c4' })}
      ${L.fieldHtml({ name: 'business_instagram', label: 'Instagram', value: s.business_instagram, col: 'c4', placeholder: '@isletmeniz' })}
      ${L.fieldHtml({ name: 'business_address', label: 'Adres (kargo etiketinde gönderen)', type: 'textarea', value: s.business_address })}
      ${L.fieldHtml({ name: 'order_prefix', label: 'Sipariş numarası ön eki', value: s.order_prefix, col: 'c4', help: 'Örn. SP → SP-2026-000001' })}
      ${L.fieldHtml({ name: 'product_prefix', label: 'Ürün kodu ön eki', value: s.product_prefix, col: 'c4' })}
      ${L.fieldHtml({ name: 'barcode_prefix', label: 'Barkoddaki firma adı', value: s.barcode_prefix || '', col: 'c4', placeholder: 'İşletme adından alınır', help: 'En fazla 6 harf, örn. LUME. Verilmiş barkodlar değişmez.' })}
      ${L.fieldHtml({ name: 'default_shipping_kurus', label: 'Varsayılan kargo ücreti (müşteriden)', type: 'money', value: s.default_shipping_kurus, col: 'c4' })}
    </div>${saveBar}</div>`;
    L.$('#logoPick', sb).onclick = async () => {
      const name = await L.sys('sys.chooseImage');
      if (!name) return;
      L.state.settings = await L.call('settings.set', { business_logo: name });
      L.applyBranding(); L.toast('Logo kaydedildi.', 'success'); L.render();
    };
    const ld = L.$('#logoDown', sb);
    if (ld) ld.onclick = () => L.downloadImage(s.business_logo, 'logo');
    const lr = L.$('#logoReset', sb);
    if (lr) lr.onclick = async () => { L.state.settings = await L.call('settings.set', { business_logo: '' }); L.applyBranding(); L.toast('Programın logosu kullanılıyor.', 'success'); L.render(); };
    L.$('#saveS', sb).onclick = async () => { const v = L.readForm(sb); if (!v.business_name.trim()) { L.toast('İşletme adı zorunludur.', 'error'); return; } v.order_prefix = v.order_prefix.trim().toUpperCase() || 'SP'; await save(v); };
  }

  if (tabName === 'maliyet') {
    const tax = await L.call('market.config', {}); // KDV ve gelir vergisi oranı pazar yeri fiyatlarıyla ortaktır
    const nonPl = new Set(s.non_pl_categories || []);
    const costNames = [...new Set(['Kira', 'İnternet', 'Yazılım aboneliği', 'Muhasebe', 'Reklam', 'Bağ-Kur / SGK', 'Sigorta', 'Telefon', ...(s.expense_categories || [])])].filter((x) => !nonPl.has(x) && !['Kargo', 'Diğer'].includes(x));
    const fixedRow = (x = {}) => `<div class="fixed-row" data-fixed><input type="text" data-fname list="fixedNames" aria-label="Gider adı" placeholder="Örn. Kira" value="${L.esc(x.name || '')}">
      <div class="input-suffix"><input type="text" inputmode="decimal" data-fkurus aria-label="Aylık tutar" placeholder="0,00" value="${x.kurus ? L.kurusToInput(x.kurus) : ''}"><em>₺/ay</em></div>
      <button class="btn ghost sm" data-fdel aria-label="Gideri kaldır">${L.icon('trash')}</button></div>`;
    sb.innerHTML = `<div class="grid g-2-1 cost-set"><div>
    <div class="card"><h3>Makine ve elektrik</h3><div class="form-grid">
      ${L.fieldHtml({ name: 'machine_price_kurus', label: 'Yazıcı alış bedeli', type: 'money', value: Number(s.machine_price_kurus) ? s.machine_price_kurus : '', col: 'c4' })}
      ${L.fieldHtml({ name: 'machine_residual_kurus', label: 'Ömrü bitince satış değeri', type: 'money', value: Number(s.machine_residual_kurus) ? s.machine_residual_kurus : '', col: 'c4' })}
      ${L.fieldHtml({ name: 'machine_life_hours', label: 'Yazıcının ömrü', type: 'number', suffix: 'saat', value: s.machine_life_hours || '5000', col: 'c4' })}
      ${L.fieldHtml({ name: 'machine_hour_kurus', label: 'Amortisman (saatlik)', type: 'money', value: s.machine_hour_kurus, col: 'c4', help: 'Alış bedelini yazarsanız kendisi hesaplanır.' })}
      ${L.fieldHtml({ name: 'maintenance_hour_kurus', label: 'Bakım ve yedek parça (saatlik)', type: 'money', value: s.maintenance_hour_kurus || 0, col: 'c4', help: 'Nozul, tabla, kayış, yağ. Amortismana kattıysanız 0 bırakın.' })}
      <div class="c4"></div>
      ${L.fieldHtml({ name: 'electricity_kwh_kurus', label: 'Elektrik birim fiyatı (kWh)', type: 'money', value: s.electricity_kwh_kurus, col: 'c4' })}
      ${L.fieldHtml({ name: 'default_power_w', label: 'Varsayılan yazıcı gücü', type: 'number', suffix: 'W', value: s.default_power_w, col: 'c4', help: 'Ortalama çekilen güç; ürün kartında değiştirilebilir.' })}
    </div></div>
    <div class="card mt"><h3>İşçilik ve ürün başına giderler</h3><div class="form-grid">
      ${L.fieldHtml({ name: 'labor_hour_kurus', label: 'Saatlik işçilik ücreti', type: 'money', value: s.labor_hour_kurus, col: 'c4' })}
      ${L.fieldHtml({ name: 'default_labor_minutes', label: 'Yeni üründe işçilik süresi', type: 'number', suffix: 'dk', value: s.default_labor_minutes || 0, col: 'c4', help: 'Hazırlık, destek temizliği, paketleme.' })}
      ${L.fieldHtml({ name: 'default_fail_rate', label: 'Varsayılan fire oranı', type: 'number', suffix: '%', value: s.default_fail_rate, col: 'c4', help: 'Bozulan baskıların payı.' })}
      ${L.fieldHtml({ name: 'default_packaging_kurus', label: 'Yeni üründe ambalaj', type: 'money', value: s.default_packaging_kurus, col: 'c4', help: 'Kutu, poşet, balon.' })}
      ${L.fieldHtml({ name: 'default_extras_kurus', label: 'Yeni üründe etiket ve yardımcı malzeme', type: 'money', value: s.default_extras_kurus || 0, col: 'c4', help: 'Etiket, teşekkür kartı, halka, yapıştırıcı.' })}
    </div>
    <p class="muted small" style="margin-bottom:0">Süre, ambalaj ve yardımcı malzeme yalnız yeni eklenen ürünün formuna gelir; kayıtlı ürünler değişmez.</p></div>
    <div class="card mt"><h3>Aylık sabit giderler</h3>
      <p class="muted small" style="margin-top:0">Baskı olmasa da ödediğiniz giderler. Ayda baskı yapılan saate bölünür, her ürüne baskı süresi kadar pay düşer.</p>
      <datalist id="fixedNames">${costNames.map((x) => `<option value="${L.esc(x)}">`).join('')}</datalist>
      <div id="fixedList">${(s.fixed_costs || []).map(fixedRow).join('')}</div>
      <button class="btn sm" id="fixedAdd">${L.icon('plus')} Gider ekle</button>
      <div class="form-grid mt">
        ${L.fieldHtml({ name: 'monthly_print_hours', label: 'Ayda toplam baskı saati', type: 'number', suffix: 'saat', value: Number(s.monthly_print_hours) ? s.monthly_print_hours : '', col: 'c4', help: 'Bütün yazıcıların toplamı.' })}
        <div class="field c8"><span>Baskı saatine düşen pay</span><div class="row wrap" style="min-height:38px"><b id="ovHour">—</b><span class="muted small" id="ovHint"></span><button class="btn sm" id="ovUse" hidden>Bu saati yaz</button></div></div>
      </div>
      <p class="muted small" style="margin-bottom:0">Aynı gideri Finans'a da yazabilirsiniz: ürün maliyetinde sayılan kısım kâr hesabında ikinci kez düşülmez.</p></div>
    <div class="card mt"><h3>Satış giderleri ve vergi</h3><div class="form-grid">
      ${L.fieldHtml({ name: 'commission_rate', label: 'Satış / ödeme komisyonu', type: 'number', suffix: '%', value: s.commission_rate, col: 'c4', help: 'Sipariş toplamı üzerinden.' })}
      ${L.fieldHtml({ name: 'sale_fee_kurus', label: 'İşlem ücreti (sipariş başına)', type: 'money', value: s.sale_fee_kurus || 0, col: 'c4', help: 'Sanal POS veya ödeme altyapısının sabit ücreti.' })}
      ${L.fieldHtml({ name: 'sale_shipping_kurus', label: 'Sizin ödediğiniz kargo payı', type: 'money', value: s.sale_shipping_kurus || 0, col: 'c4', help: 'Ücretsiz kargo veriyorsanız ortalama tutar; yalnız fiyat hesabına girer.' })}
      ${L.fieldHtml({ name: 'target_margin', label: 'Hedef kâr marjı', type: 'number', suffix: '%', value: s.target_margin, col: 'c4', help: 'Satış fiyatı üzerinden.' })}
      <label class="check c8" style="align-self:center"><input type="checkbox" name="sale_tax" ${s.sale_tax === '1' ? 'checked' : ''}> Fiyat hesabında vergiyi de düş</label>
      <label class="check c4 tax-only" style="align-self:center"><input type="checkbox" name="tax_kdv_payer" ${tax.kdv_payer ? 'checked' : ''}> KDV mükellefiyim</label>
      ${L.fieldHtml({ name: 'tax_vat', label: 'KDV oranı', type: 'number', suffix: '%', value: tax.vat, col: 'c4 tax-only' })}
      ${L.fieldHtml({ name: 'tax_income', label: 'Gelir vergisi oranı', type: 'number', suffix: '%', value: tax.income_tax, col: 'c4 tax-only', help: 'Kâr üzerinden; oranı muhasebecinize sorun.' })}
      <p class="muted small c12 tax-only" style="margin:0">Bu üç değer Trendyol ve Dolap fiyat hesabında da kullanılır. KDV mükellefiyseniz maliyetleri KDV hariç yazın. Sipariş ve Finans ekranları vergiden önceki kârı gösterir.</p>
    </div></div>
    <div class="card mt">
    <h3>Gram ve süre hesabı</h3>
    <div class="info-box small" id="slStat" role="status" style="margin-bottom:10px">Dilimleyici aranıyor…</div>
    ${L.fieldHtml({ name: 'stock_tracking', label: 'Üretimde filament stoğundan otomatik düş', type: 'check', value: s.stock_tracking === '1', col: 'c12' })}<br>
    ${L.fieldHtml({ name: 'slice_engine', label: 'Gram ve süreyi Bambu Studio hesaplasın', type: 'check', value: s.slice_engine !== 'off', col: 'c12' })}
    <p class="muted small">3MF projeleri kendi ayarlarıyla dilimlenir. STL ve STEP dosyaları yazıcınızın profiliyle, aşağıdaki katman, dolgu ve duvar değerleriyle dilimlenir. Dilimleyici kullanılamazsa aynı değerlerle tahmin yapılır.</p>
    <div class="form-grid">
      ${L.fieldHtml({ name: 'slice_layer_mm', label: 'Katman yüksekliği', type: 'number', suffix: 'mm', value: s.slice_layer_mm, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_infill_pct', label: 'Dolgu', type: 'number', suffix: '%', value: s.slice_infill_pct, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_walls', label: 'Duvar sayısı', type: 'number', value: s.slice_walls, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_top_bottom_layers', label: 'Üst/alt katman', type: 'number', value: s.slice_top_bottom_layers, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_line_mm', label: 'Çizgi genişliği', type: 'number', suffix: 'mm', value: s.slice_line_mm, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_overhang_deg', label: 'Destek eşiği', type: 'number', suffix: '°', value: s.slice_overhang_deg, col: 'c3', help: 'Dikeyden bu açıdan fazla yatık yüzeylere destek. Baskı riskleri ve yön karşılaştırması da bu açıyla hesaplanır.' })}
      ${L.fieldHtml({ name: 'slice_nozzle_mm', label: 'Nozul çapı', type: 'number', suffix: 'mm', value: s.slice_nozzle_mm ?? '0.4', col: 'c3', help: 'Baskı risklerinde ince duvar sınırı.' })}
      ${L.fieldHtml({ name: 'slice_support_density_pct', label: 'Destek yoğunluğu', type: 'number', suffix: '%', value: s.slice_support_density_pct, col: 'c3' })}
      ${L.fieldHtml({ name: 'slice_flow_mm3s', label: 'Ortalama baskı akışı', type: 'number', suffix: 'mm³/s', value: s.slice_flow_mm3s, col: 'c3', help: 'Yalnız tahminde kullanılır. Hızlı yazıcılarda 12 civarı, klasiklerde 5–8.' })}
      ${L.fieldHtml({ name: 'slice_layer_change_s', label: 'Katman başına ek süre', type: 'number', suffix: 'sn', value: s.slice_layer_change_s, col: 'c3', help: 'Yalnız tahminde: katman değişimi, soğutma ve gezinme.' })}
      <div class="field c9"><span>Kalibrasyon katsayıları</span><div class="row"><input type="hidden" name="slice_weight_factor" value="${L.esc(s.slice_weight_factor || 1)}"><input type="hidden" name="slice_time_factor" value="${L.esc(s.slice_time_factor || 1)}">
        <span class="small">Gramaj ×<b>${L.num(s.slice_weight_factor || 1, 2)}</b> · Süre ×<b>${L.num(s.slice_time_factor || 1, 2)}</b></span><button class="btn sm" id="resetCal">Sıfırla</button></div>
        <small>Yalnız tahminde kullanılır; model penceresindeki "Dilimleyici sonucuyla kalibre et" ile ayarlanır.</small></div>
    </div></div>${saveBar}</div>
    <div class="cost-side"><div class="card"><h3>Örnek hesap</h3>
      <div class="form-grid">
        ${L.fieldHtml({ name: 'x_grams', label: 'Ağırlık', type: 'number', suffix: 'g', value: 100, col: 'c6' })}
        ${L.fieldHtml({ name: 'x_hours', label: 'Baskı süresi', type: 'number', suffix: 'saat', value: 5, col: 'c6' })}
      </div>
      <div id="xOut" aria-live="polite"><p class="muted small">Hesaplanıyor…</p></div>
      <p class="muted small" style="margin-bottom:0">Yazdığınız ayarlarla anında yenilenir. Kayıtlı siparişler oluşturulduğu günkü maliyetle kalır; ürünlerin maliyeti yeni ayara göre hesaplanır.</p></div></div></div>`;
    L.$('#saveS', sb).onclick = async () => {
      const v = collect(); v.slice_engine = v.slice_engine ? 'auto' : 'off';
      for (const k of Object.keys(v)) if (v[k] === null) v[k] = 0;
      if (v.machine_residual_kurus > v.machine_price_kurus) { L.toast('Yazıcının satış değeri alış bedelinden büyük olamaz.', 'error'); return; }
      if (v.commission_rate >= 100 || v.target_margin >= 100 || v.default_fail_rate > 100) { L.toast('Komisyon ve hedef marj %100\'den küçük olmalı.', 'error'); return; }
      if (v.fixed_costs.some((x) => !x.name)) { L.toast('Tutarı yazılan sabit giderin adını da girin.', 'error'); return; }
      if (v.fixed_costs.some((x) => x.kurus) && !(v.monthly_print_hours > 0)) { L.toast('Sabit giderler ürünlere dağıtılabilsin diye ayda toplam baskı saatini girin.', 'error'); L.$('[name=monthly_print_hours]', sb).focus(); return; }
      if (v.tax_vat > 30 || v.tax_income > 60) { L.toast('KDV oranı en çok %30, gelir vergisi oranı en çok %60 olabilir.', 'error'); return; }
      const taxes = { ...tax, vat: v.tax_vat, kdv_payer: v.tax_kdv_payer, income_tax: v.tax_income };
      for (const k of Object.keys(v)) if (/^(x|tax)_/.test(k)) delete v[k];
      // Gider adı Finans'taki kategorilerde de bulunsun: kâr hesabı ikisini adıyla eşleştirir
      const cats = s.expense_categories || [];
      const added = v.fixed_costs.map((x) => x.name).filter((x) => !cats.includes(x));
      if (added.length) v.expense_categories = [...cats.filter((x) => x !== 'Diğer'), ...new Set(added), ...cats.filter((x) => x === 'Diğer')];
      if (!(v.slice_layer_mm > 0 && v.slice_layer_mm <= 1)) { L.toast('Katman yüksekliği 0 ile 1 mm arasında olmalı.', 'error'); return; }
      if (!(v.slice_line_mm > 0) || !(v.slice_flow_mm3s > 0) || !(v.slice_walls >= 1)) { L.toast('Çizgi genişliği, akış ve duvar sayısı sıfırdan büyük olmalı.', 'error'); return; }
      if (!(v.slice_overhang_deg >= 10 && v.slice_overhang_deg <= 89)) { L.toast('Destek eşiği 10° ile 89° arasında olmalı.', 'error'); return; }
      if (!(v.slice_nozzle_mm >= 0.1 && v.slice_nozzle_mm <= 2)) { L.toast('Nozul çapı 0,1 ile 2 mm arasında olmalı.', 'error'); return; }
      if (v.slice_infill_pct < 0 || v.slice_infill_pct > 100 || v.slice_support_density_pct > 100) { L.toast('Yüzde değerleri 0–100 arasında olmalı.', 'error'); return; }
      // Yalnız vergi değiştiyse yazılır: yoksa tarife varsayılanları gereksiz yere ayara sabitlenir
      if (['vat', 'kdv_payer', 'income_tax'].some((k) => taxes[k] !== tax[k])) await L.call('market.saveConfig', { ...taxes, market: 'trendyol' });
      await save(v);
      Object.assign(tax, taxes);
      s.expense_categories = L.state.settings.expense_categories;
    };
    L.sys('sys.slicerStatus', {}, { quiet: true }).then((r) => {
      const el = L.$('#slStat', sb);
      if (!el) return;
      el.className = r.available ? 'info-box small' : 'note-box';
      el.textContent = r.available ? `${r.name} bu bilgisayarda bulundu. Eklediğiniz dosyalar arka planda onunla dilimlenir; gram ve süre dilimleyiciyle aynı olur.` : `${r.name} bu bilgisayarda bulunamadı. Dilimlenmemiş dosyaların gramı ve süresi tahmin edilir. Kesin değer için ${r.name} kurun veya dilimlenmiş .gcode.3mf dosyası ekleyin.`;
    }).catch(() => { const el = L.$('#slStat', sb); if (el) el.textContent = 'Dilimleyici durumu okunamadı.'; });
    L.$('#resetCal', sb).onclick = async (e) => { e.preventDefault(); await save({ slice_weight_factor: '1', slice_time_factor: '1' }); L.render(); };
    // ---- canlı örnek ve hesaplanan alanlar
    const fixedOf = () => L.$$('[data-fixed]', sb).map((r) => ({ name: L.$('[data-fname]', r).value.trim(), kurus: L.parseMoney(L.$('[data-fkurus]', r).value) || 0 })).filter((x) => x.name || x.kurus);
    const collect = () => { const v = L.readForm(sb); v.stock_tracking = v.stock_tracking ? '1' : '0'; v.sale_tax = v.sale_tax ? '1' : '0'; v.fixed_costs = fixedOf(); return v; };
    const amort = () => {
      const val = (n) => { const el = L.$(`[name=${n}]`, sb); return (el.dataset.type === 'money' ? L.parseMoney(el.value) : L.parseNum(el.value)) || 0; };
      const hour = L.$('[name=machine_hour_kurus]', sb);
      const price = val('machine_price_kurus'); const life = val('machine_life_hours');
      hour.readOnly = price > 0 && life > 0;
      if (hour.readOnly) hour.value = L.kurusToInput(Math.max(0, Math.round((price - val('machine_residual_kurus')) / life)));
    };
    const taxRows = () => { const on = L.$('[name=sale_tax]', sb).checked; L.$$('.tax-only', sb).forEach((x) => { x.hidden = !on; }); };
    let turn = 0;
    const sample = async () => {
      let v;
      try { v = collect(); } catch (_) { return; } // yarım yazılmış sayı: kutu kırmızı görünür
      for (const k of Object.keys(v)) if (v[k] === null) v[k] = 0;
      const my = ++turn;
      const r = await L.call('settings.preview', { settings: v, tax: { vat: v.tax_vat, kdv_payer: v.tax_kdv_payer, income_tax: v.tax_income }, grams: v.x_grams, minutes: Math.round(v.x_hours * 60) }, { quiet: true }).catch((e) => ({ error: e.message }));
      const out = L.$('#xOut', sb);
      if (my !== turn || !out) return;
      if (r.error) { out.innerHTML = `<div class="note-box">${L.esc(r.error)}</div>`; return; }
      const row = (l, x, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${x}</td></tr>`;
      const b = r.breakdown; const a = r.analysis;
      const some = (l, x) => (x ? row(l, L.money(x)) : '');
      const less = (l, x) => (x ? row(l, '-' + L.money(x)) : '');
      out.innerHTML = `<table class="cost-table" style="width:100%">
        ${row(`Filament <span class="muted small">(${L.money(r.filament_kg_kurus)}/kg ortalama)</span>`, L.money(b.filament))}
        ${row('Elektrik', L.money(b.electricity))}${row('Amortisman', L.money(b.machine))}${some('Bakım ve yedek parça', b.maintenance)}${some('Sabit gider payı', b.overhead)}
        ${some('İşçilik', b.labor)}${some('Ambalaj', b.packaging)}${some('Etiket ve yardımcı malzeme', b.extras)}${some(`Fire karşılığı (%${L.num(b.fail_rate, 1)})`, b.fail_reserve)}
        ${row('Üretim maliyeti', L.money(b.total), 'total')}</table><hr class="sep"><table class="cost-table" style="width:100%">
        ${row(`Önerilen fiyat <span class="muted small">(%${L.num(v.target_margin, 1)} marj)</span>`, a.suggested === null ? '—' : `<b>${L.money(r.price_kurus)}</b>`)}
        ${a.suggested === null ? '' : `${less('KDV', a.vat)}${less('Komisyon', a.commission)}${less('İşlem ücreti', a.fee)}${less('Kargo payı', a.shipping)}${row('Üretim maliyeti', '-' + L.money(b.total))}${less('Gelir vergisi', a.tax)}
        ${row('Size kalan', L.money(a.profit), 'total')}${row('Zararsız en düşük fiyat', L.money(a.breakeven))}`}</table>
        ${a.suggested === null ? '<div class="note-box mt-s">Komisyon, vergi ve hedef marj birlikte satış fiyatının tamamını aşıyor. Oranları düşürün.</div>' : ''}`;
      L.$('#ovHour', sb).textContent = v.monthly_print_hours > 0 ? `${L.money(r.overhead_hour_kurus)}/saat` : r.fixed_total_kurus ? 'Baskı saatini girin' : '—';
      const h = r.last30;
      L.$('#ovHint', sb).textContent = h.jobs ? `Son 30 günde biten ${h.jobs} baskı: ${L.num(h.hours, 1)} saat.` : 'Son 30 günde biten baskı kaydı yok; tahmini saati yazın.';
      const use = L.$('#ovUse', sb);
      use.hidden = !(h.hours >= 1) || Math.round(h.hours) === Math.round(v.monthly_print_hours || 0);
      use.onclick = () => { L.$('[name=monthly_print_hours]', sb).value = String(Math.round(h.hours)); sample(); };
    };
    const refresh = L.debounce(sample, 200);
    const changed = () => { amort(); taxRows(); refresh(); };
    sb.addEventListener('input', changed); sb.addEventListener('change', changed);
    L.$('#fixedAdd', sb).onclick = () => { L.$('#fixedList', sb).insertAdjacentHTML('beforeend', fixedRow()); L.$('[data-fixed]:last-child [data-fname]', sb).focus(); };
    L.$('#fixedList', sb).onclick = (e) => { const d = e.target.closest('[data-fdel]'); if (d) { d.closest('[data-fixed]').remove(); refresh(); } };
    amort(); taxRows(); sample();
  }

  if (tabName === 'listeler') {
    const lists = [['cargo_companies', 'Kargo firmaları'], ['payment_methods', 'Ödeme yöntemleri'], ['expense_categories', 'Gider kategorileri'], ['income_categories', 'Gelir kategorileri'], ['non_pl_categories', 'Kâr hesabına ikinci kez girmeyen gider kategorileri (stok alımları ve ürün maliyetinde/siparişte zaten sayılanlar)'], ['channels', 'Satış kanalları']];
    sb.innerHTML = `<div class="card"><p class="muted small" style="margin-top:0">Her satıra bir seçenek yazın. Kullanılmış seçenekleri silmek geçmiş kayıtları değiştirmez.</p><div class="grid g3">${lists.map(([k, l]) => `<label class="field"><span>${l}</span><textarea data-list="${k}" style="min-height:170px">${L.esc((s[k] || []).join('\n'))}</textarea></label>`).join('')}</div>
      <div class="row mt"><button class="btn" id="cats2">${L.icon('layers')} Ürün kategorileri</button><span class="spacer"></span><button class="btn primary" id="saveS">Kaydet</button></div></div>`;
    L.$('#saveS', sb).onclick = () => { const v = {}; L.$$('[data-list]', sb).forEach((t) => { v[t.dataset.list] = t.value.split('\n').map((x) => x.trim()).filter(Boolean); }); save(v); };
    L.$('#cats2', sb).onclick = () => L.manageCategories();
  }

  if (tabName === 'gorunum') {
    sb.innerHTML = `<div class="card" style="max-width:640px"><h3>Tema</h3><div class="seg">${[['light', 'Açık'], ['dark', 'Koyu'], ['system', 'Sistem']].map(([k, l]) => `<button data-th="${k}" class="${L.theme() === k ? 'on' : ''}">${l}</button>`).join('')}</div>${L.phone ? '<p class="muted small">Yalnız bu telefonu etkiler.</p></div>' : `
      <div class="section-title">Klavye kısayolları</div><div class="small" style="line-height:2"><span class="kbd">Ctrl K</span> Genel arama · <span class="kbd">Ctrl N</span> Yeni sipariş · <span class="kbd">Ctrl B</span> Menüyü daralt · <span class="kbd">Esc</span> Pencereyi kapat</div></div>`}`;
    L.$$('[data-th]', sb).forEach((b) => { b.onclick = () => L.setTheme(b.dataset.th); });
  }

  if (tabName === 'telefon') {
    const when = (t) => new Date(t).toLocaleString('tr-TR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    // Ev dışından bağlantı: kurulmadıysa üç adım, kurulduysa durumu
    const relayHtml = (r) => (r.relay ? `
          <p class="small" style="margin-top:0"><span class="phone-dot ${r.relay.on ? 'on' : ''}" style="display:inline-block;margin-right:6px"></span><b>${r.relay.on ? 'Açık' : r.on ? 'Bağlanılıyor…' : 'Telefon bağlantısı kapalı'}</b></p>
          <p class="small">${r.relay.on ? 'Telefonunuz mobil veriyle de bağlanabilir. Yeni telefonu her yerden ekleyebilirsiniz.' : r.on ? 'Yeni kurulumda adresin çalışması birkaç dakika sürebilir. Uzun sürerse bu bilgisayarın internetini denetleyin.' : 'Yeniden açmak için "Telefon ekle"ye basın.'}</p>
          <p class="muted small">Aracı sunucu: <span style="overflow-wrap:anywhere">${L.esc(r.relay.host)}</span></p>
          <button class="btn ghost" id="rlOff">Ev dışından bağlantıyı kaldır</button>` : `
          <p class="small" style="margin-top:0">Telefonunuz mobil veriyle de bağlansın diye internette size ait küçük bir aracı sunucu kurulur. Kayıtlar yine bu bilgisayarda durur; aracıdan yalnız şifreli geçer. Cloudflare'in ücretsiz planı yeterlidir.</p>
          <ol class="phone-steps relay-steps"><li><button class="btn sm" id="rlJoin">Cloudflare hesabı aç</button><br><span class="muted">Hesabınız varsa bu adımı atlayın. E-postanıza gelen bağlantıyla hesabı doğrulayın.</span></li>
            <li><button class="btn sm" id="rlPage">Belge sayfasını aç</button><br><span class="muted">Açılan sayfada seçimleri değiştirmeden <b>Continue to summary</b>, sonra <b>Create Token</b>'a basın ve çıkan kodu kopyalayın.</span></li>
            <li><label for="rlToken">Kodu buraya yapıştırın</label><div class="relay-code"><input id="rlToken" type="password" autocomplete="off" spellcheck="false"><button class="btn primary" id="rlGo">Kur</button></div><span class="muted">Kod yalnız kurulumda kullanılır, saklanmaz.</span></li></ol>`);
    const drawPhones = async () => {
      const r = await L.sys('sys.phoneStatus');
      if (!sb.isConnected) return r;
      const typed = (L.$('#rlToken', sb) || {}).value; // telefon bağlanınca sayfa yenilenir; yarım kalan kod silinmesin
      if (L.state.relayBusy) return r;
      sb.innerHTML = `<div class="grid g2 cost-set">
        <div class="card"><h3>Telefondan kullanma</h3>
          <p class="small" style="margin-top:0">Programın bütün ekranları telefonda da açılır: sipariş, ürün ve stok girebilir, model yükleyebilirsiniz. Kayıtlar tek yerde, bu bilgisayarda durur; telefonda yaptığınız burada, burada yaptığınız telefonda hemen görünür.</p>
          <div class="row wrap"><button class="btn primary" id="phAdd">${L.icon('plus')} Telefon ekle</button>${r.on ? '<button class="btn ghost" id="phOff">Bağlantıyı kapat</button>' : ''}</div>
          <p class="muted small" id="phState">${r.on ? `Bağlantı açık${r.addresses[0] ? ` · ${L.esc(r.addresses[0])}:${r.port}` : ''}. Telefon bağlanırken bu program açık olmalı.` : r.enabled ? 'Bağlantı açılamadı. "Telefon ekle"ye basıp yeniden deneyin.' : 'Bağlantı kapalı. Telefon eklediğinizde açılır.'}</p>
          <div class="section-title">Bağlı telefonlar</div>
          ${r.devices.length ? r.devices.map((d) => `<div class="phone-row"><span class="phone-dot ${d.online ? 'on' : ''}"></span><div><b>${L.esc(d.name)}</b><div class="muted small">${d.online ? 'Şu an bağlı' : `Son bağlantı: ${when(d.seen)}`}</div></div><button class="btn sm danger" data-phdel="${L.esc(d.id)}" data-name="${L.esc(d.name)}">Kaldır</button></div>`).join('') : '<p class="muted small">Henüz telefon eklenmedi.</p>'}</div>
        <div class="card"><h3>Ev dışından kullanma</h3>${relayHtml(r)}
          <div class="mt"><label class="check"><input type="checkbox" id="bgOn" ${r.background ? 'checked' : ''}> Program arka planda hep açık kalsın</label>
          <p class="muted small" style="margin-bottom:0">Windows ile kendiliğinden açılır, pencere kapatılınca saatin yanında çalışmayı sürdürür ve bilgisayar uykuya geçmez. Ekran kapanabilir.</p></div></div>
        <div class="card" style="grid-column:1/-1"><h3>Bilmeniz gerekenler</h3><ul class="small phone-notes">
          ${r.relay ? '<li><b>Önceden eklenen telefonlar:</b> Android uygulaması yeni adresi evde bir kez bağlanınca öğrenir. iPhone\'u ev dışında kullanmak için "Telefon ekle" ile yeniden ekleyin ve eski simgeyi silin.</li>' : '<li><b>Aynı ağ:</b> ev dışından bağlantı kurulmadıysa telefon ile bilgisayar aynı modeme bağlı olmalı (misafir ağı olmaz).</li>'}
          <li><b>Windows izni:</b> ilk açılışta Windows sorarsa "Özel ağlar" işaretli kalsın ve <b>İzin ver</b>'e basın. İzin verilmezse telefon bağlanamaz.</li>
          <li><b>Bilgisayara ulaşılamadığında:</b> telefon son kayıtları gösterir ve yeni sipariş alır; sipariş bağlanınca bilgisayara kaydedilir. Diğer değişiklikler bağlantı ister. iPhone'da bunun için ev dışından bağlantı kurulduktan sonra eklenmiş olması gerekir.</li>
          <li><b>Güvenlik:</b> her telefonun anahtarı ayrıdır ve bilgiler şifreli gider. QR kodu yalnız kendi telefonunuza okutun. Telefon kaybolursa buradan <b>Kaldır</b>'a basın.</li>
          <li><b>Telefondan yapılamayanlar:</b> veri klasörünü değiştirme, yedekten geri yükleme ve program güncelleme.</li></ul></div></div>`;
      L.$('#bgOn', sb).onchange = async (e) => { await L.sys('sys.background', { on: e.target.checked }); L.toast(e.target.checked ? 'Program arka planda açık kalacak.' : 'Pencere kapatılınca program da kapanacak.', 'success'); };
      if (r.relay) {
        L.$('#rlOff', sb).onclick = async () => { if (!(await L.confirm('Ev dışından bağlantı kaldırılsın mı?', { ok: 'Kaldır', danger: true, detail: 'Telefonlar yalnız ev ağında bağlanır; aracı sunucu üzerinden eklenen iPhone bağlanamaz. Aracı sunucu Cloudflare hesabınızda durur; oradan silebilirsiniz.' }))) return; await L.sys('sys.relayOff'); drawPhones(); };
      } else {
        const token = L.$('#rlToken', sb); token.value = typed || '';
        L.$('#rlJoin', sb).onclick = () => L.sys('sys.openExternal', { url: 'https://dash.cloudflare.com/sign-up' });
        L.$('#rlPage', sb).onclick = () => L.sys('sys.openExternal', { url: r.tokenUrl });
        const go = L.$('#rlGo', sb);
        go.onclick = async () => {
          if (!token.value.trim()) { L.toast('Önce Cloudflare\'in verdiği kodu yapıştırın.', 'error'); token.focus(); return; }
          go.disabled = token.disabled = true; go.textContent = 'Kuruluyor…'; L.state.relayBusy = true;
          let ok = false;
          try { ok = !!(await L.sys('sys.relayInstall', { token: token.value })); } finally { L.state.relayBusy = false; go.disabled = token.disabled = false; go.textContent = 'Kur'; }
          if (ok) { token.value = ''; L.toast('Aracı sunucu kuruldu. Bağlantı birkaç dakika içinde açılır.', 'success', 8000); await drawPhones(); }
        };
        token.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
      }
      L.$('#phAdd', sb).onclick = async (e) => { e.currentTarget.disabled = true; try { await addPhone(); } finally { drawPhones(); } };
      const off = L.$('#phOff', sb);
      if (off) off.onclick = async () => { if (!(await L.confirm('Telefon bağlantısı kapatılsın mı?', { ok: 'Kapat', detail: 'Ekli telefonlar silinmez; "Telefon ekle"ye bastığınızda bağlantı yeniden açılır.' }))) return; await L.sys('sys.phoneOff'); drawPhones(); };
      L.$$('[data-phdel]', sb).forEach((b) => { b.onclick = async () => { if (!(await L.confirm(`"${b.dataset.name}" kaldırılsın mı?`, { ok: 'Kaldır', danger: true, detail: 'Bu telefon kayıtlarınıza bir daha ulaşamaz. İçindeki kopya, bağlanmayı ilk denediğinde silinir.' }))) return; await L.sys('sys.phoneRemove', { id: b.dataset.phdel }); L.toast('Telefon kaldırıldı.', 'success'); drawPhones(); }; });
      return r;
    };
    const addPhone = async () => {
      const p = await L.sys('sys.phoneAdd');
      const m = L.modal({
        title: 'Telefon ekle', size: 'wide', onClose: () => { L.state.phoneModal = null; },
        body: `<div class="phone-add"><div class="phone-qr" role="img" aria-label="Telefon bağlantısı QR kodu">${p.qr}</div>
          <ol class="phone-steps"><li>${p.far ? 'Telefon <b>internete</b> bağlı olsun; mobil veri de olur.' : 'Telefon, bu bilgisayarla <b>aynı Wi-Fi ağına</b> bağlı olsun.'}</li><li>Telefonun <b>kamerasını</b> bu koda tutun ve çıkan bağlantıyı açın.</li>
          <li><b>Android:</b> açılan sayfadan uygulamayı indirip kurun, sonra <b>Uygulamada aç</b>'a basın.<br><b>iPhone:</b> Paylaş düğmesi → <b>Ana Ekrana Ekle</b>.${p.far ? '' : ' Bilgisayara bağlı değilken de açılması için önce <b>Ev dışından kullanma</b>\'yı kurun.'}</li></ol></div>
          <p class="muted small" style="margin-bottom:0" role="status">Telefon bekleniyor… ${p.far ? '' : 'Sayfa açılmıyorsa Windows\'un sorduğu izni verdiğinizden emin olun. '}Kod 30 dakika geçerlidir ve yalnız kendi telefonunuz içindir.</p>`,
      });
      L.state.phoneModal = { id: p.id, close: m.close };
    };
    // Telefon bağlanınca QR penceresi kapanır, liste yenilenir
    L.state.phoneChanged = async () => {
      if (!sb.isConnected) return;
      const r = await drawPhones();
      const w = L.state.phoneModal; const d = w && r.devices.find((x) => x.id === w.id);
      if (d) { w.close(); L.toast(`${d.name} bağlandı.`, 'success', 6000); }
    };
    await drawPhones();
  }

  if (tabName === 'veri') {
    const backups = await L.sys('sys.backups');
    const last = L.phone ? `<div class="card"><h3>Yedekleme</h3><p class="muted small">Program her gün otomatik yedek alır. Veri klasörü, geri yükleme ve güncelleme bilgisayardan yapılır.</p><button class="btn primary" id="bkNow">${L.icon('shield')} Şimdi yedekle</button></div>
      <div class="card mt"><h3>Bu telefon</h3><p class="muted small">Sürüm ${L.esc(info.version)} · Bilgisayar: ${L.esc(info.host)}</p><button class="btn danger" id="phForget">Bağlantıyı bu telefondan kaldır</button></div>` : null;
    sb.innerHTML = last || `<div class="grid g2">
      <div class="card"><h3>Veri klasörü</h3><p class="small" style="word-break:break-all"><b>${L.esc(info.dataDir)}</b></p>
        <p class="muted small">Programı birden fazla bilgisayarda aynı verilerle kullanmak için veri klasörünü OneDrive / Google Drive gibi senkronize bir klasöre taşıyın ve diğer bilgisayarlarda aynı klasörü seçin. Aynı anda iki bilgisayarda kayıt yapmayın; program başka bilgisayarda açıkken uyarır.</p>
        <div class="row wrap"><button class="btn primary" id="chDir">${L.icon('folder')} Veri klasörünü değiştir</button><button class="btn" data-open="data">Klasörü aç</button></div></div>
      <div class="card"><h3>Yedekleme</h3><p class="muted small">Program her gün ilk açılışta otomatik yedek alır (son 30 gün saklanır). Yedek; veritabanını, görselleri ve yüklediğiniz model / dilimlenmiş dosyaları içerir ve alındıktan sonra açılıp doğrulanır.</p>
        <p class="small">Yedek klasörü: <b style="word-break:break-all">${L.esc(info.backupsDir)}</b></p>
        <div class="row wrap"><button class="btn primary" id="bkNow">${L.icon('shield')} Şimdi yedekle</button><button class="btn" id="restore">${L.icon('refresh')} Yedekten geri yükle</button><button class="btn" id="bkDir">Yedek klasörü seç (harici disk)</button><button class="btn ghost" data-open="backups">Klasörü aç</button></div></div>
    </div>
    <div class="card mt" id="drv"><h3>Ürün dosyaları Google Drive'da</h3></div>
    <div class="card mt"><h3>Program güncelleme</h3>
      <p class="muted small">Program açılışta İndirilenler ve Masaüstü klasörlerinde (ve aşağıda seçtiğiniz klasörde) daha yeni bir "Kurulum (Setup)" dosyası arar. Bulursa üst çubukta "Güncelleme var" düğmesi çıkar; kurmadan önce verileriniz otomatik yedeklenir. Veriler güncellemede silinmez.</p>
      <p class="small">Kurulu sürüm: <b>${L.esc(info.version)}</b> · Güncelleme klasörü: <b id="updDir">İndirilenler + Masaüstü</b></p>
      <div class="row wrap"><button class="btn primary" id="updCheck">${L.icon('refresh')} Güncellemeleri denetle</button><button class="btn" id="updDirBtn">${L.icon('folder')} Güncelleme klasörü seç</button><button class="btn ghost" id="updDirReset" hidden>Varsayılana dön</button></div></div>
    <div class="section-title">Yedekleme geçmişi</div>
    <p class="muted small mt">Sürüm ${L.esc(info.version)} · Bilgisayar: ${L.esc(info.host)} · <a href="#" data-open="log">Hata kaydı klasörü</a></p>`;
    const hist = L.$$('.section-title', sb).pop();
    if (hist) hist.insertAdjacentHTML('afterend', '<div id="bkT"></div>'); else sb.insertAdjacentHTML('beforeend', '<div class="section-title">Yedekleme geçmişi</div><div id="bkT"></div>');
    L.table(L.$('#bkT', sb), { rows: backups, pageSize: 10, empty: 'Henüz yedek alınmadı.',
      columns: [{ key: 'created_at', label: 'Tarih', render: (b) => L.dateTime(b.created_at) }, { key: 'kind', label: 'Tür' },
        { key: 'ok', label: 'Doğrulama', render: (b) => (b.ok ? '<span class="pill" style="--c:var(--green)">Başarılı</span>' : '<span class="pill" style="--c:var(--red)">Hatalı</span>') },
        { key: 'note', label: 'Not', render: (b) => `<span class="small">${L.esc(b.note || '')}</span>` }, { key: 'size_bytes', label: 'Boyut', cls: 'n', render: (b) => (b.size_bytes ? L.num(b.size_bytes / 1024, 0) + ' KB' : '') },
        { key: 'path', label: 'Konum', render: (b) => `<span class="small muted" style="word-break:break-all">${L.esc(b.path)}</span>` }] });
    L.$('#bkNow', sb).onclick = async (e) => { e.target.disabled = true; try { const r = await L.sys('sys.backupNow'); L.toast(r.ok ? `Yedek alındı ve doğrulandı: ${r.note}` : `Yedek doğrulanamadı: ${r.note}`, r.ok ? 'success' : 'error'); L.render(); } finally { e.target.disabled = false; } };
    if (L.phone) {
      L.$('#phForget', sb).onclick = async () => { if (await L.confirm('Bağlantı bu telefondan kaldırılsın mı?', { ok: 'Kaldır', danger: true, detail: `${L.phone.held() ? `DİKKAT: bilgisayara gönderilmemiş ${L.phone.held()} sipariş de silinir. ` : ''}Telefondaki kopya silinir. Bilgisayardaki kayıtlarınıza dokunulmaz.` })) L.phone.forget(); };
      return;
    }
    const drawDrive = (d) => {
      const c = L.$('#drv', sb);
      if (!c) return;
      const st = { bos: ['', 'Denetleniyor…'], calisiyor: ['', `Kopyalanıyor: ${d.done} / ${d.total} dosya`], tamam: ['var(--green)', d.total ? `Güncel: ${d.total} dosya yedekte` : 'Hazır. Dosyası olan ürün eklediğinizde kopyalanır.'], hata: ['var(--red)', `${d.total - d.errors.length} / ${d.total} dosya yedekte`], yok: ['var(--orange)', 'Klasöre ulaşılamıyor. Google Drive programı açık mı? Açılınca kendiliğinden devam eder.'] }[d.state] || ['', ''];
      c.innerHTML = `<h3>Ürün dosyaları Google Drive'da</h3>
        <p class="muted small">Her ürünün model, dilimlenmiş dosya ve görselleri kategori ve ürün adıyla kopyalanır. Örnek: <b>Aksesuar › Araba › araba.3mf</b>. Buradan hiçbir şey silinmez; değişen dosyanın eskisi "Eski sürümler" klasöründe kalır.</p>
        ${d.dir ? `<p class="small">Klasör: <b style="overflow-wrap:anywhere">${L.esc(d.dir)}</b></p>
        <p class="small" role="status"><span class="phone-dot" style="display:inline-block;margin-right:6px${st[0] ? `;background:${st[0]}` : ''}"></span>${st[1]}</p>
        ${d.errors.length ? `<ul class="small">${d.errors.map((e) => `<li><b>${L.esc(e.name)}</b>: ${L.esc(e.error)}</li>`).join('')}</ul>` : ''}
        <div class="row wrap"><button class="btn" data-open="drive">${L.icon('folder')} Klasörü aç</button><button class="btn" id="drvNow">${L.icon('refresh')} Şimdi denetle</button><button class="btn" id="drvPick">Klasörü değiştir</button><button class="btn ghost" id="drvOff">Kopyalamayı durdur</button></div>`
    : `${d.found ? '' : '<p class="note-box small">Bu bilgisayarda Google Drive programı bulunamadı. Önce programı kurup Google hesabınızla oturum açın, sonra klasörü seçin.</p>'}
        <div class="row wrap">${d.found ? '' : '<button class="btn primary" id="drvGet">Google Drive\'ı indir</button>'}<button class="btn ${d.found ? 'primary' : ''}" id="drvPick">${L.icon('folder')} Google Drive klasörünü seç</button></div>`}`;
      const on = (id, fn) => { const b = L.$(id, c); if (b) b.onclick = fn; };
      on('[data-open]', () => L.sys('sys.openFolder', { which: 'drive' }));
      on('#drvGet', () => L.sys('sys.openExternal', { url: 'https://www.google.com/drive/download/' }));
      on('#drvPick', async () => { if (await L.sys('sys.driveChoose')) { L.toast('Klasör seçildi, dosyalar kopyalanıyor.', 'success'); drawDrive(await L.sys('sys.driveStatus')); } });
      on('#drvNow', async (e) => { e.currentTarget.disabled = true; drawDrive(await L.sys('sys.driveNow')); });
      on('#drvOff', async () => { if (await L.confirm('Dosyalar artık kopyalanmasın mı?', { ok: 'Durdur', detail: 'Drive\'daki dosyalarınız yerinde kalır.' })) { await L.sys('sys.driveOff'); drawDrive(await L.sys('sys.driveStatus')); } });
    };
    drawDrive(await L.sys('sys.driveStatus'));
    // Kopyalama sürerken satır güncellenir; "bulundu mu" bilgisi yalnız ilk seçimde gerekir
    let drvLast = 0;
    L.state.driveChanged = (d) => { if (!d || !L.$('#drv', sb) || (d.state === 'calisiyor' && Date.now() - drvLast < 300)) return; drvLast = Date.now(); if (d.dir) drawDrive(d); };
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
