'use strict';
// Ürün kataloğu + maliyet hesaplama formu.
L.pages.urunler = async (view, params) => {
  const f = L.state.productFilters || (L.state.productFilters = { search: '', category_id: '', includeInactive: false });
  const categories = await L.call('categories.list');
  view.innerHTML = `
  <div class="page-head"><div><h1>Ürünler</h1><div class="sub">Katalog, fiyat ve otomatik maliyet hesabı</div></div>
    <div class="actions"><button class="btn" id="quote">${L.icon('file')} Teklif hazırla</button><button class="btn" id="cats">${L.icon('layers')} Kategoriler</button><button class="btn primary" id="newP">${L.icon('plus')} Yeni ürün</button></div></div>
  <div class="card" style="padding:14px 16px;margin-bottom:14px"><div class="filters" style="margin:0">
    <label class="field" style="flex:1;min-width:220px"><span>Ara</span><input type="search" id="pq" value="${L.esc(f.search)}" placeholder="Ürün adı, kodu veya SKU"></label>
    <label class="field"><span>Kategori</span><select id="pc"><option value="">Tümü</option>${categories.map((c) => `<option value="${c.id}">${L.esc(c.name)}</option>`).join('')}</select></label>
    <label class="check" style="padding-bottom:9px"><input type="checkbox" id="pi" ${f.includeInactive ? 'checked' : ''}> Pasif ürünleri göster</label></div></div>
  <div id="pt"></div>`;
  L.$('#pc', view).value = f.category_id;
  const load = async () => {
    const rows = await L.call('products.list', { search: f.search, category_id: f.category_id ? Number(f.category_id) : null, includeInactive: f.includeInactive });
    L.table(L.$('#pt', view), {
      id: 'products', rows, onRow: (p) => L.editProduct(p.id, load),
      empty: 'Henüz ürün yok. "Yeni ürün" ile ekleyin.',
      columns: [
        { key: 'name', label: 'Ürün', render: (p) => `<div class="row">${p.image ? `<img class="thumb" src="${L.imgUrl(p.image)}">` : `<span class="thumb">${L.initial(p.name)}</span>`}<div><b>${L.esc(p.name)}</b>${p.active ? '' : ' <span class="pill nodot" style="--c:var(--slate)">Pasif</span>'}<div class="muted small">${L.esc(p.code)}${p.sku ? ' · ' + L.esc(p.sku) : ''}${p.variants.length ? ` · ${p.variants.length} varyasyon` : ''}</div></div></div>` },
        { key: 'category_name', label: 'Kategori', render: (p) => L.esc(p.category_name || '—') },
        { key: 'weight_g', label: 'Gramaj', cls: 'n', render: (p) => L.num(p.weight_g + p.support_g + p.waste_g, 1) + ' g' },
        { key: 'print_minutes', label: 'Baskı', cls: 'n', render: (p) => L.minutes(p.print_minutes) },
        { key: 'price_kurus', label: 'Satış fiyatı', cls: 'n', render: (p) => `<b>${L.money(p.price_kurus)}</b>` },
        { key: 'unit_cost_kurus', label: 'Maliyet', cls: 'n', render: (p) => `${L.money(p.unit_cost_kurus)}${p.cost_mode === 'manual' ? ' <span class="muted small">(manuel)</span>' : ''}` },
        { key: 'margin', label: 'Kâr marjı', cls: 'n', sort: (p) => p.analysis.margin, render: (p) => `<span class="pill nodot" style="--c:${p.analysis.margin < 0 ? 'var(--red)' : p.analysis.margin < 20 ? 'var(--orange)' : 'var(--green)'}">${L.pct(p.analysis.margin)}</span>` },
        { key: 'stock_qty', label: 'Raf', cls: 'n', render: (p) => (p.stock_qty ? `<b>${p.stock_qty}</b> <span class="muted small">adet</span>` : '<span class="muted">—</span>') },
        { key: 'sold_qty', label: 'Satılan', cls: 'n' },
      ],
    });
  };
  L.$('#pq', view).oninput = L.debounce((e) => { f.search = e.target.value; load(); });
  L.$('#pc', view).onchange = (e) => { f.category_id = e.target.value; load(); };
  L.$('#pi', view).onchange = (e) => { f.includeInactive = e.target.checked; load(); };
  L.$('#newP', view).onclick = () => L.editProduct(null, load);
  L.$('#cats', view).onclick = () => L.manageCategories(() => L.render());
  L.$('#quote', view).onclick = () => L.quoteDialog();
  await load();
  if (params[0] === 'yeni') { history.replaceState(null, '', '#/urunler'); L.editProduct(null, load); }
};

L.manageCategories = async (after) => {
  const draw = async (root) => {
    const cats = await L.call('categories.list');
    L.$('#catList', root).innerHTML = cats.map((c) => `<div class="row" style="padding:6px 0;border-bottom:1px dashed var(--line)"><input type="text" value="${L.esc(c.name)}" data-cn="${c.id}"><label class="check"><input type="checkbox" data-ca="${c.id}" ${c.active ? 'checked' : ''}> Aktif</label></div>`).join('');
    L.$$('[data-cn]', root).forEach((i) => { i.onchange = async () => { await L.call('categories.save', { id: Number(i.dataset.cn), name: i.value, active: L.$(`[data-ca="${i.dataset.cn}"]`, root).checked ? 1 : 0 }); L.toast('Kaydedildi', 'success', 1200); }; });
    L.$$('[data-ca]', root).forEach((i) => { i.onchange = async () => { await L.call('categories.save', { id: Number(i.dataset.ca), name: L.$(`[data-cn="${i.dataset.ca}"]`, root).value, active: i.checked ? 1 : 0 }); }; });
  };
  L.modal({
    title: 'Kategoriler', onClose: after,
    body: '<div class="row"><input type="text" id="newCat" placeholder="Yeni kategori adı"><button class="btn primary" id="addCat">Ekle</button></div><div id="catList" class="mt"></div>',
    onOpen: (root) => {
      L.$('#addCat', root).onclick = async () => { const v = L.$('#newCat', root).value.trim(); if (!v) return; await L.call('categories.save', { name: v }); L.$('#newCat', root).value = ''; draw(root); };
      draw(root);
    },
  });
};

// ---- Filament seçici: Malzeme → Marka → Özellik → Renk -------------------------
// Yalnızca aktif ve fiziksel stoğu olan filamentler listelenir. Ürüne daha önce
// bağlanmış filament stokta olmasa bile (veri kaybolmasın diye) "stokta yok" ile görünür.
L.filamentInStock = (f) => !!f.active && Number(f.stock_g) > 0;
L.filamentLabel = (f) => [f.brand, f.material, f.feature, f.color].filter(Boolean).join(' · ') || f.name;
L.filamentSort = (a, b) => [a.material, a.brand, a.feature, a.color, a.name].map((x) => x || '').join('|')
  .localeCompare([b.material, b.brand, b.feature, b.color, b.name].map((x) => x || '').join('|'), 'tr');
// Açılır listede filament: tür · marka · özellik · renk — stok
L.filamentOption = (f, { stock = true } = {}) => [f.id, `${L.filamentLabel(f)}${stock ? ` — ${L.grams(f.stock_g)}` : ''}${f.active ? '' : ' (pasif)'}`];
// Seçilen filamentin renk kutusu ve ayrıntısı; select değişince güncellenir
L.filamentSelectInfo = (root, name, filaments) => {
  const sel = L.$(`[name=${name}]`, root);
  if (!sel) return;
  const box = document.createElement('div');
  box.className = 'fil-sel-info c12';
  (sel.closest('.field') || sel).after(box);
  const draw = () => {
    const f = filaments.find((x) => String(x.id) === sel.value);
    box.hidden = !f;
    if (!f) return;
    box.innerHTML = `<span class="swatch lg" style="background:${L.esc(f.color_hex || '#ddd')}"></span>
      <div><b>${L.esc(f.color || f.name)}</b> <span class="muted">· ${L.esc([f.material, f.brand, f.feature].filter(Boolean).join(' · ') || '—')}</span>
      <div class="small muted">${L.esc(f.name)} · stok ${L.grams(f.stock_g)}${f.reserved_g ? ` (rezerve ${L.grams(f.reserved_g)})` : ''} · ${L.money(f.price_kg_kurus)}/kg</div></div>`;
  };
  sel.addEventListener('change', draw);
  draw();
};
L.filamentPicker = (filaments, selectedId) => {
  const NONE = '__yok__'; // özelliği girilmemiş filamentler
  const sel0 = filaments.find((f) => f.id === selectedId) || null;
  const pool = filaments.filter((f) => L.filamentInStock(f) || f.id === selectedId).sort(L.filamentSort);
  const uniq = (arr) => [...new Set(arr)].sort((a, b) => a.localeCompare(b, 'tr'));
  const featOf = (f) => f.feature || NONE;
  // Üç kutu yalnız filtredir, kaydedilen filament_id'dir; kutular seçili filamentin değerleriyle dolar
  const stateOf = (f) => (f ? { material: f.material || '', brand: f.brand || '', feature: featOf(f), id: f.id } : { material: '', brand: '', feature: '', id: null });
  const st = stateOf(sel0);

  const html = `<div class="c12 fil-picker">
    <input type="hidden" name="filament_id" value="${sel0 ? sel0.id : ''}">
    <div class="form-grid">
      <label class="field c4"><span>Filament türü</span><select data-fp="material"></select></label>
      <label class="field c4"><span>Marka</span><select data-fp="brand"></select></label>
      <label class="field c4"><span>Özellik</span><select data-fp="feature"></select></label>
    </div>
    <div class="field"><span>Renk <em class="muted small" data-fp="info"></em></span><div class="fil-colors" data-fp="colors"></div></div>
  </div>`;

  const bind = (root) => {
    const box = L.$('.fil-picker', root);
    const hidden = L.$('[name=filament_id]', box);
    const q = (k) => L.$(`[data-fp=${k}]`, box);
    const opts = (vals, cur, allLabel, labelOf = (v) => v) => `<option value="">${allLabel}</option>`
      + vals.map((v) => `<option value="${L.esc(v)}" ${v === cur ? 'selected' : ''}>${L.esc(labelOf(v))}</option>`).join('');

    const select = (fid) => {
      if (st.id === fid) return;
      st.id = fid;
      hidden.value = fid || '';
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
    };
    // narrowed: kullanıcı bir filtre değeri seçti (Tümü'ye dönmek otomatik seçim yapmaz)
    const draw = (narrowed = false) => {
      const byMat = pool.filter((f) => !st.material || f.material === st.material);
      const brands = uniq(byMat.map((f) => f.brand || '').filter(Boolean));
      if (st.brand && !brands.includes(st.brand)) st.brand = '';
      const byBrand = byMat.filter((f) => !st.brand || (f.brand || '') === st.brand);
      const feats = uniq(byBrand.map(featOf));
      if (st.feature && !feats.includes(st.feature)) st.feature = '';
      const list = byBrand.filter((f) => !st.feature || featOf(f) === st.feature);
      // Filtreye uymayan eski seçim gizlice kaydedilmesin; tek renk kaldıysa o seçilsin
      if (st.id && !list.some((f) => f.id === st.id)) select(null);
      if (narrowed && list.length === 1) select(list[0].id);
      q('colors').classList.remove('invalid');

      q('material').innerHTML = opts(uniq(pool.map((f) => f.material)), st.material, 'Tümü');
      q('brand').innerHTML = opts(brands, st.brand, 'Tüm markalar');
      q('feature').innerHTML = opts(feats, st.feature, 'Tüm özellikler', (v) => (v === NONE ? 'Standart (özellik yok)' : v));

      if (!pool.length) {
        q('colors').innerHTML = `<div class="muted small">Stokta filament yok. <b>Filament ve stok</b> sayfasından filament ekleyin veya stok girişi yapın.</div>`;
      } else if (!list.length) {
        q('colors').innerHTML = '<div class="muted small">Bu seçime uyan stokta filament yok.</div>';
      } else {
        q('colors').innerHTML = list.map((f) => {
          const sub = [!st.brand && f.brand, !st.feature && f.feature, !st.material && f.material].filter(Boolean).join(' · ');
          const stock = L.filamentInStock(f) ? L.grams(f.stock_g) : 'stokta yok';
          return `<button type="button" class="fil-color ${f.id === st.id ? 'on' : ''} ${L.filamentInStock(f) ? '' : 'out'}" data-fid="${f.id}" aria-pressed="${f.id === st.id}" title="${L.esc(f.name)}">
            <span class="swatch" style="background:${L.esc(f.color_hex || '#ddd')}"></span>
            <span><b>${L.esc(f.color || f.name)}</b><small>${L.esc(sub ? `${sub} · ${stock}` : stock)}</small></span>${f.id === st.id ? '<span class="fil-sel-tag">✓ Seçili</span>' : ''}</button>`;
        }).join('');
      }
      const cur = filaments.find((f) => f.id === st.id);
      q('info').textContent = cur ? `— seçili: ${L.filamentLabel(cur)} (${L.money(cur.price_kg_kurus)}/kg)` : '— seçilmedi';
      L.$$('[data-fid]', box).forEach((b) => { b.onclick = () => {
        const fid = Number(b.dataset.fid);
        select(st.id === fid ? null : fid); // aynı renge tekrar tıklamak seçimi kaldırır
        draw();
      }; });
    };
    q('material').onchange = (e) => { st.material = e.target.value; draw(!!st.material); };
    q('brand').onchange = (e) => { st.brand = e.target.value; draw(!!st.brand); };
    q('feature').onchange = (e) => { st.feature = e.target.value; draw(!!st.feature); };
    draw();
    return {
      // Kaydetmeden önce: filtre seçilmiş ama renk seçilmemişse kaydı durdurur
      check: () => {
        if (st.id || !(st.material || st.brand || st.feature)) return;
        q('colors').classList.add('invalid');
        q('colors').scrollIntoView({ block: 'center' });
        throw new Error('Filament seçilmedi: Renk satırından bir renge tıklayın.');
      },
      // Dışarıdan seçim (ör. dilimlenmiş dosyadan doldurma)
      set: (fid) => {
      const f = filaments.find((x) => x.id === fid) || null;
      if (f && !pool.includes(f)) pool.push(f);
      Object.assign(st, stateOf(f));
      hidden.value = st.id || '';
      hidden.dispatchEvent(new Event('change', { bubbles: true }));
      draw();
    } };
  };
  return { html, bind };
};

