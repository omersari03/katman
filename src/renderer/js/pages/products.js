'use strict';
// Ürün kataloğu + maliyet hesaplama formu.
L.pages.urunler = async (view, params) => {
  const f = L.state.productFilters || (L.state.productFilters = { search: '', category_id: '', includeInactive: false });
  const ask = () => L.call('products.list', { search: f.search, category_id: f.category_id ? Number(f.category_id) : null, includeInactive: f.includeInactive });
  const [categories, first] = await Promise.all([L.call('categories.list'), ask()]);
  view.innerHTML = `
  <div class="page-head"><div><h1>Ürünler</h1><div class="sub">Katalog, fiyat ve otomatik maliyet hesabı</div></div>
    <div class="actions"><button class="btn" id="quote">${L.icon('file')} Teklif hazırla</button><button class="btn" id="cats">${L.icon('layers')} Kategoriler</button><button class="btn primary" id="newP">${L.icon('plus')} Yeni ürün</button></div></div>
  <div class="card" style="padding:14px 16px;margin-bottom:14px"><div class="filters" style="margin:0">
    <label class="field" style="flex:1;min-width:220px"><span>Ara</span><input type="search" id="pq" value="${L.esc(f.search)}" placeholder="Ürün adı, kodu, SKU veya barkod"></label>
    <label class="field"><span>Kategori</span><select id="pc"><option value="">Tümü</option>${categories.map((c) => `<option value="${c.id}">${L.esc(c.name)}</option>`).join('')}</select></label>
    <label class="check" style="padding-bottom:9px"><input type="checkbox" id="pi" ${f.includeInactive ? 'checked' : ''}> Pasif ürünleri göster</label></div></div>
  <div id="pt"></div>`;
  L.$('#pc', view).value = f.category_id;
  // Dosyadaki ürünleri ayrı satılan kayıtta tek değer yerine en küçük – en büyük
  const of = (p, get, one, fmt) => (p.separate && L.plateItems(p).length ? L.minMax(L.plateItems(p).map(get), fmt) : fmt(one));
  const show = (rows) => {
    L.table(L.$('#pt', view), {
      id: 'products', rows, onRow: (p) => L.editProduct(p.id, load),
      card: (p) => `${L.prodImg(p.image, 'lg')}<div class="li-main">
        <div class="li-top"><b>${L.esc(p.name)}</b><b class="nowrap">${of(p, (v) => v.price_kurus ?? p.price_kurus, p.price_kurus, L.money)}</b></div>
        <div class="li-sub">${L.esc([p.code, p.category_name].filter(Boolean).join(' · '))}</div>
        <div class="li-sub">${of(p, (v) => v.weight_g, p.weight_g + p.support_g + p.waste_g, (x) => `${L.num(x, 1)} g`)} · ${of(p, (v) => v.print_minutes, p.print_minutes, L.minutes)}</div>
        <div class="li-tags"><span class="pill nodot" style="--c:${p.analysis.margin < 0 ? 'var(--red)' : p.analysis.margin < 20 ? 'var(--orange)' : 'var(--green)'}">Kâr ${L.pct(p.analysis.margin)}</span>${p.active ? '' : '<span class="pill nodot" style="--c:var(--slate)">Pasif</span>'}${p.stock_qty ? `<span class="small muted">Rafta ${p.stock_qty}</span>` : ''}${p.sold_qty ? `<span class="small muted">${p.sold_qty} satıldı</span>` : ''}</div></div>`,
      empty: 'Henüz ürün yok. "Yeni ürün" ile ekleyin.',
      columns: [
        { key: 'name', label: 'Ürün', render: (p) => `<div class="row">${p.image ? `<img class="thumb" src="${L.imgUrl(p.image)}">` : `<span class="thumb">${L.initial(p.name)}</span>`}<div><b>${L.esc(p.name)}</b>${p.active ? '' : ' <span class="pill nodot" style="--c:var(--slate)">Pasif</span>'}<div class="muted small">${L.esc(p.code)}${p.sku ? ' · ' + L.esc(p.sku) : ''}${p.separate ? ` · dosyada ${L.plateItems(p).length} ürün` : p.variants.length ? ` · ${p.variants.length} varyasyon` : ''}</div>${p.barcode ? `<div class="code-line"><span>${L.esc(p.barcode)}</span>${L.barcode.copyButton(p.barcode)}</div>` : ''}</div></div>` },
        { key: 'category_name', label: 'Kategori', render: (p) => L.esc(p.category_name || '—') },
        { key: 'weight_g', label: 'Gramaj', cls: 'n', render: (p) => of(p, (v) => v.weight_g, p.weight_g + p.support_g + p.waste_g, (x) => `${L.num(x, 1)} g`) },
        { key: 'print_minutes', label: 'Baskı', cls: 'n', render: (p) => of(p, (v) => v.print_minutes, p.print_minutes, L.minutes) },
        { key: 'price_kurus', label: 'Satış fiyatı', cls: 'n', render: (p) => `<b>${of(p, (v) => v.price_kurus ?? p.price_kurus, p.price_kurus, L.money)}</b>` },
        { key: 'unit_cost_kurus', label: 'Maliyet', cls: 'n', render: (p) => `${of(p, (v) => v.unit_cost_kurus, p.unit_cost_kurus, L.money)}${p.cost_mode === 'manual' ? ' <span class="muted small">(manuel)</span>' : ''}` },
        { key: 'margin', label: 'Kâr marjı', cls: 'n', sort: (p) => p.analysis.margin, render: (p) => `<span class="pill nodot" style="--c:${p.analysis.margin < 0 ? 'var(--red)' : p.analysis.margin < 20 ? 'var(--orange)' : 'var(--green)'}">${L.pct(p.analysis.margin)}</span>` },
        { key: 'stock_qty', label: 'Raf', cls: 'n', render: (p) => (p.stock_qty ? `<b>${p.stock_qty}</b> <span class="muted small">adet</span>` : '<span class="muted">—</span>') },
        { key: 'sold_qty', label: 'Satılan', cls: 'n' },
      ],
    });
  };
  const load = L.latest(ask, show);
  L.$('#pq', view).oninput = L.debounce((e) => { f.search = e.target.value; load(); });
  L.$('#pc', view).onchange = (e) => { f.category_id = e.target.value; load(); };
  L.$('#pi', view).onchange = (e) => { f.includeInactive = e.target.checked; load(); };
  L.$('#newP', view).onclick = () => L.editProduct(null, load);
  L.$('#cats', view).onclick = () => L.manageCategories(() => L.render());
  L.$('#quote', view).onclick = () => L.quoteDialog();
  L.barcode.bind(L.$('#pt', view));
  show(first);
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
  const [categories, filaments, printers, hist, saved] = await Promise.all([L.call('categories.list'), L.call('filaments.list', { includeInactive: true }), L.call('printers.list', { includeInactive: true }),
    id ? L.call('products.printHistory', { product_id: id }) : null, id ? L.call('products.get', id) : null]);
  const s = L.state.settings;
  let p = saved || {
    name: '', price_kurus: 0, cost_mode: 'auto', weight_g: '', support_g: '', waste_g: '', print_minutes: 0, labor_minutes: Number(s.default_labor_minutes) || 0,
    extras_kurus: Number(s.default_extras_kurus) || 0, packaging_kurus: Number(s.default_packaging_kurus) || 0, power_w: null, fail_rate: null, active: 1, variants: [], category_id: null, filament_id: null,
  };
  let image = p.image || null;
  let sliced = p.sliced || null; // dilimlenmiş dosyadan okunan ve sonradan düzenlenebilen kayıt
  let variants = (p.variants || []).map((v) => ({ ...v }));
  // Varyasyon listesi: yalnızca stoktaki aktif filamentler (+ zaten seçili olanlar), marka/özellik/renk ile.
  const varSelIds = new Set((p.variants || []).map((v) => v.filament_id).filter(Boolean));
  const filOpts = [['', '— Seçilmedi —'], ...filaments.filter((x) => L.filamentInStock(x) || varSelIds.has(x.id))
    .sort(L.filamentSort).map((x) => [x.id, `${L.filamentLabel(x)}${L.filamentInStock(x) ? '' : ' (stokta yok)'}`])];
  const filPick = L.filamentPicker(filaments, p.filament_id);
  const tab = (k, label) => `<button data-tab="${k}" class="${k === 'genel' ? 'on' : ''}">${label}</button>`;
  const calc = L.calc.group(id || null); // bu ürünün arka plandaki dilimleme işleri
  let unlisten = () => {};
  const taken = []; // Bambu Studio'dan bu forma alınan kayıtlar (bambu.js); ürün kaydedilince kesinleşir
  let stored = false;
  const m = L.modal({
    title: id ? p.name : 'Yeni ürün', size: 'xwide', onClose: () => { unlisten(); calc.leave(); if (L.state.productForm === self) L.state.productForm = null; taken.forEach((t) => t.done(stored && t.ok)); if (after) after(); },
    body: `
    ${id ? `<div class="tabs">${tab('genel', 'Ürün bilgileri')}${tab('raf', `Raf stoğu${(p.stock || []).reduce((a, x) => a + x.qty, 0) ? ' (' + p.stock.reduce((a, x) => a + x.qty, 0) + ')' : ''}`)}${tab('baski', `Baskı geçmişi${hist.stats.total ? ` (${hist.stats.total})` : ''}`)}${tab('satis', 'Satış geçmişi')}${tab('maliyet', 'Fiyat/maliyet geçmişi')}</div>` : ''}
    <div data-pane="genel"><div class="grid g-2-1">
      <div>
        <div class="form-grid">
          <div class="c3"><div id="imgBox" class="prod-card" style="cursor:pointer"><div class="img" id="imgPrev"></div><div class="body small muted" style="text-align:center">Görsel seç</div></div><button type="button" class="btn sm ghost" id="imgDown" style="width:100%;justify-content:center;margin-top:6px" hidden>${L.icon('download')} Görseli indir</button></div>
          <div class="c9"><div class="form-grid">
            ${L.fieldHtml({ name: 'name', label: 'Ürün adı', value: p.name, required: true, col: 'c8' })}
            ${L.fieldHtml({ name: 'sku', label: 'Stok kodu (SKU)', value: p.sku || '', placeholder: 'Otomatik verilir', col: 'c4' })}
            <div class="field c12"><span>Barkod</span>
              <div class="code-box">${L.barcode.input('name="barcode" aria-label="Barkod"', p.barcode, 'Kopyala')}${id ? `<button type="button" class="btn sm" id="codeLabel" title="Barkod etiketi yazdır">${L.icon('printer')} Etiket</button>` : ''}</div>
              <div class="code-parts" id="codeParts"></div><small id="codeHelp"></small></div>
            ${L.fieldHtml({ name: 'category_id', label: 'Kategori', type: 'select', options: [['', '—'], ...categories.filter((c) => c.active || c.id === p.category_id).map((c) => [c.id, c.name])], value: p.category_id || '', col: 'c4' })}
            ${L.fieldHtml({ name: 'price_kurus', label: 'Satış fiyatı', type: 'money', value: p.price_kurus, col: 'c4', required: true })}
            <div class="c4" style="display:flex;flex-direction:column;gap:6px;justify-content:flex-end">${L.fieldHtml({ name: 'active', label: 'Satışta (aktif)', type: 'check', value: p.active })}${L.fieldHtml({ name: 'personalized', label: 'Kişiye özel ürün', type: 'check', value: p.personalized })}</div>
          </div></div>
          ${L.fieldHtml({ name: 'description', label: 'Açıklama', type: 'textarea', value: p.description || '' })}
        </div>
        <div class="section-title">Dosyalar</div>
        <div class="file-zone" id="fileZone"><div class="calc-host"></div><div id="fileBar"></div><div id="stlBox"></div><div id="slicedBox"></div></div>
        <div class="section-title" id="varTitle"></div>
        <p class="muted small" id="varHelp" style="margin-top:-4px"></p>
        <div id="varList"></div><button type="button" class="btn sm mt-s" id="addVar">${L.icon('plus')} Varyasyon ekle</button>
        <div class="section-title">Üretim bilgileri</div>
        <div class="info-box small" id="sepNote" style="margin-bottom:10px" hidden>Gram, süre, renk ve ölçüler her ürünün kendi tablasından gelir. Aşağıdakiler bu dosyadaki bütün ürünler için geçerlidir.</div>
        <div class="form-grid">
          ${filPick.html}
          <div class="c12 field mat-box" id="matBox"><span>Ek renkler ve destek malzemesi <em class="muted small">— tek baskıda birden çok renk/filament (AMS, MMU) veya farklı malzemeden destek</em></span>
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
        if (stlSec.busy() && !(await L.confirm('Dosya hâlâ okunuyor. Beklemeden kaydedilsin mi?', { ok: 'Beklemeden kaydet', detail: 'Okunması bitmeyen dosya ürüne eklenmez.' }))) return false;
        try { filApi.check(); } catch (e) { if (genel) genel.click(); filApi.check(); } // başka sekmedeyse önce formu göster
        const data = collect(root);
        // Pazar yerleri ürünü barkoduyla tanır: verilmiş barkod sorulmadan değişmez
        const lost = [[p.barcode, data.barcode], ...p.variants.map((v) => [v.barcode, (data.variants.find((x) => x.id === v.id) || {}).barcode])].filter(([a, b]) => id && a && b !== undefined && a !== b.trim());
        if (lost.length && !(await L.confirm(lost.length > 1 ? `${lost.length} barkod değişecek. Kaydedilsin mi?` : 'Barkod değişecek. Kaydedilsin mi?', { ok: 'Değiştir ve kaydet', detail: `Eski barkod: ${lost.map(([a]) => a).join(', ')}. Bu kodu Trendyol'a veya başka bir siteye verdiyseniz oradaki ürünle eşleşmez.` }))) return false;
        const waiting = calc.pending();
        const kept = await L.call('products.save', data);
        stored = true;
        await calc.saved(kept);
        L.toast(waiting ? 'Ürün kaydedildi. Bambu Studio hesabı arka planda sürüyor; bitince gram ve süre ürüne yazılacak.' : id ? 'Ürün kaydedildi.' : `Ürün kaydedildi. Barkodu: ${kept.barcode}`, 'success', waiting || !id ? 6000 : 3800);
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
    out.sliced = sliced;
    out.materials = L.$$('[data-mrow]', r).map((row) => {
      const fid = L.$('[data-mf=fil]', row).value;
      const g = L.parseNum(L.$('[data-mf=g]', row).value);
      return { filament_id: fid ? Number(fid) : null, grams: Number.isNaN(g) ? '' : g, role: L.$('[data-mf=role]', row).value };
    }).filter((x) => x.filament_id || x.grams);
    out.variants = L.$$('[data-vrow]', r).map((row) => {
      const price = L.parseMoney(L.$('[data-vf=price]', row).value);
      if (Number.isNaN(price)) throw new Error('Varyasyon fiyatı geçersiz.');
      return { id: row.dataset.vid ? Number(row.dataset.vid) : null, name: L.$('[data-vf=name]', row).value, price_kurus: price, filament_id: L.$('[data-vf=fil]', row).value ? Number(L.$('[data-vf=fil]', row).value) : null, materials: vMats(row), plate: Number(row.dataset.plate) || null, barcode: L.$('[data-vf=barcode]', row).value };
    }).filter((x) => x.name.trim());
    return out;
  };

  // görsel
  const drawImg = () => { L.$('#imgPrev', root).innerHTML = image ? `<img src="${L.imgUrl(image)}">` : L.icon('image'); L.$('#imgDown', root).hidden = !image; };
  L.$('#imgDown', root).onclick = () => L.downloadImage(image, L.$('[name=name]', root).value.trim() || 'ürün görseli');
  L.$('#imgBox', root).onclick = async () => { const n = await L.sys('sys.chooseImage'); if (n) { image = n; drawImg(); } };
  drawImg();

  // 3B modeller
  stlSec = L.stlSection(root, p, { filaments, calc, productId: id || null, plates: () => sliced, modelChanged: (x) => plateFromModel(x), filesChanged: () => { drawFileBar(); drawSliced(); }, getImage: () => image, setImage: (n) => { image = n; drawImg(); }, changed: () => preview(),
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
  const matIds = new Set([...mats, ...((sliced && sliced.map) || [])].map((x) => x.filament_id));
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

  // ---- Tablalar: her tablanın süresi ve renkleri ürünle saklanır, istendiğinde dosya olmadan yeniden düzenlenir.
  // sliced.mode: 'ayri' → her tabla kendi başına satılan ve üretilen ürün (varyasyon.plate) · 'parca' → tablalar tek ürünün parçaları
  const r2 = (x) => Math.round(x * 100) / 100;
  const num = (n) => L.parseNum(L.$(`[name=${n}]`, root).value) || 0;
  const put = (n, val) => { const el = L.$(`[name=${n}]`, root); if (el) el.value = String(val).replace('.', ','); };
  const isSep = () => L.slicedSeparate(sliced);
  const pickedPlates = () => sliced.plates.filter((x) => sliced.picked.includes(x.index));
  const formTotals = () => ({ grams: num('weight_g') + num('support_g') + num('waste_g'), minutes: Math.round(num('print_h') * 60 + num('print_m')) });
  const mainFil = () => filaments.find((f) => f.id === Number(L.$('[name=filament_id]', root).value)) || null;
  // Dosyasız başlangıç: formdaki filament, ek renk, gram ve süre tek tabla olarak açılır
  const manualSource = () => {
    const extra = mats.map((x) => ({ filament_id: x.filament_id, role: x.role, grams: L.parseNum(String(x.grams)) || 0 })).filter((x) => x.filament_id && x.grams > 0);
    const f = formTotals();
    const main = { filament_id: (mainFil() || {}).id || null, role: 'ana', grams: Math.max(0, r2(f.grams - extra.reduce((a, x) => a + x.grams, 0))) };
    const rows = [main, ...extra].map((x, i) => ({ ...x, index: i + 1 }));
    const total = r2(rows.reduce((a, x) => a + x.grams, 0));
    return {
      file: null, files: [], generator: null, printer: null, unsliced: [], picked: [1], qty: 1, img: null, map: rows.map(({ index, filament_id, role }) => ({ index, filament_id, role })),
      plates: [{ index: 1, name: null, manual: true, minutes: f.minutes, minutes0: f.minutes, total_g: total, total0: total, objects: null, wipe_g: null, image: null, settings: {}, filaments: rows.map((x) => ({ index: x.index, grams: x.grams, grams0: x.grams, type: null, name: null, vendor: null, color: null, support: x.role === 'destek' })) }],
    };
  };
  const stem = L.fileStem;
  const modelPlate = (x) => L.modelPlate(x, mainFil());
  const guessPlates = (r) => L.guessPlates(r, mainFil());
  // Modelin yönü veya hesabı değişince ona bağlı tabla da yenilenir
  const plateFromModel = (x) => {
    const pl = sliced && sliced.plates.find((y) => y.model === x.file);
    if (!pl) return;
    syncVars();
    const n = modelPlate({ ...x, mesh: null }).plates[0];
    const parts = L.slicedSplit(n.total_g, pl.filaments.map((f) => f.grams));
    pl.filaments.forEach((f, i) => { f.grams = f.grams0 = parts[i]; });
    Object.assign(pl, { minutes: n.minutes, minutes0: n.minutes, total_g: n.total_g, total0: n.total_g, dims: n.dims, source: n.source, calc: n.calc });
    totalsToForm(); drawSliced(); drawVars(); preview();
  };
  // Tabloların toplamı → ürün formundaki gram, renk ve süre
  const totalsToForm = ({ grams = true, time = true } = {}) => {
    const t = L.slicedTotals(sliced);
    if (grams) {
      put('weight_g', t.weight_g);
      put('support_g', t.support_g);
      put('waste_g', 0);
      if (t.filament_id) filApi.set(t.filament_id);
      mats = t.materials;
      const ready = varsReady; varsReady = false; // satırlar çağıran tarafından yeniden çizilir
      drawMats();
      varsReady = ready;
    }
    if (time && t.print_minutes) { put('print_h', Math.floor(t.print_minutes / 60)); put('print_m', t.print_minutes % 60); }
    matSum(); drawDrift();
  };
  const drawDrift = () => {
    const el = L.$('#slicedDrift', root);
    if (!el) return;
    const t = L.slicedSummary(sliced);
    const f = formTotals();
    const differs = Math.abs(f.grams - t.per_g) > 0.05 || (t.minutes > 0 && f.minutes !== t.per_minutes);
    el.hidden = !differs;
    el.textContent = differs ? `Formdaki gram veya süre tablaların toplamından farklı (tablalarda ürün başına ${L.num(t.per_g, 1)} g${t.minutes ? `, ${L.minutes(t.per_minutes)}` : ''}). Maliyet formdaki değerle, üretim hattı tablalarla hesaplanır.` : '';
  };
  // Tek dosya alanı: modeller, projeler ve dilimlenmiş dosyalar aynı yerden eklenir; türünü program anlar
  const drawFileBar = () => {
    const has = !!sliced || stlSec.list().length > 0;
    L.$('#fileBar', root).innerHTML = has
      ? `<div class="file-bar row wrap"><button type="button" class="btn sm" id="filePick">${L.icon('plus')} Dosya ekle</button>${L.phone ? '' : '<span class="muted small">veya dosyayı buraya sürükleyin</span>'}<span class="spacer"></span>${sliced ? '' : `<button type="button" class="btn sm ghost" id="fileManual">${L.icon('edit')} Tablaları elle gir</button>`}</div>`
      : `<div class="stl-drop" id="fileDrop">${L.icon('box')}<div><b>${L.phone ? 'Telefondan model ekleyin' : 'Dosyayı buraya sürükleyin'}</b>
          <div class="muted small">3MF, STL, STEP veya G-code. Dosyadaki her tabla ayrı ürün olarak gelir; gramı, süresi, renkleri ve resmi kendiliğinden dolar.</div></div>
          <div class="file-acts"><button type="button" class="btn sm primary" id="filePick">Dosya seç</button><button type="button" class="btn sm ghost" id="fileManual">Dosyasız, elle gir</button></div></div>`;
    L.$('#filePick', root).onclick = () => addFiles();
    const drop = L.$('#fileDrop', root);
    if (drop) drop.onclick = (e) => { if (!e.target.closest('button')) addFiles(); };
    const man = L.$('#fileManual', root);
    if (man) man.onclick = () => openSliced(manualSource());
  };
  const zone = L.$('#fileZone', root);
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag'); };
  zone.ondragleave = (e) => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('drag'); };
  zone.ondrop = (e) => {
    e.preventDefault(); zone.classList.remove('drag');
    const files = [...e.dataTransfer.files];
    if (!files.length) return;
    const bad = files.filter((f) => !/\.(stl|3mf|step|stp|gcode|gco|g)$/i.test(f.name));
    if (bad.length) { L.toast(`Yalnızca .3mf, .stl, .step, .stp ve .gcode dosyası eklenebilir (${bad.map((f) => f.name).join(', ')}).`, 'error'); return; }
    addFiles(files.map((f) => window.lume.pathForFile(f)));
  };
  const askHow = (names) => new Promise((resolve) => {
    let how = null;
    const old = [...((sliced && sliced.files) || []).map((f) => f.name), ...stlSec.list().map((x) => x.name), sliced && sliced.file].filter(Boolean).map(stem);
    const again = names.length === 1 && old.includes(stem(names[0]));
    // "Yerine koy" ürünün bütün dosyalarını kaldırır; birden çoksa hangilerinin kalkacağı söylenir ve önerilmez
    const all = L.productFiles({ ...stlSec.get(), sliced }).map((f) => f.name);
    const one = all.length < 2;
    const b = (label, v, cls) => ({ label, cls, onClick: () => { how = v; } });
    const yer = b(one ? 'Eskisinin yerine koy' : 'Hepsinin yerine koy', 'yerine', again && one ? 'primary' : '');
    const ek = b('Yanına ekle', 'ekle', again && one ? '' : 'primary');
    L.modal({
      title: 'Üründe zaten dosya var', onClose: () => resolve(how),
      body: `<p style="margin-top:0">${again ? `<b>${L.esc(names[0])}</b> ile aynı adlı dosya bu üründe var.` : `<b>${L.esc(names.length > 1 ? `${names.length} dosya` : names[0])}</b> ürüne nasıl eklensin?`}</p>
        <p class="muted small" style="margin:0"><b>Yanına ekle:</b> yeni tablalar eskilerin yanına gelir. <b>${one ? 'Eskisinin yerine koy:' : 'Hepsinin yerine koy:'}</b> ${one ? '' : `ürünün şimdiki ${all.length} dosyası kalkar (${L.esc(all.slice(0, 6).join(', '))}${all.length > 6 ? '…' : ''}); `}adı aynı kalan tablaların fiyatı ve filament seçimi korunur.</p>`,
      actions: [{ label: 'Vazgeç' }, ...(again && one ? [ek, yer] : [yer, ek])],
    });
  });
  // ready: Bambu Studio'dan alınan proje { r: okunmuş dosya, how }; yeniden okunmaz. Dosya ürüne yazıldıysa true döner
  const addFiles = async (paths, ready = {}) => {
    if (stlSec.busy()) { L.toast('Önceki dosya işlemi sürüyor; bitmesini bekleyin veya vazgeçin.', 'info'); return; }
    const list = paths || await L.sys('sys.filePick');
    if (!list || !list.length) return;
    if (list.length > 60) { L.toast('Bir seferde en fazla 60 dosya eklenebilir.', 'error'); return; }
    const nameOf = (x) => String(x).split(/[\\/]/).pop();
    let how = 'yeni';
    if (sliced || stlSec.list().length) { how = ready.how || await askHow(list.map(nameOf)); if (!how) return; }
    const failed = [];
    const isProject = (r) => !!(r.model && r.model.plate_list.length && (r.model.project || r.model.plate_list.length > 1)); // tablaları belli 3MF
    // İki dosya aynı anda okunur; büyük dosyalar ana süreçte sıraya girer. Dilimleme burada beklenmez, arka planda yapılır.
    const got = ready.r ? [ready.r] : await stlSec.work('Dosya okunuyor…', async (job, ui) => {
      const out = []; let next = 0; let ended = 0;
      const say = () => ui.say(list.length > 1 ? `${Math.min(ended + 1, list.length)} / ${list.length} dosya okunuyor…` : `${nameOf(list[0])} okunuyor…`);
      const reader = async () => {
        while (next < list.length && !ui.stopped()) {
          const i = next++;
          // Bir dosya okunamazsa diğerleri yine eklenir
          try { out[i] = await L.sys('sys.fileImport', { path: list[i], filament_id: (mainFil() || {}).id || null, small: list.length > 1, job }, { quiet: true }); } catch (e) { if (!ui.stopped()) failed.push(e.message); }
          ended += 1; say();
        }
      };
      say();
      await Promise.all([reader(), reader()]);
      return out.filter(Boolean);
    });
    if (failed.length) L.toast(failed.slice(0, 3).join(' ') + (failed.length > 3 ? ` (ve ${failed.length - 3} dosya daha)` : ''), 'error', 6000);
    if (!got || !got.length) return;
    const models = got.filter((r) => r.model).map((r) => ({ file: r.model.file, name: r.name, qty: 1, no_support: false, analysis: r.model.analysis, color: null, mesh: r.model.mesh }));
    // Tek STL/STEP: yön ve risk penceresi açılır, dilimleme aktarınca başlar
    if (got.length === 1 && !got[0].sliced && !isProject(got[0]) && how !== 'ekle') {
      await stlSec.single(got[0].model, () => { if (how !== 'yerine') return; syncVars(); sliced = null; variants = variants.filter((v) => !v.plate); stlSec.set([]); });
      redrawFiles();
      return;
    }
    // Kaynak: var olan tablalar (yanına eklenirken) + yeni dosyaların tablaları
    const old = how === 'ekle' ? stlSec.list() : [];
    let src = null;
    if (how === 'ekle') src = sliced ? { ...sliced, mode: sliced.mode || undefined } : old.map(modelPlate).reduce((a, x) => (a ? { ...L.slicedAppend(a, x), map: a.map } : x), null);
    if (src && !sliced) src.mode = old.length > 1 ? 'parca' : undefined;
    const before = new Set(src ? src.plates.map((x) => x.index) : []);
    const missing = [];
    for (const r of got) {
      let add = r.sliced ? { ...r.sliced, plates: r.sliced.plates.map((x) => ({ ...x, source: x.source || 'dosya' })) } : isProject(r) ? guessPlates(r) : modelPlate(models.find((x) => x.file === r.model.file));
      if (r.sliced && r.sliced.unsliced.length && isProject(r)) {
        const g = guessPlates(r).plates.filter((x) => add.unsliced.includes(x.index));
        add = { ...add, plates: [...add.plates, ...g].sort((a, b) => a.index - b.index), unsliced: add.unsliced.filter((x) => !g.some((y) => y.index === x)) };
      }
      if (src && (add.unsliced || []).length) missing.push(`${r.name}: tabla ${add.unsliced.join(', ')}`);
      src = src ? { ...L.slicedAppend(src, add), map: src.map } : add;
    }
    if (src.picked) src.picked = [...src.picked, ...src.plates.map((x) => x.index).filter((x) => !before.has(x))];
    if (missing.length) L.toast(`Dilimlenmemiş tablalar gelmedi (${missing.join('; ')}).`, 'warn', 7000);
    if (how === 'yerine' && sliced) { const c = L.slicedCarry(src, sliced); src = { ...c, map: [...c.map, ...(src.map || []).filter((x) => !c.map.some((y) => y.index === x.index))] }; src.mode = sliced.plates.length > 1 && sliced.mode ? sliced.mode : undefined; }
    src.fresh = true;
    // Kesin değerler arka planda hesaplanır; pencere tahminle hemen açılır ve sonuç geldikçe yenilenir
    const jobs = calc.add([
      ...got.filter((r) => r.model && isProject(r) && !(r.sliced && !r.sliced.unsliced.length)).map((r) => projectJob(r.model.file, r.name, r.model.plate_list.map((x) => x.index), r.model.plate_list.reduce((a, x) => a + x.analysis.print_minutes, 0))),
      ...got.filter((r) => r.model && !r.sliced && !isProject(r)).map((r) => stlSec.jobOf(models.find((x) => x.file === r.model.file))),
    ]);
    const ok = await openSliced(src, { models: how === 'ekle' ? [...old, ...models] : models, replaced: how === 'yerine' ? sliced : null });
    if (!ok) calc.drop(jobs);
    return ok;
  };
  // Bambu Studio'da kaydedilen projeyi forma alır. done(alındı mı): form kapanınca çağrılır
  const takeFile = async (c, done) => {
    const t = { done, ok: false };
    taken.push(t);
    const r = await stlSec.work(`${c.name} okunuyor…`, (job) => L.sys('sys.fileImport', { path: c.path, filament_id: (mainFil() || {}).id || null, small: true, job }, { quiet: true }));
    if (!r) return;
    syncMats();
    const olds = [...c.files, ...taken.map((x) => x.file).filter(Boolean)]; // form açıkken ikinci kez kaydedilmiş olabilir
    const now = { ...stlSec.get(), sliced, filament_id: (mainFil() || {}).id || null, materials: mats, print_minutes: formTotals().minutes };
    ['weight_g', 'support_g', 'waste_g', 'width_mm', 'depth_mm', 'height_mm'].forEach((k) => { now[k] = num(k); });
    const n = c.own ? L.fileSwap(now, { files: olds, plates: c.plates }, r, filaments) : null;
    if (n) {
      syncVars();
      await L.plateImages(n.sliced.plates);
      sliced = n.sliced;
      stlSec.set(n.stl_parts.map((x) => ({ ...x, mesh: x.file === r.model.file ? r.model.mesh : null })));
      if (n.fields.weight_g !== undefined) totalsToForm();
      ['width_mm', 'depth_mm', 'height_mm'].forEach((k) => { if (n.fields[k] !== undefined) put(k, n.fields[k]); });
      if (n.job) calc.add([n.job]);
      redrawFiles();
      L.toast(`${c.name} yenilendi${n.job ? '; gram ve süre hesaplanıyor' : ''}. Kaydetmeyi unutmayın.`, 'success', 6000);
      t.ok = true;
    } else {
      const only = c.own && L.productFiles(now).every((f) => olds.includes(f.file)); // üründe başka dosya yoksa sorulmaz
      if (only) L.toast('Projenin tablaları değişmiş. Tablaları kontrol edip ürüne aktarın.', 'info', 7000);
      t.ok = !!(await addFiles([c.path], { r, how: only ? 'yerine' : null }));
    }
    if (t.ok) t.file = r.model && r.model.file;
  };
  const self = { id: id || null, root, has: (files) => L.productFiles({ ...stlSec.get(), sliced }).some((f) => files.includes(f.file)), take: takeFile };
  L.state.productForm = self;
  const projectJob = (file, name, plates, size) => ({ file, name, project: true, plates, size, filament_id: (mainFil() || {}).id || null });
  // Arka plandaki dosyanın sonucu geldi: tahmini duran model ve tablalar yenilenir. Elle yazılmış değere dokunulmaz.
  const calcDone = (task) => {
    if (!task || !task.result || !task.result.ok) { stlSec.calcFailed(task); if (sliced) { drawSliced(); plateInfos(); } return; }
    const part = stlSec.calcDone(task);
    const next = sliced && L.slicedFill(sliced, task, filaments);
    if (next) {
      const f = formTotals(); const t = L.slicedSummary(sliced);
      const mine = !isSep() && (Math.abs(f.grams - t.per_g) > 0.05 || f.minutes !== t.per_minutes);
      const colors = JSON.stringify(next.map) !== JSON.stringify(sliced.map);
      syncVars();
      sliced = next;
      if (!mine) totalsToForm();
      if (colors) L.keepFocus(root, drawVars);
      L.plateImages(next.plates).then((n) => { if (n && sliced === next && root.isConnected) L.keepFocus(root, () => { syncVars(); drawVars(); drawSliced(); preview(); }); });
    }
    if (sliced) { drawSliced(); plateInfos(); }
    if (next || part) preview();
  };
  // Hesaplanmamış (tahmini) tablalar için dilimlemeyi yeniden başlatır
  const calcAgain = () => {
    const open = sliced.plates.filter((x) => x.source === 'tahmin' && x.calc && !L.slicedEdited(x));
    const files = [...new Set(open.map((x) => x.calc.file))];
    const nameBy = (f) => ((sliced.files || []).find((x) => x.file === f) || stlSec.list().find((x) => x.file === f) || {}).name || sliced.file || 'Dosya';
    calc.add(files.map((f) => {
      const list = open.filter((x) => x.calc.file === f); const c = list[0].calc; const size = list.reduce((a, x) => a + x.minutes, 0);
      return c.plate ? projectJob(f, nameBy(f), list.map((x) => x.calc.plate), size) : { ...stlSec.jobOf({ file: f, name: nameBy(f) }), rotate: c.rotate, support: c.support, size };
    }));
    drawSliced(); plateInfos();
  };
  // Ayrı satılan tabloların ürün satırları: her tablaya en az bir varyasyon
  const platesToVars = (old = null, replaced = false) => {
    if (!isSep()) return;
    const was = new Map(((old && old.plates) || []).map((x) => [x.index, x.name]));
    if (replaced) {
      // Dosya değişti: satır, adı aynı kalan tabloya bağlı kalır; karşılığı yoksa düşer (eski siparişler etkilenmez)
      variants = variants.map((v) => {
        if (!v.plate) return v;
        const same = sliced.plates.filter((x) => (x.name || null) === (was.get(v.plate) || null));
        const hit = same.find((x) => x.index === v.plate) || same[0];
        return hit ? { ...v, plate: hit.index } : null;
      }).filter(Boolean);
    }
    for (const pl of pickedPlates()) {
      const name = pl.name || `Ürün ${pl.index}`;
      const mine = variants.filter((v) => v.plate === pl.index);
      if (!mine.length) variants.push({ name, plate: pl.index, price_kurus: null });
      else if (mine.length === 1 && (!mine[0].name || mine[0].name === (was.get(pl.index) || `Ürün ${pl.index}`))) mine[0].name = name;
    }
    const order = (v) => { const i = sliced.plates.findIndex((x) => x.index === v.plate); return v.plate ? i : 1e6; };
    variants = variants.filter((v) => !v.plate || sliced.picked.includes(v.plate)).sort((a, b) => order(a) - order(b));
  };
  const setPlateMode = (mode) => {
    syncVars();
    sliced = { ...sliced, mode, qty: 1, plates: sliced.plates.map((x) => ({ ...x, qty: x.qty || x.copies || 1 })) };
    platesToVars(sliced);
    totalsToForm(); redrawFiles();
    L.toast(mode === 'ayri' ? 'Her tabla ayrı ürün oldu. Adlarını ve fiyatlarını kontrol edip kaydedin.' : 'Tablalar tek ürünün parçaları sayılacak. Kaydetmeyi unutmayın.', 'success', 5000);
  };
  const redrawFiles = () => {
    const sep = isSep();
    drawFileBar(); stlSec.redraw(); drawSliced(); drawVars();
    // Ayrı ürünlerde gram, süre, renk ve ölçü ürünün değil tablanındır; formda ikinci kez görünmez
    ['weight_g', 'support_g', 'waste_g', 'print_h', 'print_m', 'width_mm', 'height_mm', 'depth_mm'].forEach((n) => { L.$(`[name=${n}]`, root).closest('.field').hidden = sep; });
    L.$('#matBox', root).hidden = sep;
    L.$('#sepNote', root).hidden = !sep;
    preview();
  };
  const drawSliced = () => {
    const box = L.$('#slicedBox', root);
    box.className = sliced ? 'sliced-box' : '';
    if (!sliced) { box.innerHTML = ''; return; }
    const t = L.slicedSummary(sliced);
    const sep = isSep();
    const cards = new Set(stlSec.list().map((x) => x.file)); // model kartında "indir" düğmesi olan dosya burada tekrarlanmaz
    const stored = sliced.files || [];
    const down = stored.filter((f) => !cards.has(f.file));
    const src = L.slicedSource(pickedPlates());
    box.innerHTML = `<div class="sliced-info"><b>${L.esc(sep ? `${t.count} ürün` : sliced.file || (stored.length || cards.size ? 'Tablalar' : 'Elle girilen tablalar'))}</b><span class="muted small">${sep ? `Her tabla ayrı ürün${sliced.file ? ` · ${L.esc(sliced.file)}` : ''}` : `${sliced.plates.length > 1 ? `${t.count}/${sliced.plates.length} tabla · ` : ''}${L.num(t.total_g, 1)} g · ${t.minutes ? L.minutes(t.minutes) : 'süre yok'}${sliced.qty > 1 ? ` · ${sliced.qty} adet (ürün başına ${L.num(t.per_g, 1)} g)` : ''}`}${t.edited ? ' · elle düzeltildi' : ''}${src ? ` · ${src}` : ''}</span></div>
        <button type="button" class="btn sm primary" id="slicedEdit">${L.icon('edit')} Tablaları düzenle</button>
        ${pickedPlates().some((x) => x.source === 'tahmin' && x.calc && !L.slicedEdited(x) && !L.calc.busy(x)) ? `<button type="button" class="btn sm" id="slicedCalc" title="Gram ve süreyi Bambu Studio'ya hesaplatır; siz beklemeden devam edersiniz">${L.icon('refresh')} Kesin hesapla</button>` : ''}
        ${t.count > 1 ? `<button type="button" class="btn sm" id="slicedMode">${sep ? 'Hepsini tek ürün say' : 'Her tablayı ayrı ürün yap'}</button>` : ''}
        <button type="button" class="btn sm ghost" id="slicedDel" title="Yalnız tabla bilgisini kaldırır; formdaki gram ve süre kalır">${L.icon('x')} Kaldır</button>
        ${down.length || (!stored.length && !cards.size) ? `<div class="sliced-files">${down.length
          ? down.map((f, i) => `<span class="sliced-file"><button type="button" class="btn sm" data-sldown="${i}" title="Dosyanın yüklediğiniz hâlini bilgisayara kaydeder">${L.icon('download')} ${down.length > 1 || cards.size ? L.esc(f.name) : 'Dosyayı indir'}</button>${L.bambu.button(`data-slbambu="${i}"`, f.name)}</span>`).join('')
          : `<button type="button" class="btn sm" id="slicedAttach">${L.icon('file')} Dosyayı ürünle sakla</button><span class="muted small">Bu kayıtta özgün dosya yok. Seçerseniz saklanır ve istediğinizde indirilir; gram ve süreler değişmez.</span>`}</div>` : ''}
        ${sep ? '' : `<div class="sliced-detail">${L.slicedTable(sliced, filaments)}<p class="note-box mt-s" id="slicedDrift" hidden></p></div>`}`;
    L.$$('[data-sldown]', root).forEach((b) => { b.onclick = () => { const f = down[Number(b.dataset.sldown)]; L.downloadFile(f.file, f.name); }; });
    L.$$('[data-slbambu]', root).forEach((b) => { b.onclick = () => L.bambu.open([down[Number(b.dataset.slbambu)]], { productId: id, button: b }); });
    const attach = L.$('#slicedAttach', root);
    if (attach) attach.onclick = async () => {
      attach.disabled = true;
      try {
        const f = await L.sys('sys.slicedStore');
        if (f) { sliced = { ...sliced, file: sliced.file || f.name, files: [f] }; drawSliced(); L.toast('Dosya saklandı. Ürünü kaydetmeyi unutmayın.', 'success'); }
      } finally { attach.disabled = false; }
    };
    L.$('#slicedEdit', root).onclick = () => openSliced(sliced);
    const again = L.$('#slicedCalc', root);
    if (again) again.onclick = calcAgain;
    const md = L.$('#slicedMode', root);
    if (md) md.onclick = () => setPlateMode(sep ? 'parca' : 'ayri');
    L.$('#slicedDel', root).onclick = async () => {
      if (sep && !(await L.confirm('Dosyadaki ürünler kaldırılsın mı?', { detail: 'Tablolara bağlı ürün satırları kalkar; formdaki gram ve süre dosyanın toplamı olarak kalır. Eski siparişler etkilenmez.' }))) return;
      syncVars(); sliced = null; variants = variants.filter((v) => !v.plate); redrawFiles(); L.$('#filePick', root).focus(); L.toast('Tabla bilgisi kaldırıldı; gram ve süre formda kaldı. Kaydetmeyi unutmayın.', 'info');
    };
    drawDrift();
  };
  // models: dosyayla gelen model kartları (yalnız aktarılırsa eklenir). replaced: yerine geçilen eski kayıt
  const openSliced = async (source, { models = null, replaced = null } = {}) => {
    const r = await L.slicedDialog(source, { filaments, hasImage: !!image, form: formTotals(), calc });
    if (!r) return false;
    const old = sliced;
    syncVars();
    sliced = r.sliced;
    if (models) stlSec.set(models);
    platesToVars(replaced || old, !!replaced);
    totalsToForm(r.apply);
    const one = pickedPlates();
    const d = one.length === 1 ? one[0].dims : null; // tek tablada ölçü de bellidir
    if (d) ['width_mm', 'depth_mm', 'height_mm'].forEach((n, i) => { if (d[i] && !L.$(`[name=${n}]`, root).value.trim()) put(n, d[i]); });
    if (r.apply.height && r.height_mm && !L.$('[name=height_mm]', root).value.trim()) put('height_mm', r2(r.height_mm));
    if (r.image) { image = r.image; drawImg(); }
    if (r.apply.notes && r.note) {
      const ta = L.$('[name=notes]', root);
      const lines = ta.value.split('\n').filter((x) => !x.startsWith('Dilimleyici:'));
      ta.value = [...lines.filter((x, i) => x.trim() || i < lines.length - 1), r.note].filter((x, i, a) => !(i === 0 && !x.trim() && a.length > 1)).join('\n');
    }
    calc.done().forEach((t) => stlSec.calcDone(t)); // pencere açıkken biten hesaplar
    calc.prune((t) => sliced.plates.some((x) => x.calc && x.calc.file === t.file)); // değeri elle yazılan dosya boşuna hesaplanmaz
    redrawFiles();
    L.toast(isSep() ? `${pickedPlates().length} ürün eklendi. Adlarını ve fiyatlarını kontrol edip kaydedin.` : 'Tablalar ürüne yazıldı. Kontrol edip kaydedin.', 'success', 5000);
    return true;
  };
  ['weight_g', 'support_g', 'waste_g', 'print_h', 'print_m'].forEach((n) => L.$(`[name=${n}]`, root).addEventListener('input', () => { if (sliced) drawDrift(); }));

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

  // Barkod: programın verdiği kodun parçaları açıklanır
  const codeEl = L.$('[name=barcode]', root);
  const drawCode = () => {
    const c = codeEl.value.trim();
    L.$('#codeParts', root).innerHTML = L.barcode.chain(c);
    L.$('#codeHelp', root).textContent = !c ? (p.barcode ? 'Boş kaydederseniz güncel bilgilerle yeni barkod verilir.' : 'Firma, ürün, stok kodu, varyasyon, renk ve giriş tarihinden oluşur. Kendi barkodunuz varsa buraya yazın.')
      : isSep() ? 'Her satır ayrı ürün olduğu için sitelere aşağıda kendi satırındaki barkodu verin. Bu kod dosyanın tamamı içindir.'
        : `Trendyol ve diğer sitelere bu kodu verin. Ad veya renk değişse de barkod aynı kalır.${variants.some(visible) ? ' Varyasyonların kendi barkodu satırlarındadır; bu kodu "Model Kodu" olarak kullanabilirsiniz.' : ''}`;
  };
  codeEl.addEventListener('input', drawCode);
  L.barcode.bind(root);
  if (id) L.$('#codeLabel', root).onclick = () => {
    const now = [codeEl, ...L.$$('[data-vf=barcode]', root)].map((x) => x.value.trim()).filter(Boolean);
    const kept = new Set([p.barcode, ...p.variants.map((v) => v.barcode)]);
    if (now.some((x) => !kept.has(x))) { L.toast('Barkodu değiştirdiniz. Önce ürünü kaydedin; etikete kayıtlı barkod basılır.', 'error'); return; }
    L.barcode.labels(id);
  };

  // varyasyonlar (çok renkli üründe her ek rengin filamenti varyasyona göre değişebilir)
  const vMats = (row) => { const sels = L.$$('[data-vm]', row); const arr = sels.map((s2) => (s2.value ? Number(s2.value) : null)); return arr.some(Boolean) ? arr : null; };
  const extraFor = () => mats.filter((x) => x.filament_id && Number(L.parseNum(String(x.grams))) > 0);
  const priceBox = (v, hint) => `<div class="input-suffix" style="flex:1;min-width:110px"><input type="text" data-vf="price" aria-label="Fiyat" value="${v.price_kurus === null || v.price_kurus === undefined || Number.isNaN(v.price_kurus) ? '' : L.kurusToInput(v.price_kurus)}" placeholder="${hint}"><em>₺</em></div>`;
  const filBox = (v) => `<select data-vf="fil" aria-label="Filament" style="flex:2;min-width:150px">${filOpts.map(([val, lab]) => `<option value="${val}" ${String(val) === String(v.filament_id || '') ? 'selected' : ''}>${L.esc(val ? lab : 'Ürünün filamenti')}</option>`).join('')}</select>`;
  // use: tablanın kullandığı filamentler; tablada olmayan renk gösterilmez (sırası korunur)
  const colorBox = (v, ex, use = null) => (ex.length ? `<div class="row wrap small" style="margin:4px 0 0;gap:6px">${ex.map((x, k) => { const f0 = filaments.find((f) => f.id === x.filament_id); const cur = (v.materials || [])[k] || ''; return `<label class="row" style="gap:4px" ${use && !use.has(x.filament_id) ? 'hidden' : ''}><span class="muted">${x.role === 'destek' ? 'Destek' : 'Renk'} ${k + 1}:</span><select data-vm="${k}" style="width:auto;max-width:220px"><option value="">Aynı (${L.esc(f0 ? (f0.color || f0.name) : '?')})</option>${matOpts.map((f) => `<option value="${f.id}" ${String(f.id) === String(cur) ? 'selected' : ''}>${L.esc(L.filamentLabel(f))}</option>`).join('')}</select></label>`; }).join('')}</div>` : '');
  const codeBox = (v) => `<div class="code-box small"><span class="muted">Barkod</span>${L.barcode.input('data-vf="barcode" aria-label="Varyasyonun barkodu"', v.barcode)}</div>`;
  const visible = (v) => !v.plate || isSep(); // tablalar tek ürün sayılırken tabla satırları gizli bekler, kayıtta düşer
  const plateInfo = (pl) => {
    const q = pl.qty || 1;
    return `Tabla ${pl.index}${q > 1 ? ` · tabladan ${q} adet` : ''} · <b>${L.num(pl.total_g / q, 1)} g</b> · <b>${pl.minutes ? L.minutes(Math.round(pl.minutes / q)) : 'süre yok'}</b>${pl.source === 'tahmin' ? ` · ${L.plateGuess(pl)}` : ''}`;
  };
  // Yalnız gram, süre ve hesap durumu yenilenir; yazılmakta olan ad ve fiyat kutularına dokunulmaz
  const plateInfos = () => L.$$('[data-vrow][data-plate]', root).forEach((row) => { const pl = sliced && sliced.plates.find((x) => x.index === Number(row.dataset.plate)); const el = L.$('[data-pinfo]', row); if (pl && el) el.innerHTML = plateInfo(pl); });
  const plateRow = (v, i, ex) => {
    const pl = sliced.plates.find((x) => x.index === v.plate);
    const use = new Set(pl.filaments.filter((f) => f.grams > 0).map((f) => (sliced.map.find((x) => x.index === f.index) || {}).filament_id));
    return `<div class="plate-prod" data-vrow data-vid="${v.id || ''}" data-plate="${v.plate}">${pl.image ? `<img src="${L.imgUrl(pl.image)}" alt="">` : `<span class="pp-no">${pl.index}</span>`}
      <div class="pp-main"><div class="row wrap"><input type="text" data-vf="name" aria-label="Ürün adı" value="${L.esc(v.name || '')}" placeholder="Ürün adı" style="flex:2;min-width:150px">${priceBox(v, 'Ürün fiyatı')}${filBox(v)}
        <button type="button" class="btn ghost icon" data-vcopy="${i}" title="Aynı tablaya başka renk seçeneği ekle" aria-label="Renk seçeneği ekle">${L.icon('copy')}</button><button type="button" class="btn ghost icon" data-vrm="${i}" title="Kaldır" aria-label="Kaldır">${L.icon('x')}</button></div>
      <div class="muted small"><span data-pinfo>${plateInfo(pl)}</span><span data-pcost></span></div>
      ${colorBox(v, ex, use)}${codeBox(v)}</div></div>`;
  };
  const drawVars = () => {
    const ex = extraFor();
    const sep = isSep();
    L.$('#varTitle', root).textContent = sep ? 'Bu dosyadaki ürünler' : 'Varyasyonlar (renk, boyut, set…)';
    L.$('#varHelp', root).textContent = sep ? 'Her satır ayrı satılır ve ayrı üretilir. Siparişte ve üretime verirken hangisini istediğinizi seçersiniz. Fiyat boşsa ürün fiyatı geçerlidir.'
      : 'Aynı ürünün farklı renkleri için ayrı ürün açmanıza gerek yok. Fiyat boşsa ürün fiyatı, filament boşsa ürünün filamenti kullanılır.';
    L.$('#addVar', root).hidden = sep;
    L.$('#varList', root).innerHTML = variants.map((v, i) => (!visible(v) ? '' : v.plate ? plateRow(v, i, ex) : `<div data-vrow data-vid="${v.id || ''}" style="margin-bottom:8px"><div class="row">
      <input type="text" data-vf="name" aria-label="Varyasyon adı" value="${L.esc(v.name || '')}" placeholder="Örn. Kırmızı / Büyük boy" style="flex:2">${priceBox(v, 'Fiyat (ops.)')}${filBox(v)}
      <button type="button" class="btn ghost icon" data-vrm="${i}" title="Kaldır" aria-label="Kaldır">${L.icon('x')}</button></div>${sep ? '<div class="muted small">Dosyanın tamamı</div>' : ''}${colorBox(v, ex)}${codeBox(v)}</div>`)).join('') || '<div class="muted small">Varyasyon yok.</div>';
    L.$$('[data-vcopy]', root).forEach((b) => { b.onclick = () => { syncVars(); const i = Number(b.dataset.vcopy); variants.splice(i + 1, 0, { ...variants[i], id: null, barcode: '', name: `${variants[i].name} (renk 2)` }); drawVars(); L.$(`[data-vcopy="${i + 1}"]`, root).closest('[data-vrow]').querySelector('[data-vf=name]').select(); preview(); }; });
    L.$$('[data-vrm]', root).forEach((b) => { b.onclick = () => {
      syncVars();
      const [gone] = variants.splice(Number(b.dataset.vrm), 1);
      // Tablanın son satırı kalkınca tabla da hesaptan çıkar; "Tablaları düzenle"den geri işaretlenebilir
      if (gone.plate && !variants.some((v) => v.plate === gone.plate)) {
        if (sliced.picked.length < 2) { variants.push(gone); L.toast('En az bir ürün kalmalı.', 'error'); return; }
        sliced = { ...sliced, picked: sliced.picked.filter((x) => x !== gone.plate) };
        totalsToForm(); redrawFiles();
      } else drawVars();
      preview();
    }; });
    drawCode(); // açıklama, varyasyon olup olmamasına göre değişir
  };
  const syncVars = () => {
    const rows = L.$$('[data-vrow]', root).map((row) => ({ id: row.dataset.vid ? Number(row.dataset.vid) : null, name: L.$('[data-vf=name]', row).value, price_kurus: L.parseMoney(L.$('[data-vf=price]', row).value), filament_id: L.$('[data-vf=fil]', row).value || null, materials: vMats(row), plate: Number(row.dataset.plate) || null, barcode: L.$('[data-vf=barcode]', row).value }));
    variants = varsReady ? variants.map((v) => (visible(v) ? rows.shift() : v)) : variants;
  };
  L.$('#addVar', root).onclick = () => { syncVars(); variants.push({ name: '' }); drawVars(); L.$$('[data-vf=name]', root).pop().focus(); };
  // Renk / gram değişince varyasyonların renk seçicileri yenilenir
  L.$('#matList', root).addEventListener('change', () => { syncVars(); drawVars(); preview(); });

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
    if (r.plates) {
      const rows = L.$$('[data-vrow][data-plate]', root);
      r.plates.forEach((x, i) => { const el = rows[i] && L.$('[data-pcost]', rows[i]); if (el) el.innerHTML = ` · maliyet ${L.money(x.unit_cost_kurus)} · kâr <b class="${x.analysis.profit >= 0 ? 'pos' : 'neg'}">${L.money(x.analysis.profit)}</b>`; });
      L.$('#costOut', root).innerHTML = `<p class="muted small" style="margin-top:0">Her ürün kendi tablasının gramı ve süresiyle hesaplanır.</p>
        <table class="cost-table" style="width:100%"><thead><tr><td class="muted small">Ürün</td><td class="muted small n">Maliyet</td><td class="muted small n">Kâr marjı</td></tr></thead>
        ${r.plates.map((x) => `<tr><td>${L.esc(x.name || `Tabla ${x.plate}`)}<div class="muted small">${L.num(x.grams, 1)} g · ${L.minutes(x.minutes)} · satış ${L.money(x.price_kurus)}</div></td><td class="n">${L.money(x.unit_cost_kurus)}</td><td class="n"><b class="${x.analysis.profit >= 0 ? 'pos' : 'neg'}">${L.pct(x.analysis.margin)}</b></td></tr>`).join('')}</table>
        ${r.plates.some((x) => x.analysis.profit < 0) ? '<div class="note-box mt-s">Bazı ürünler bu fiyatla zararına satılıyor.</div>' : ''}
        ${id ? '<p class="small mt-s"><a href="#" id="mkOpen">Trendyol ve Dolap fiyatları</a></p>' : ''}`;
      const o = L.$('#mkOpen', root);
      if (o) o.onclick = (e) => { e.preventDefault(); L.state.marketProduct = id; L.closeModals(); L.go('#/pazaryeri'); };
      return;
    }
    L.$('#costOut', root).innerHTML = `
      ${data.cost_mode === 'auto' ? `<table class="cost-table" style="width:100%">
        ${row(`Filament <span class="muted small">(${L.num(b.grams, 1)} g${b.materials ? `, ${b.materials.length} malzeme` : ''})</span>`, L.money(b.filament))}
        ${(b.materials || []).map((x) => row(`<span class="mat-cost"><span class="swatch" style="background:${L.esc(x.color_hex || '#ddd')}"></span>${L.esc(x.name)} <span class="muted">${L.num(x.grams, 1)} g${x.role === 'destek' ? ' · destek' : x.role === 'ana' ? ' · ana' : ''}</span></span>`, `<span class="muted small">${L.money(x.cost_kurus)}</span>`, 'sub')).join('')}
        ${row(`Elektrik <span class="muted small">(${L.num(b.power_w)} W · ${L.num(b.hours, 2)} sa)</span>`, L.money(b.electricity))}
        ${row(b.maintenance ? 'Amortisman' : 'Makine amortisman + bakım', L.money(b.machine))}
        ${b.maintenance ? row('Bakım ve yedek parça', L.money(b.maintenance)) : ''}
        ${b.overhead ? row('Sabit gider payı <span class="muted small">(kira, internet…)</span>', L.money(b.overhead)) : ''}
        ${row('İşçilik', L.money(b.labor))}
        ${row('Yardımcı malzeme', L.money(b.extras))}
        ${row('Ambalaj', L.money(b.packaging))}
        ${row(`Fire karşılığı <span class="muted small">(%${L.num(b.fail_rate, 1)})</span>`, L.money(b.fail_reserve))}
        ${row('Birim üretim maliyeti', L.money(b.total), 'total')}</table>` : ''}
      <hr class="sep">
      <table class="cost-table" style="width:100%">
        ${row('Satış fiyatı', `<b>${L.money(data.price_kurus)}</b>`)}
        ${[['KDV', a.vat], ['Satış komisyonu', a.commission], ['İşlem ücreti', a.fee], ['Kargo payı', a.shipping], ['Gelir vergisi', a.tax]].map(([l, x]) => (x ? row(l, '-' + L.money(x)) : '')).join('')}
        ${row('Birim kâr', `<b class="${a.profit >= 0 ? 'pos' : 'neg'}">${L.money(a.profit)}</b>`)}
        ${row('Kâr marjı <span class="muted small">(satış üzerinden)</span>', `<b>${L.pct(a.margin)}</b>`)}
        ${row('Maliyet üzerine eklenen', L.pct(a.markup))}
        ${row('Başabaş fiyatı', L.money(a.breakeven))}
        ${row(`Önerilen fiyat <span class="muted small">(%${s.target_margin} marj)</span>`, a.suggested !== null ? `<a href="#" id="useSug">${L.money(a.suggested)}</a>` : '—')}
      </table>
      ${a.profit < 0 ? '<div class="note-box mt-s">Bu fiyatla zararına satış yapılıyor.</div>' : ''}
      <div class="mk-mini mt-s" id="mkMini" hidden></div>`;
    // Trendyol'da ve Dolap'ta aynı kârı bırakan fiyat (komisyon, kargo, hizmet bedeli, stopaj, KDV)
    const draft = { width_mm: data.width_mm, depth_mm: data.depth_mm, height_mm: data.height_mm, weight_g: data.weight_g, trendyol: p.trendyol, dolap: p.dolap };
    Promise.all(['trendyol', 'dolap'].map((market) => L.call('market.quote', { market, draft, cost: r.unit_cost_kurus, price: data.price_kurus || 0, goal: 'same' }, { quiet: true }))).then((all) => {
      const el = L.$('#mkMini', root);
      if (!el || !all.some((m) => m.price)) return;
      el.hidden = false;
      el.innerHTML = all.map((m) => `<div class="mk-mini-row"><span>${m.market === 'dolap' ? 'Dolap' : 'Trendyol'} fiyatı <span class="muted small">(aynı kâr, %${L.num(m.commission, 1)} komisyon, ${L.num(m.desi, 1)} desi)</span></span><b>${m.price ? L.money(m.price) : '—'}</b>${id ? `<a href="#" data-mkopen="${m.market}">Ayrıntı</a>` : ''}</div>`).join('');
      L.$$('[data-mkopen]', el).forEach((o) => { o.onclick = (e) => { e.preventDefault(); L.state.marketProduct = id; L.state.marketKey = o.dataset.mkopen; L.closeModals(); L.go('#/pazaryeri'); }; });
    }).catch(() => {});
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
  drawVars();
  varsReady = true;
  redrawFiles();
  unlisten = calc.listen(calcDone);
  L.calc.refreshBar();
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
        { key: 'qty', label: 'Adet', cls: 'n', render: (r) => `${r.qty}${r.plate_count ? `<div class="small muted">${r.plate_count} tabla</div>` : ''}` }, { key: 'result', label: 'Sonuç', render: (r) => L.resultPill(r.result) },
        { key: 'reason_label', label: 'Neden', render: (r) => `${L.esc(r.reason_label || '')}${r.result_note ? `<div class="small muted">${L.esc(r.result_note)}</div>` : ''}${r.result_photo ? `<button type="button" class="btn sm ghost" data-photo="${L.esc(r.result_photo)}">${L.icon('image')} Fotoğraf</button>` : ''}` }] });
    L.$('#histT', root).addEventListener('click', (e) => {
      const b = e.target.closest('[data-photo]');
      if (b) L.modal({ title: 'Baskı fotoğrafı', size: 'wide', body: `<img src="${L.imgUrl(b.dataset.photo)}" alt="Baskı fotoğrafı" style="max-width:100%;max-height:70vh;display:block;margin:auto">`, actions: [{ label: `${L.icon('download')} İndir`, onClick: async () => { await L.downloadImage(b.dataset.photo, `${p.name} baskı fotoğrafı`); return false; } }, { label: 'Kapat' }] });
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
    <p class="muted small" style="margin:6px 0 0">Hesap: ${L.num(r.params.overhang_deg)}° destek eşiği · ${L.num(r.params.nozzle_mm, 2)} mm nozul · ${L.num(r.params.line_mm, 2)} mm çizgi (Ayarlar → Maliyet → Gram ve süre hesabı). Ölçümler yaklaşıktır (örnekleme), dilimleyicinin yerine geçmez.</p>`;
};

// Ürün → Baskı geçmişi sekmesinin özeti. h: products.printHistory
L.printHistoryHtml = ({ stats: t }) => {
  const card = (l, v, sub = '') => `<div class="card stat"><div class="lbl">${l}</div><div class="val">${v}</div>${sub ? `<div class="small muted">${sub}</div>` : ''}</div>`;
  const p = (v) => (v === null ? '—' : `%${L.num(v, 1)}`);
  return `<div class="grid g3">${card('Toplam baskı', t.total, t.recorded < t.total ? `${t.recorded} baskının sonucu kayıtlı` : '')}${card('Sorunsuz', p(t.ok_pct), `${t.ok} sorunsuz · ${t.defective} kusurlu`)}${card('Fire', p(t.fire_pct), t.fire ? `${t.fire} baskı · filamentin ${p(t.fire_grams_pct)} kadarı` : '')}</div>
    <p class="muted small">Her başarısız deneme ayrı satırdır; çok tablalı üründe her tabla ayrı baskı sayılır. Yüzdeler yalnız sonucu kayıtlı baskılardan hesaplanır.</p>`;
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
L.stlDialog = (res, { filamentId, printerId = null, productId = null, color, hasImage, note = '', noSupport = false, noDims = false }) => new Promise((resolve) => {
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
        <div class="stl-apply"><label class="check"><input type="checkbox" data-ap="dims" ${noDims ? '' : 'checked'}> Ölçüler (genişlik, derinlik, yükseklik)</label>
        <label class="check"><input type="checkbox" data-ap="weight" checked> Ürün ağırlığı</label>
        <label class="check"><input type="checkbox" data-ap="support" ${noSupport ? '' : 'checked'}> Destek ağırlığı <span class="muted small">(desteksiz basılacaksa kaldırın)</span></label>
        <label class="check"><input type="checkbox" data-ap="time" checked> Baskı süresi</label>
        <label class="check"><input type="checkbox" data-ap="image" ${hasImage ? '' : 'checked'}> Modelden ürün görseli oluştur${hasImage ? ' <span class="muted small">(mevcut görselin yerine geçer)</span>' : ''}</label></div>
        <button class="btn sm mt" id="stlCal">${L.icon('calc')} Dilimleyici sonucuyla kalibre et</button>
        <p class="muted small" style="margin:6px 0 0">Buradaki gram ve süre ön tahmindir. Ürüne aktarınca Bambu Studio modeli arka planda dilimler ve kesin değerleri yazar. Bu bilgisayarda Bambu Studio yoksa tahmin kalır; bir ürünün dilimleyicideki sonucunu girerek sonraki tahminleri düzeltebilirsiniz.</p>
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

// Modellerin toplamı: ağırlık, destek ve süre adetle çarpılıp toplanır; ölçü en büyük parçadan
L.partTotals = (parts) => {
  if (!parts.length) return null;
  const r1 = (x) => Math.round(x * 10) / 10;
  const t = { width_mm: 0, depth_mm: 0, height_mm: 0, part_g: 0, support_g: 0, print_minutes: 0, volume_cm3: 0, pieces: 0 };
  for (const x of parts) {
    const a = x.analysis;
    t.width_mm = Math.max(t.width_mm, a.width_mm); t.depth_mm = Math.max(t.depth_mm, a.depth_mm); t.height_mm = Math.max(t.height_mm, a.height_mm);
    t.part_g += a.part_g * x.qty; t.support_g += (x.no_support ? 0 : a.support_g) * x.qty;
    t.print_minutes += a.print_minutes * x.qty; t.volume_cm3 += a.volume_cm3 * x.qty; t.pieces += x.qty;
  }
  return { ...t, part_g: r1(t.part_g), support_g: r1(t.support_g), print_minutes: Math.round(t.print_minutes), volume_cm3: Math.round(t.volume_cm3 * 100) / 100 };
};
// Modelin dilimleme tanımı: sonucun hâlâ bu modele ait olup olmadığı bununla anlaşılır
L.partSpec = (x) => ({ file: x.file, rotate: x.analysis.params.rotate || 'none', support: !x.no_support && !!x.analysis.needs_support });
// Dilimleyicinin sonucu modelin tahmini ölçümünün yerine yazılır
L.partCalc = (x, r) => {
  const r1 = (n) => Math.round(n * 10) / 10;
  x.analysis = { ...x.analysis, part_g: r1(Math.max(0, r.grams - r.support_g)), support_g: r1(r.support_g), print_minutes: r.minutes, source: 'program', slicer: `${r.printer} · ${r.filament}` };
};
const near = (a, b) => Math.abs((Number(a) || 0) - (Number(b) || 0)) <= 0.051;
// Ürünün gramı ve süresi bu toplamdan mı geliyor (yani elle değiştirilmemiş mi)? t: { weight_g, support_g, print_minutes }
const sameTotals = (p, t) => near((p.weight_g || 0) + (p.support_g || 0) + (p.waste_g || 0), t.weight_g + t.support_g) && p.print_minutes === t.print_minutes;
const slicedFields = (s) => { const t = L.slicedTotals(s); return { weight_g: t.weight_g, support_g: t.support_g, waste_g: 0, print_minutes: t.print_minutes, materials: t.materials, filament_id: t.filament_id }; };
// Kayıtlı ürüne arka plan sonucu: değişecek alanlar; değişen yoksa null. Elle değiştirilmiş gram ve süreye dokunulmaz.
L.productCalc = (p, task, filaments) => {
  const parts = (p.stl_parts || []).map((x) => ({ ...x }));
  const before = p.sliced ? L.slicedTotals(p.sliced) : null;
  const was = L.partTotals(parts);
  const hit = task.project ? [] : parts.filter((x) => { const s = L.partSpec(x); return x.analysis.source !== 'program' && s.file === task.file && s.rotate === task.rotate && s.support === task.support; });
  hit.forEach((x) => L.partCalc(x, task.result));
  const sliced = p.sliced ? L.slicedFill(p.sliced, task, filaments) : null;
  if (!hit.length && !sliced) return null;
  const fields = {};
  if (sliced) {
    if (L.slicedSeparate(sliced) || sameTotals(p, before)) Object.assign(fields, slicedFields(sliced));
  } else if (!p.sliced) {
    const t = L.partTotals(parts);
    if (near(p.weight_g, was.part_g)) fields.weight_g = t.part_g;
    if (near(p.support_g, was.support_g)) fields.support_g = t.support_g;
    if (p.print_minutes === was.print_minutes) fields.print_minutes = t.print_minutes;
  }
  return { ...(sliced ? { sliced } : {}), ...(hit.length ? { stl_parts: parts.map(({ mesh, ...x }) => x) } : {}), fields };
};

// Bambu Studio'da kaydedilen proje, ürünün bildiği eski sürümün yerine geçer (0.30.0). Adet, fiyat, filament seçimi ve varyasyonlar
// korunur; gram ve süre yeniden hesaplanana kadar eski değerler "tahmin" olarak durur. Kendiliğinden yapılamıyorsa null döner ve
// kullanıcı ürün formunda karar verir: tablalar değişmiş, model boyanmış, parçadan birden çok var veya tablanın hangi dosyadan geldiği belirsiz.
// change: { files: [eski sürümler], plates: [{ index, was, name }] } (slicerview.js) · r: sys.fileImport sonucu
L.fileSwap = (p, { files: olds, plates: same }, r, filaments) => {
  if (!same || !r.model || !r.model.project || !r.model.plate_list.length) return null;
  const { file, analysis } = r.model;
  const old = (f) => olds.includes(f);
  const fil = filaments.find((f) => f.id === p.filament_id) || null;
  const parts = (p.stl_parts || []).map(({ mesh, ...x }) => x); // eslint-disable-line no-unused-vars
  const card = parts.filter((x) => old(x.file));
  const stored = ((p.sliced && p.sliced.files) || []).filter((f) => old(f.file));
  if ((!card.length && !stored.length) || card.length > 1 || card.some((x) => x.color || x.qty > 1)) return null;
  const { name } = card[0] || stored[0];
  const was = L.partTotals(parts);
  const guess = L.guessPlates({ ...r, name }, fil);
  if (same.some((x) => !guess.plates.some((g) => g.index === x.index))) return null;
  card.forEach((x) => Object.assign(x, { file, analysis }));
  let sliced; let auto; let dims0 = was && [was.width_mm, was.depth_mm, was.height_mm];
  if (p.sliced) {
    const linked = p.sliced.plates.filter((x) => old(x.model));
    const own = linked.length ? linked : (p.sliced.files || []).some((f) => !old(f.file)) ? [] : p.sliced.plates.filter((x) => !x.model && !x.manual);
    // Ürüne sonradan eklenen dosyanın tabla numaraları kaymış olabilir (dosyadaki 1, üründeki 3)
    const first = (list) => Math.min(...list.map((x) => x.index));
    const shift = own.length === same.length ? first(own) - first(same) : 0;
    const at = (x) => same.find((y) => y.index === x.index - shift);
    if (!own.length || !own.every(at) || (own.length !== same.length && (linked.length || own.length !== p.sliced.plates.length))) return null;
    // Silinen tablanın numarasını alan kopya (aynı ad veya aynı resim) dosyanın o tablası değildir
    if (own.some((x, i) => (x.image && own.findIndex((y) => y.image === x.image) !== i) || (x.name && x.name !== at(x).was && same.some((y) => y.was === x.name)))) return null;
    if (!dims0 && own.length === 1) dims0 = own[0].dims;
    sliced = { ...p.sliced, files: [...(p.sliced.files || []).filter((f) => !old(f.file)), { name, file }], plates: p.sliced.plates.map((x) => {
      if (!own.includes(x)) return x;
      const s = at(x); const g = guess.plates.find((y) => y.index === s.index);
      return { ...x, name: (x.name === s.was && g.name) || x.name, model: null, objects: g.objects, copies: g.copies, dims: g.dims, settings: g.settings, source: 'tahmin', calc: g.calc,
        minutes0: x.minutes, total0: x.total_g, filaments: x.filaments.map((f) => ({ ...f, grams0: f.grams })), ...(g.thumbnail ? { thumbnail: g.thumbnail, image: null } : {}) };
    }) };
    auto = L.slicedSeparate(sliced) || sameTotals(p, L.slicedTotals(p.sliced));
  } else {
    // Tabla kaydı olmayan ürün: proje, dosya yeniden eklenmiş gibi tablalarıyla gelir; öbür modeller kendi tablası olur
    if ((p.materials || []).length) return null; // renkleri elle girilmiş
    const s = parts.map((x) => (x.file === file ? guess : L.modelPlate(x, fil))).reduce((a, x) => (a ? { ...L.slicedAppend(a, x), map: a.map } : L.slicedOpen(x)), null);
    sliced = { ...s, mode: s.plates.length > 1 ? 'parca' : null, picked: s.plates.map((x) => x.index), qty: 1, img: null };
    auto = sameTotals(p, { weight_g: was.part_g, support_g: was.support_g, print_minutes: was.print_minutes });
  }
  const fields = auto ? slicedFields(sliced) : {};
  // Ölçü de dosyadan gelmişse yenilenir (Bambu Studio'da büyütülmüş model)
  const now = L.partTotals(parts);
  const dims = now ? [now.width_mm, now.depth_mm, now.height_mm] : guess.plates.length === 1 ? guess.plates[0].dims : null;
  if (dims && dims0) ['width_mm', 'depth_mm', 'height_mm'].forEach((k, i) => { if (p[k] && near(p[k], dims0[i])) fields[k] = dims[i]; });
  const out = { sliced, stl_parts: parts, fields };
  // Bambu Studio'da dilimlenip kaydedildiyse sonuç dosyanın içindedir; yeniden hesaplanmaz
  const ready = r.sliced && L.productCalc({ ...p, ...fields, sliced, stl_parts: parts }, { project: true, file, result: { ok: true, ...r.sliced } }, filaments);
  if (ready) { out.sliced = ready.sliced; Object.assign(out.fields, ready.fields); }
  const left = out.sliced.plates.filter((x) => x.source === 'tahmin' && x.calc && x.calc.file === file);
  out.job = left.length ? { file, name, project: true, plates: left.map((x) => x.calc.plate), size: left.reduce((a, x) => a + x.minutes, 0), filament_id: p.filament_id || null } : null;
  return out;
};
// Ürünle saklanan dosyalar: modeller ve yalnız tabla kaydında duranlar. plate: varyasyonun tablası; yalnız onun geldiği dosya
L.productFiles = (p, plate = null) => {
  const list = [...new Map([...(p.stl_parts || []), ...((p.sliced && p.sliced.files) || [])].map(({ file, name }) => [file, { file, name }])).values()];
  const pl = plate && p.sliced && p.sliced.plates.find((x) => x.index === plate);
  if (!pl) return list;
  const own = pl.model ? list.filter((x) => x.file === pl.model) : list.filter((x) => !p.sliced.plates.some((y) => y.model === x.file));
  return own.length ? own : list;
};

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

  const totals = () => L.partTotals(parts);
  const expected = (t) => (t ? {
    width_mm: t.width_mm, depth_mm: t.depth_mm, height_mm: t.height_mm, weight_g: t.part_g, support_g: t.support_g,
    print_h: Math.floor(t.print_minutes / 60), print_m: t.print_minutes % 60,
  } : null);
  const valOf = (k) => String(L.$(`[name=${k}]`, root).value).trim();
  const numOf = (k) => Number(valOf(k).replace(',', '.'));
  const setVal = (k, v) => { L.$(`[name=${k}]`, root).value = String(v).replace('.', ','); };

  // Alan etiketine değerin nereden geldiği yazılır
  const tag = (name, kind, label = '') => {
    const span = L.$(`[name=${name}]`, root)?.closest('.field')?.querySelector('span');
    if (!span) return;
    span.querySelector('.src-tag')?.remove();
    if (kind) span.insertAdjacentHTML('beforeend', ` <em class="src-tag ${kind}">${label}</em>`);
  };
  const exact = (x) => x.analysis.source === 'program';
  const refreshTags = () => {
    const e = ctx.plates() ? null : expected(totals());
    const from = parts.every(exact) ? 'Dilimleyici' : 'Tahmin';
    for (const k of Object.keys(FIELDS)) {
      const auto = e && Math.abs(numOf(k) - e[k]) < 0.051;
      tag(k, e ? (auto ? 'auto' : 'manual') : null, auto ? (FIELDS[k] === 'dims' ? 'Model' : from) : 'Elle');
    }
  };
  Object.keys(FIELDS).forEach((k) => L.$(`[name=${k}]`, root).addEventListener('input', () => { if (parts.length) refreshTags(); }));

  // Parça eklenince/çıkınca/adet değişince: modelden gelen (veya boş) alanlar yeni toplamla güncellenir,
  // elle değiştirilmiş alanlara dokunulmaz.
  const syncFields = (prevE, only = null) => {
    const e = ctx.plates() ? null : expected(totals()); // tablalar varsa gram ve süre onlardan gelir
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
  const linked = (x) => { const s = ctx.plates(); return !!s && s.plates.some((y) => y.model === x.file); };
  // Tablolar varsa gram ve süre onlardan gelir; kart yalnız modeli gösterir
  const draw = () => {
    if (!parts.length) { box.innerHTML = ''; return; }
    const byPlate = !!ctx.plates();
    const t = totals();
    const fm = fil();
    const stale = (x) => fm && x.analysis.params.density && (!byPlate || linked(x)) && Math.abs(L.stlDensity(fm.material) - x.analysis.params.density) > 0.005;
    const chip = (k, v) => `<span><em>${k}</em>${v}</span>`;
    box.innerHTML = `<div class="stl-parts">
      ${parts.map((x, i) => {
        const a = x.analysis;
        const chips = [
          !byPlate || linked(x) ? chip('Ölçü', `${L.num(a.width_mm, 1)} × ${L.num(a.depth_mm, 1)} × ${L.num(a.height_mm, 1)} mm`) : '',
          byPlate ? '' : chip('Ağırlık', `${L.num(a.part_g, 1)} g`) + chip('Destek', x.no_support ? 'desteksiz' : a.support_g > 0 ? L.num(a.support_g, 1) + ' g' : 'yok') + chip('Süre', L.minutes(a.print_minutes)) + chip('Hesap', exact(x) ? 'Bambu Studio' : L.calc.busy({ calc: { file: x.file } }) ? 'Tahmin, kesini hesaplanıyor' : 'Tahmin'),
          a.params.rotate && a.params.rotate !== 'none' ? chip('Yön', L.esc(rotName(a))) : '',
        ].join('');
        return `<div class="stl-card stl-part" data-pi="${i}">
        <canvas data-mini="${i}" width="340" height="240"></canvas>
        <div style="flex:1;min-width:0">
          <div class="row"><b class="ellipsis stl-name" title="${L.esc(x.name)}">${parts.length > 1 ? `<span class="muted">${i + 1}.</span> ` : ''}${L.esc(x.name)}</b><span class="spacer"></span>
            ${byPlate ? '' : `<label class="stl-qty" title="Bu parçadan üründe kaç adet var">Adet <input type="number" min="1" max="999" step="1" data-pq="${i}" value="${x.qty}"></label>`}
            <button type="button" class="btn sm" data-pre="${i}" title="Baskı yönünü değiştir, baskı risklerine ve ayar önerilerine bak">${L.icon('refresh')} Yön ve riskler</button>
            <button type="button" class="btn sm" data-pcol="${i}" title="Parçalara veya yüzeylere stoktaki filamentlerden renk verin">${L.icon('palette')} Renk ver</button>
            ${L.bambu.button(`data-pbambu="${i}"`)}
            <button type="button" class="btn sm" data-pdown="${i}" title="Dosyanın yüklediğiniz hâlini bilgisayara kaydeder">${L.icon('download')} İndir</button>
            <button type="button" class="btn sm ghost icon" data-pdel="${i}" title="Bu modeli kaldır" aria-label="${L.esc(x.name)} modelini kaldır">${L.icon('x')}</button></div>
          ${chips ? `<div class="stl-chips">${chips}</div>` : ''}
          ${x.color ? `<div class="stl-chips paint-chips">${x.color.slots.map((s, k) => { const f = ctx.filaments.find((y) => y.id === s.filament_id); return `<span><span class="swatch" style="background:${L.esc((f && f.color_hex) || s.hint || '#ddd')}"></span>${L.esc(f ? (f.color || f.name) : 'seçilmedi')} ${L.num(x.color.grams[k] || 0, 1)} g</span>`; }).join('')}</div>` : ''}
          ${!byPlate && !exact(x) && x.why ? `<div class="muted small mt-s stl-warn">${L.icon('alert')} Gram ve süre tahmindir: ${L.esc(x.why)}.</div>` : ''}
          ${a.warnings && a.warnings.length ? `<div class="muted small mt-s stl-warn">${L.icon('alert')} ${L.esc(a.warnings[0])}</div>` : ''}
        </div></div>`;
      }).join('')}
      ${parts.some(stale) ? `<div class="note-box row">Gram ve süre ${L.esc([...new Set(parts.filter(stale).map((x) => x.analysis.params.material))].join(', '))} için hesaplandı, seçili filament ${L.esc(fm.material)}.<span class="spacer"></span><button type="button" class="btn sm" id="stlReAll">${L.icon('refresh')} Yeniden hesapla</button></div>` : ''}
      ${!byPlate && parts.length > 1 ? `<div class="stl-total row"><div><b>Toplam: ${parts.length} parça (${t.pieces} adet baskı)</b>
          <div class="stl-chips">${chip('Ağırlık', `${L.num(t.part_g, 1)} g`)}${chip('Destek', `${L.num(t.support_g, 1)} g`)}${chip('Süre', L.minutes(t.print_minutes))}${chip('En büyük parça', `${L.num(t.width_mm, 1)} × ${L.num(t.depth_mm, 1)} × ${L.num(t.height_mm, 1)} mm`)}</div></div></div>` : ''}
    </div>`;
    const reAll = L.$('#stlReAll', box);
    if (reAll) reAll.onclick = () => refine(parts.filter(stale), true);
    L.$$('[data-pq]', box).forEach((inp) => { inp.onchange = () => {
      const i = Number(inp.dataset.pq);
      const q = Math.round(Number(inp.value));
      if (!(q >= 1 && q <= 999)) { L.toast('Adet 1 ile 999 arasında olmalı.', 'error'); inp.value = parts[i].qty; return; }
      const prevE = expected(totals());
      parts[i].qty = q; syncFields(prevE); changed();
    }; });
    L.$$('[data-pre]', box).forEach((b) => { b.onclick = () => reopen(Number(b.dataset.pre)); });
    L.$$('[data-pcol]', box).forEach((b) => { b.onclick = async () => {
      const x = parts[Number(b.dataset.pcol)];
      b.disabled = true;
      const res = await L.colorDialog(x, { filaments: ctx.filaments, mainFilamentId: fil()?.id || null });
      b.disabled = false;
      if (!res) return;
      x.color = res;
      changed();
      if (ctx.colorsChanged) ctx.colorsChanged(L.paint.totals(parts));
    }; });
    L.$$('[data-pbambu]', box).forEach((b) => { b.onclick = () => L.bambu.open([parts[Number(b.dataset.pbambu)]], { productId: ctx.productId, button: b }); });
    L.$$('[data-pdown]', box).forEach((b) => { b.onclick = () => { const x = parts[Number(b.dataset.pdown)]; return L.downloadFile(x.file, x.name); }; });
    L.$$('[data-pdel]', box).forEach((b) => { b.onclick = async () => {
      const i = Number(b.dataset.pdel);
      if (!await L.confirm(`"${parts[i].name}" modeli üründen kaldırılsın mı?`, { detail: byPlate ? 'Tablolar ve gram, süre bilgileri kalır; yalnız model dosyası üründen çıkar.' : parts.length === 1 ? 'Ürüne yazılmış gramaj, süre ve ölçüler olduğu gibi kalır.' : 'Modelden gelen gramaj, süre ve ölçüler kalan parçalara göre güncellenir; elle değiştirdiğiniz alanlara dokunulmaz.' })) return;
      const prevE = expected(totals());
      parts.splice(i, 1);
      if (parts.length) syncFields(prevE);
      changed();
      if (ctx.filesChanged) ctx.filesChanged();
    }; });
    drawMinis();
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

  // Model penceresi: yön, riskler, ayar önerisi. index verilirse o parça güncellenir. Aktarılınca dilimleyici arka planda kesin değeri hesaplar.
  const run = async (res, index = null, before = null) => {
    const byPlate = !!ctx.plates() && index !== null;
    const multi = parts.length + (index === null ? 1 : 0) > 1;
    const out = await L.stlDialog(res, {
      productId: p.id || null,
      filamentId: fil()?.id || null, printerId: printerId(), color: color(), hasImage: !!ctx.getImage(),
      noSupport: index !== null ? parts[index].no_support : false,
      noDims: res.plates > 1,
      note: byPlate ? `Gram ve süre tablalardan gelir; ${linked(parts[index]) ? 'yönü veya desteği değiştirirseniz bu modelin tablası yenilenir' : 'buradaki değerler yalnız bilgi içindir'}.` : multi ? 'Bu ürün birden çok parçadan oluşuyor: işaretli değerler <b>bütün parçaların toplamı</b> olarak yazılır (ölçüler en büyük parçadan).' : '',
    });
    if (!out) return false;
    if (before) before();
    const prevE = expected(totals());
    const part = { file: out.file, name: out.name || res.name || 'model.stl', qty: index !== null ? parts[index].qty : 1, no_support: !out.apply.support, analysis: out.analysis, color: index !== null && parts[index].file === out.file ? parts[index].color : null, mesh: out.mesh };
    if (index !== null) parts[index] = part; else parts.push(part);
    syncFields(prevE, { dims: out.apply.dims, weight: out.apply.weight, support: true, time: out.apply.time });
    if (out.image) ctx.setImage(out.image);
    changed();
    if (!byPlate || linked(part)) refine([part]);
    return true;
  };
  const printerId = () => Number((L.$('[name=printer_id]', root) || {}).value) || null;
  // Dosya okunurken kutunun üstünde durum satırı: ne yapıldığı, geçen süre ve vazgeçme.
  // Program bu sırada kullanılabilir. Ürün formu kapanırsa iş durdurulur. Vazgeçilirse veya hata olursa null döner.
  const job = L.modelJob();
  let busyBar = null;
  const work = async (text, fn) => {
    if (busyBar) { L.toast('Önceki dosya işlemi sürüyor; bitmesini bekleyin veya vazgeçin.', 'info'); return null; }
    const bar = busyBar = Object.assign(document.createElement('div'), { className: 'stl-busybar' });
    bar.innerHTML = `<span class="spin"></span><div><b role="status"></b><div class="muted small"><span data-sec>0 sn</span> · Arka planda yapılıyor, formu doldurmaya devam edebilirsiniz.</div></div><button type="button" class="btn sm" data-stop>Vazgeç</button>`;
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
    L.$('[data-stop]', bar).onclick = stop;
    try {
      const r = await fn(job.start(), { say: (t) => { label.textContent = t; }, stopped: () => stopped });
      return stopped || !box.isConnected ? null : r;
    } catch (e) {
      if (!stopped) L.toast(e.message || 'Dosya işlemi tamamlanamadı.', 'error');
      return null;
    } finally { clearInterval(tick); bar.remove(); busyBar = null; }
  };
  // Dilimleme arka planda yapılır (calc.js); sonuç gelince calcDone çağrılır. again: filament değişti, önce ölçüm de yenilenir
  const jobOf = (x) => ({ name: x.name, size: x.analysis ? x.analysis.print_minutes : 0, filament_id: fil()?.id || null, printer_id: printerId(), ...(x.analysis ? L.partSpec(x) : { file: x.file }) });
  const refine = async (list, again = false) => {
    if (again) {
      const ok = await work('Model ölçülüyor…', async (id, ui) => {
        for (const [i, x] of list.entries()) {
          if (ui.stopped()) return false;
          ui.say(`${list.length > 1 ? `${i + 1} / ${list.length} · ` : ''}${x.name} ölçülüyor…`);
          const r = await L.sys('sys.stlAnalyze', { file: x.file, filament_id: fil()?.id || null, rotate: x.analysis.params.rotate, job: id }, { quiet: true });
          if (!parts.includes(x)) continue;
          const prevE = expected(totals());
          x.analysis = r.analysis; x.mesh = r.mesh; syncFields(prevE);
        }
        return true;
      });
      if (!ok) return;
    }
    const left = list.filter((x) => parts.includes(x));
    left.forEach((x) => { x.why = null; if (ctx.plates()) ctx.modelChanged(x); });
    ctx.calc.add(left.map(jobOf));
    changed();
  };
  const fits = (x, t) => { const s = L.partSpec(x); return !t.project && s.file === t.file && s.rotate === t.rotate && s.support === t.support && !exact(x); };
  // Sonuç geldi: ölçümü buna uyan modellerin tahmini, kesin değerle değişir. Değişen varsa true
  const calcDone = (t) => {
    const hit = parts.filter((x) => fits(x, t));
    if (!hit.length) return false;
    const prevE = expected(totals());
    hit.forEach((x) => { L.partCalc(x, t.result); x.why = null; });
    if (!ctx.plates()) { syncFields(prevE); draw(); refreshTags(); }
    return true;
  };
  const calcFailed = (t) => {
    if (t && t.state === 'olmadi') parts.filter((x) => fits(x, t)).forEach((x) => { x.why = t.result.reason; });
    if (!ctx.plates()) draw();
  };
  const reopen = async (i) => {
    const x = parts[i];
    const r = await work(`${x.name} ölçülüyor…`, (id) => L.sys('sys.stlAnalyze', { file: x.file, filament_id: fil()?.id || null, rotate: x.analysis.params.rotate, job: id }, { quiet: true }));
    if (!r) return;
    await run({ ...r, name: x.name }, i);
  };
  L.$('[name=filament_id]', root).addEventListener('change', () => { if (parts.length) draw(); });
  return {
    get: () => ({ stl_parts: parts.map(({ file, name, qty, no_support, analysis, color }) => ({ file, name, qty, no_support, analysis, color: color || null })) }),
    list: () => parts, set: (list) => { parts.splice(0, parts.length, ...list); }, redraw: () => { draw(); refreshTags(); },
    busy: () => !!busyBar, work, jobOf, calcDone, calcFailed, single: (res, before) => run(res, null, before),
  };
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
      <div style="flex:2"><b>${L.esc(l.name)}</b>${l.variants.length ? `<select data-qf="variant" style="margin-top:4px">${l.separate ? '' : '<option value="">Ana ürün</option>'}${l.variants.map((v) => `<option value="${v.id}" ${v.id === l.variant_id ? 'selected' : ''}>${L.esc(v.name)}</option>`).join('')}</select>` : ''}</div>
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
    const v0 = L.plateItems(p)[0] || null; // dosyadaki ürünler ayrıysa biri seçili gelir
    lines.push({ product_id: p.id, name: p.name, separate: p.separate, variants: p.variants || [], variant_id: v0 && v0.id, variant_name: v0 && v0.name, qty: 1, unit_price_kurus: v0 ? v0.price_kurus ?? p.price_kurus : p.price_kurus, base_price: p.price_kurus, discount_kurus: 0, note: '', unit_cost_kurus: p.unit_cost_kurus, weight_g: p.weight_g + p.support_g + p.waste_g, print_minutes: p.print_minutes, image: p.image ? L.imgUrl(p.image) : null });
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

// Seçili tablaların toplamı: süre ve gramlar toplanır, aynı filament (dilimleyicideki sıra no) tek satır olur.
L.slicedMerge = (plates) => {
  if (plates.length === 1) return plates[0];
  const r2 = (x) => Math.round(x * 100) / 100;
  const sum = (k) => r2(plates.reduce((a, p) => a + (p[k] || 0), 0));
  const fils = new Map();
  for (const f of plates.flatMap((p) => p.filaments)) {
    const x = fils.get(f.index);
    if (!x) fils.set(f.index, { ...f }); else { x.grams = r2(x.grams + f.grams); x.grams0 = r2((x.grams0 || 0) + (f.grams0 || 0)); x.support = x.support || f.support; }
  }
  const first = (plates[0] && plates[0].settings) || null;
  const heights = plates.map((p) => (p.settings && p.settings.height_mm) || 0);
  return {
    index: null, minutes: sum('minutes'), total_g: sum('total_g'), wipe_g: sum('wipe_g'), objects: sum('objects'),
    filaments: [...fils.values()].sort((a, b) => a.index - b.index),
    settings: first && { ...first, height_mm: Math.max(...heights) || null },
  };
};

// Elle düzeltme: yeni toplam, seçili tablalara verilen ağırlıklar oranında dağıtılır; tabla çıkarılınca toplam tutarlı kalır.
// weights: yazmaya başlanan andaki değerler (her tuşta yeniden ölçeklenip kaymasın diye)
L.slicedSplit = (total, weights) => {
  const r2 = (x) => Math.round(x * 100) / 100;
  const sum = weights.reduce((a, x) => a + x, 0);
  const out = weights.map((w) => r2(sum > 0 ? (total * w) / sum : total / weights.length));
  const big = out.indexOf(Math.max(...out));
  if (big >= 0) out[big] = r2(out[big] + total - out.reduce((a, x) => a + x, 0)); // yuvarlama farkı en büyük paya
  return out;
};
L.slicedSetGrams = (plates, index, total, weights) => {
  const list = plates.filter((p) => p.filaments.some((f) => f.index === index));
  const of = (p) => p.filaments.find((f) => f.index === index);
  L.slicedSplit(total, weights || list.map((p) => of(p).grams)).forEach((g, i) => {
    of(list[i]).grams = g;
    list[i].total_g = Math.round(list[i].filaments.reduce((a, f) => a + f.grams, 0) * 100) / 100;
  });
};
L.slicedSetMinutes = (plates, total, weights) => {
  const parts = L.slicedSplit(total, weights || plates.map((p) => p.minutes || 0)).map(Math.round);
  const big = parts.indexOf(Math.max(...parts));
  parts[big] += total - parts.reduce((a, x) => a + x, 0);
  plates.forEach((p, i) => { p.minutes = parts[i]; });
};
// Elle girilen tablada dilimleyici değeri yoktur; "düzeltildi" sayılmaz
L.slicedEdited = (p) => !p.manual && ((p.minutes || 0) !== (p.minutes0 || 0) || p.filaments.some((f) => f.grams !== f.grams0));
// Okunan dosya veya üründe saklanan kayıt → düzenlenebilir kopya (dilimleyicinin ilk değerleri grams0 / minutes0)
L.slicedOpen = (res) => {
  // Tabla toplamı = renklerinin toplamı (dilimleyicinin yuvarlanmış toplamı 0,01 g farklı olabiliyor)
  const total = (p) => Math.round(p.filaments.reduce((a, f) => a + f.grams, 0) * 100) / 100 || p.total_g;
  const plates = res.plates.map((p) => ({
    ...p, total_g: total(p), settings: p.settings || res.settings || {}, minutes: p.minutes || 0, minutes0: p.minutes0 === undefined ? p.minutes || 0 : p.minutes0,
    total0: p.total0 === undefined ? p.total_g : p.total0, filaments: p.filaments.map((f) => ({ ...f, grams0: f.grams0 === undefined ? f.grams : f.grams0 })),
  }));
  return { ...res, plates };
};
// Yeniden dilimlenip tekrar seçilen dosya: sırası, türü ve rengi aynı kalan filamentlerin stok eşlemesi ve rolü korunur
L.slicedCarry = (res, old) => {
  if (!old) return res;
  const key = (f) => `${f.index}|${f.type || ''}|${f.color || ''}`;
  const keys = (s) => new Map(s.plates.flatMap((p) => p.filaments.map((f) => [f.index, key(f)])));
  const a = keys(res); const b = keys(old);
  return { ...res, map: (old.map || []).filter((m) => a.has(m.index) && a.get(m.index) === b.get(m.index)) };
};
L.fileStem = (n) => String(n || '').replace(/(\.gcode)?\.[^.]+$/i, '');
// ---- Dosyadan tabla kurma. fil: ürünün ana filamenti (yoksa null)
// Tek filamentli tabla (STL veya dilimlenemeyen dosya)
L.simplePlate = (grams, more, fil) => {
  const g = Math.round(grams * 100) / 100;
  return { index: 1, name: null, objects: 1, wipe_g: null, settings: {}, total_g: g, ...more, filaments: [{ index: 1, grams: g, type: fil ? fil.material : null, name: fil ? fil.feature || null : null, vendor: fil ? fil.brand : null, color: fil ? fil.color_hex : null, support: false }] };
};
const simpleMap = (fil) => [{ index: 1, filament_id: (fil || {}).id || null, role: 'ana' }];
const measured = (a) => [a.width_mm, a.depth_mm, a.height_mm];
L.modelPlate = (x, fil) => {
  const a = x.analysis;
  return { file: x.name, files: [], plates: [L.simplePlate((a.part_g + (x.no_support ? 0 : a.support_g)) * (x.qty || 1), {
    name: L.fileStem(x.name), model: x.file, minutes: a.print_minutes * (x.qty || 1), qty: x.qty || 1, source: a.source || 'tahmin', dims: measured(a),
    calc: a.source ? null : { ...L.partSpec(x), plate: null, n: x.qty || 1 }, settings: { height_mm: a.height_mm, layer_mm: a.params.layer_mm },
    thumbnail: x.mesh ? L.stl.snapshot(x.mesh, { color: (fil || {}).color_hex || '#D4A657', overhangSin: -1, inverted: a.inverted }, 320) : null,
  }, fil)], map: simpleMap(fil) };
};
// Dilimleyici sonucu henüz olmayan proje: tablalar tahminle gelir. r: sys.fileImport sonucu
L.guessPlates = (r, fil) => ({
  file: r.name, files: [{ name: r.name, file: r.model.file }], unsliced: [], map: simpleMap(fil),
  plates: r.model.plate_list.map((x) => L.simplePlate(x.analysis.part_g + x.analysis.support_g, { index: x.index, name: x.name, objects: x.objects, copies: x.copies, minutes: x.analysis.print_minutes, source: 'tahmin', calc: { file: r.model.file, plate: x.index, n: 1 }, thumbnail: x.thumbnail || null, dims: r.model.plate_list.length > 1 && x.objects > 1 ? null : measured(x.analysis), settings: { height_mm: x.analysis.height_mm } }, fil)),
});
// Tablalarda geçen filamentler (renk sütunları), sıra numarasına göre
L.slicedSlots = (plates) => {
  const out = new Map();
  for (const f of plates.flatMap((p) => p.filaments)) {
    if (!out.has(f.index)) out.set(f.index, { index: f.index, type: f.type || null, name: f.name || null, vendor: f.vendor || null, color: f.color || null, support: !!f.support });
    else if (f.support) out.get(f.index).support = true;
  }
  return [...out.values()].sort((a, b) => a.index - b.index);
};
// İkinci dosyanın tablalarını ekler: türü, rengi ve adı aynı filament var olan sütuna, farklısı yeni sütuna gider
// Birleşen dosyaların adı: en çok iki ad yazılır, fazlası sayılır ("a.stl + b.3mf + 3 dosya")
L.slicedFileName = (a, b) => {
  const all = [a, b].filter(Boolean).join(' + ').split(' + ').filter(Boolean);
  const more = /^(\d+) dosya$/;
  const names = all.filter((x) => !more.test(x));
  const n = all.length - names.length ? all.filter((x) => more.test(x)).reduce((s, x) => s + Number(more.exec(x)[1]), 0) : 0;
  const rest = n + Math.max(0, names.length - 2);
  return [...names.slice(0, 2), ...(rest ? [`${rest} dosya`] : [])].join(' + ') || null;
};
L.slicedAppend = (base, add, slots = L.slicedSlots(base.plates)) => {
  const key = (f) => [f.type, f.color, f.name].map((x) => x || '').join('|');
  const free = new Set(slots.map((s) => s.index));
  const to = new Map();
  let lastF = Math.max(0, ...slots.map((s) => s.index));
  let lastP = Math.max(0, ...base.plates.map((p) => p.index));
  for (const s of L.slicedSlots(add.plates)) {
    const hit = slots.find((x) => free.has(x.index) && key(x) === key(s));
    if (hit) free.delete(hit.index); else lastF += 1;
    to.set(s.index, hit ? hit.index : lastF);
  }
  const stem = String(add.file || '').replace(/(\.gcode)?\.[^.]+$/i, '');
  const added = L.slicedOpen(add).plates.map((p) => ({ ...p, index: (lastP += 1), name: p.name || stem || null, filaments: p.filaments.map((f) => ({ ...f, index: to.get(f.index) })) }));
  return { ...base, file: L.slicedFileName(base.file, add.file), files: [...(base.files || []), ...(add.files || [])], generator: base.generator || add.generator, printer: base.printer || add.printer, plates: [...base.plates, ...added] };
};
// Seçili tablaların toplamı ve ürün başına düşen değerler (ürün formundaki kutu ve "formdakinden farklı" uyarısı)
L.slicedSummary = (s) => {
  const list = s.plates.filter((p) => s.picked.includes(p.index));
  const t = L.slicedMerge(list);
  return { count: list.length, total_g: t.total_g, minutes: t.minutes || 0, per_g: Math.round((t.total_g / s.qty) * 100) / 100, per_minutes: Math.round((t.minutes || 0) / s.qty), edited: list.some(L.slicedEdited) };
};
// Her tabla kendi başına satılan ürün mü? (sliced.mode, 0.23.0)
L.slicedSeparate = (s) => !!s && s.mode === 'ayri' && s.plates.filter((p) => s.picked.includes(p.index)).length > 1;
// Tahmini tablanın etiketi: kesin değeri hesaplanıyorsa o, değilse "tahmin"
L.plateGuess = (p) => (L.calc && L.calc.busy(p) ? '<span class="calc-wait">hesaplanıyor…</span>' : '<b class="neg">tahmin</b>');
// Gram ve sürenin kaynağı, kısa etiket olarak
L.slicedSource = (plates) => {
  const guess = plates.filter((p) => p.source === 'tahmin');
  return guess.length ? L.plateGuess(guess.find((p) => !(L.calc && L.calc.busy(p))) || guess[0]) : plates.some((p) => p.source === 'program') ? 'Bambu Studio hesabı' : '';
};
// Dosyadaki filament → stoktaki en yakın filament (tür + renk + marka / özellik)
L.slicedMatch = (pool, sf) => {
  if (!sf.type && !sf.color) return null;
  const norm = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const rgb = (h) => { const m = /^#?([0-9a-f]{6})/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const dist = (a, b) => { const x = rgb(a); const y = rgb(b); return x && y ? Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) : 200; };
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
// Renklerin rolü (index → rol). Seçilmemişse: en çok kullanılan ana, destek işaretli olan destek, kalanlar ek renk
L.slicedRoles = (slots, gramsOf) => {
  const used = slots.filter((s) => gramsOf(s.index) > 0);
  const base = used.length ? used : slots;
  const sup = base.length > 1 ? base.filter((s) => s.support) : [];
  const rest = base.filter((s) => !sup.includes(s));
  const main = (rest.length ? rest : base).slice().sort((a, b) => gramsOf(b.index) - gramsOf(a.index))[0];
  const out = new Map(slots.map((s) => [s.index, s === main ? 'ana' : sup.includes(s) ? 'destek' : 'renk']));
  const mine = (s) => s.role || out.get(s.index);
  if (base.filter((s) => mine(s) === 'ana').length === 1) slots.forEach((s) => out.set(s.index, mine(s)));
  return out;
};
// Tabloların toplamı → ürünün ana filamenti, gramları, ek renkleri ve süresi (bir ürüne düşen)
L.slicedTotals = (s) => {
  const r2 = (x) => Math.round(x * 100) / 100;
  const per = (g) => r2(g / s.qty);
  const list = s.plates.filter((p) => s.picked.includes(p.index));
  const rows = (s.map || []).map((x) => ({ ...x, grams: r2(list.reduce((a, pl) => a + ((pl.filaments.find((f) => f.index === x.index) || {}).grams || 0), 0)) })).filter((x) => x.grams > 0);
  const ana = rows.find((x) => x.role === 'ana');
  const renk = rows.filter((x) => x.role === 'renk');
  const destek = rows.filter((x) => x.role === 'destek');
  const sum = (a) => a.reduce((t, x) => t + x.grams, 0);
  return {
    filament_id: (ana && ana.filament_id) || null, weight_g: per(sum([...(ana ? [ana] : []), ...renk])), support_g: per(sum(destek)),
    // Ana filamentle aynı stok filamentine eşlenen renkler ayrı satır olmaz, ana filamente sayılır
    materials: [...renk.filter((x) => !ana || x.filament_id !== ana.filament_id), ...destek].map((x) => ({ filament_id: x.filament_id, grams: per(x.grams), role: x.role })).filter((x) => x.grams > 0),
    print_minutes: Math.round(list.reduce((a, x) => a + (x.minutes || 0), 0) / s.qty),
  };
};
// Tablaların dosyadan gelen resimlerini görseller klasörüne yazar; kaç resim yazıldığı döner
L.plateImages = async (plates) => {
  let n = 0;
  for (const p of plates) if (p.thumbnail && !p.image) { p.image = await L.sys('sys.saveImageData', { dataUrl: p.thumbnail }); delete p.thumbnail; n += 1; }
  return n;
};
// Dilimleyicinin sonucu, aynı dosyanın tahmini tablalarının yerine yazılır; elle değiştirilmiş tablaya dokunulmaz.
// s: { plates, map }. Değişen tabla yoksa null döner. Renkler var olan sütunlara (tür + renk + ad) bağlanır, olmayan için sütun açılır.
L.slicedFill = (s, task, filaments) => {
  const r = task.result;
  const r2 = (x) => Math.round(x * 100) / 100;
  const src = (p) => (task.project ? r.plates.find((x) => x.index === p.calc.plate) : p.calc.rotate === task.rotate && !!p.calc.support === !!task.support);
  const hit = s.plates.filter((p) => p.source === 'tahmin' && p.calc && p.calc.file === task.file && !!p.calc.plate === !!task.project && !L.slicedEdited(p) && src(p));
  if (!hit.length) return null;
  if (!task.project) {
    return { ...s, plates: s.plates.map((p) => {
      if (!hit.includes(p)) return p;
      const g = r2(r.grams * (p.calc.n || 1)); const m = r.minutes * (p.calc.n || 1);
      const parts = L.slicedSplit(g, p.filaments.map((f) => f.grams)); // elle renklere bölünmüşse oranı korunur
      return { ...p, total_g: g, total0: g, minutes: m, minutes0: m, source: 'program', calc: null, filaments: p.filaments.map((f, i) => ({ ...f, grams: parts[i], grams0: parts[i] })) };
    }) };
  }
  const key = (f) => [f.type, f.color, f.name].map((x) => x || '').join('|');
  const slots = L.slicedSlots(s.plates.filter((p) => !hit.includes(p)));
  // Yeniden hesaplanan tablanın kendi renkleri: aynı renk yine gelirse seçilmiş stok filamenti ve rolü korunur
  slots.push(...L.slicedSlots(hit).filter((x) => !slots.some((y) => y.index === x.index) && (s.map || []).some((m) => m.index === x.index)));
  const free = new Set(slots.map((x) => x.index));
  const to = new Map();
  let last = Math.max(0, ...L.slicedSlots(s.plates).map((x) => x.index), ...(s.map || []).map((m) => m.index));
  const fresh = [];
  for (const f of L.slicedSlots(hit.map(src))) {
    const same = slots.find((x) => free.has(x.index) && key(x) === key(f));
    if (same) free.delete(same.index); else { last += 1; fresh.push({ ...f, index: last }); }
    to.set(f.index, same ? same.index : last);
  }
  const plates = s.plates.map((p) => {
    if (!hit.includes(p)) return p;
    const n = L.slicedOpen({ plates: [src(p)] }).plates[0];
    return { ...p, total_g: n.total_g, total0: n.total0, minutes: n.minutes, minutes0: n.minutes0, wipe_g: n.wipe_g || null, objects: n.objects || p.objects, settings: n.settings || p.settings,
      ...(n.thumbnail && !p.image ? { thumbnail: n.thumbnail } : {}), source: 'program', calc: null, filaments: n.filaments.map((f) => ({ ...f, index: to.get(f.index) })) };
  });
  const used = new Set(L.slicedSlots(plates).map((x) => x.index));
  const main = (s.map || []).find((m) => m.role === 'ana');
  const stock = filaments.filter((f) => f.active !== 0 && L.filamentInStock(f));
  const map = [...(s.map || []).filter((m) => used.has(m.index)),
    ...fresh.map((f) => ({ index: f.index, support: f.support, filament_id: (L.slicedMatch(stock, f) || {}).id || (main && main.filament_id) || null, role: null }))];
  const roles = L.slicedRoles(map, (i) => plates.reduce((a, p) => a + ((p.filaments.find((f) => f.index === i) || {}).grams || 0), 0));
  return { ...s, plates, generator: s.generator || r.generator || null, printer: s.printer || r.printer || null, map: map.map((m) => ({ index: m.index, filament_id: m.filament_id, role: roles.get(m.index) })) };
};
L.plateName = (p) => `Tabla ${p.index}${p.name ? ` · ${p.name}` : ''}`;
// Tabla dökümü (salt okunur): hangi tablaya hangi renkten kaç gram, ne kadar süre ve filament tutarı
L.slicedTable = (s, filaments) => {
  const plates = s.plates.filter((p) => s.picked.includes(p.index));
  const slots = L.slicedSlots(plates).filter((x) => plates.some((p) => p.filaments.some((f) => f.index === x.index && f.grams > 0)));
  const stock = (i) => { const m = (s.map || []).find((x) => x.index === i); return (m && filaments.find((f) => f.id === m.filament_id)) || null; };
  const g = (p, i) => (p.filaments.find((f) => f.index === i) || { grams: 0 }).grams;
  const cost = (p) => slots.reduce((a, x) => { const f = stock(x.index); return a + (f ? (g(p, x.index) / 1000) * f.price_kg_kurus : 0); }, 0);
  const num = (v) => (v > 0 ? `${L.num(v, 2)} g` : '<span class="muted">—</span>');
  const sum = L.slicedMerge(plates);
  const head = (x) => { const f = stock(x.index); return `<th class="n"><span class="swatch" style="background:${L.esc((f && f.color_hex) || x.color || '#ddd')}"></span> ${L.esc(f ? f.color || f.name : x.type || `Renk ${x.index}`)}</th>`; };
  return `<div class="table-wrap plate-table"><table class="t"><thead><tr><th>Tabla</th><th class="n">Süre</th>${slots.map(head).join('')}<th class="n">Toplam</th><th class="n">Filament tutarı</th></tr></thead><tbody>
    ${plates.map((p) => `<tr><td><div class="row plate-cell">${p.image ? `<img src="${L.imgUrl(p.image)}" alt="">` : ''}<span>${L.esc(L.plateName(p))}${p.source === 'tahmin' ? ` <span class="small">${L.plateGuess(p)}</span>` : ''}</span></div></td><td class="n">${p.minutes ? L.minutes(p.minutes) : '—'}</td>${slots.map((x) => `<td class="n">${num(g(p, x.index))}</td>`).join('')}<td class="n"><b>${L.num(p.total_g, 2)} g</b></td><td class="n">${L.money(Math.round(cost(p)))}</td></tr>`).join('')}
    </tbody>${plates.length > 1 ? `<tfoot><tr><td>Toplam (${plates.length} tabla)</td><td class="n">${sum.minutes ? L.minutes(sum.minutes) : '—'}</td>${slots.map((x) => `<td class="n">${num(g(sum, x.index))}</td>`).join('')}<td class="n">${L.num(sum.total_g, 2)} g</td><td class="n">${L.money(Math.round(plates.reduce((a, p) => a + cost(p), 0)))}</td></tr></tfoot>` : ''}</table></div>`;
};

// ---- Tabla penceresi: her satır bir tabla, her renk bir sütun (0.21.0)
// Tablalar dilimlenmiş dosyadan (G-code / .gcode.3mf) gelir veya elle eklenir. Her tablanın süresi ve her renginin gramı ayrı yazılır;
// en alttaki toplam değiştirilirse fark seçili tablalara oranlı dağıtılır. Her renk stoktaki bir filamente eşlenir, rolü seçilir
// (ana / renk / destek). Kayıt ürünle saklanır, dosya olmadan yeniden açılır.
// source: okunan dosya veya üründeki kayıt (products.sliced). form: ürün formundaki şimdiki { grams, minutes }
L.slicedDialog = (source, { filaments, hasImage, form = null, calc = null }) => new Promise((resolve) => {
  let done = false;
  const saved = !!source.picked; // üründe saklanan kayıt (veya elle giriş) düzenleniyor
  let res = L.slicedOpen(source);
  const mapped = new Map((source.map || []).map((m) => [m.index, m]));
  const mapIds = new Set([...mapped.values()].map((m) => m.filament_id));
  const pool = filaments.filter((f) => L.filamentInStock(f) || mapIds.has(f.id)).sort(L.filamentSort);
  const byId = (id) => pool.find((f) => f.id === id) || null;
  const r2 = (x) => Math.round(x * 100) / 100;
  const inp = (g) => String(g).replace('.', ',');
  const match = (sf) => L.slicedMatch(pool, sf);
  const initSlot = (s) => {
    const m = mapped.get(s.index);
    const f = m ? byId(m.filament_id) : match(s);
    return { ...s, filament_id: f ? f.id : null, role: m ? m.role : null };
  };
  let slots = L.slicedSlots(res.plates).map(initSlot);
  const picked = new Set(res.plates.filter((p) => !saved || source.picked.includes(p.index)).map((p) => p.index));
  const chosen = () => res.plates.filter((p) => picked.has(p.index));
  let mode = source.mode || 'ayri'; // birden çok tablada: her tabla ayrı ürün / hepsi tek ürün
  const sep = () => mode === 'ayri' && chosen().length > 1;
  const unitQty = (p) => p.qty || p.copies || 1; // ayrı üründe bir tabladan çıkan adet
  const plateBy = (i) => res.plates.find((p) => p.index === i);
  const srcOf = (p) => (p && (p.thumbnail || (p.image ? L.imgUrl(p.image) : null))) || null;
  let imgI = source.img || (res.plates.find(srcOf) || { index: null }).index; // ürün görseli alınacak tabla
  let qtyText = saved ? String(source.qty) : null; // kullanıcının yazdığı adet; yazılmadıysa seçime göre önerilir
  const ap = {}; // aktarma seçenekleri
  const defQty = (list) => (list.length === 1 && (list[0].copies || list[0].objects)) || 1; // birden çok tabla: tek ürünün parçaları varsayılır
  const cell = (p, i) => p.filaments.find((f) => f.index === i) || null;
  const setGrams = (p, i, g) => {
    let f = cell(p, i);
    if (!f) { const { filament_id, role, ...s } = slots.find((x) => x.index === i); f = { ...s, grams: 0, grams0: 0 }; p.filaments.push(f); p.filaments.sort((a, b) => a.index - b.index); }
    f.grams = g;
    p.total_g = r2(p.filaments.reduce((a, x) => a + x.grams, 0));
  };
  const slotTotal = (i, list = chosen()) => r2(list.reduce((a, p) => a + ((cell(p, i) || {}).grams || 0), 0));
  const roles = () => { const list = chosen(); return L.slicedRoles(slots, (i) => slotTotal(i, list)); };
  const colorName = (s) => { const f = byId(s.filament_id); return f ? f.color || f.name : s.type || `Renk ${s.index}`; };
  const colorHex = (s) => { const f = byId(s.filament_id); return (f && f.color_hex) || s.color || '#ddd'; };
  const costOf = (p) => Math.round(slots.reduce((a, s) => { const f = byId(s.filament_id); return a + (f ? (((cell(p, s.index) || {}).grams || 0) / 1000) * f.price_kg_kurus : 0); }, 0));
  const info = (pl) => {
    const s = pl.settings || {};
    return [res.generator, res.printer, s.layer_mm ? `${L.num(s.layer_mm, 2)} mm katman` : '', s.infill ? `%${String(s.infill).replace('%', '').trim()} dolgu` : '',
      s.nozzle_mm ? `${L.num(s.nozzle_mm, 1)} mm nozul` : '', s.support === true ? 'destek açık' : s.support === false ? 'destek kapalı' : ''].filter(Boolean);
  };
  const missing = (res.unsliced || []).length ? `<div class="note-box" style="margin-bottom:10px">Bu dosyada ${res.plates.length + res.unsliced.length} tabla var ama ${res.unsliced.length} tanesi dilimlenmemiş (tabla ${res.unsliced.join(', ')}); süre ve gramı bilinmediği için gelmedi. Dilimleyicide bütün tablaları dilimleyip dosyayı yeniden ekleyin veya "Boş tabla ekle" ile kendiniz yazın.</div>` : '';
  // Yeni eklenen dosyada gram ve sürenin nereden geldiği; hesap sürerken pencere kullanılır, sonuç geldikçe yenilenir
  const notice = () => {
    const guess = res.plates.filter((p) => p.source === 'tahmin' && !L.slicedEdited(p));
    const wait = guess.filter((p) => L.calc.busy(p)).length;
    const why = calc && calc.reason();
    const box = (cls, text) => `<div class="${cls}" style="margin-bottom:10px">${L.esc(text)}</div>`;
    if (wait) return box('info-box small', `Gram ve süreler şimdilik tahmini. Bambu Studio kesin değerleri arka planda hesaplıyor ve geldikçe buraya yazıyor (${res.plates.length - guess.length} / ${res.plates.length} hazır). Beklemeden ürüne aktarabilirsiniz.`);
    if (!source.fresh) return '';
    if (guess.length) return box('note-box', `"Tahmin" yazan tablaların gramı ve süresi yaklaşıktır${why ? `: ${why}` : ''}. Kesin değer için dosyayı dilimleyicide dilimleyip .gcode.3mf olarak ekleyebilir veya değerleri burada düzeltebilirsiniz.`);
    return res.plates.some((p) => p.source === 'program') ? box('info-box small', 'Gram ve süreyi Bambu Studio hesapladı.') : '';
  };
  const drift = (() => {
    if (!saved || !form) return '';
    const t = L.slicedSummary(source);
    const differs = Math.abs(form.grams - t.per_g) > 0.05 || (t.per_minutes > 0 && form.minutes !== t.per_minutes);
    return differs ? `<div class="note-box" style="margin-bottom:10px">Ürün formundaki değerler bu kayıttan farklı (formda ${L.num(form.grams, 1)} g, ${L.minutes(form.minutes)}). "Ürüne aktar" derseniz formdakilerin yerine buradakiler yazılır.</div>` : '';
  })();

  // ---- çizim
  const timeHtml = (attr, minutes, label) => `<div class="sl-time"><input type="text" inputmode="numeric" data-th="${attr}" aria-label="${L.esc(label)}, saat" value="${minutes ? Math.floor(minutes / 60) : ''}" placeholder="0"><em>sa</em><input type="text" inputmode="numeric" data-tm="${attr}" aria-label="${L.esc(label)}, dakika" value="${minutes ? minutes % 60 : ''}" placeholder="0"><em>dk</em></div>`;
  const gramHtml = (attr, g, label) => `<input type="text" inputmode="decimal" class="sl-g" data-g="${attr}" aria-label="${L.esc(label)}" value="${g > 0 ? inp(g) : ''}" placeholder="0">`;
  const rowHtml = (p) => {
    const name = `Tabla ${p.index}`;
    return `<tr class="${picked.has(p.index) ? '' : 'off'}"><td><input type="checkbox" data-pick="${p.index}" aria-label="${name} hesaba katılsın" ${picked.has(p.index) ? 'checked' : ''}></td>
      <td><div class="row plate-cell">${srcOf(p) ? `<img src="${srcOf(p)}" alt="">` : ''}<span class="sl-name"><b>${name}</b><input type="text" data-name="${p.index}" aria-label="${name} adı" placeholder="${sep() ? 'Ürün adı' : 'Ad (isteğe bağlı)'}" maxlength="60" value="${L.esc(p.name || '')}"><span class="muted small" data-info="${p.index}"></span></span></div></td>
      ${sep() ? `<td><input type="text" inputmode="numeric" class="sl-q" data-pq="${p.index}" aria-label="${name}, tabladan çıkan adet" value="${unitQty(p)}"></td>` : ''}
      <td>${timeHtml(p.index, p.minutes, `${name} süresi`)}</td>
      ${slots.map((s) => `<td class="n">${gramHtml(`${p.index}|${s.index}`, (cell(p, s.index) || {}).grams, `${name}, ${colorName(s)} gramı`)}</td>`).join('')}
      <td class="n"><b data-ptot="${p.index}"></b><div class="muted small" data-pcost="${p.index}"></div></td>
      <td class="nowrap"><button type="button" class="btn ghost icon" data-copy="${p.index}" title="Tablayı kopyala" aria-label="${name} kopyala">${L.icon('copy')}</button><button type="button" class="btn ghost icon" data-del="${p.index}" title="Tablayı sil" aria-label="${name} sil">${L.icon('x')}</button></td></tr>`;
  };
  const slotHtml = (s, role) => `<div class="row mat-row" data-slot="${s.index}">
      <span class="swatch" style="background:${L.esc(colorHex(s))}"></span>
      <span class="sl-slot"><b>${L.esc(colorName(s))}</b><span class="muted small" title="${L.esc(s.name || '')}">${L.esc([s.type, s.name].filter(Boolean).join(' · ') || 'Elle eklendi')}</span></span>
      <select data-sl="fil" aria-label="${s.index}. renk için stoktaki filament" style="flex:3"><option value="">— Stoktaki filamenti seçin —</option>${pool.map((x) => `<option value="${x.id}" ${s.filament_id === x.id ? 'selected' : ''}>${L.esc(L.filamentLabel(x))} (${L.filamentInStock(x) ? L.grams(x.stock_g) : 'stokta yok'})</option>`).join('')}</select>
      <select data-sl="role" aria-label="${s.index}. rengin rolü" style="flex:1.2"><option value="ana" ${role === 'ana' ? 'selected' : ''}>Ana filament</option><option value="renk" ${role === 'renk' ? 'selected' : ''}>Ek renk</option><option value="destek" ${role === 'destek' ? 'selected' : ''}>Destek malzemesi</option></select>
      <button type="button" class="btn ghost icon" data-slotdel="${s.index}" title="Rengi bütün tablalardan kaldır" aria-label="${L.esc(colorName(s))} rengini kaldır" ${slots.length > 1 ? '' : 'disabled'}>${L.icon('x')}</button></div>`;
  const body = () => {
    const list = chosen();
    const pl = L.slicedMerge(list);
    const rl = roles();
    const img = srcOf(plateBy(imgI));
    const withImg = res.plates.filter(srcOf);
    const opt = (k, label, on, off = false) => `<label class="check"><input type="checkbox" data-ap="${k}" ${!off && (ap[k] === undefined ? on : ap[k]) ? 'checked' : ''} ${off ? 'disabled' : ''}> ${label}</label>`;
    const s1 = sep();
    return `<div id="slNotice">${notice()}</div>${drift}${missing}
      ${list.length > 1 ? `<div class="sl-mode" role="group" aria-label="Tablaların anlamı"><button type="button" data-mode="ayri" class="${s1 ? 'on' : ''}" aria-pressed="${s1}"><b>Her tabla ayrı ürün</b><span>Ayrı fiyat verilir, tek tek üretime verilir</span></button><button type="button" data-mode="parca" class="${s1 ? '' : 'on'}" aria-pressed="${!s1}"><b>Hepsi tek ürün</b><span>Tablalar aynı ürünün parçalarıdır, birlikte üretilir</span></button></div>` : ''}
      <div class="table-wrap"><table class="t sl-table"><thead><tr><th><input type="checkbox" id="slAll" aria-label="Tüm tablalar" ${list.length === res.plates.length ? 'checked' : ''}></th><th>${s1 ? 'Ürün' : 'Tabla'}</th>${s1 ? '<th>Tabladan<br>çıkan adet</th>' : ''}<th>Süre</th>
        ${slots.map((s) => `<th class="n"><span class="swatch" style="background:${L.esc(colorHex(s))}"></span> ${L.esc(colorName(s))} <em>g</em></th>`).join('')}<th class="n">Toplam</th><th></th></tr></thead>
        <tbody>${res.plates.map(rowHtml).join('')}</tbody>
        <tfoot><tr><td></td><td><span id="slCount"></span></td>${s1 ? '<td></td>' : ''}<td>${timeHtml('top', pl.minutes || 0, 'Toplam süre')}</td>${slots.map((s) => `<td class="n">${gramHtml(`top|${s.index}`, slotTotal(s.index, list), `${colorName(s)} toplam gramı`)}</td>`).join('')}<td class="n"><span id="slTotal"></span><div class="muted small" id="slCost"></div></td><td></td></tr></tfoot></table></div>
      <div class="row wrap mt-s"><button type="button" class="btn sm" id="slAdd">${L.icon('plus')} Boş tabla ekle</button><button type="button" class="btn sm" id="slColor">${L.icon('plus')} Renk ekle</button>
        <span class="spacer"></span><button type="button" class="btn sm ghost" id="slReset" hidden>${L.icon('refresh')} Dilimleyici değerlerine dön</button></div>
      <p class="muted small" style="margin:6px 0 12px">İşareti kalkan tabla hesaba katılmaz. En alttaki toplamı değiştirirseniz fark seçili tablalara oranlı dağıtılır. Gramlara destek ve renk değişimi (purge) dahildir.</p>
      <div class="grid g-2-1">
        <div><div class="section-title" style="margin-top:0">Renkler <span class="muted small">— stoktaki karşılığı ve rolü</span></div>
          <div class="sliced-fils">${slots.map((s) => slotHtml(s, rl.get(s.index))).join('')}</div>
          ${pool.length ? '' : '<div class="note-box mt-s">Stokta filament yok. Önce Filament ve stok sayfasından filament ekleyin.</div>'}
          ${info(pl).length ? `<p class="muted small" style="margin:10px 0 0">${L.esc(info(pl).join(' · '))}</p>` : ''}</div>
        <div>
          <div ${s1 ? 'hidden' : ''}><label class="field"><span>${list.length > 1 ? 'Seçili tablalardan toplam' : 'Bu tabladan'} kaç adet ürün çıkıyor?</span><div class="input-suffix"><input type="text" inputmode="numeric" id="slQty" value="${L.esc(qtyText === null ? defQty(list) : qtyText)}"><em>adet</em></div></label>
          <p class="muted small" style="margin:-4px 0 4px">${list.length > 1 ? 'Tablalar tek ürünün parçalarıysa 1 yazın. ' : ''}Süre ve gramlar bu sayıya bölünür.</p>
          <p class="small" id="slPer" aria-live="polite" style="margin:0 0 8px"></p></div>
          ${img ? `<div class="row" style="align-items:flex-start"><div class="sliced-thumb"><img src="${img}" alt=""></div><label class="field" style="flex:1"><span>${s1 ? 'Katalog görseli' : 'Ürün görseli'}</span><select id="slImg">${withImg.map((x) => `<option value="${x.index}" ${x.index === imgI ? 'selected' : ''}>${L.esc(L.plateName(x))}</option>`).join('')}</select></label></div>` : ''}
          <div class="stl-apply">
            ${s1 ? '' : `${opt('grams', 'Filamentleri ve gramları ürüne yaz', true)}${opt('time', 'Baskı süresini ürüne yaz', true)}`}
            ${img ? opt('image', `Tabla resmini ürün görseli yap${hasImage ? ' (mevcut görselin yerine geçer)' : ''}`, !hasImage) : ''}
            ${res.file ? `${s1 ? '' : opt('height', 'Yükseklik boşsa doldur', true)}${opt('notes', 'Dilimleme ayarlarını notlara yaz', true)}` : ''}
          </div>
        </div></div>`;
  };

  // ---- aktar
  const apply = async (root) => {
    const list = chosen();
    if (!list.length) throw new Error('En az bir tabla seçin.');
    if (L.$('.invalid', root)) throw new Error('Gram, süre ve adet kutularına yalnız sayı yazın.');
    const s1 = sep();
    const pl = L.slicedMerge(list);
    const img = srcOf(plateBy(imgI));
    const opts = {};
    L.$$('[data-ap]', root).forEach((c) => { opts[c.dataset.ap] = c.checked && !c.disabled; });
    if (s1) opts.grams = opts.time = true; // ayrı ürünlerin gramı ve süresi hep tablasındadır
    const qty = s1 ? 1 : Math.round(L.parseNum(L.$('#slQty', root).value));
    if (!(qty >= 1)) throw new Error('Adet en az 1 olmalı.');
    const rl = roles();
    const rows = slots.map((s) => ({ index: s.index, filament_id: s.filament_id, role: rl.get(s.index), grams: slotTotal(s.index, list) })).filter((x) => x.grams > 0);
    if (opts.grams) {
      if (!rows.length) throw new Error('Tabloya en az bir gram yazın.');
      const none = rows.find((x) => !x.filament_id);
      if (none) throw new Error(`Renkler bölümünde ${none.index}. rengin stoktaki filamentini seçin.`);
      if (rows.filter((x) => x.role === 'ana').length !== 1) throw new Error('Gramı olan renklerden tam olarak birini "Ana filament" seçin.');
      const empty = s1 && list.find((p) => !(p.total_g > 0));
      if (empty) throw new Error(`${L.plateName(empty)}: gramı boş. Gramını yazın veya işaretini kaldırın.`);
    }
    // Tabla resimleri görseller klasörüne yazılır; kayıt sonradan resimleriyle açılır
    await L.plateImages(res.plates);
    // Özgün dosya da ürünle saklanır. Saklanamazsa neden hata olarak gösterilir, girilen değerler yine aktarılır.
    const files = [];
    for (const f of res.files || []) {
      const s = f.file ? f : await L.sys('sys.slicedStore', { path: f.path }).catch(() => null);
      if (s) files.push({ name: s.name, file: s.file });
    }
    const edited = list.some((p) => p.manual || L.slicedEdited(p));
    const note = res.file ? `Dilimleyici: ${res.file}${info(pl).length ? ' — ' + info(pl).join(', ') : ''}${res.plates.length > 1 ? `, tabla ${list.map((x) => x.index).join(' + ')}` : ''}${qty > 1 ? `, toplam ${qty} adet` : ''}${pl.minutes ? `, baskı ${L.minutes(pl.minutes)}` : ''}, ${L.num(pl.total_g, 1)} g${edited ? ' (elle düzeltildi)' : ''}` : null;
    done = true;
    resolve({
      qty, height_mm: (pl.settings && pl.settings.height_mm) || null, apply: opts, image: opts.image && img ? plateBy(imgI).image : null, note,
      sliced: {
        mode: res.plates.length > 1 ? mode : null, file: res.file, files, generator: res.generator, printer: res.printer, unsliced: res.unsliced || [], qty, img: img ? imgI : null, picked: list.map((p) => p.index),
        map: slots.map((s) => ({ index: s.index, filament_id: s.filament_id, role: rl.get(s.index) })),
        // Elle değiştirilen tahmin artık kullanıcının değeridir; arka plan hesabı üstüne yazmaz
        plates: res.plates.map(({ thumbnail, ...p }) => ({ ...p, ...(p.source === 'tahmin' && L.slicedEdited(p) ? { source: null, calc: null } : {}), qty: unitQty(p), filaments: p.filaments.filter((f) => f.grams > 0 || f.grams0 > 0) })),
      },
    });
  };
  // Arka plandaki hesabın sonucu açık pencereye yazılır; elle değiştirilen tabla olduğu gibi kalır
  const live = (task) => {
    const next = task && task.result && task.result.ok ? L.slicedFill({ plates: res.plates, map: slots.map(({ index, filament_id, role }) => ({ index, filament_id, role })) }, task, filaments) : null;
    if (next) {
      const own = new Set(slots.filter((s) => !L.slicedSlots(res.plates).some((x) => x.index === s.index)).map((s) => s.index)); // "Renk ekle" ile açılmış boş sütunlar
      const now = L.slicedSlots(next.plates);
      const same = now.length + own.size === slots.length && now.every((x) => slots.some((s) => s.index === x.index));
      res.plates = next.plates;
      if (!res.generator) res.generator = next.generator || null;
      if (!same) {
        slots = [...now.map((x) => slots.find((s) => s.index === x.index) || { ...x, filament_id: (next.map.find((k) => k.index === x.index) || {}).filament_id || null, role: null }), ...slots.filter((s) => own.has(s.index))].sort((a, b) => a.index - b.index);
        if (!srcOf(plateBy(imgI))) imgI = (res.plates.find(srcOf) || { index: null }).index;
        L.keepFocus(root, draw);
      }
    }
    q('#slNotice').innerHTML = notice();
    refresh();
  };
  const off = calc ? calc.listen(live) : () => {};
  const m = L.modal({
    title: `Tablalar${res.file ? ` — ${res.file}` : ''}`, size: 'xwide',
    onClose: () => { off(); setTimeout(L.calc.refreshBar, 0); if (!done) resolve(null); },
    body: '<div class="calc-host"></div><div id="slBody"></div>',
    actions: [{ label: 'Vazgeç' }, { label: `${L.icon('check')} Ürüne aktar`, cls: 'primary', onClick: apply }],
  });
  const root = m.root;
  const q = (s) => L.$(s, root);

  // Yazarken yalnız sonuçlar yenilenir; imleç ve odak yerinde kalır
  const refresh = () => {
    const list = chosen();
    const pl = L.slicedMerge(list);
    const active = document.activeElement;
    const put = (el, v) => { if (el && el !== active && !el.classList.contains('invalid')) el.value = v; };
    for (const p of res.plates) {
      q(`[data-ptot="${p.index}"]`).textContent = `${L.num(p.total_g, 2)} g`;
      q(`[data-pcost="${p.index}"]`).textContent = L.money(costOf(p));
      q(`[data-info="${p.index}"]`).innerHTML = [p.objects ? `${p.objects} parça` : '', p.wipe_g ? `purge kulesi ${L.num(p.wipe_g, 1)} g` : '', p.manual ? 'elle girildi' : L.slicedEdited(p) ? '<b>düzeltildi</b>' : p.source === 'tahmin' ? L.plateGuess(p) : '', sep() && unitQty(p) > 1 ? `adet başına ${L.num(p.total_g / unitQty(p), 1)} g` : ''].filter(Boolean).join(' · ');
      for (const s of slots) { const g = (cell(p, s.index) || {}).grams || 0; put(q(`[data-g="${p.index}|${s.index}"]`), g > 0 ? inp(g) : ''); }
      if (active && active.dataset.th !== String(p.index) && active.dataset.tm !== String(p.index)) { put(q(`[data-th="${p.index}"]`), p.minutes ? Math.floor(p.minutes / 60) : ''); put(q(`[data-tm="${p.index}"]`), p.minutes ? p.minutes % 60 : ''); }
    }
    for (const s of slots) { const g = slotTotal(s.index, list); put(q(`[data-g="top|${s.index}"]`), g > 0 ? inp(g) : ''); }
    if (active && active.dataset.th !== 'top' && active.dataset.tm !== 'top') { put(q('[data-th=top]'), pl.minutes ? Math.floor(pl.minutes / 60) : ''); put(q('[data-tm=top]'), pl.minutes ? pl.minutes % 60 : ''); }
    q('#slCount').textContent = list.length === res.plates.length ? `Toplam (${list.length} tabla)` : `Seçili ${list.length} tablanın toplamı`;
    q('#slTotal').textContent = `${L.num(pl.total_g, 2)} g`;
    q('#slCost').textContent = L.money(list.reduce((a, p) => a + costOf(p), 0));
    q('#slReset').hidden = !res.plates.some(L.slicedEdited);
    const n = Math.round(L.parseNum(q('#slQty').value));
    q('#slPer').innerHTML = n >= 1 ? `Ürün başına: <b>${L.num(pl.total_g / n, 1)} g</b>${pl.minutes ? ` · <b>${L.minutes(Math.round(pl.minutes / n))}</b>` : ''}` : '';
  };
  // Boş kutu sıfırdır
  const read = (el) => {
    const x = el.value.trim() === '' ? 0 : L.parseNum(el.value);
    const ok = x >= 0 && x <= 1e6;
    el.classList.toggle('invalid', !ok);
    el.setAttribute('aria-invalid', String(!ok));
    return ok ? x : null;
  };
  // focus: yeniden çizimden sonra klavye odağının döneceği kutu
  const redraw = (focus) => { draw(); const el = focus && q(focus); if (el) el.focus(); };
  const lastIndex = () => Math.max(0, ...res.plates.map((p) => p.index));
  const draw = () => {
    const scroll = L.$('.table-wrap', root) ? L.$('.table-wrap', root).scrollLeft : 0;
    L.$('#slBody', root).innerHTML = body();
    L.$('.table-wrap', root).scrollLeft = scroll;
    const all = q('#slAll');
    all.indeterminate = picked.size > 0 && picked.size < res.plates.length;
    all.onchange = () => { picked.clear(); if (all.checked) res.plates.forEach((p) => picked.add(p.index)); redraw('#slAll'); };
    L.$$('[data-pick]', root).forEach((c) => { c.onchange = () => { const i = Number(c.dataset.pick); if (c.checked) picked.add(i); else picked.delete(i); redraw(`[data-pick="${i}"]`); }; });
    L.$$('[data-mode]', root).forEach((b) => { b.onclick = () => { mode = b.dataset.mode; redraw(`[data-mode="${mode}"]`); }; });
    L.$$('[data-pq]', root).forEach((el) => { el.onfocus = () => el.select(); el.oninput = () => {
      const x = L.parseNum(el.value); const ok = Number.isInteger(x) && x >= 1 && x <= 999;
      el.classList.toggle('invalid', !ok); el.setAttribute('aria-invalid', String(!ok));
      if (ok) { plateBy(Number(el.dataset.pq)).qty = x; refresh(); }
    }; });
    L.$$('[data-name]', root).forEach((el) => { el.oninput = () => { plateBy(Number(el.dataset.name)).name = el.value.trim() || null; }; });
    // ---- gram kutuları: tabla hücresi doğrudan, en alttaki toplam seçili tablalara oranlı
    const ratio = (now, first) => (now.some((x) => x > 0) ? now : first.some((x) => x > 0) ? first : now.map(() => 1));
    L.$$('[data-g]', root).forEach((el) => {
      const [p, s] = el.dataset.g.split('|');
      let base = null;
      const list = () => (chosen().some((x) => (cell(x, Number(s)) || {}).grams0 > 0 || (cell(x, Number(s)) || {}).grams > 0) ? chosen().filter((x) => cell(x, Number(s))) : chosen());
      el.onfocus = () => { if (p === 'top') base = ratio(list().map((x) => (cell(x, Number(s)) || {}).grams || 0), list().map((x) => (cell(x, Number(s)) || {}).grams0 || 0)); el.select(); };
      el.oninput = () => {
        const g = read(el);
        if (g === null) return;
        if (p === 'top') {
          const to = list();
          to.forEach((x) => { if (!cell(x, Number(s))) setGrams(x, Number(s), 0); });
          L.slicedSetGrams(to, Number(s), r2(g), base && base.length === to.length ? base : null);
        } else setGrams(plateBy(Number(p)), Number(s), r2(g));
        refresh();
      };
    });
    // ---- süre kutuları
    L.$$('[data-th], [data-tm]', root).forEach((el) => {
      const key = el.dataset.th || el.dataset.tm;
      const pair = () => [read(q(`[data-th="${key}"]`)), read(q(`[data-tm="${key}"]`))];
      let base = null;
      el.onfocus = () => { if (key === 'top') base = ratio(chosen().map((x) => x.minutes), chosen().map((x) => x.minutes0)); el.select(); };
      el.oninput = () => {
        const [h, mi] = pair();
        if (h === null || mi === null) return;
        const total = Math.round(h * 60 + mi);
        if (key === 'top') L.slicedSetMinutes(chosen(), total, base); else plateBy(Number(key)).minutes = total;
        refresh();
      };
      el.onblur = () => refresh(); // 90 dk → 1 sa 30 dk
    });
    const qi = q('#slQty');
    qi.oninput = () => { qtyText = qi.value; refresh(); };
    const im = q('#slImg');
    if (im) im.onchange = () => { imgI = Number(im.value); redraw('#slImg'); };
    L.$$('[data-ap]', root).forEach((c) => { c.onchange = () => { ap[c.dataset.ap] = c.checked; }; });
    // ---- satır ve sütun işlemleri
    L.$$('[data-copy]', root).forEach((b) => { b.onclick = () => {
      const p = plateBy(Number(b.dataset.copy));
      const n = { ...p, index: lastIndex() + 1, filaments: p.filaments.map((f) => ({ ...f })) };
      res.plates.splice(res.plates.indexOf(p) + 1, 0, n);
      picked.add(n.index);
      redraw(`[data-name="${n.index}"]`);
    }; });
    L.$$('[data-del]', root).forEach((b) => { b.onclick = () => {
      if (res.plates.length < 2) { L.toast('En az bir tabla kalmalı.', 'error'); return; }
      const i = Number(b.dataset.del);
      res.plates = res.plates.filter((p) => p.index !== i);
      picked.delete(i);
      if (imgI === i) imgI = (res.plates.find(srcOf) || { index: null }).index;
      redraw('#slAdd');
    }; });
    q('#slAdd').onclick = () => {
      const n = { index: lastIndex() + 1, name: null, manual: true, minutes: 0, minutes0: 0, total_g: 0, total0: 0, objects: null, wipe_g: null, image: null, settings: {}, filaments: [] };
      res.plates.push(n);
      picked.add(n.index);
      redraw(`[data-th="${n.index}"]`);
    };
    q('#slColor').onclick = () => {
      const i = Math.max(0, ...slots.map((s) => s.index)) + 1;
      const free = pool.find((f) => !slots.some((s) => s.filament_id === f.id));
      slots.push({ index: i, type: null, name: null, vendor: null, color: null, support: false, filament_id: free ? free.id : null, role: 'renk' });
      redraw(`[data-slot="${i}"] [data-sl=fil]`);
    };
    L.$$('[data-slotdel]', root).forEach((b) => { b.onclick = async () => {
      const i = Number(b.dataset.slotdel);
      const s = slots.find((x) => x.index === i);
      const g = slotTotal(i, res.plates);
      if (g > 0 && !(await L.confirm(`${colorName(s)} bütün tablalardan kaldırılsın mı?`, { detail: `Tablalardaki ${L.num(g, 2)} g silinir.` }))) return;
      slots = slots.filter((x) => x.index !== i);
      res.plates.forEach((p) => { p.filaments = p.filaments.filter((f) => f.index !== i); p.total_g = r2(p.filaments.reduce((a, f) => a + f.grams, 0)); });
      redraw('#slColor');
    }; });
    L.$$('[data-slot] [data-sl=fil]', root).forEach((sel) => { sel.onchange = () => { const i = Number(sel.closest('[data-slot]').dataset.slot); slots.find((s) => s.index === i).filament_id = Number(sel.value) || null; redraw(`[data-slot="${i}"] [data-sl=fil]`); }; });
    // Tek ana filament: biri "ana" yapılınca önceki ana "ek renk" olur
    L.$$('[data-slot] [data-sl=role]', root).forEach((sel) => { sel.onchange = () => {
      const i = Number(sel.closest('[data-slot]').dataset.slot);
      const now = roles();
      slots.forEach((s) => { s.role = s.index === i ? sel.value : sel.value === 'ana' && now.get(s.index) === 'ana' ? 'renk' : now.get(s.index); });
      redraw(`[data-slot="${i}"] [data-sl=role]`);
    }; });
    q('#slReset').onclick = () => {
      res.plates.filter((p) => !p.manual).forEach((p) => { p.minutes = p.minutes0; p.filaments.forEach((f) => { f.grams = f.grams0; }); p.total_g = r2(p.filaments.reduce((a, f) => a + f.grams, 0)); });
      redraw('#slAdd');
    };
    refresh();
  };
  draw();
  L.calc.refreshBar();
});