L.editProduct = async (id, after) => {
  const [categories, filaments, printers] = await Promise.all([L.call('categories.list'), L.call('filaments.list', { includeInactive: true }), L.call('printers.list', { includeInactive: true })]);
  const s = L.state.settings;
  const hist = id ? await L.call('products.printHistory', { product_id: id }) : null;
  let p = id ? await L.call('products.get', id) : {
    name: '', price_kurus: 0, cost_mode: 'auto', weight_g: '', support_g: '', waste_g: '', print_minutes: 0, labor_minutes: 0,
    extras_kurus: 0, packaging_kurus: Number(s.default_packaging_kurus) || 0, power_w: null, fail_rate: null, active: 1, variants: [], category_id: null, filament_id: null,
  };
  let image = p.image || null;
  let variants = (p.variants || []).map((v) => ({ ...v }));
  // Varyasyon listesi: yalnızca stoktaki aktif filamentler (+ zaten seçili olanlar), marka/özellik/renk ile.
  const varSelIds = new Set((p.variants || []).map((v) => v.filament_id).filter(Boolean));
  const filOpts = [['', '— Seçilmedi —'], ...filaments.filter((x) => L.filamentInStock(x) || varSelIds.has(x.id))
    .sort(L.filamentSort).map((x) => [x.id, `${L.filamentLabel(x)}${L.filamentInStock(x) ? '' : ' (stokta yok)'}`])];
  const filPick = L.filamentPicker(filaments, p.filament_id);
  const tab = (k, label) => `<button data-tab="${k}" class="${k === 'genel' ? 'on' : ''}">${label}</button>`;
  const m = L.modal({
    title: id ? p.name : 'Yeni ürün', size: 'xwide', onClose: after,
    body: `
    ${id ? `<div class="tabs">${tab('genel', 'Ürün bilgileri')}${tab('raf', `Raf stoğu${(p.stock || []).reduce((a, x) => a + x.qty, 0) ? ' (' + p.stock.reduce((a, x) => a + x.qty, 0) + ')' : ''}`)}${tab('baski', `Baskı geçmişi${hist.stats.total ? ` (${hist.stats.total})` : ''}`)}${tab('satis', 'Satış geçmişi')}${tab('maliyet', 'Fiyat/maliyet geçmişi')}</div>` : ''}
    <div data-pane="genel"><div class="grid g-2-1">
      <div>
        <div class="form-grid">
          <div class="c3"><div id="imgBox" class="prod-card" style="cursor:pointer"><div class="img" id="imgPrev"></div><div class="body small muted" style="text-align:center">Görsel seç</div></div></div>
          <div class="c9"><div class="form-grid">
            ${L.fieldHtml({ name: 'name', label: 'Ürün adı', value: p.name, required: true, col: 'c8' })}
            ${L.fieldHtml({ name: 'sku', label: 'Stok kodu (SKU)', value: p.sku || '', placeholder: 'Otomatik verilir', col: 'c4' })}
            ${L.fieldHtml({ name: 'category_id', label: 'Kategori', type: 'select', options: [['', '—'], ...categories.filter((c) => c.active || c.id === p.category_id).map((c) => [c.id, c.name])], value: p.category_id || '', col: 'c4' })}
            ${L.fieldHtml({ name: 'price_kurus', label: 'Satış fiyatı', type: 'money', value: p.price_kurus, col: 'c4', required: true })}
            <div class="c4" style="display:flex;flex-direction:column;gap:6px;justify-content:flex-end">${L.fieldHtml({ name: 'active', label: 'Satışta (aktif)', type: 'check', value: p.active })}${L.fieldHtml({ name: 'personalized', label: 'Kişiye özel ürün', type: 'check', value: p.personalized })}</div>
          </div></div>
          ${L.fieldHtml({ name: 'description', label: 'Açıklama', type: 'textarea', value: p.description || '' })}
        </div>
        <div class="section-title">3D model (STL / 3MF / STEP)</div>
        <div id="stlBox"></div>
        <div class="section-title">Üretim bilgileri</div>
        <div class="sliced-box"><button type="button" class="btn sm" id="slicedBtn">${L.icon('file')} Dilimlenmiş dosyadan doldur (G-code)</button>
          <span class="muted small">İsteğe bağlı. Dilimleyiciden aldığınız <b>.gcode</b> veya <b>.gcode.3mf</b> dosyasını seçin; baskı süresi, her rengin gramı, destek ve görsel otomatik dolar.</span></div>
        <div class="form-grid">
          ${filPick.html}
          <div class="c12 field mat-box"><span>Ek renkler ve destek malzemesi <em class="muted small">— tek baskıda birden çok renk/filament (AMS, MMU) veya farklı malzemeden destek</em></span>
            <div id="matList" class="mat-list"></div>
            <div class="row mt-s"><button type="button" class="btn sm" id="addMat">${L.icon('plus')} Renk / malzeme ekle</button><span class="muted small" id="matSum"></span></div>
          </div>
          ${L.fieldHtml({ name: 'weight_g', label: 'Ürün ağırlığı', type: 'number', suffix: 'g', value: p.weight_g, col: 'c2' })}
          ${L.fieldHtml({ name: 'support_g', label: 'Destek', type: 'number', suffix: 'g', value: p.support_g, col: 'c2' })}
          ${L.fieldHtml({ name: 'waste_g', label: 'Purge / fire', type: 'number', suffix: 'g', value: p.waste_g, col: 'c2' })}
          ${L.fieldHtml({ name: 'print_h', label: 'Baskı süresi (saat)', type: 'number', suffix: 'sa', value: Math.floor((p.print_minutes || 0) / 60), col: 'c3' })}
          ${L.fieldHtml({ name: 'print_m', label: '(dakika)', type: 'number', suffix: 'dk', value: (p.print_minutes || 0) % 60, col: 'c3' })}
          ${L.fieldHtml({ name: 'printer_id', label: 'Yazıcı', type: 'select', options: [['', '— Seçilmedi —'], ...printers.filter((x) => x.active || x.id === p.printer_id).map((x) => [x.id, `${x.name}${x.power_w ? ` (${L.num(x.power_w, 0)} W)` : ' (güç girilmemiş)'}`])], value: p.printer_id || '', col: 'c6', help: printers.length ? 'Seçince "Yazıcı gücü" bu yazıcının gücüyle dolar; isterseniz değiştirebilirsiniz.' : "Üretim → Yazıcılarım'dan yazıcı ekleyin." })}
          ${L.fieldHtml({ name: 'power_w', label: 'Yazıcı gücü', type: 'number', suffix: 'W', value: p.power_w ?? '', placeholder: `Varsayılan ${s.default_power_w}`, col: 'c4' })}
          ${L.fieldHtml({ name: 'fail_rate', label: 'Tahmini fire oranı', type: 'number', suffix: '%', value: p.fail_rate ?? '', placeholder: `Varsayılan ${s.default_fail_rate}`, col: 'c4', help: hist && hist.stats.recorded ? `Ölçülen: %${L.num(hist.stats.fire_pct, 1)} (${hist.stats.recorded} baskı)` : '' })}
          ${L.fieldHtml({ name: 'labor_minutes', label: 'Aktif işçilik', type: 'number', suffix: 'dk', value: p.labor_minutes, col: 'c4', help: 'Hazırlık, temizlik, boya, paketleme. Yazıcının kendi bastığı süre sayılmaz.' })}
          ${L.fieldHtml({ name: 'extras_kurus', label: 'Yardımcı malzeme', type: 'money', value: p.extras_kurus, col: 'c6', help: 'Halka, mıknatıs, boya, vida…' })}
          ${L.fieldHtml({ name: 'packaging_kurus', label: 'Ambalaj', type: 'money', value: p.packaging_kurus, col: 'c6', help: 'Kutu, poşet, etiket, kart…' })}
          ${L.fieldHtml({ name: 'width_mm', label: 'Genişlik', type: 'number', suffix: 'mm', value: p.width_mm ?? '', col: 'c4' })}
          ${L.fieldHtml({ name: 'height_mm', label: 'Yükseklik', type: 'number', suffix: 'mm', value: p.height_mm ?? '', col: 'c4' })}
          ${L.fieldHtml({ name: 'depth_mm', label: 'Derinlik', type: 'number', suffix: 'mm', value: p.depth_mm ?? '', col: 'c4' })}
          ${L.fieldHtml({ name: 'notes', label: 'Üretim / son işlem talimatları', type: 'textarea', value: p.notes || '' })}
        </div>
        <div class="section-title">Baskı tarifi <span class="muted small" style="font-weight:400">— bu ürün hangi ayarlarla basılır; üretim hattındaki iş kartında görünür</span></div>
        ${L.recipeHtml(p.print_recipe, { filaments, printers, printerId: p.printer_id, filamentId: p.filament_id })}
        <div class="section-title">Varyasyonlar (renk, boyut, set…)</div>
        <p class="muted small" style="margin-top:-4px">Aynı ürünün farklı renkleri için ayrı ürün açmanıza gerek yok. Fiyat boşsa ürün fiyatı, filament boşsa ürünün filamenti kullanılır. Çok renkli üründe her ek rengin filamentini varyasyona göre değiştirebilirsiniz (renk kombinasyonu).</p>
        <div id="varList"></div><button class="btn sm mt-s" id="addVar">${L.icon('plus')} Varyasyon ekle</button>
      </div>
      <div><div class="card" style="position:sticky;top:0;background:var(--surface-2)">
        <h3>Maliyet hesabı</h3>
        <div class="seg" style="margin-bottom:10px"><button data-cm="auto">Otomatik</button><button data-cm="manual">Manuel</button></div>
        <input type="hidden" name="cost_mode" value="${p.cost_mode}">
        <div id="manualBox">${L.fieldHtml({ name: 'manual_cost_kurus', label: 'Birim maliyet (manuel)', type: 'money', value: p.manual_cost_kurus || 0 })}</div>
        <div id="costOut" class="mt-s"></div>
      </div></div>
    </div></div>
    ${id ? `<div data-pane="raf" hidden><div id="rafBox"></div></div><div data-pane="baski" hidden>${L.printHistoryHtml(hist)}<div id="histT"></div></div><div data-pane="satis" hidden><div id="salesT"></div></div><div data-pane="maliyet" hidden><div id="costT"></div></div>` : ''}`,
    actions: [
      ...(id ? [{ label: `${L.icon('copy')} Kopyala`, cls: 'ghost', onClick: async (root, close) => { const c = await L.call('products.duplicate', id); close(); L.toast('Ürün kopyalandı.', 'success'); L.editProduct(c.id, after); return false; } },
        { label: p.active ? 'Pasife al' : 'Aktif et', cls: 'ghost', onClick: async () => { await L.call('products.setActive', { id, active: !p.active }); L.toast('Ürün durumu güncellendi.', 'success'); } },
        { label: `${L.icon('trash')} Kalıcı sil`, cls: 'ghost danger', onClick: async (root, close) => {
          await L.deleteRecord('products', id, { onDone: close, alt: p.active ? { label: 'Pasife al', run: async () => { await L.call('products.setActive', { id, active: false }); L.toast('Ürün pasife alındı.', 'success'); } } : null });
          return false;
        } }] : []),
      { label: 'Vazgeç' },
      { label: 'Kaydet', cls: 'primary', onClick: async (root) => {
        const genel = L.$('[data-tab=genel]', root);
        try { filApi.check(); } catch (e) { if (genel) genel.click(); filApi.check(); } // başka sekmedeyse önce formu göster
        await L.call('products.save', collect(root)); L.toast('Ürün kaydedildi.', 'success');
      } },
    ],
  });
  const root = m.root;
  let stlSec = null;
  const filApi = filPick.bind(root);

  const collect = (r) => {
    const v = L.readForm(r);
    const out = { ...v, ...(stlSec ? stlSec.get() : {}), id: id || null, image, category_id: v.category_id ? Number(v.category_id) : null, filament_id: v.filament_id ? Number(v.filament_id) : null, printer_id: v.printer_id ? Number(v.printer_id) : null,
      print_minutes: Math.round((v.print_h || 0) * 60 + (v.print_m || 0)), active: v.active ? 1 : 0, personalized: v.personalized ? 1 : 0,
      price_kurus: v.price_kurus || 0, manual_cost_kurus: v.manual_cost_kurus || 0, extras_kurus: v.extras_kurus || 0, packaging_kurus: v.packaging_kurus || 0 };
    delete out.print_h; delete out.print_m;
    Object.keys(out).forEach((k) => { if (k.startsWith('rc_')) delete out[k]; });
    out.print_recipe = L.recipeRead(r, p.print_recipe);
    out.materials = L.$$('[data-mrow]', r).map((row) => {
      const fid = L.$('[data-mf=fil]', row).value;
      const g = L.parseNum(L.$('[data-mf=g]', row).value);
      return { filament_id: fid ? Number(fid) : null, grams: Number.isNaN(g) ? '' : g, role: L.$('[data-mf=role]', row).value };
    }).filter((x) => x.filament_id || x.grams);
    out.variants = L.$$('[data-vrow]', r).map((row) => {
      const price = L.parseMoney(L.$('[data-vf=price]', row).value);
      if (Number.isNaN(price)) throw new Error('Varyasyon fiyatı geçersiz.');
      return { id: row.dataset.vid ? Number(row.dataset.vid) : null, name: L.$('[data-vf=name]', row).value, price_kurus: price, filament_id: L.$('[data-vf=fil]', row).value ? Number(L.$('[data-vf=fil]', row).value) : null, materials: vMats(row) };
    }).filter((x) => x.name.trim());
    return out;
  };

  // görsel
  const drawImg = () => { L.$('#imgPrev', root).innerHTML = image ? `<img src="${L.imgUrl(image)}">` : L.icon('image'); };
  L.$('#imgBox', root).onclick = async () => { const n = await L.sys('sys.chooseImage'); if (n) { image = n; drawImg(); } };
  drawImg();

  // STL
  stlSec = L.stlSection(root, p, { filaments, getImage: () => image, setImage: (n) => { image = n; drawImg(); }, changed: () => preview(),
    // Modelde verilen renkler "Ek renkler" listesine yazılır: ana filament dışındaki her filament bir renk satırı olur
    colorsChanged: (list) => {
      if (!list) return;
      const mainId = Number(L.$('[name=filament_id]', root).value) || null;
      syncMats();
      const keep = mats.filter((x) => x.role === 'destek');
      const colors = list.filter((x) => x.filament_id !== mainId && x.grams > 0).map((x) => ({ filament_id: x.filament_id, grams: x.grams, role: 'renk' }));
      mats = [...colors, ...keep];
      drawMats(); preview();
      if (mainId && !list.some((x) => x.filament_id === mainId)) L.toast('Ana filament modeldeki renklerden biri değil; ana filamentten yalnızca destek ve purge sayılır. Gerekirse yukarıdan ana filamenti değiştirin.', 'warn', 7000);
      else L.toast('Renk gramları "Ek renkler" listesine yazıldı. Kaydetmeyi unutmayın.', 'success');
    } });

  // Ek renkler / destek malzemesi. Ürün ağırlığı tüm renklerin toplamıdır; ana filament (yukarıda seçilen) kalanı alır.
  let mats = (p.materials || []).map((x) => ({ ...x }));
  let varsReady = false;
  const matIds = new Set(mats.map((x) => x.filament_id));
  const matOpts = filaments.filter((x) => L.filamentInStock(x) || matIds.has(x.id)).sort(L.filamentSort);
  const syncMats = () => { mats = L.$$('[data-mrow]', root).map((row) => ({ filament_id: Number(L.$('[data-mf=fil]', row).value) || null, grams: L.$('[data-mf=g]', row).value, role: L.$('[data-mf=role]', row).value })); };
  const matSum = () => {
    syncMats();
    const box = L.$('#matSum', root);
    if (!mats.length) { box.textContent = 'Tek renkli ürünlerde boş bırakın.'; return; }
    const v = (n) => { const x = L.parseNum(L.$(`[name=${n}]`, root).value); return Number.isNaN(x) ? 0 : x; };
    const g = (m) => { const x = L.parseNum(String(m.grams)); return Number.isNaN(x) ? 0 : x; };
    const col = mats.filter((m) => m.role !== 'destek').reduce((a, m) => a + g(m), 0);
    const sup = mats.filter((m) => m.role === 'destek').reduce((a, m) => a + g(m), 0);
    const main = filaments.find((f) => String(f.id) === String(L.$('[name=filament_id]', root).value));
    const mainG = Math.max(0, v('weight_g') - col) + Math.max(0, v('support_g') - sup) + v('waste_g');
    const warn = [col > v('weight_g') ? 'Ek renklerin toplamı ürün ağırlığını aşıyor.' : '', sup > v('support_g') ? 'Destek malzemesi destek ağırlığını aşıyor.' : ''].filter(Boolean).join(' ');
    box.innerHTML = `Ana filament ${main ? '(' + L.esc(main.color || main.name) + ')' : '<b class="neg">seçilmedi</b>'}: <b>${L.num(mainG, 1)} g</b> · ek renkler ${L.num(col, 1)} g · destek malzemesi ${L.num(sup, 1)} g${warn ? ` · <b class="neg">${warn}</b>` : ''}`;
  };
  const drawMats = () => {
    L.$('#matList', root).innerHTML = mats.map((m, i) => {
      const f = filaments.find((x) => x.id === m.filament_id);
      return `<div class="row mat-row" data-mrow>
        <span class="swatch" style="background:${L.esc((f && f.color_hex) || '#ddd')}"></span>
        <select data-mf="fil" style="flex:3"><option value="">— Filament seçin —</option>${matOpts.map((x) => `<option value="${x.id}" ${x.id === m.filament_id ? 'selected' : ''}>${L.esc(L.filamentLabel(x))} (${L.filamentInStock(x) ? L.grams(x.stock_g) : 'stokta yok'})</option>`).join('')}</select>
        <div class="input-suffix" style="flex:1"><input type="text" inputmode="decimal" data-mf="g" value="${m.grams === undefined || m.grams === null ? '' : String(m.grams).replace('.', ',')}" placeholder="Gram"><em>g</em></div>
        <select data-mf="role" style="flex:1.4"><option value="renk" ${m.role !== 'destek' ? 'selected' : ''}>Renk (ürünün parçası)</option><option value="destek" ${m.role === 'destek' ? 'selected' : ''}>Destek malzemesi</option></select>
        <button type="button" class="btn ghost icon" data-mrm="${i}" title="Kaldır">${L.icon('x')}</button></div>`;
    }).join('');
    L.$$('[data-mrm]', root).forEach((b) => { b.onclick = () => { syncMats(); mats.splice(Number(b.dataset.mrm), 1); drawMats(); preview(); }; });
    L.$$('[data-mrow] [data-mf=fil]', root).forEach((sel) => { sel.addEventListener('change', () => {
      const f = filaments.find((x) => String(x.id) === sel.value);
      L.$('.swatch', sel.closest('[data-mrow]')).style.background = (f && f.color_hex) || '#ddd';
      matSum();
    }); });
    // Destek seçilince gram boşsa destek ağırlığının tamamı önerilir
    L.$$('[data-mrow] [data-mf=role]', root).forEach((sel) => { sel.addEventListener('change', () => {
      const gi = L.$('[data-mf=g]', sel.closest('[data-mrow]'));
      if (sel.value === 'destek' && !gi.value.trim()) gi.value = L.$('[name=support_g]', root).value;
      matSum();
    }); });
    matSum();
    if (varsReady) { syncVars(); drawVars(); }
  };
  L.$('#addMat', root).onclick = () => { syncMats(); mats.push({ filament_id: null, grams: '', role: 'renk' }); drawMats(); L.$$('[data-mf=fil]', root).pop().focus(); };
  L.$('#matList', root).addEventListener('input', () => { matSum(); preview(); });
  ['weight_g', 'support_g', 'waste_g', 'filament_id'].forEach((n) => { L.$(`[name=${n}]`, root).addEventListener('input', matSum); L.$(`[name=${n}]`, root).addEventListener('change', matSum); });
  drawMats();

  // Dilimlenmiş dosya (isteğe bağlı): dilimleyicinin kesin süre ve gramları forma yazılır
  L.$('#slicedBtn', root).onclick = async () => {
    const res = await L.sys('sys.slicedImport');
    if (!res) return;
    const r = await L.slicedDialog(res, { filaments, hasImage: !!image });
    if (!r) return;
    const put = (n, val) => { const el = L.$(`[name=${n}]`, root); if (el) el.value = String(val).replace('.', ','); };
    const r2 = (x) => Math.round(x * 100) / 100;
    if (r.apply.grams) {
      const per = (g) => r2(g / r.qty);
      const ana = r.rows.find((x) => x.role === 'ana');
      const renk = r.rows.filter((x) => x.role === 'renk');
      const destek = r.rows.filter((x) => x.role === 'destek');
      const sum = (a) => a.reduce((s, x) => s + x.grams, 0);
      put('weight_g', per(sum([ana, ...renk])));
      put('support_g', per(sum(destek)));
      put('waste_g', 0);
      filApi.set(ana.filament_id);
      // Ana filamentle aynı stok filamentine eşlenen renkler ayrı satır olmaz, ana filamente sayılır
      mats = [...renk.filter((x) => x.filament_id !== ana.filament_id), ...destek].map((x) => ({ filament_id: x.filament_id, grams: per(x.grams), role: x.role }));
      drawMats();
    }
    if (r.apply.time && r.minutes) { const mins = Math.round(r.minutes / r.qty); put('print_h', Math.floor(mins / 60)); put('print_m', mins % 60); }
    if (r.apply.height && r.height_mm && !L.$('[name=height_mm]', root).value.trim()) put('height_mm', r2(r.height_mm));
    if (r.image) { image = r.image; drawImg(); }
    if (r.apply.notes && r.note) {
      const ta = L.$('[name=notes]', root);
      const lines = ta.value.split('\n').filter((x) => !x.startsWith('Dilimleyici:'));
      ta.value = [...lines.filter((x, i) => x.trim() || i < lines.length - 1), r.note].filter((x, i, a) => !(i === 0 && !x.trim() && a.length > 1)).join('\n');
    }
    matSum(); preview();
    L.toast('Dilimleyici bilgileri ürüne yazıldı. Kontrol edip kaydedin.', 'success', 5000);
  };

  // Stok kodu: boşsa kategoriye göre öneri yazılır; kullanıcı değiştirmediyse kategori değişince yenilenir
  let skuAuto = null;
  const skuEl = L.$('[name=sku]', root);
  const suggestSku = async () => {
    if (skuEl.value.trim() && skuEl.value.trim() !== skuAuto) return;
    const cat = L.$('[name=category_id]', root).value;
    skuAuto = await L.call('products.skuSuggest', { category_id: cat ? Number(cat) : null, except_id: id || null }, { quiet: true }).catch(() => null);
    if (skuAuto) skuEl.value = skuAuto;
  };
  L.$('[name=category_id]', root).addEventListener('change', suggestSku);
  if (!skuEl.value.trim()) suggestSku();

  // varyasyonlar (çok renkli üründe her ek rengin filamenti varyasyona göre değişebilir)
  const vMats = (row) => { const sels = L.$$('[data-vm]', row); const arr = sels.map((s2) => (s2.value ? Number(s2.value) : null)); return arr.some(Boolean) ? arr : null; };
  const extraFor = () => mats.filter((x) => x.filament_id && Number(L.parseNum(String(x.grams))) > 0);
  const drawVars = () => {
    const ex = extraFor();
    L.$('#varList', root).innerHTML = variants.map((v, i) => `<div data-vrow data-vid="${v.id || ''}" style="margin-bottom:8px"><div class="row">
      <input type="text" data-vf="name" value="${L.esc(v.name || '')}" placeholder="Örn. Kırmızı / Büyük boy" style="flex:2">
      <div class="input-suffix" style="flex:1"><input type="text" data-vf="price" value="${v.price_kurus === null || v.price_kurus === undefined ? '' : L.kurusToInput(v.price_kurus)}" placeholder="Fiyat (ops.)"><em>₺</em></div>
      <select data-vf="fil" style="flex:2">${filOpts.map(([val, lab]) => `<option value="${val}" ${String(val) === String(v.filament_id || '') ? 'selected' : ''}>${L.esc(val ? lab : 'Ürünün filamenti')}</option>`).join('')}</select>
      <button class="btn ghost icon" data-vrm="${i}" title="Kaldır">${L.icon('x')}</button></div>
      ${ex.length ? `<div class="row wrap small" style="margin:4px 0 0 12px;gap:6px">${ex.map((x, k) => { const f0 = filaments.find((f) => f.id === x.filament_id); const cur = (v.materials || [])[k] || ''; return `<label class="row" style="gap:4px"><span class="muted">${x.role === 'destek' ? 'Destek' : 'Renk'} ${k + 1}:</span><select data-vm="${k}" style="width:auto;max-width:220px"><option value="">Aynı (${L.esc(f0 ? (f0.color || f0.name) : '?')})</option>${matOpts.map((f) => `<option value="${f.id}" ${String(f.id) === String(cur) ? 'selected' : ''}>${L.esc(L.filamentLabel(f))}</option>`).join('')}</select></label>`; }).join('')}</div>` : ''}</div>`).join('') || '<div class="muted small">Varyasyon yok.</div>';
    L.$$('[data-vrm]', root).forEach((b) => { b.onclick = () => { syncVars(); variants.splice(Number(b.dataset.vrm), 1); drawVars(); }; });
  };
  const syncVars = () => { variants = L.$$('[data-vrow]', root).map((row) => ({ id: row.dataset.vid ? Number(row.dataset.vid) : null, name: L.$('[data-vf=name]', row).value, price_kurus: L.parseMoney(L.$('[data-vf=price]', row).value), filament_id: L.$('[data-vf=fil]', row).value || null, materials: vMats(row) })); };
  L.$('#addVar', root).onclick = () => { syncVars(); variants.push({ name: '' }); drawVars(); L.$$('[data-vf=name]', root).pop().focus(); };
  drawVars();
  varsReady = true;
  // Renk / gram değişince varyasyonların renk seçicileri yenilenir
  L.$('#matList', root).addEventListener('change', () => { syncVars(); drawVars(); });

  // maliyet önizleme
  const setMode = (mode) => {
    L.$('[name=cost_mode]', root).value = mode;
    L.$$('[data-cm]', root).forEach((b) => b.classList.toggle('on', b.dataset.cm === mode));
    L.$('#manualBox', root).hidden = mode !== 'manual';
    preview();
  };
  L.$$('[data-cm]', root).forEach((b) => { b.onclick = () => setMode(b.dataset.cm); });
  const preview = L.debounce(async () => {
    let data;
    try { data = collect(root); } catch (_) { return; }
    const r = await L.call('products.costPreview', data, { quiet: true }).catch(() => null);
    if (!r) return;
    const b = r.breakdown;
    const a = r.analysis;
    const row = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td>${v}</td></tr>`;
    L.$('#costOut', root).innerHTML = `
      ${data.cost_mode === 'auto' ? `<table class="cost-table" style="width:100%">
        ${row(`Filament <span class="muted small">(${L.num(b.grams, 1)} g${b.materials ? `, ${b.materials.length} malzeme` : ''})</span>`, L.money(b.filament))}
        ${(b.materials || []).map((x) => row(`<span class="mat-cost"><span class="swatch" style="background:${L.esc(x.color_hex || '#ddd')}"></span>${L.esc(x.name)} <span class="muted">${L.num(x.grams, 1)} g${x.role === 'destek' ? ' · destek' : x.role === 'ana' ? ' · ana' : ''}</span></span>`, `<span class="muted small">${L.money(x.cost_kurus)}</span>`, 'sub')).join('')}
        ${row(`Elektrik <span class="muted small">(${L.num(b.power_w)} W · ${L.num(b.hours, 2)} sa)</span>`, L.money(b.electricity))}
        ${row('Makine amortisman + bakım', L.money(b.machine))}
        ${row('İşçilik', L.money(b.labor))}
        ${row('Yardımcı malzeme', L.money(b.extras))}
        ${row('Ambalaj', L.money(b.packaging))}
        ${row(`Fire karşılığı <span class="muted small">(%${L.num(b.fail_rate, 1)})</span>`, L.money(b.fail_reserve))}
        ${row('Birim üretim maliyeti', L.money(b.total), 'total')}</table>` : ''}
      <hr class="sep">
      <table class="cost-table" style="width:100%">
        ${row('Satış fiyatı', `<b>${L.money(data.price_kurus)}</b>`)}
        ${a.commission ? row('Satış komisyonu', '-' + L.money(a.commission)) : ''}
        ${row('Birim kâr', `<b class="${a.profit >= 0 ? 'pos' : 'neg'}">${L.money(a.profit)}</b>`)}
        ${row('Kâr marjı <span class="muted small">(satış üzerinden)</span>', `<b>${L.pct(a.margin)}</b>`)}
        ${row('Maliyet üzerine eklenen', L.pct(a.markup))}
        ${row('Başabaş fiyatı', L.money(a.breakeven))}
        ${row(`Önerilen fiyat <span class="muted small">(%${s.target_margin} marj)</span>`, a.suggested !== null ? `<a href="#" id="useSug">${L.money(a.suggested)}</a>` : '—')}
      </table>
      ${a.profit < 0 ? '<div class="note-box mt-s">Bu fiyatla zararına satış yapılıyor.</div>' : ''}`;
    const u = L.$('#useSug', root);
    if (u) u.onclick = (e) => { e.preventDefault(); L.$('[name=price_kurus]', root).value = L.kurusToInput(a.suggested); preview(); };
  }, 200);
  root.addEventListener('input', (e) => { if (e.target.name && e.target.name !== 'name') preview(); });
  root.addEventListener('change', preview);
  // Yazıcı seçilince güç, o yazıcının teknik verisinden dolar (Yazıcılarım → Ortalama güç)
  L.$('[name=printer_id]', root).addEventListener('change', (e) => {
    const pr = printers.find((x) => x.id === Number(e.target.value));
    if (!pr) return;
    if (pr.power_w) { L.$('[name=power_w]', root).value = String(pr.power_w).replace('.', ','); L.toast(`Yazıcı gücü ${L.num(pr.power_w, 0)} W olarak dolduruldu (${pr.name}).`, 'info', 2500); preview(); }
    else L.toast(`${pr.name} için güç girilmemiş. Üretim → Yazıcılarım'dan "Ortalama güç" ekleyin; şimdilik alan değişmedi.`, 'warn', 4500);
  });
  setMode(p.cost_mode || 'auto');
  L.recipeBind(root, { parts: () => stlSec.get().stl_parts, title: () => L.$('[name=name]', root).value.trim(), old: p.print_recipe, productId: id || null });

  // sekmeler
  if (id) {
    L.$$('[data-tab]', root).forEach((b) => { b.onclick = () => {
      L.$$('[data-tab]', root).forEach((x) => x.classList.toggle('on', x === b));
      L.$$('[data-pane]', root).forEach((pn) => { pn.hidden = pn.dataset.pane !== b.dataset.tab; });
    }; });
    const drawRaf = () => {
      const KIND = { uretim: 'Stok için baskı', satis: 'Siparişe verildi', duzeltme: 'Elle düzeltme', iade: 'İptalden döndü' };
      const total = (p.stock || []).reduce((a, x) => a + x.qty, 0);
      L.$('#rafBox', root).innerHTML = `<div class="row wrap" style="margin-bottom:12px"><div><b style="font-size:22px">${total}</b> <span class="muted">adet hazır ürün rafta</span>
        ${(p.stock || []).length > 1 || (p.stock || []).some((x) => x.variant_id) ? `<div class="muted small">${p.stock.map((x) => `${L.esc(x.variant_name || 'Ana ürün')}: <b>${x.qty}</b>`).join(' · ')}</div>` : ''}</div>
        <span class="spacer"></span><button class="btn" id="rafAdj">${L.icon('edit')} Raf stoğunu düzelt</button></div>
        <p class="muted small">Raf stoğu üretim hattında "Stok için baskı" bitince artar; siparişte "Raftan ver" ile azalır; iptal edilen siparişin raftan verilen adetleri geri döner.</p>
        <div id="rafT"></div>`;
      L.table(L.$('#rafT', root), { rows: p.stock_moves || [], pageSize: 15, empty: 'Henüz raf hareketi yok.',
        columns: [{ key: 'created_at', label: 'Tarih', render: (r) => L.dateTime(r.created_at) }, { key: 'kind', label: 'Hareket', render: (r) => L.esc(KIND[r.kind] || r.kind) },
          { key: 'variant_name', label: 'Varyasyon', render: (r) => L.esc(r.variant_name || '—') }, { key: 'qty', label: 'Adet', cls: 'n', render: (r) => `<b class="${r.qty < 0 ? 'neg' : 'pos'}">${r.qty > 0 ? '+' : ''}${r.qty}</b>` },
          { key: 'note', label: 'Açıklama', render: (r) => `<span class="small">${r.order_no ? `<b>${L.esc(r.order_no)}</b> · ` : ''}${L.esc(r.note || '')}</span>` }] });
      L.$('#rafAdj', root).onclick = () => L.form({
        title: `Raf stoğu düzelt — ${p.name}`, submit: 'Kaydet',
        intro: '<p class="muted small" style="margin-top:0">Sayım farkı, kırılan ürün veya elle basılıp sisteme girilmeyen ürün için. Artırmak için pozitif, azaltmak için negatif adet girin.</p>',
        fields: [
          ...(p.variants.length ? [{ name: 'variant_id', label: 'Varyasyon', type: 'select', options: [['', 'Ana ürün'], ...p.variants.map((v) => [v.id, v.name])], col: 'c6' }] : []),
          { name: 'qty', label: 'Adet (+/−)', type: 'number', col: p.variants.length ? 'c6' : 'c12' },
          { name: 'note', label: 'Açıklama', required: true, placeholder: 'Örn. sayım farkı' },
        ],
        onSubmit: async (v) => {
          if (!Number.isInteger(v.qty) || !v.qty) { L.toast('Adet geçersiz.', 'error'); return false; }
          p = { ...p, ...(await L.call('products.stockMove', { product_id: id, variant_id: v.variant_id ? Number(v.variant_id) : null, qty: v.qty, note: v.note })) };
          L.toast('Raf stoğu güncellendi.', 'success');
          drawRaf();
        },
      });
    };
    drawRaf();
    L.table(L.$('#histT', root), { rows: hist.rows, pageSize: 15, empty: 'Bu ürün için henüz biten veya fire olan baskı yok.',
      columns: [{ key: 'finished_at', label: 'Tarih', render: (r) => L.dateTime(r.finished_at) }, { key: 'printer_name', label: 'Yazıcı', render: (r) => L.esc(r.printer_name) }, { key: 'filament_name', label: 'Filament', render: (r) => L.esc(r.filament_name || '—') },
        { key: 'recipe_summary', label: 'Tarif', render: (r) => (r.recipe_summary ? `<span class="small">${L.esc(r.recipe_summary)}</span>` : '<span class="muted small">Tarif yok</span>') },
        { key: 'qty', label: 'Adet', cls: 'n' }, { key: 'result', label: 'Sonuç', render: (r) => L.resultPill(r.result) },
        { key: 'reason_label', label: 'Neden', render: (r) => `${L.esc(r.reason_label || '')}${r.result_note ? `<div class="small muted">${L.esc(r.result_note)}</div>` : ''}${r.result_photo ? `<button type="button" class="btn sm ghost" data-photo="${L.esc(r.result_photo)}">${L.icon('image')} Fotoğraf</button>` : ''}` }] });
    L.$('#histT', root).addEventListener('click', (e) => {
      const b = e.target.closest('[data-photo]');
      if (b) L.modal({ title: 'Baskı fotoğrafı', size: 'wide', body: `<img src="${L.imgUrl(b.dataset.photo)}" alt="Baskı fotoğrafı" style="max-width:100%;max-height:70vh;display:block;margin:auto">`, actions: [{ label: 'Kapat' }] });
    });
    L.table(L.$('#salesT', root), { rows: p.sales, pageSize: 15, empty: 'Bu ürün henüz satılmadı.', onRow: (r) => L.openOrder(r.order_id, () => {}),
      columns: [{ key: 'order_no', label: 'Sipariş' }, { key: 'order_date', label: 'Tarih', render: (r) => L.date(r.order_date) }, { key: 'status', label: 'Durum', render: (r) => L.statusPill(r.status) },
        { key: 'variant_name', label: 'Varyasyon', render: (r) => L.esc(r.variant_name || '—') }, { key: 'qty', label: 'Adet', cls: 'n' }, { key: 'line_total_kurus', label: 'Tutar', cls: 'n', render: (r) => L.money(r.line_total_kurus) },
        { key: 'unit_cost_kurus', label: 'Birim maliyet (o gün)', cls: 'n', render: (r) => L.money(r.unit_cost_kurus) }] });
    L.table(L.$('#costT', root), { rows: p.cost_history, pageSize: 15, empty: 'Kayıt yok.',
      columns: [{ key: 'created_at', label: 'Tarih', render: (r) => L.dateTime(r.created_at) }, { key: 'price_kurus', label: 'Satış fiyatı', cls: 'n', render: (r) => L.money(r.price_kurus) }, { key: 'unit_cost_kurus', label: 'Birim maliyet', cls: 'n', render: (r) => L.money(r.unit_cost_kurus) }] });
  }
};

// ------------------------------------------------------------------ STL analizi
// Ana süreçteki stl.js densityFor ile aynı tablo (yalnızca uyarı için)
L.stlDensity = (material) => {
  const D = { PLA: 1.24, 'PLA+': 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, PA: 1.14, NAYLON: 1.14, NYLON: 1.14, PC: 1.2, HIPS: 1.04, PVA: 1.23 };
  const m = String(material || 'PLA').toUpperCase().replace(/İ/g, 'I');
  if (D[m]) return D[m];
  for (const k of Object.keys(D)) if (m.includes(k)) return D[k];
  return 1.24;
};
L.STL_ROTATIONS = [['none', 'Dosyadaki gibi'], ['x90', 'X ekseninde 90°'], ['x-90', 'X ekseninde −90°'], ['y90', 'Y ekseninde 90°'], ['y-90', 'Y ekseninde −90°'], ['x180', 'Ters çevir (180°)']];

// Baskı riskleri bölümü (salt okunur). r: sys.stlRisk sonucu.
L.riskHtml = (r) => {
  const dash = '<span class="muted">—</span>';
  const mm = (v, d = 1) => (v === null || v === undefined ? dash : `${L.num(v, d)} mm`);
  const row = (l, v, hint) => `<tr><td>${l}${hint ? ` <span class="muted small">${hint}</span>` : ''}</td><td>${v}</td></tr>`;
  const rotName = (k) => (L.STL_ROTATIONS.find((x) => x[0] === k) || [k, k])[1];
  const levels = { bad: 'var(--red)', warn: 'var(--orange)', info: 'var(--blue)' };
  const warns = r.warnings.length
    ? `<ul class="risk-warns">${r.warnings.map((w) => `<li style="--c:${levels[w.level] || 'var(--orange)'}">${L.esc(w.text)}</li>`).join('')}</ul>`
    : '<p class="small" style="margin:6px 0"><span class="pill nodot" style="--c:var(--green)">Belirgin bir baskı riski bulunmadı</span></p>';
  const best = r.orientations.find((o) => o.recommended);
  return `<table class="cost-table" style="width:100%">
      ${row('Tablaya oturan alan', `<b>${L.num(r.base_mm2, 0)} mm²</b>`, r.base_short_mm ? `(kısa kenar ${L.num(r.base_short_mm, 1)} mm)` : '')}
      ${row('Yükseklik / taban oranı', r.aspect_ratio === null ? dash : L.num(r.aspect_ratio, 2), `(ağırlık merkezi ${L.num(r.cog_height_mm, 1)} mm yükseklikte)`)}
      ${row('En ince duvar', mm(r.min_wall_mm, 2), r.thin_wall_pct ? `(yüzeyin %${L.num(r.thin_wall_pct, 1)}'i ${L.num(2 * r.params.line_mm, 2)} mm altı)` : '')}
      ${row('En uzun köprü', r.bridge_mm ? mm(r.bridge_mm) : dash, '(iki ucu dayalı)')}
      ${row('En uzun konsol', r.cantilever_mm ? mm(r.cantilever_mm) : dash, '(tek ucu dayalı)')}
      ${row('Sarkma bölgesi', r.overhang_groups ? `${L.num(r.overhang_groups)} bölge · en büyüğü ${L.num(r.largest_overhang_cm2, 2)} cm²` : dash)}
      ${row('Yüzen ada', r.islands ? `<b>${r.islands}</b>` : '0')}
      ${r.kucuk_ada ? row('Küçük ada', `${r.kucuk_ada} (desteksiz denenebilir, PLA/PLA+)`) : ''}
      ${r.eklem_boslugu ? row('Eklem / dar boşluk', `${r.eklem_boslugu} (ada sayılmadı)`) : ''}
      ${row('En küçük dikey detay', mm(r.min_detail_mm, 2))}
    </table>
    ${warns}
    <div class="small" style="margin:10px 0 4px"><b>Yön karşılaştırması</b> <span class="muted">(puan yüksek = daha iyi; destek, çıkıntı, yükseklik, taban alanı ve devrilme riskine göre${r.orientations_sampled ? '; büyük modelde destek örneklemeyle hesaplanır' : ''})</span></div>
    <table class="cost-table risk-rot" style="width:100%">
      <tr class="muted small"><td>Yön</td><td>Puan</td><td>Destek</td><td>Yükseklik</td><td>Taban</td><td></td></tr>
      ${r.orientations.map((o) => `<tr${o.current ? ' class="is-current"' : ''}>
        <td>${L.esc(rotName(o.rotate))}${o.recommended ? ' <span class="pill nodot" style="--c:var(--green)">Önerilen</span>' : ''}${o.current ? ' <span class="muted small">(seçili)</span>' : ''}</td>
        <td><b>${o.score}</b></td>
        <td>${o.support_g ? `${L.num(o.support_g, 1)} g` : 'yok'}</td>
        <td>${L.num(o.height_mm, 1)} mm</td>
        <td>${L.num(o.base_mm2, 0)} mm²</td>
        <td>${o.current ? '' : `<button class="btn sm" type="button" data-rot="${L.esc(o.rotate)}" title="Bu yönü seç ve yeniden hesapla">Bu yönü seç</button>`}</td></tr>`).join('')}
    </table>
    ${best && !best.current ? `<p class="muted small" style="margin:6px 0 0">Önerilen yön otomatik uygulanmaz; seçmek için "Bu yönü seç"e tıklayın.</p>` : ''}
    <p class="muted small" style="margin:6px 0 0">Hesap: ${L.num(r.params.overhang_deg)}° destek eşiği · ${L.num(r.params.nozzle_mm, 2)} mm nozul · ${L.num(r.params.line_mm, 2)} mm çizgi (Ayarlar → STL analizi). Ölçümler yaklaşıktır (örnekleme), dilimleyicinin yerine geçmez.</p>`;
};

// Ürün → Baskı geçmişi sekmesinin özeti. h: products.printHistory
L.printHistoryHtml = ({ stats: t }) => {
  const card = (l, v, sub = '') => `<div class="card stat"><div class="lbl">${l}</div><div class="val">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>`;
  const p = (v) => (v === null ? '—' : `%${L.num(v, 1)}`);
  return `<div class="grid g3">${card('Toplam baskı', t.total, t.recorded < t.total ? `${t.recorded} baskının sonucu kayıtlı` : '')}${card('Sorunsuz', p(t.ok_pct), `${t.ok} sorunsuz · ${t.defective} kusurlu`)}${card('Fire', p(t.fire_pct), t.fire ? `${t.fire} baskı · filamentin ${p(t.fire_grams_pct)} kadarı` : '')}</div>
    <p class="muted small">Her başarısız deneme ayrı satırdır. Yüzdeler yalnız sonucu kayıtlı baskılardan hesaplanır.</p>`;
};

// Atölye kaydı kutusu: kanıtlı tarif ve tekrar eden sorunlara öneri (yalnız öneri). w: danışman sonucundaki workshop
L.workshopHtml = (w, useBtn = false) => (w && (w.proven || w.tips.length) ? `<div class="workshop">
    ${w.proven ? `<div class="ws-proven"><b>${L.esc(w.proven.title)}</b> <span class="pill nodot" style="--c:var(--green)">${L.esc(w.proven.confidence)}</span> <span class="muted small">${L.esc(w.proven.source)} · son: ${L.date(w.proven.last)}${w.proven.fire || w.proven.defective ? ` · aynı tarifle ${[w.proven.defective ? `${w.proven.defective} kusurlu` : '', w.proven.fire ? `${w.proven.fire} fire` : ''].filter(Boolean).join(', ')}` : ''}</span>
      <div>${L.esc(w.proven.summary)}</div><details class="job-recipe"><summary>Bütün ayarlar</summary><dl>${w.proven.lines.map(([k, v]) => `<dt>${L.esc(k)}</dt><dd>${L.esc(v)}</dd>`).join('')}</dl></details>
      ${useBtn ? '<button type="button" class="btn sm mt-s" data-use-proven>Bu tarifi forma yaz</button>' : ''}</div>` : ''}
    ${w.tips.length ? `<ul class="risk-warns">${w.tips.map((t) => `<li style="--c:var(--orange)"><b>${L.esc(t.text)}</b> <span class="pill nodot" style="--c:var(--orange)">${L.esc(t.confidence)}</span><div class="muted">${L.esc(t.reason)} · ${L.esc(t.source)}</div></li>`).join('')}${w.conflict ? `<li style="--c:var(--red)">${L.esc(w.conflict)}</li>` : ''}</ul>` : ''}</div>` : '');

// Baskı Danışmanı tablosu (salt öneri). a: sys.stlAdvise sonucu.
L.adviceHtml = (a) => {
  const conf = { Yüksek: 'var(--green)', Orta: 'var(--orange)', Düşük: 'var(--slate, #888)' };
  const levels = { bad: 'var(--red)', warn: 'var(--orange)', info: 'var(--blue)' };
  return `${L.workshopHtml(a.workshop)}<table class="cost-table adv-table" style="width:100%">
      <thead><tr class="muted small"><th>Ayar</th><th>Öneri</th><th>Neden</th><th>Güven</th><th>Kural</th></tr></thead>
      <tbody>${a.settings.map((s) => `<tr><td>${L.esc(s.label)}</td><td><b>${L.esc(s.text)}</b>${s.alt ? `<div class="small muted" style="margin-top:3px">İkinci seçenek: <b>${L.esc(s.alt)}</b></div>` : ''}</td><td class="small">${L.esc(s.reason)}${s.alt_reason ? `<div class="muted" style="margin-top:3px">İkinci seçenek: ${L.esc(s.alt_reason)}</div>` : ''}</td>
        <td><span class="pill nodot" style="--c:${conf[s.confidence] || 'var(--orange)'}">${L.esc(s.confidence)}</span></td><td class="muted small">${L.esc(s.codes)}</td></tr>`).join('')}</tbody>
    </table>
    ${a.warnings.length ? `<div class="small" style="margin:10px 0 4px"><b>Uyarılar</b></div>
    <ul class="risk-warns">${a.warnings.map((w) => `<li style="--c:${levels[w.level] || 'var(--orange)'}"><b>${L.esc(w.code)}</b> · ${L.esc(w.text)}</li>`).join('')}</ul>` : ''}
    <p class="muted small" style="margin:6px 0 0">Öneridir, hiçbir yere uygulanmaz ve kaydedilmez. Temel profil yazıcı üreticisinin dilimleyici profilidir; tabloda yalnız ondan farklı düşünülecek değerler gerekçesiyle verilir. Kurallar: docs/BILGI-BANKASI.md.</p>`;
};

// ------------------------------------------------------------------ ürün baskı tarifi (0.17.0)
// Alan adları rc_ ile başlar; destek eşiği Katman'da dikeyden saklanır (Y5), kopyalanan metinde tabladandır.
L.RECIPE_NUM = ['layer_mm', 'walls', 'top_layers', 'bottom_layers', 'infill_pct', 'support_deg', 'brim_mm', 'nozzle_c', 'bed_c', 'fan_pct'];
// Yazıcı ve filament tarifte seçilmemişse ürün bilgilerindeki kullanılır (0.20.0). Sonuç elle girilmez; baskı geçmişinden gösterilir.
L.recipeHtml = (r, { filaments, printers, printerId = null, filamentId = null }) => {
  const v = { ...(r || {}) };
  if (!v.printer_id && !v.printer_name && printers.some((x) => x.id === printerId && x.active)) v.printer_id = printerId;
  if (!v.filament_id && !v.filament_name && filaments.some((x) => x.id === filamentId && x.active)) v.filament_id = filamentId;
  const n = (name, label, suffix, col = 'c3', extra = {}) => L.fieldHtml({ name: 'rc_' + name, label, type: 'number', suffix, value: String(v[name] ?? '').replace('.', ','), col, ...extra });
  // Kaydı silinmiş yazıcı/filament "eski" değeriyle adından gösterilir
  const picked = (list, id, name) => (list.some((x) => x.id === id) ? id : name ? 'eski' : '');
  const pr = picked(printers, v.printer_id, v.printer_name), fi = picked(filaments, v.filament_id, v.filament_name);
  const head = (cur, name) => [['', '— Seçilmedi —'], ...(cur === 'eski' ? [['eski', `${name} (silinmiş)`]] : [])];
  return `<div class="recipe-tools">
      <button type="button" class="btn sm" id="rcFill">${L.icon('calc')} Danışmandan doldur</button>
      <label class="small">Hedef <select id="rcGoal">${L.ADV_GOALS.map(([k, l]) => `<option value="${k}" ${k === L.advPrefs.goal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="small">Kullanım <select id="rcUsage">${L.ADV_USAGES.map(([k, l]) => `<option value="${k}" ${k === L.advPrefs.usage ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <span class="spacer"></span><button type="button" class="btn sm" id="rcCopy">${L.icon('copy')} Dilimleyiciye kopyala</button></div>
    <p class="muted small" id="rcInfo" aria-live="polite" style="margin:6px 0">Danışman, ürünün 3D modeline, seçili yazıcı ve filamente göre öneri yazar; sonra istediğinizi değiştirebilirsiniz.</p>
    <div id="rcWorkshop"></div>
    <div class="form-grid">
      ${L.fieldHtml({ name: 'rc_printer_id', label: 'Yazıcı', type: 'select', options: [...head(pr, v.printer_name), ...printers.filter((x) => x.active || x.id === v.printer_id).map((x) => [x.id, x.name])], value: pr, col: 'c6' })}
      ${L.fieldHtml({ name: 'rc_filament_id', label: 'Filament', type: 'select', options: [...head(fi, v.filament_name), ...filaments.filter((x) => x.active || x.id === v.filament_id).sort(L.filamentSort).map((x) => [x.id, L.filamentLabel(x)])], value: fi, col: 'c6' })}
      ${n('layer_mm', 'Katman yüksekliği', 'mm')}${n('walls', 'Duvar sayısı', '')}${n('top_layers', 'Üst katman', '')}${n('bottom_layers', 'Alt katman', '')}
      ${n('infill_pct', 'Dolgu', '%')}${L.fieldHtml({ name: 'rc_infill_pattern', label: 'Dolgu deseni', value: v.infill_pattern || '', placeholder: 'Örn. Gyroid', col: 'c3' })}
      ${L.fieldHtml({ name: 'rc_support', label: 'Destek', type: 'select', options: [['', '— Belirtilmedi —'], ['yok', 'Yok'], ['normal', 'Normal'], ['agac', 'Ağaç (organic)']], value: v.support || '', col: 'c3' })}
      ${n('support_deg', 'Destek eşiği (dikeyden)', '°', 'c3', { help: ' ' })}
      ${n('brim_mm', 'Brim (0 = yok)', 'mm')}${n('nozzle_c', 'Nozul', '°C')}${n('bed_c', 'Tabla', '°C')}${n('fan_pct', 'Fan', '%')}
      ${L.fieldHtml({ name: 'rc_note', label: 'Tarif notu', type: 'textarea', value: v.note || '' })}
      <div class="c12 small" id="rcResult" aria-live="polite"></div>
      <input type="hidden" name="rc_result" value="${L.esc(v.result || 'denenmedi')}"><input type="hidden" name="rc_date" value="${L.esc(v.date || '')}">
    </div>`;
};
// Formdaki tarif; old: kayıttaki tarif (silinmiş yazıcı/filamentin adı korunur)
L.recipeRead = (root, old) => {
  const o = old || {};
  const val = (k) => L.$(`[name=rc_${k}]`, root).value.trim();
  const out = { infill_pattern: val('infill_pattern'), support: val('support'), note: val('note'), result: val('result'), date: val('date') };
  for (const k of L.RECIPE_NUM) {
    const x = L.parseNum(val(k));
    if (Number.isNaN(x)) throw new Error('Baskı tarifinde geçersiz sayı var.');
    out[k] = x;
  }
  if (out.support === 'yok') out.support_deg = null;
  for (const k of ['printer', 'filament']) {
    const id = Number(val(k + '_id')) || null;
    out[k + '_id'] = id;
    out[k + '_name'] = val(k + '_id') === 'eski' ? o[k + '_name'] : null;
  }
  return out;
};
L.recipeBind = (root, { parts, title, old, productId = null }) => {
  const el = (k) => L.$(`[name=rc_${k}]`, root);
  const put = (k, v) => { el(k).value = v === null || v === undefined ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v; };
  const info = L.$('#rcInfo', root);
  const sync = () => {
    const on = ['normal', 'agac'].includes(el('support').value);
    const box = el('support_deg').closest('.field');
    el('support_deg').disabled = !on;
    const d = L.parseNum(el('support_deg').value);
    L.$('small', box).textContent = on && d > 0 && d < 90 ? `Dilimleyiciye ${L.num(90 - d, 1)}° yazılır (tabladan)` : on ? 'Dilimleyiciye tabladan çevrilir' : 'Destek seçilince girilir';
  };
  el('support').addEventListener('change', sync);
  el('support_deg').addEventListener('input', sync);
  sync();
  // Sonuç: ürünün seçili yazıcı + filamentle son kayıtlı baskısı; geçmiş yoksa eski sürümde elle girilmiş sonuç
  const resultBox = L.$('#rcResult', root);
  let resultSeq = 0;
  const showResult = async () => {
    const seq = ++resultSeq;
    const known = productId ? await L.call('products.recipeOutcome', { product_id: productId, printer_id: Number(el('printer_id').value) || null, filament_id: Number(el('filament_id').value) || null }, { quiet: true }).catch(() => null) : null;
    if (seq !== resultSeq || !root.isConnected) return;
    const x = known || { result: el('result').value || 'denenmedi', date: el('date').value || null };
    const why = known ? 'son kayıtlı baskıdan' : x.result === 'denenmedi' ? 'Bu yazıcı ve filamentle kayıtlı baskı yok. Üretim hattında "Bitir" veya siparişte "Üretildi" ile girilen sonuç buraya gelir.' : 'önceki sürümde elle girilmiş';
    resultBox.innerHTML = `<b>Sonuç:</b> <span class="pill nodot" style="--c:${L.RECIPE_COLOR[x.result]}">${L.RECIPE_LABEL[x.result]}${x.date ? ` · ${L.date(x.date)}` : ''}</span> <span class="muted">${why}</span>`;
  };
  // Tarifin yazıcı ve filamenti ürün bilgilerindekini izler; tarifte başkası seçilmişse dokunulmaz
  for (const k of ['printer_id', 'filament_id']) {
    const src = L.$(`[name=${k}]`, root);
    let prev = src.value;
    src.addEventListener('change', () => {
      const dst = el(k);
      if ((dst.value === '' || dst.value === prev) && [...dst.options].some((o) => o.value === src.value)) { dst.value = src.value; showResult(); }
      prev = src.value;
    });
    el(k).addEventListener('change', showResult);
  }
  showResult();
  L.$('#rcCopy', root).onclick = async () => {
    let rec;
    try { rec = L.recipeRead(root, old); } catch (e) { L.toast(e.message, 'error'); return; }
    const text = await L.call('products.recipeText', { recipe: rec, title: title(), product_id: productId });
    const ok = await L.copyText(text);
    L.toast(ok ? 'Tarif panoya kopyalandı.' : 'Kopyalanamadı.', ok ? 'success' : 'error');
  };
  const btn = L.$('#rcFill', root);
  btn.onclick = async () => {
    const list = parts();
    if (!list.length) { L.toast('Danışman modele bakarak önerir: önce bu ürüne 3D model ekleyin.', 'error'); return; }
    // Tarifte seçili değilse ürünün yazıcısı ve filamenti kullanılır
    const printerId = Number(el('printer_id').value) || Number(L.$('[name=printer_id]', root).value) || null;
    const filamentId = Number(el('filament_id').value) || Number(L.$('[name=filament_id]', root).value) || null;
    if (!printerId || !filamentId) { L.toast('Danışman için tarifte yazıcı ve filament seçin.', 'error'); return; }
    if (L.RECIPE_NUM.some((k) => el(k).value.trim()) && !(await L.confirm('Tarifteki ayarlar danışman önerisiyle değiştirilsin mi?', { detail: 'Elle yazdığınız not korunur. Ürünü kaydetmeden kalıcı olmaz.' }))) return;
    btn.disabled = true;
    info.textContent = 'Model ölçülüyor, öneri hazırlanıyor…';
    try {
      // Çok parçalı üründe en ağır parça esas alınır
      const x = list.reduce((a, b) => (b.analysis.part_g > a.analysis.part_g ? b : a));
      const a = x.analysis;
      const risk = await L.sys('sys.stlRisk', { file: x.file, filament_id: filamentId, rotate: a.params.rotate }, { quiet: true });
      const r = await L.sys('sys.stlAdvise', { risk, dims: { width_mm: a.width_mm, depth_mm: a.depth_mm, height_mm: a.height_mm }, printer_id: printerId, filament_id: filamentId,
        product_id: productId, goal: L.$('#rcGoal', root).value, usage: L.$('#rcUsage', root).value, multicolor: false }, { quiet: true });
      if (!root.isConnected) return;
      const { note, ...vals } = r.recipe;
      for (const k of [...L.RECIPE_NUM, 'infill_pattern', 'support']) put(k, vals[k]);
      put('printer_id', printerId); put('filament_id', filamentId); put('result', 'denenmedi'); put('date', '');
      showResult();
      // Elle yazılan not korunur; danışmanın önceki otomatik notu yenilenir
      if (/^(Danışman: [^\n]*)?$/.test(el('note').value.trim())) put('note', note);
      sync();
      const ws = L.$('#rcWorkshop', root);
      ws.innerHTML = L.workshopHtml(r.workshop, true);
      const use = L.$('[data-use-proven]', ws);
      if (use) use.onclick = () => {
        const pr = r.workshop.proven.recipe;
        for (const k of [...L.RECIPE_NUM, 'infill_pattern', 'support', 'printer_id', 'filament_id']) put(k, pr[k]);
        if (/^(Danışman: [^\n]*)?$/.test(el('note').value.trim())) put('note', pr.note);
        put('result', 'sorunsuz'); put('date', r.workshop.proven.last.slice(0, 10));
        sync(); showResult();
        info.textContent = 'Kanıtlı tarif forma yazıldı. Kontrol edip ürünü kaydedin.';
      };
      const missing = r.settings.filter((s) => (s.key === 'nozzle' || s.key === 'bed') && s.text === '—').map((s) => s.label);
      info.textContent = `Danışman önerisi yazıldı${list.length > 1 ? ` (en ağır parça: ${x.name})` : ''}. Aralık verilen ayarlarda duvar ve dolgunun üst değeri, fanın ortası alındı. Kontrol edip ürünü kaydedin.${missing.length ? ` Boş kalan: ${missing.join(', ')}.` : ''}`;
    } catch (e) {
      info.textContent = `Öneri alınamadı: ${e.message || e}`;
      L.toast('Danışman önerisi alınamadı.', 'error');
    } finally { btn.disabled = false; }
  };
};
L.copyText = async (text) => {
  try { await navigator.clipboard.writeText(text); return true; } catch (_) {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy'); ta.remove(); return ok;
  }
};
L.ADV_GOALS = [['kalite', 'Kalite'], ['dengeli', 'Dengeli'], ['hiz', 'Hız'], ['dayanim', 'Dayanım'], ['seri', 'Seri üretim']];
L.ADV_USAGES = [['dekoratif', 'Dekoratif'], ['standart', 'Standart'], ['fonksiyonel', 'Fonksiyonel'], ['yuk', 'Yük taşıyan'], ['esnek', 'Esnek (TPU)']];
L.advPrefs = L.advPrefs || { goal: 'dengeli', usage: 'standart', multicolor: false };

// Uzun sürebilen model işi (arka planda hesaplanır): yenisi başlayınca veya pencere kapanınca eskisi durdurulur.
L.modelJob = () => {
  let id = null;
  const cancel = () => { if (!id) return; L.sys('sys.stlCancel', { job: id }, { quiet: true }).catch(() => {}); id = null; };
  return { start: () => { cancel(); id = L.uuid(); return id; }, done: (j) => { if (id === j) id = null; }, cancel };
};
L.BIG_MODEL = 500000; // üçgen; bundan büyük modellerde bekleme süresi ayrıca belirtilir

// STL sonucunu gösterir; kullanıcı hangi değerlerin ürüne yazılacağını seçer.
// res: { file, name, analysis, mesh }. Promise -> { analysis, mesh, apply: {...}, image } | null
L.stlDialog = (res, { filamentId, printerId = null, productId = null, color, hasImage, note = '', noSupport = false }) => new Promise((resolve) => {
  let cur = res;
  let done = false;
  const opt = { highlight: true };
  const riskJob = L.modelJob(), anJob = L.modelJob();
  const metrics = (a) => {
    const P = a.params;
    const row = (l, v) => `<tr><td>${l}</td><td>${v}</td></tr>`;
    return `<table class="cost-table" style="width:100%">
      ${row('Ölçüler (G × D × Y)', `<b>${L.num(a.width_mm, 1)} × ${L.num(a.depth_mm, 1)} × ${L.num(a.height_mm, 1)} mm</b>`)}
      ${row('Model hacmi', `${L.num(a.volume_cm3, 2)} cm³`)}
      ${row('Yüzey alanı', `${L.num(a.area_cm2, 1)} cm²`)}
      ${row('Üçgen sayısı', L.num(a.triangles))}
      ${row(`Ürün ağırlığı <span class="muted small">(${L.esc(P.material || '')} ${L.num(P.density, 2)} g/cm³)</span>`, `<b>${L.num(a.part_g, 1)} g</b>`)}
      ${row('Destek', a.needs_support ? `<b>${L.num(a.support_g, 1)} g</b> <span class="muted small">(${L.num(a.overhang_cm2, 1)} cm² çıkıntı)</span>` : '<span class="pill nodot" style="--c:var(--green)">Gerekmiyor</span>')}
      ${row(`Baskı süresi <span class="muted small">(${L.num(a.layers)} katman)</span>`, `<b>${L.minutes(a.print_minutes)}</b>`)}
    </table>
    <p class="muted small" style="margin:8px 0 0">Varsayım: ${L.num(P.layer_mm, 2)} mm katman · %${L.num(P.infill_pct)} dolgu · ${L.num(P.walls)} duvar · ${L.num(P.top_bottom_layers)} üst/alt katman · %${L.num(P.support_density_pct)} destek yoğunluğu · ${L.num(P.overhang_deg)}° çıkıntı eşiği.
    ${P.weight_factor !== 1 || P.time_factor !== 1 ? `Kalibrasyon: gramaj ×${L.num(P.weight_factor, 2)}, süre ×${L.num(P.time_factor, 2)}.` : 'Henüz kalibre edilmedi.'} Ayarlar → Maliyet'ten değiştirilebilir.</p>
    ${a.warnings.map((w) => `<div class="note-box mt-s">${L.esc(w)}</div>`).join('')}`;
  };
  const m = L.modal({
    title: `Model analizi — ${L.esc(res.name || 'model')}`, size: 'xwide',
    onClose: () => { riskJob.cancel(); anJob.cancel(); if (!done) resolve(null); },
    body: `<div class="grid g-2-1">
      <div>
        <div class="stl-stage"><canvas id="stlCv" width="720" height="520"></canvas>
          <div class="stl-busy" id="stlBusy" role="status" hidden><span class="spin"></span> Yeni yöne göre hesaplanıyor…</div>
          <div class="stl-hint">Döndürmek için sürükleyin · <span style="color:#E2583E">■</span> destek gereken yüzeyler</div></div>
        <div class="row mt-s">
          <label class="field" style="flex:1"><span>Baskı yönü</span><select id="stlRot">${L.STL_ROTATIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
          <label class="check" style="padding-top:18px"><input type="checkbox" id="stlHl" checked> Destek bölgelerini göster</label>
        </div>
        <div class="section-title">Baskı riskleri <span class="muted small" style="font-weight:400">— seçili yöne göre, yalnızca bilgi</span></div>
        <div id="stlRisk" class="stl-risk" aria-live="polite"></div>
      </div>
      <div>
        <div id="stlMetrics"></div>
        <div class="section-title">Ürüne aktarılacaklar</div>
        ${note ? `<div class="info-box small" style="margin-bottom:8px">${note}</div>` : ''}
        <div class="stl-apply"><label class="check"><input type="checkbox" data-ap="dims" checked> Ölçüler (genişlik, derinlik, yükseklik)</label>
        <label class="check"><input type="checkbox" data-ap="weight" checked> Ürün ağırlığı</label>
        <label class="check"><input type="checkbox" data-ap="support" ${noSupport ? '' : 'checked'}> Destek ağırlığı <span class="muted small">(desteksiz basılacaksa kaldırın)</span></label>
        <label class="check"><input type="checkbox" data-ap="time" checked> Baskı süresi</label>
        <label class="check"><input type="checkbox" data-ap="image" ${hasImage ? '' : 'checked'}> Modelden ürün görseli oluştur${hasImage ? ' <span class="muted small">(mevcut görselin yerine geçer)</span>' : ''}</label></div>
        <button class="btn sm mt" id="stlCal">${L.icon('calc')} Dilimleyici sonucuyla kalibre et</button>
        <p class="muted small" style="margin:6px 0 0">Bu değerler dilimleyici (Cura, Bambu Studio, PrusaSlicer) yerine geçmez, tahmindir. Bir ürünün dilimleyicideki gram ve süresini bir kez girerseniz sonraki tahminler ona göre düzeltilir. Aktarılan değerleri ürün formunda elle değiştirebilirsiniz.</p>
      </div></div>
      <div class="section-title" style="display:flex;align-items:center;gap:8px">Baskı Danışmanı <span class="muted small" style="font-weight:400">— dilimleyici ayar önerisi, gerekçe ve güven; yalnızca bilgi</span>
        <button class="btn sm" type="button" id="advCopy" style="margin-left:auto" disabled>Kopyala</button></div>
      <div class="form-grid adv-form">
        <label class="field c3"><span>Yazıcı</span><select id="advPrinter"><option value="">Yükleniyor…</option></select></label>
        <label class="field c3"><span>Filament</span><select id="advFil"><option value="">Yükleniyor…</option></select></label>
        <label class="field c2"><span>Hedef</span><select id="advGoal">${L.ADV_GOALS.map(([v, l]) => `<option value="${v}" ${v === L.advPrefs.goal ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="field c2"><span>Kullanım</span><select id="advUsage">${L.ADV_USAGES.map(([v, l]) => `<option value="${v}" ${v === L.advPrefs.usage ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <label class="check c2" style="padding-top:18px"><input type="checkbox" id="advMulti" ${L.advPrefs.multicolor ? 'checked' : ''}> Çok renkli (ACE, AMS…)</label>
      </div>
      <div id="stlAdvice" class="mt-s" aria-live="polite"></div>`,
    actions: [{ label: 'Vazgeç' }, { label: `${L.icon('check')} Ürüne aktar`, cls: 'primary', onClick: async (root) => {
      const apply = {};
      L.$$('[data-ap]', root).forEach((c) => { apply[c.dataset.ap] = c.checked; });
      let image = null;
      if (apply.image) {
        const dataUrl = L.stl.snapshot(cur.mesh, { color, overhangSin: -1, inverted: cur.analysis.inverted });
        image = await L.sys('sys.saveImageData', { dataUrl });
      }
      done = true;
      resolve({ ...cur, name: res.name, apply, image });
    } }],
  });
  const root = m.root;
  const cv = L.$('#stlCv', root);
  const viewer = L.stl.viewer(cv, (light) => (light && cur.light) || cur.mesh, () => ({ color, highlight: opt.highlight, inverted: cur.analysis.inverted, overhangSin: -Math.sin((cur.analysis.params.overhang_deg * Math.PI) / 180) }));
  const show = () => { L.$('#stlMetrics', root).innerHTML = metrics(cur.analysis); };
  // Baskı riskleri: ayrı ve salt okunur; ürüne yazılmaz. Yön değişince yeniden hesaplanır.
  let riskSeq = 0;
  let lastRisk = null, lastAdvice = null, advSeq = 0;
  // Danışman: risk ölçümü hazır olunca ve seçimler değişince yeniden hesaplanır (yalnız öneri).
  const loadAdvice = async () => {
    const box = L.$('#stlAdvice', root);
    if (!box || !root.isConnected) return;
    const copyBtn = L.$('#advCopy', root);
    if (!lastRisk) { box.innerHTML = '<p class="muted small" style="margin:4px 0">Öneri için baskı riski ölçümü bekleniyor…</p>'; copyBtn.disabled = true; return; }
    const seq = ++advSeq;
    L.advPrefs = { goal: L.$('#advGoal', root).value, usage: L.$('#advUsage', root).value, multicolor: L.$('#advMulti', root).checked };
    const a = cur.analysis || {};
    try {
      const r = await L.sys('sys.stlAdvise', { risk: lastRisk, dims: { width_mm: a.width_mm, depth_mm: a.depth_mm, height_mm: a.height_mm },
        product_id: productId, printer_id: L.$('#advPrinter', root).value || null, filament_id: L.$('#advFil', root).value || null, ...L.advPrefs }, { quiet: true });
      if (seq !== advSeq || !root.isConnected) return;
      lastAdvice = r; box.innerHTML = L.adviceHtml(r); copyBtn.disabled = false;
    } catch (e) {
      if (seq !== advSeq) return;
      lastAdvice = null; copyBtn.disabled = true;
      box.innerHTML = `<div class="note-box">Öneri hesaplanamadı: ${L.esc(e.message || String(e))}</div>`;
    }
  };
  (async () => {
    try {
      const [printers, filaments] = await Promise.all([L.call('printers.list'), L.call('filaments.list', { includeInactive: true })]);
      const pSel = L.$('#advPrinter', root), fSel = L.$('#advFil', root);
      if (!pSel) return;
      pSel.innerHTML = `<option value="">— Yazıcı seçilmedi —</option>${printers.map((p) => `<option value="${p.id}">${L.esc(p.name)}${p.brand || p.model ? ` (${L.esc([p.brand, p.model].filter(Boolean).join(' '))})` : ''}</option>`).join('')}`;
      pSel.value = String(printerId || (printers.length === 1 ? printers[0].id : '') || '');
      const fl = filaments.filter((f) => f.active || f.id === filamentId).sort(L.filamentSort);
      fSel.innerHTML = `<option value="">— Filament seçilmedi —</option>${fl.map((f) => `<option value="${f.id}">${L.esc(L.filamentLabel(f))}</option>`).join('')}`;
      fSel.value = String(filamentId || '');
    } catch (_) { /* listeler gelmezse seçimsiz devam: genel aralıklar kullanılır */ }
    ['#advPrinter', '#advFil', '#advGoal', '#advUsage', '#advMulti'].forEach((s) => { L.$(s, root).onchange = loadAdvice; });
    L.$('#advCopy', root).onclick = async () => {
      if (!lastAdvice) return;
      L.toast(await L.copyText(lastAdvice.text) ? 'Öneri panoya kopyalandı.' : 'Kopyalanamadı.', 'success');
    };
    loadAdvice();
  })();
  const loadRisk = async () => {
    const box = L.$('#stlRisk', root);
    if (!box || !cur.file) return;
    const seq = ++riskSeq;
    lastRisk = null; loadAdvice();
    const big = cur.analysis.triangles > L.BIG_MODEL;
    box.innerHTML = `<p class="muted small busy-line"><span class="spin"></span> Baskı riskleri hesaplanıyor…${big ? ' Model çok ayrıntılı olduğu için yarım dakikayı bulabilir; beklemeden ürüne aktarabilirsiniz.' : ''}</p>`;
    const job = riskJob.start();
    try {
      const r = await L.sys('sys.stlRisk', { file: cur.file, filament_id: filamentId, rotate: cur.analysis.params.rotate, job }, { quiet: true });
      riskJob.done(job);
      if (seq !== riskSeq || !root.isConnected) return;
      box.innerHTML = L.riskHtml(r);
      lastRisk = r; loadAdvice();
      L.$$('[data-rot]', box).forEach((b) => { b.onclick = () => { L.$('#stlRot', root).value = b.dataset.rot; reanalyze(); }; });
    } catch (e) {
      if (seq !== riskSeq || !root.isConnected) return;
      box.innerHTML = `<div class="note-box">Baskı riskleri hesaplanamadı: ${L.esc(e.message || String(e))}</div>`;
      const adv = L.$('#stlAdvice', root); if (adv) adv.innerHTML = '<p class="muted small" style="margin:4px 0">Baskı riski ölçülemediği için öneri verilemiyor.</p>';
    }
  };
  let anSeq = null; // son başlatılan hesap; eskisinin sonucu kullanılmaz
  const reanalyze = async () => {
    const sel = L.$('#stlRot', root), apply = L.$('.modal-foot .btn.primary', root), busy = L.$('#stlBusy', root);
    const job = anSeq = anJob.start();
    riskJob.cancel(); riskSeq++;
    // Hesap bitene kadar eski yönün değerleri aktarılmasın
    busy.hidden = false; apply.disabled = true;
    try {
      const r = await L.sys('sys.stlAnalyze', { file: cur.file, filament_id: filamentId, rotate: sel.value, job }, { quiet: true });
      if (anSeq !== job || !root.isConnected) return;
      cur = { ...cur, ...r };
      show(); viewer.redraw();
    } catch (e) {
      if (anSeq !== job || !root.isConnected) return;
      L.toast(e.message || 'Model yeniden hesaplanamadı.', 'error');
      sel.value = cur.analysis.params.rotate || 'none';
    }
    anJob.done(job);
    busy.hidden = true; apply.disabled = false;
    loadRisk();
  };
  L.$('#stlRot', root).value = res.analysis.params.rotate || 'none';
  L.$('#stlRot', root).onchange = reanalyze;
  L.$('#stlHl', root).onchange = (e) => { opt.highlight = e.target.checked; viewer.redraw(); };
  L.$('#stlCal', root).onclick = () => {
    const a = cur.analysis;
    L.form({
      title: 'Dilimleyiciyle kalibrasyon', submit: 'Kalibre et',
      intro: `<p class="muted small" style="margin-top:0">Bu modeli dilimleyicide <b>aynı ayarlarla</b> (${L.num(a.params.layer_mm, 2)} mm katman, %${L.num(a.params.infill_pct)} dolgu) dilimleyin ve sonucu girin. Program tahminini bu sonuca oturtur; düzeltme katsayısı sonraki tüm STL analizlerinde kullanılır.</p>
        <p class="small">Programın tahmini: <b>${L.num(a.part_g + a.support_g, 1)} g</b> toplam, <b>${L.minutes(a.print_minutes)}</b></p>`,
      fields: [
        { name: 'g', label: 'Dilimleyicideki toplam filament', type: 'number', suffix: 'g', col: 'c4', required: true },
        { name: 'h', label: 'Süre (saat)', type: 'number', suffix: 'sa', col: 'c4' },
        { name: 'm', label: '(dakika)', type: 'number', suffix: 'dk', col: 'c4' },
      ],
      onSubmit: async (v) => {
        const mins = (v.h || 0) * 60 + (v.m || 0);
        const est = a.part_g + a.support_g;
        if (!(v.g > 0) || !(mins > 0)) { L.toast('Gram ve süreyi girin.', 'error'); return false; }
        const clamp = (x) => Math.round(Math.min(4, Math.max(0.25, x)) * 1000) / 1000;
        const wf = clamp(a.params.weight_factor * (v.g / est));
        const tf = clamp(a.params.time_factor * (mins / a.print_minutes));
        await L.call('settings.set', { slice_weight_factor: String(wf), slice_time_factor: String(tf) });
        L.state.settings = await L.call('settings.get');
        await reanalyze();
        L.toast(`Kalibre edildi: gramaj ×${L.num(wf, 2)}, süre ×${L.num(tf, 2)}.`, 'success');
      },
    });
  };
  show();
  loadRisk();
});

// Ürün formundaki STL kutusu — montaj ürünleri için birden çok parça.
// Ürün değerleri parçaların toplamıdır: ağırlık, destek ve süre (adetle çarpılarak) toplanır;
// ölçüler en büyük parçadan alınır (yazıcıya sığma kontrolü için önemli olan budur).
L.stlSection = (root, p, ctx) => {
  const parts = (Array.isArray(p.stl_parts) ? p.stl_parts : []).filter((x) => x && x.file && x.analysis)
    .map((x) => ({ file: x.file, name: x.name || 'model.stl', qty: Math.max(1, Number(x.qty) || 1), no_support: !!x.no_support, analysis: x.analysis, color: x.color || null, mesh: null }));
  const box = L.$('#stlBox', root);
  const fil = () => ctx.filaments.find((f) => String(f.id) === String(L.$('[name=filament_id]', root).value)) || null;
  const color = () => (fil() && fil().color_hex) || '#D4A657';
  const FIELDS = { width_mm: 'dims', depth_mm: 'dims', height_mm: 'dims', weight_g: 'weight', support_g: 'support', print_h: 'time', print_m: 'time' };
  const r1 = (x) => Math.round(x * 10) / 10;

  const totals = () => {
    if (!parts.length) return null;
    const t = { width_mm: 0, depth_mm: 0, height_mm: 0, part_g: 0, support_g: 0, print_minutes: 0, volume_cm3: 0, pieces: 0 };
    for (const x of parts) {
      const a = x.analysis;
      t.width_mm = Math.max(t.width_mm, a.width_mm); t.depth_mm = Math.max(t.depth_mm, a.depth_mm); t.height_mm = Math.max(t.height_mm, a.height_mm);
      t.part_g += a.part_g * x.qty; t.support_g += (x.no_support ? 0 : a.support_g) * x.qty;
      t.print_minutes += a.print_minutes * x.qty; t.volume_cm3 += a.volume_cm3 * x.qty; t.pieces += x.qty;
    }
    return { ...t, part_g: r1(t.part_g), support_g: r1(t.support_g), print_minutes: Math.round(t.print_minutes), volume_cm3: Math.round(t.volume_cm3 * 100) / 100 };
  };
  const expected = (t) => (t ? {
    width_mm: t.width_mm, depth_mm: t.depth_mm, height_mm: t.height_mm, weight_g: t.part_g, support_g: t.support_g,
    print_h: Math.floor(t.print_minutes / 60), print_m: t.print_minutes % 60,
  } : null);
  const valOf = (k) => String(L.$(`[name=${k}]`, root).value).trim();
  const numOf = (k) => Number(valOf(k).replace(',', '.'));
  const setVal = (k, v) => { L.$(`[name=${k}]`, root).value = String(v).replace('.', ','); };

  // Alan etiketine "STL" veya "Manuel" işareti
  const tag = (name, kind) => {
    const span = L.$(`[name=${name}]`, root)?.closest('.field')?.querySelector('span');
    if (!span) return;
    span.querySelector('.src-tag')?.remove();
    if (kind) span.insertAdjacentHTML('beforeend', ` <em class="src-tag ${kind}">${kind === 'auto' ? 'STL' : 'Manuel'}</em>`);
  };
  const refreshTags = () => {
    const e = expected(totals());
    for (const k of Object.keys(FIELDS)) tag(k, e ? (Math.abs(numOf(k) - e[k]) < 0.051 ? 'auto' : 'manual') : null);
  };
  Object.keys(FIELDS).forEach((k) => L.$(`[name=${k}]`, root).addEventListener('input', () => { if (parts.length) refreshTags(); }));

  // Parça eklenince/çıkınca/adet değişince: STL'den gelen (veya boş) alanlar yeni toplamla güncellenir,
  // elle değiştirilmiş alanlara dokunulmaz.
  const syncFields = (prevE, only = null) => {
    const e = expected(totals());
    if (!e) return;
    for (const k of Object.keys(FIELDS)) {
      if (only) { if (only[FIELDS[k]]) setVal(k, e[k]); continue; }
      const v = valOf(k);
      const wasAuto = v === '' || (prevE ? Math.abs(numOf(k) - prevE[k]) < 0.051 : Number(numOf(k)) === 0);
      if (wasAuto) setVal(k, e[k]);
    }
  };
  const changed = () => { draw(); refreshTags(); ctx.changed(); };

  const rotName = (a) => (L.STL_ROTATIONS.find((r) => r[0] === (a.params.rotate || 'none')) || [])[1] || '';
  const draw = () => {
    const t = totals();
    const fm = fil();
    if (!parts.length) {
      box.innerHTML = `<div class="stl-drop" id="stlDrop">${L.icon('box')}<div><b>STL, 3MF veya STEP dosyası yükleyin ya da buraya sürükleyin</b>
        <div class="muted small">Montaj ürünlerinde bütün parçaları birlikte seçebilir veya sürükleyebilirsiniz. 3MF ve STEP dosyasındaki bütün nesneler yerleşimleriyle tek parça olarak okunur. Ölçüler, gramaj, destek ihtiyacı, baskı süresi ve ürün görseli modelden otomatik hesaplanır; değerleri elle de girebilirsiniz.</div></div>
        <button class="btn sm" id="stlPick">STL / 3MF / STEP seç</button></div>`;
      L.$('#stlPick', box).onclick = (e) => { e.preventDefault(); importStl(); };
      L.$('#stlDrop', box).onclick = (e) => { if (e.target === e.currentTarget) importStl(); };
    } else {
      box.innerHTML = `<div class="stl-parts">
        ${parts.map((x, i) => {
          const a = x.analysis;
          const stale = fm && a.params.density && Math.abs(L.stlDensity(fm.material) - a.params.density) > 0.005;
          return `<div class="stl-card stl-part" data-pi="${i}">
          <canvas data-mini="${i}" width="340" height="240"></canvas>
          <div style="flex:1;min-width:0">
            <div class="row"><b class="ellipsis stl-name" title="${L.esc(x.name)}">${parts.length > 1 ? `<span class="muted">${i + 1}.</span> ` : ''}${L.esc(x.name)}</b><span class="spacer"></span>
              <label class="stl-qty" title="Bu parçadan üründe kaç adet var">Adet <input type="number" min="1" max="999" step="1" data-pq="${i}" value="${x.qty}"></label>
              <button class="btn sm" data-pcol="${i}" title="Parçalara veya yüzeylere stoktaki filamentlerden renk verin">${L.icon('palette')} Renk ver</button>
              <button class="btn sm" data-pre="${i}" title="Baskı yönünü değiştir, yeniden hesapla">${L.icon('refresh')} Yeniden hesapla</button>
              <button class="btn sm" data-pdown="${i}" title="Model dosyasını bilgisayarınızda istediğiniz yere kaydedin">${L.icon('download')} ${/\.3mf$/i.test(x.file) ? '3MF' : /\.(step|stp)$/i.test(x.file) ? 'STEP' : 'STL'} indir</button>
              <button class="btn sm ghost icon" data-pdel="${i}" title="Bu parçayı kaldır">${L.icon('x')}</button></div>
            <div class="stl-chips">
              <span><em>Ölçü</em>${L.num(a.width_mm, 1)} × ${L.num(a.depth_mm, 1)} × ${L.num(a.height_mm, 1)} mm</span>
              <span><em>Ağırlık</em>${L.num(a.part_g, 1)} g</span>
              <span><em>Destek</em>${x.no_support ? 'desteksiz' : a.needs_support ? L.num(a.support_g, 1) + ' g' : 'yok'}</span>
              <span><em>Süre</em>${L.minutes(a.print_minutes)}</span>
              <span><em>Yön</em>${L.esc(rotName(a))}</span>
            </div>
            ${x.color ? `<div class="stl-chips paint-chips">${x.color.slots.map((s, k) => { const f = ctx.filaments.find((y) => y.id === s.filament_id); return `<span><span class="swatch" style="background:${L.esc((f && f.color_hex) || s.hint || '#ddd')}"></span>${L.esc(f ? (f.color || f.name) : 'seçilmedi')} ${L.num(x.color.grams[k] || 0, 1)} g</span>`; }).join('')}</div>` : ''}
            ${stale && parts.length === 1 ? `<div class="note-box mt-s">Analiz ${L.esc(a.params.material)} için yapıldı, seçili filament ${L.esc(fm.material)}. Gramajı güncellemek için "Yeniden hesapla".</div>` : ''}
            ${a.warnings && a.warnings.length ? `<div class="muted small mt-s stl-warn">${L.icon('alert')} ${L.esc(a.warnings[0])}</div>` : ''}
          </div></div>`;
        }).join('')}
        ${parts.length > 1 && fm && parts.some((x) => x.analysis.params.density && Math.abs(L.stlDensity(fm.material) - x.analysis.params.density) > 0.005)
          ? `<div class="note-box row">Parçaların analizi farklı bir malzeme için yapıldı, seçili filament ${L.esc(fm.material)}.<span class="spacer"></span><button class="btn sm" id="stlReAll">${L.icon('refresh')} Tümünü yeniden hesapla</button></div>` : ''}
        <div class="stl-total row">
          <div><b>${parts.length > 1 ? `Toplam: ${parts.length} parça (${t.pieces} adet baskı)` : 'Tek parça'}</b>
            <div class="stl-chips"><span><em>Ağırlık</em>${L.num(t.part_g, 1)} g</span><span><em>Destek</em>${L.num(t.support_g, 1)} g</span><span><em>Süre</em>${L.minutes(t.print_minutes)}</span><span><em>En büyük parça</em>${L.num(t.width_mm, 1)} × ${L.num(t.depth_mm, 1)} × ${L.num(t.height_mm, 1)} mm</span></div></div>
          <span class="spacer"></span>
          <button class="btn sm" id="stlAdd">${L.icon('plus')} Parça ekle (STL / 3MF / STEP)</button>
        </div>
      </div>`;
      L.$('#stlAdd', box).onclick = (e) => { e.preventDefault(); importStl(); };
      const reAll = L.$('#stlReAll', box);
      if (reAll) reAll.onclick = async (e) => {
        e.preventDefault();
        reAll.disabled = true;
        reAll.textContent = 'Hesaplanıyor…';
        const prevE = expected(totals());
        try {
        for (const x of parts) {
          const r = await L.sys('sys.stlAnalyze', { file: x.file, filament_id: fil()?.id || null, rotate: x.analysis.params.rotate });
          if (!box.isConnected) return;
          x.analysis = r.analysis; x.mesh = r.mesh;
        }
        } catch (_) { changed(); return; } // hata iletisi gösterildi; hesaplanan parçalar ekranda kalır
        syncFields(prevE); changed();
        L.toast('Bütün parçalar seçili filamente göre yeniden hesaplandı.', 'success');
      };
      L.$$('[data-pq]', box).forEach((inp) => { inp.onchange = () => {
        const i = Number(inp.dataset.pq);
        const q = Math.round(Number(inp.value));
        if (!(q >= 1 && q <= 999)) { L.toast('Adet 1 ile 999 arasında olmalı.', 'error'); inp.value = parts[i].qty; return; }
        const prevE = expected(totals());
        parts[i].qty = q; syncFields(prevE); changed();
      }; });
      L.$$('[data-pre]', box).forEach((b) => { b.onclick = (e) => { e.preventDefault(); reopen(Number(b.dataset.pre)); }; });
      L.$$('[data-pcol]', box).forEach((b) => { b.onclick = async (e) => {
        e.preventDefault();
        const x = parts[Number(b.dataset.pcol)];
        b.disabled = true;
        const res = await L.colorDialog(x, { filaments: ctx.filaments, mainFilamentId: fil()?.id || null });
        b.disabled = false;
        if (!res) return;
        x.color = res;
        changed();
        if (ctx.colorsChanged) ctx.colorsChanged(L.paint.totals(parts));
      }; });
      L.$$('[data-pdown]', box).forEach((b) => { b.onclick = async (e) => {
        e.preventDefault();
        const x = parts[Number(b.dataset.pdown)];
        const r = await L.sys('sys.stlExport', { file: x.file, name: x.name });
        if (r) L.toast(r.source === 'arsiv' ? 'Model dosyası kaydedildi (yedek arşivinden alındı).' : 'Model dosyası kaydedildi.', 'success');
      }; });
      L.$$('[data-pdel]', box).forEach((b) => { b.onclick = async (e) => {
        e.preventDefault();
        const i = Number(b.dataset.pdel);
        const last = parts.length === 1;
        if (!await L.confirm(`"${parts[i].name}" parçası üründen kaldırılsın mı?`, { detail: last ? 'Ürüne yazılmış gramaj, süre ve ölçüler olduğu gibi kalır.' : 'STL\'den gelen gramaj, süre ve ölçüler kalan parçalara göre güncellenir; elle değiştirdiğiniz alanlara dokunulmaz.' })) return;
        const prevE = expected(totals());
        parts.splice(i, 1);
        if (parts.length) syncFields(prevE);
        changed();
      }; });
      drawMinis();
    }
    // sürükle-bırak (birden çok dosya olabilir)
    box.ondragover = (e) => { e.preventDefault(); box.classList.add('drag'); };
    box.ondragleave = () => box.classList.remove('drag');
    box.ondrop = (e) => {
      e.preventDefault(); box.classList.remove('drag');
      const files = [...e.dataTransfer.files];
      if (!files.length) return;
      const bad = files.filter((f) => !/\.(stl|3mf|step|stp)$/i.test(f.name));
      if (bad.length) { L.toast(`Yalnızca .stl, .3mf, .step veya .stp dosyası yüklenebilir (${bad.map((f) => f.name).join(', ')}).`, 'error'); return; }
      importStl(files.map((f) => window.lume.pathForFile(f)));
    };
  };
  const drawMinis = async () => {
    for (let i = 0; i < parts.length; i++) {
      const x = parts[i];
      const cv = L.$(`[data-mini="${i}"]`, box);
      if (!cv) continue;
      if (!x.mesh) {
        try { x.mesh = await L.sys('sys.stlThumb', { file: x.file, rotate: x.analysis.params.rotate }, { quiet: true }); } catch (err) {
          const c2 = L.$(`[data-mini="${i}"]`, box);
          if (c2) c2.replaceWith(Object.assign(document.createElement('div'), { className: 'stl-missing muted small', textContent: err.message || 'Model gösterilemedi.' }));
          continue;
        }
      }
      const c3 = L.$(`[data-mini="${i}"]`, box); // bu arada yeniden çizilmiş olabilir
      if (c3) L.stl.draw(c3, x.mesh, { color: color(), inverted: x.analysis.inverted });
    }
  };

  // Tek parça: analiz penceresi açılır (yön, kalibrasyon, aktarılacaklar). index verilirse o parça güncellenir.
  const run = async (res, index = null) => {
    const multi = parts.length + (index === null ? 1 : 0) > 1;
    const out = await L.stlDialog(res, {
      productId: p.id || null,
      filamentId: fil()?.id || null, printerId: Number((L.$('[name=printer_id]', root) || {}).value) || null, color: color(), hasImage: !!ctx.getImage(),
      noSupport: index !== null ? parts[index].no_support : false,
      note: multi ? 'Bu ürün birden çok parçadan oluşuyor: işaretli değerler <b>bütün parçaların toplamı</b> olarak yazılır (ölçüler en büyük parçadan).' : '',
    });
    if (!out) return;
    const prevE = expected(totals());
    const part = { file: out.file, name: out.name || res.name || 'model.stl', qty: index !== null ? parts[index].qty : 1, no_support: !out.apply.support, analysis: out.analysis, color: index !== null && parts[index].file === out.file ? parts[index].color : null, mesh: out.mesh };
    if (index !== null) parts[index] = part; else parts.push(part);
    syncFields(prevE, { dims: out.apply.dims, weight: out.apply.weight, support: true, time: out.apply.time });
    if (out.image) ctx.setImage(out.image);
    changed();
    L.toast(multi ? 'Parça eklendi, toplam değerler ürüne aktarıldı. Kaydetmeyi unutmayın.' : 'STL değerleri ürüne aktarıldı. Kaydetmeyi unutmayın.', 'success');
  };
  // Model işi sürerken kutunun üstünde durum satırı: ne yapıldığı, geçen süre ve vazgeçme.
  // Program bu sırada kullanılabilir. Ürün formu kapanırsa iş durdurulur. Vazgeçilirse veya hata olursa null döner.
  const job = L.modelJob();
  let busyBar = null;
  const withBusy = async (text, fn) => {
    if (busyBar) { L.toast('Önceki model işlemi sürüyor; bitmesini bekleyin veya vazgeçin.', 'info'); return null; }
    const bar = busyBar = Object.assign(document.createElement('div'), { className: 'stl-busybar' });
    bar.innerHTML = `<span class="spin"></span><div><b role="status"></b><div class="muted small"><span data-sec>0 sn</span> · Hesap arka planda yapılıyor, formu doldurmaya devam edebilirsiniz.</div></div><button type="button" class="btn sm">Vazgeç</button>`;
    const label = L.$('b', bar);
    label.textContent = text;
    box.before(bar);
    const t0 = Date.now();
    let stopped = false;
    const stop = () => { stopped = true; job.cancel(); };
    const tick = setInterval(() => {
      L.$('[data-sec]', bar).textContent = `${Math.round((Date.now() - t0) / 1000)} sn`;
      if (!box.isConnected) stop();
    }, 500);
    L.$('button', bar).onclick = stop;
    try {
      const r = await fn(job.start(), { say: (t) => { label.textContent = t; }, stopped: () => stopped });
      return stopped || !box.isConnected ? null : r;
    } catch (e) {
      if (!stopped) L.toast(e.message || 'Model işlemi tamamlanamadı.', 'error');
      return null;
    } finally { clearInterval(tick); bar.remove(); busyBar = null; }
  };
  const importStl = async (paths) => {
    if (busyBar) { L.toast('Önceki model işlemi sürüyor; bitmesini bekleyin veya vazgeçin.', 'info'); return; }
    const list = paths || await L.sys('sys.stlPick');
    if (!list || !list.length) return;
    if (list.length > 60) { L.toast('Bir seferde en fazla 60 model dosyası eklenebilir.', 'error'); return; }
    const nameOf = (s) => String(s).split(/[\\/]/).pop();
    const failed = [];
    const res = await withBusy('Model okunuyor…', async (id, ui) => {
      const out = [];
      for (let i = 0; i < list.length && !ui.stopped(); i++) {
        ui.say(`${list.length > 1 ? `${i + 1} / ${list.length} · ` : ''}${nameOf(list[i])} okunuyor ve hesaplanıyor…`);
        // Bir dosya okunamazsa diğerleri yine eklenir
        try { out.push(await L.sys('sys.stlImport', { path: list[i], filament_id: fil()?.id || null, job: id }, { quiet: true })); } catch (e) { if (!ui.stopped()) failed.push(e.message); }
      }
      return out;
    });
    if (failed.length) L.toast(failed.slice(0, 3).join(' ') + (failed.length > 3 ? ` (ve ${failed.length - 3} dosya daha)` : ''), 'error', 6000);
    if (!res || !res.length) return;
    if (res.length === 1) { await run(res[0]); return; }
    // Birden çok dosya: hepsi varsayılan yönle eklenir; yönü değiştirmek için parçada "Yeniden hesapla".
    const prevE = expected(totals());
    for (const r of res) parts.push({ file: r.file, name: r.name, qty: 1, no_support: false, analysis: r.analysis, mesh: r.mesh });
    syncFields(prevE);
    changed();
    L.toast(`${res.length} parça eklendi; toplam değerler ürüne aktarıldı. Kaydetmeyi unutmayın.`, 'success');
  };
  const reopen = async (i) => {
    const x = parts[i];
    const r = await withBusy(`${x.name} hesaplanıyor…`, (job) => L.sys('sys.stlAnalyze', { file: x.file, filament_id: fil()?.id || null, rotate: x.analysis.params.rotate, job }, { quiet: true }));
    if (!r) return;
    await run({ ...r, name: x.name }, i);
  };
  L.$('[name=filament_id]', root).addEventListener('change', () => { if (parts.length) draw(); });
  draw();
  refreshTags();
  return { get: () => ({ stl_parts: parts.map(({ file, name, qty, no_support, analysis, color }) => ({ file, name, qty, no_support, analysis, color: color || null })) }) };
};

// ------------------------------------------------------------------ müşteri teklifi (PDF)
L.quoteDialog = async () => {
  const products = await L.call('products.list', {});
  if (!products.length) { L.toast('Önce ürün ekleyin.', 'error'); return; }
  const pad = (n) => String(n).padStart(2, '0');
  const d = new Date();
  const today = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (iso, n) => { const x = new Date(iso + 'T12:00:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
  const no = `TKL-${today.replace(/-/g, '')}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  let lines = [];
  let totals = null;
  const m = L.modal({
    title: 'Müşteriye fiyat teklifi', size: 'wide',
    body: `<div class="form-grid">
      <label class="field c6"><span>Müşteri / firma <b>*</b></span><input type="text" id="qCust"></label>
      <label class="field c6"><span>İletişim (telefon, e-posta, Instagram)</span><input type="text" id="qContact"></label>
      <label class="field c4"><span>Geçerlilik (gün)</span><div class="input-suffix"><input type="text" id="qDays" value="7" inputmode="numeric"><em>gün</em></div></label>
      <label class="field c4"><span>Tahmini hazırlık süresi</span><input type="text" id="qLead" placeholder="Örn. 3-5 iş günü"></label>
      <label class="field c4"><span>Kargo ücreti</span><div class="input-suffix"><input type="text" id="qShip" inputmode="decimal" placeholder="0,00"><em>₺</em></div></label>
      <div class="c12 field"><span>Ürünler</span><div class="row"><select id="qProd" style="flex:1"><option value="">— Ürün seçin —</option>${products.map((p) => `<option value="${p.id}">${L.esc(p.name)} · ${L.money(p.price_kurus)}</option>`).join('')}</select><button type="button" class="btn" id="qAdd">${L.icon('plus')} Ekle</button></div>
        <div id="qLines" class="mt-s"></div></div>
      <label class="field c6"><span>Toplam indirim</span><div class="input-suffix"><input type="text" id="qDisc" inputmode="decimal" placeholder="0,00"><em>₺</em></div></label>
      <label class="field c6"><span>Not</span><input type="text" id="qNote" placeholder="Örn. kişiye özel isim baskısı dahildir"></label>
    </div><div id="qTot" class="mt-s"></div>`,
    actions: [
      { label: 'Vazgeç' },
      { label: `${L.icon('cart')} Siparişe dönüştür`, cls: 'ghost', onClick: (root, close) => {
        if (!lines.length) { L.toast('Önce ürün ekleyin.', 'error'); return false; }
        const name = L.$('#qCust', root).value.trim().split(/\s+/);
        L.state.cart = { client_ref: L.uuid(), items: lines.map((l) => ({ ...l, key: L.uuid() })), customer: { first_name: name[0] || '', last_name: name.slice(1).join(' ') }, customer_id: null,
          extras: { order_discount_kurus: money('#qDisc'), shipping_kurus: money('#qShip'), extra_kurus: 0, extra_label: '' }, due_date: '', priority: 'normal', note: `Teklif ${no}`, status: 'alindi', pay: { amount_kurus: 0, method: 'Havale/EFT', account_id: null } };
        close(); L.go('#/yeni-siparis'); L.toast('Teklif sepete aktarıldı; alıcı bilgilerini tamamlayıp oluşturun.', 'success');
        return false;
      } },
      { label: `${L.icon('printer')} Yazdır`, onClick: (root) => { out(root, false); return false; } },
      { label: `${L.icon('file')} PDF kaydet`, cls: 'primary', onClick: (root) => { out(root, true); return false; } },
    ],
  });
  const root = m.root;
  const money = (sel) => { const v = L.parseMoney(L.$(sel, root).value); return Number.isNaN(v) || !v ? 0 : v; };
  const draw = () => {
    L.$('#qLines', root).innerHTML = lines.length ? lines.map((l, i) => `<div class="row" data-ql="${i}" style="margin-bottom:6px">
      <div style="flex:2"><b>${L.esc(l.name)}</b>${l.variants.length ? `<select data-qf="variant" style="margin-top:4px"><option value="">Ana ürün</option>${l.variants.map((v) => `<option value="${v.id}" ${v.id === l.variant_id ? 'selected' : ''}>${L.esc(v.name)}</option>`).join('')}</select>` : ''}</div>
      <div class="input-suffix" style="width:90px"><input type="text" data-qf="qty" value="${l.qty}" inputmode="numeric"><em>ad.</em></div>
      <div class="input-suffix" style="width:130px"><input type="text" data-qf="price" value="${L.kurusToInput(l.unit_price_kurus)}" inputmode="decimal"><em>₺</em></div>
      <input type="text" data-qf="note" value="${L.esc(l.note || '')}" placeholder="Açıklama" style="flex:1.5">
      <button type="button" class="btn ghost icon" data-qrm="${i}">${L.icon('x')}</button></div>`).join('') : '<div class="muted small">Henüz ürün eklenmedi.</div>';
    L.$$('[data-ql]', root).forEach((row) => {
      const l = lines[Number(row.dataset.ql)];
      const vs = L.$('[data-qf=variant]', row);
      if (vs) vs.onchange = () => { const v = l.variants.find((x) => x.id === Number(vs.value)); l.variant_id = v ? v.id : null; l.variant_name = v ? v.name : null; l.unit_price_kurus = v && v.price_kurus !== null ? v.price_kurus : l.base_price; draw(); };
      L.$('[data-qf=qty]', row).onchange = (e) => { const q = parseInt(e.target.value, 10); l.qty = q > 0 ? q : 1; draw(); };
      L.$('[data-qf=price]', row).onchange = (e) => { const v = L.parseMoney(e.target.value); if (!Number.isNaN(v) && v !== null) l.unit_price_kurus = v; draw(); };
      L.$('[data-qf=note]', row).oninput = (e) => { l.note = e.target.value; };
    });
    L.$$('[data-qrm]', root).forEach((b) => { b.onclick = () => { lines.splice(Number(b.dataset.qrm), 1); draw(); }; });
    refresh();
  };
  const refresh = L.debounce(async () => {
    if (!lines.length) { totals = null; L.$('#qTot', root).innerHTML = ''; return; }
    try {
      totals = await L.call('orders.cartTotals', { items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty, unit_price_kurus: l.unit_price_kurus, discount_kurus: 0 })), order_discount_kurus: money('#qDisc'), shipping_kurus: money('#qShip') }, { quiet: true });
      L.$('#qTot', root).innerHTML = `<div class="sum-row total"><span>Teklif toplamı</span><span>${L.money(totals.total_kurus)}</span></div><div class="profit-box"><div class="sum-row"><span>Tahmini kâr (müşteriye gösterilmez)</span><b class="${totals.profit_kurus >= 0 ? 'pos' : 'neg'}">${L.money(totals.profit_kurus)} (${L.pct(totals.margin)})</b></div></div>`;
    } catch (e) { totals = null; L.$('#qTot', root).innerHTML = `<div class="note-box">${L.esc(e.message)}</div>`; }
  }, 150);
  L.$('#qAdd', root).onclick = () => {
    const p = products.find((x) => x.id === Number(L.$('#qProd', root).value));
    if (!p) return;
    lines.push({ product_id: p.id, name: p.name, variants: p.variants || [], variant_id: null, variant_name: null, qty: 1, unit_price_kurus: p.price_kurus, base_price: p.price_kurus, discount_kurus: 0, note: '', unit_cost_kurus: p.unit_cost_kurus, weight_g: p.weight_g + p.support_g + p.waste_g, print_minutes: p.print_minutes, image: p.image ? L.imgUrl(p.image) : null });
    L.$('#qProd', root).value = '';
    draw();
  };
  ['#qDisc', '#qShip'].forEach((s) => { L.$(s, root).onchange = refresh; });
  const out = async (r, pdf) => {
    const cust = L.$('#qCust', r).value.trim();
    if (!cust) { L.toast('Müşteri adını girin.', 'error'); return; }
    if (!lines.length) { L.toast('Önce ürün ekleyin.', 'error'); return; }
    totals = await L.call('orders.cartTotals', { items: lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty, unit_price_kurus: l.unit_price_kurus, discount_kurus: 0 })), order_discount_kurus: money('#qDisc'), shipping_kurus: money('#qShip') });
    const days = Math.max(1, parseInt(L.$('#qDays', r).value, 10) || 7);
    const q = { no, date: today, valid_until: addDays(today, days), customer: cust, contact: L.$('#qContact', r).value.trim(), lead: L.$('#qLead', r).value.trim(), note: L.$('#qNote', r).value.trim(), items: lines, t: totals };
    await L.print.run(L.print.quote(q), { pdf, filename: `Teklif-${no}-${cust.replace(/[^\p{L}\p{N}]+/gu, '-')}` });
  };
  draw();
};

// ---- Dilimlenmiş dosya (G-code / .gcode.3mf) içe aktarma penceresi
// Dilimleyicideki her filament stoktaki bir filamente eşlenir (tür + en yakın renk), rolü seçilir (ana / renk / destek).
L.slicedDialog = (res, { filaments, hasImage }) => new Promise((resolve) => {
  let done = false;
  const pool = filaments.filter((f) => L.filamentInStock(f)).sort(L.filamentSort);
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const rgb = (h) => { const m = /^#?([0-9a-f]{6})/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const dist = (a, b) => { const x = rgb(a); const y = rgb(b); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) : 200; };
  const match = (sf) => {
    let best = null; let bestS = Infinity;
    for (const f of pool) {
      let s = dist(sf.color, f.color_hex);
      const ft = norm(f.material); const st = norm(sf.type);
      if (st && ft !== st) s += ft.startsWith(st) || st.startsWith(ft) ? 60 : 400;
      if (f.feature && sf.name && String(sf.name).toLowerCase().includes(String(f.feature).toLowerCase())) s -= 40;
      if (f.brand && (sf.vendor || sf.name) && String(sf.vendor || sf.name).toLowerCase().includes(String(f.brand).toLowerCase())) s -= 15;
      if (s < bestS) { bestS = s; best = f; }
    }
    return best;
  };
  const S = (pl) => pl.settings || res.settings || {};
  const plates = res.plates;
  let pi = 0;
  const roles = (pl) => {
    const used = pl.filaments.filter((f) => f.grams > 0);
    const out = new Map();
    const sup = used.length > 1 ? used.filter((f) => f.support) : [];
    const rest = used.filter((f) => !sup.includes(f));
    const main = rest.slice().sort((a, b) => b.grams - a.grams)[0];
    used.forEach((f) => out.set(f.index, f === main ? 'ana' : sup.includes(f) ? 'destek' : 'renk'));
    return out;
  };
  const info = (pl) => {
    const s = S(pl);
    return [res.generator, res.printer, s.layer_mm ? `${L.num(s.layer_mm, 2)} mm katman` : '', s.infill ? `%${String(s.infill).replace('%', '').trim()} dolgu` : '',
      s.nozzle_mm ? `${L.num(s.nozzle_mm, 1)} mm nozul` : '', s.support === true ? 'destek açık' : s.support === false ? 'destek kapalı' : ''].filter(Boolean);
  };
  const body = (pl) => {
    const rl = roles(pl);
    const used = pl.filaments.filter((f) => f.grams > 0);
    return `<div class="grid g-2-1">
      <div>
        ${plates.length > 1 ? `<label class="field"><span>Plaka</span><select id="slPlate">${plates.map((x, i) => `<option value="${i}" ${i === pi ? 'selected' : ''}>Plaka ${x.index} — ${L.minutes(x.minutes || 0)}, ${L.num(x.total_g, 1)} g</option>`).join('')}</select></label>` : ''}
        <div class="sliced-sum">
          <span><em>Baskı süresi</em><b>${pl.minutes ? L.minutes(pl.minutes) : '—'}</b></span>
          <span><em>Toplam filament</em><b>${L.num(pl.total_g, 1)} g</b></span>
          <span><em>Tabladaki parça</em><b>${pl.objects || '—'}</b></span>
          ${pl.wipe_g ? `<span><em>Purge kulesi</em><b>${L.num(pl.wipe_g, 1)} g</b></span>` : ''}
        </div>
        <p class="muted small" style="margin:6px 0 10px">${L.esc(info(pl).join(' · '))}</p>
        <div class="section-title" style="margin-top:0">Filamentler <span class="muted small">— stoktaki karşılığını ve rolünü kontrol edin</span></div>
        <div class="sliced-fils">${used.map((f) => { const m = match(f); return `<div class="row mat-row" data-slrow="${f.index}" data-g="${f.grams}">
          <span class="swatch" style="background:${L.esc(f.color || '#ddd')}" title="Dilimleyicideki renk"></span>
          <div style="flex:2;min-width:0"><b>${L.num(f.grams, 1)} g</b> <span class="muted small">${L.esc([`#${f.index}`, f.type, f.name].filter(Boolean).join(' · '))}</span></div>
          <select data-sl="fil" style="flex:3"><option value="">— Stoktaki filamenti seçin —</option>${pool.map((x) => `<option value="${x.id}" ${m && m.id === x.id ? 'selected' : ''}>${L.esc(L.filamentLabel(x))} (${L.grams(x.stock_g)})</option>`).join('')}</select>
          <select data-sl="role" style="flex:1.3"><option value="ana" ${rl.get(f.index) === 'ana' ? 'selected' : ''}>Ana filament</option><option value="renk" ${rl.get(f.index) === 'renk' ? 'selected' : ''}>Ek renk</option><option value="destek" ${rl.get(f.index) === 'destek' ? 'selected' : ''}>Destek malzemesi</option></select></div>`; }).join('')}</div>
        ${used.length ? '' : '<div class="note-box">Bu plakada gram bilgisi yok.</div>'}
        ${pool.length ? '' : '<div class="note-box mt-s">Stokta filament yok. Önce Filament ve stok sayfasından filament ekleyin.</div>'}
        <p class="muted small" style="margin:8px 0 0">Gramlara dilimleyicinin hesapladığı her şey dahildir (destek, purge/renk değişimi). Destek ana filamentle basılıyorsa dilimleyici onu ayrı vermez; ürün ağırlığına dahil olur.</p>
      </div>
      <div>
        ${pl.thumbnail ? `<div class="sliced-thumb"><img src="${pl.thumbnail}" alt=""></div>` : ''}
        <label class="field"><span>Bu plakada kaç adet ürün var?</span><div class="input-suffix"><input type="text" inputmode="numeric" id="slQty" value="${pl.objects || 1}"><em>adet</em></div></label>
        <p class="muted small" style="margin:-4px 0 8px">Süre ve gramlar bu sayıya bölünerek ürün başına yazılır.</p>
        <div class="stl-apply">
          <label class="check"><input type="checkbox" data-ap="grams" checked> Filamentler ve gramlar</label>
          <label class="check"><input type="checkbox" data-ap="time" ${pl.minutes ? 'checked' : 'disabled'}> Baskı süresi</label>
          <label class="check"><input type="checkbox" data-ap="image" ${pl.thumbnail && !hasImage ? 'checked' : ''} ${pl.thumbnail ? '' : 'disabled'}> Dilimleyici görselini ürün görseli yap${hasImage ? ' <span class="muted small">(mevcut görselin yerine geçer)</span>' : ''}</label>
          <label class="check"><input type="checkbox" data-ap="height" checked> Yükseklik boşsa doldur</label>
          <label class="check"><input type="checkbox" data-ap="notes" checked> Dilimleme ayarlarını notlara yaz</label>
        </div>
      </div></div>`;
  };
  const m = L.modal({
    title: `Dilimlenmiş dosya — ${L.esc(res.file || '')}`, size: 'xwide',
    onClose: () => { if (!done) resolve(null); },
    body: '<div id="slBody"></div>',
    actions: [{ label: 'Vazgeç' }, { label: `${L.icon('check')} Ürüne aktar`, cls: 'primary', onClick: async (root) => {
      const pl = plates[pi];
      const apply = {};
      L.$$('[data-ap]', root).forEach((c) => { apply[c.dataset.ap] = c.checked && !c.disabled; });
      const qty = Math.round(L.parseNum(L.$('#slQty', root).value));
      if (!(qty >= 1)) throw new Error('Adet en az 1 olmalı.');
      const rows = L.$$('[data-slrow]', root).map((r) => ({ filament_id: Number(L.$('[data-sl=fil]', r).value) || null, grams: Number(r.dataset.g), role: L.$('[data-sl=role]', r).value }));
      if (apply.grams) {
        if (!rows.length) throw new Error('Bu plakada gram bilgisi yok; "Filamentler ve gramlar" seçeneğini kaldırın.');
        if (rows.some((x) => !x.filament_id)) throw new Error('Her filament için stoktaki karşılığını seçin.');
        const anas = rows.filter((x) => x.role === 'ana');
        if (anas.length !== 1) throw new Error('Tam olarak bir filamenti "Ana filament" seçin.');
      }
      let image = null;
      if (apply.image && pl.thumbnail) image = await L.sys('sys.saveImageData', { dataUrl: pl.thumbnail });
      const s = S(pl);
      const note = `Dilimleyici: ${res.file}${info(pl).length ? ' — ' + info(pl).join(', ') : ''}${qty > 1 ? `, tablada ${qty} adet` : ''}${pl.minutes ? `, plaka ${L.minutes(pl.minutes)}` : ''}`;
      done = true;
      resolve({ qty, rows, minutes: pl.minutes || 0, height_mm: s.height_mm || null, apply, image, note });
    } }],
  });
  const root = m.root;
  const draw = () => {
    L.$('#slBody', root).innerHTML = body(plates[pi]);
    const ps = L.$('#slPlate', root);
    if (ps) ps.onchange = () => { pi = Number(ps.value); draw(); };
    L.$$('[data-slrow] [data-sl=fil]', root).forEach((sel) => { sel.onchange = () => {
      const f = filaments.find((x) => String(x.id) === sel.value);
      sel.title = f ? L.filamentLabel(f) : '';
    }; });
    // Tek ana filament: biri "ana" yapılınca önceki ana "ek renk" olur
    L.$$('[data-slrow] [data-sl=role]', root).forEach((sel) => { sel.onchange = () => {
      if (sel.value !== 'ana') return;
      L.$$('[data-slrow] [data-sl=role]', root).forEach((o) => { if (o !== sel && o.value === 'ana') o.value = 'renk'; });
    }; });
  };
  draw();
});