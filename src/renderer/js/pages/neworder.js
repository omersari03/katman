'use strict';
// Yeni sipariş: solda ürün kataloğu, sağda sepet. Sepet sayfadan çıkınca kaybolmaz.
const newCart = () => ({ client_ref: L.uuid(), items: [], customer: {}, customer_id: null, extras: { order_discount_kurus: 0, shipping_kurus: Number(L.state.settings.default_shipping_kurus) || 0, extra_kurus: 0, extra_label: '' }, due_date: '', channel: '', priority: 'normal', note: '', status: 'alindi', pay: { amount_kurus: 0, method: 'Havale/EFT', account_id: null } });

L.pages['yeni-siparis'] = async (view) => {
  if (!L.state.cart) L.state.cart = newCart();
  return cartPage(view, L.state.cart, false);
};

// Üretime başlamamış siparişin ürünlerini düzenleme: aynı sepet ekranı, yalnızca ürün ve tutar alanlarıyla.
L.cartFromOrder = (o) => ({
  edit_order_id: o.id, order_no: o.order_no, channel: o.channel, paid_kurus: o.paid_kurus, commission_rate: o.commission_rate,
  items: o.items.map((i) => ({ key: L.uuid(), id: i.id, product_id: i.product_id, variant_id: i.variant_id, name: i.name, variant_name: i.variant_name, qty: i.qty, unit_price_kurus: i.unit_price_kurus, unit_cost_kurus: i.unit_cost_kurus, discount_kurus: i.discount_kurus, note: i.note || '', weight_g: i.weight_g, print_minutes: i.print_minutes })),
  extras: { order_discount_kurus: o.order_discount_kurus, shipping_kurus: o.shipping_kurus, extra_kurus: o.extra_kurus, extra_label: o.extra_label || '' },
  customer: {}, pay: {},
});
L.pages['siparis-duzenle'] = async (view) => {
  if (!L.state.editCart) { L.go('#/siparisler'); return; }
  return cartPage(view, L.state.editCart, true);
};

async function cartPage(view, cart, edit) {
  const [products, categories, accounts] = await Promise.all([L.call('products.list', {}), L.call('categories.list'), L.call('accounts.list')]);
  if (!edit && !cart.pay.account_id && accounts[0]) cart.pay.account_id = accounts.find((a) => a.type === 'banka')?.id || accounts[0].id;
  let cat = null;
  let q = '';
  const s = L.state.settings;

  view.innerHTML = `
  <div class="page-head"><div><h1>${edit ? `Siparişi düzenle — ${L.esc(cart.order_no)}` : 'Yeni sipariş'}</h1><div class="sub">${edit ? 'Üretime başlanmadığı için ürün, adet, fiyat ve ek tutarlar değiştirilebilir. Alıcı ve ödemeler değişmez.' : 'Ürünü seçin, sepete ekleyin, alıcı bilgilerini girin.'}</div></div>
    <div class="actions"><button class="btn" id="customItem">${L.icon('plus')} Katalog dışı ürün</button>${edit ? `<button class="btn ghost" id="cancelEdit">${L.icon('x')} Vazgeç</button>` : `<button class="btn ghost" id="clearCart">${L.icon('x')} Sepeti temizle</button>`}</div></div>
  <div class="pos-layout">
    <div>
      <div class="card" style="padding:14px;margin-bottom:14px">
        <div class="row wrap"><input type="search" id="pSearch" placeholder="Ürün adı, kodu veya barkod…" style="max-width:320px">
        <div class="chips" id="catChips"></div></div>
      </div>
      <div class="prod-grid" id="prodGrid"></div>
    </div>
    <div class="cart">
      <div class="card" ${edit ? 'hidden' : ''}>
        <h3>Alıcı <small><a href="#" id="pickCustomer">Kayıtlı müşteri seç</a></small></h3>
        <div id="custHit"></div>
        <div class="form-grid" id="custForm">
          <label class="field c6"><span>Ad <b>*</b></span><input name="first_name" type="text"></label>
          <label class="field c6"><span>Soyad</span><input name="last_name" type="text"></label>
          <label class="field c6"><span>Telefon</span><input name="phone" type="tel" placeholder="05xx xxx xx xx"></label>
          <label class="field c6"><span>Instagram</span><input name="instagram" type="text" placeholder="@kullanici"></label>
          <label class="field c6"><span>İl</span><input name="city" type="text"></label>
          <label class="field c6"><span>İlçe</span><input name="district" type="text"></label>
          <label class="field c12"><span>Açık adres</span><textarea name="address" style="min-height:54px"></textarea></label>
        </div>
      </div>
      <div class="card mt">
        <h3>Sepet <small id="cartCount"></small></h3>
        <div id="cartLines"></div>
        <div class="form-grid mt">
          <label class="field c4"><span>Sipariş indirimi</span><div class="input-suffix"><input type="text" data-x="order_discount_kurus" inputmode="decimal"><em>₺</em></div></label>
          <label class="field c4"><span>Kargo ücreti</span><div class="input-suffix"><input type="text" data-x="shipping_kurus" inputmode="decimal"><em>₺</em></div></label>
          <label class="field c4"><span>Ek ücret</span><div class="input-suffix"><input type="text" data-x="extra_kurus" inputmode="decimal"><em>₺</em></div></label>
          <label class="field c6"><span>Ek ücret açıklaması</span><input type="text" id="extraLabel" placeholder="Hediye paketi, tasarım…"></label>
          <label class="field c6" ${edit ? 'hidden' : ''}><span>Teslim tarihi</span><input type="date" id="dueDate"></label>
          <label class="field c6" ${edit ? 'hidden' : ''}><span>Başlangıç durumu</span><select id="startStatus">${L.state.statuses.filter((x) => ['alindi', 'tasarim', 'sirada', 'beklemede'].includes(x.key)).map((x) => `<option value="${x.key}">${L.esc(x.label)}</option>`).join('')}</select></label>
          <label class="field c6" ${edit ? 'hidden' : ''}><span>Satış kanalı</span><select id="channel">${L.channels().map((c) => `<option>${L.esc(c)}</option>`).join('')}</select><small id="channelHelp"></small></label>
          <label class="field c6" ${edit ? 'hidden' : ''}><span>Öncelik</span><select id="priority"><option value="normal">Normal</option><option value="acil">Acil</option></select></label>
          <label class="field c12" ${edit ? 'hidden' : ''}><span>Sipariş notu</span><input type="text" id="orderNote" placeholder="Müşteri isteği, kişiselleştirme…"></label>
        </div>
        <div ${edit ? 'hidden' : ''}><div class="section-title">Ödeme / kapora (isteğe bağlı)</div>
        <div class="form-grid">
          <label class="field c4"><span>Alınan tutar</span><div class="input-suffix"><input type="text" id="payAmount" inputmode="decimal" placeholder="0,00"><em>₺</em></div></label>
          <label class="field c4"><span>Yöntem</span><select id="payMethod">${s.payment_methods.map((m) => `<option>${L.esc(m)}</option>`).join('')}</select></label>
          <label class="field c4"><span>Hesap</span><select id="payAccount">${accounts.filter((a) => a.active).map((a) => `<option value="${a.id}">${L.esc(a.name)}</option>`).join('')}</select></label>
        </div></div>
        <div id="totals" class="mt"></div>
        <button class="btn primary mt" id="submitOrder" style="width:100%;justify-content:center;padding:12px">${L.icon('check')} ${edit ? 'Değişiklikleri kaydet' : 'Siparişi oluştur'}</button>
      </div>
    </div>
  </div>`;

  // ---- katalog
  const chips = L.$('#catChips', view);
  const drawChips = () => {
    chips.innerHTML = [`<span class="chip ${cat ? '' : 'on'}" data-c="">Tümü</span>`, ...categories.filter((c) => c.active && products.some((p) => p.category_id === c.id)).map((c) => `<span class="chip ${cat === c.id ? 'on' : ''}" data-c="${c.id}">${L.esc(c.name)}</span>`)].join('');
    L.$$('.chip', chips).forEach((ch) => { ch.onclick = () => { cat = ch.dataset.c ? Number(ch.dataset.c) : null; drawChips(); drawGrid(); }; });
  };
  const grid = L.$('#prodGrid', view);
  const drawGrid = () => {
    const ql = q.toLocaleLowerCase('tr-TR');
    const qk = L.barcode.key(q); // kodlarda I/ı/i ayrımı yok ("KIS-0001")
    const list = products.filter((p) => (!cat || p.category_id === cat) && (!ql || p.name.toLocaleLowerCase('tr-TR').includes(ql) || (qk && [p.code, p.sku].some((c) => L.barcode.key(c).includes(qk))) || L.barcode.has(p, q)));
    grid.innerHTML = list.length ? list.map((p) => `<div class="prod-card" data-p="${p.id}">
      <div class="img">${p.image ? `<img src="${L.imgUrl(p.image)}" alt="">` : L.initial(p.name)}</div>
      <div class="body"><div class="name">${L.esc(p.name)}</div><div class="muted small">${L.esc(p.code)}${p.category_name ? ' · ' + L.esc(p.category_name) : ''}</div>
      <div class="muted small">${p.separate ? `Dosyada ${L.plateItems(p).length} ayrı ürün` : `${L.num(p.weight_g + p.support_g + p.waste_g, 1)} g · ${L.minutes(p.print_minutes)}${p.variants.length ? ` · ${p.variants.length} seçenek` : ''}`}</div>
      <div class="price">${p.separate && L.plateItems(p).length ? L.minMax(L.plateItems(p).map((v) => v.price_kurus ?? p.price_kurus), L.money) : L.money(p.price_kurus)}</div>${p.stock_qty > 0 ? `<div class="small" style="color:var(--teal)">Rafta ${p.stock_qty} adet hazır</div>` : ''}</div></div>`).join('')
      : `<div class="card" style="grid-column:1/-1">${products.length ? L.emptyState('Ürün bulunamadı', 'Aramayı veya kategori filtresini değiştirin.') : L.emptyState('Henüz ürün yok', 'Önce ürün kataloğunuza ürün ekleyin ya da "Katalog dışı ürün" ile devam edin.', '<a class="btn primary" href="#/urunler/yeni">Ürün ekle</a>', 'box')}</div>`;
    L.$$('.prod-card', grid).forEach((c) => { c.onclick = () => addProduct(products.find((p) => p.id === Number(c.dataset.p))); });
  };
  L.$('#pSearch', view).oninput = (e) => { q = e.target.value; drawGrid(); };
  // Barkod okuyucu kodu yazıp Enter'a basar: varyasyonun barkoduysa doğrudan sepete girer
  L.$('#pSearch', view).onkeydown = (e) => {
    const hit = e.key === 'Enter' && L.barcode.find(products, e.target.value);
    if (!hit) return;
    e.preventDefault();
    e.target.value = ''; q = ''; drawGrid();
    if (hit.v) addLine(variantLine(hit.p, hit.v)); else addProduct(hit.p);
  };

  const addLine = (line, quiet = false) => {
    const same = cart.items.find((i) => i.product_id && i.product_id === line.product_id && i.variant_id === line.variant_id && i.unit_price_kurus === line.unit_price_kurus && !i.note);
    if (same) same.qty += line.qty; else cart.items.push(line);
    drawCart();
    if (!quiet) L.toast(`${line.name}${line.variant_name ? ' (' + line.variant_name + ')' : ''} sepete eklendi.`, 'success', 1600);
  };
  const baseLine = (p) => ({ key: L.uuid(), product_id: p.id, name: p.name, qty: 1, discount_kurus: 0, note: '', unit_cost_kurus: p.unit_cost_kurus, weight_g: p.weight_g + p.support_g + p.waste_g, print_minutes: p.print_minutes });
  const variantLine = (p, v, qty = 1, note = '') => ({ ...baseLine(p), variant_id: v.id, variant_name: v.name, unit_price_kurus: v.price_kurus ?? p.price_kurus, qty, note, ...(v.plate ? { weight_g: v.weight_g, print_minutes: v.print_minutes, unit_cost_kurus: v.unit_cost_kurus } : {}) });
  const addProduct = (p) => {
    if (!p.variants.length) { addLine({ ...baseLine(p), variant_id: null, variant_name: null, unit_price_kurus: p.price_kurus }); return; }
    // Dosyadaki her ürün ayrı: istenenler adetleriyle birlikte tek seferde eklenir
    if (p.separate) {
      const items = p.variants;
      L.modal({
        title: p.name,
        body: `<p class="muted small" style="margin-top:0">Hangileri sipariş ediliyor? Her biri siparişte ayrı satır olur ve ayrı üretilir.</p>
          ${L.pickList(items.map((v) => ({ ...(L.plateRows({ separate: true, variants: [v] })[0] || { id: v.id, title: v.name, sub: 'Dosyanın tamamı' }), right: L.money(v.price_kurus ?? p.price_kurus) })), { qty: true })}
          <label class="field mt"><span>Not (kişiselleştirme vb.)</span><input type="text" id="vnote" placeholder="Örn. isim: Elif"></label>`,
        onOpen: (root) => L.pickBind(root),
        actions: [{ label: 'Vazgeç' }, { label: 'Sepete ekle', cls: 'primary', onClick: (root) => {
          let picks;
          try { picks = L.pickRead(root); } catch (e) { L.toast(e.message, 'error'); return false; }
          if (!picks.length) { L.toast('En az bir ürün seçin.', 'error'); return false; }
          for (const x of picks) {
            const v = items.find((y) => y.id === x.id);
            addLine(variantLine(p, v, x.qty, L.$('#vnote', root).value.trim()), picks.length > 1);
          }
          if (picks.length > 1) L.toast(`${picks.length} ürün sepete eklendi.`, 'success', 1600);
          return true;
        } }],
      });
      return;
    }
    let chosen = p.variants[0];
    L.modal({
      title: p.name,
      body: `<div class="muted small" style="margin-bottom:8px">Seçenek seçin</div><div class="chips" id="vch">${p.variants.map((v, i) => `<span class="chip ${i ? '' : 'on'}" data-v="${v.id}">${L.esc(v.name)} · ${L.money(v.price_kurus ?? p.price_kurus)}</span>`).join('')}</div>
        <div class="form-grid mt"><label class="field c4"><span>Adet</span><input type="text" id="vqty" value="1" inputmode="numeric"></label><label class="field c8"><span>Not (kişiselleştirme vb.)</span><input type="text" id="vnote" placeholder="Örn. isim: Elif"></label></div>`,
      onOpen: (root) => { L.$$('[data-v]', root).forEach((c) => { c.onclick = () => { L.$$('[data-v]', root).forEach((x) => x.classList.remove('on')); c.classList.add('on'); chosen = p.variants.find((v) => v.id === Number(c.dataset.v)); }; }); },
      actions: [{ label: 'Vazgeç' }, { label: 'Sepete ekle', cls: 'primary', onClick: (root) => {
        const qty = parseInt(L.$('#vqty', root).value, 10);
        if (!(qty > 0)) { L.toast('Adet geçersiz.', 'error'); return false; }
        addLine(variantLine(p, chosen, qty, L.$('#vnote', root).value.trim()));
        return true;
      } }],
    });
  };
  L.$('#customItem', view).onclick = () => L.form({
    title: 'Katalog dışı ürün', submit: 'Sepete ekle',
    intro: '<p class="muted small" style="margin-top:0">Katalogda olmayan özel bir iş için kullanın. Maliyeti girerseniz kâr hesabına dahil edilir.</p>',
    fields: [
      { name: 'name', label: 'Ürün / hizmet adı', required: true },
      { name: 'qty', label: 'Adet', type: 'number', value: 1, col: 'c4' },
      { name: 'unit_price_kurus', label: 'Birim satış fiyatı', type: 'money', col: 'c4' },
      { name: 'unit_cost_kurus', label: 'Birim maliyet', type: 'money', col: 'c4' },
      { name: 'note', label: 'Not' },
    ],
    onSubmit: (v) => {
      if (!v.name.trim()) { L.toast('Ad zorunludur.', 'error'); return false; }
      if (!(v.qty > 0) || !Number.isInteger(v.qty)) { L.toast('Adet geçersiz.', 'error'); return false; }
      addLine({ key: L.uuid(), product_id: null, variant_id: null, variant_name: null, name: v.name.trim(), qty: v.qty, unit_price_kurus: v.unit_price_kurus || 0, unit_cost_kurus: v.unit_cost_kurus || 0, discount_kurus: 0, note: v.note, weight_g: 0, print_minutes: 0 });
      return true;
    },
  });

  // ---- müşteri
  const cf = L.$('#custForm', view);
  const fillCustomer = (c) => {
    cart.customer_id = c.id || null;
    for (const k of ['first_name', 'last_name', 'phone', 'instagram', 'city', 'district', 'address']) {
      cart.customer[k] = c[k] || '';
      const el = L.$(`[name=${k}]`, cf);
      el.value = k === 'instagram' && c[k] ? '@' + c[k] : (c[k] || '');
    }
    drawHit();
  };
  const drawHit = () => {
    L.$('#custHit', view).innerHTML = cart.customer_id ? `<div class="cust-hit" style="margin-bottom:10px"><span>${L.icon('users', '')} Kayıtlı müşteri seçildi. Değişiklikler müşteri kartına da kaydedilir.</span><a href="#" id="unlink">Bağlantıyı kaldır</a></div>` : '';
    const u = L.$('#unlink', view);
    if (u) u.onclick = (e) => { e.preventDefault(); cart.customer_id = null; drawHit(); };
  };
  for (const k of ['first_name', 'last_name', 'phone', 'instagram', 'city', 'district', 'address']) {
    const el = L.$(`[name=${k}]`, cf);
    el.value = cart.customer[k] || '';
    el.oninput = () => { cart.customer[k] = el.value; };
  }
  L.$('[name=phone]', cf).onblur = async (e) => {
    if (cart.customer_id) return;
    const c = await L.call('customers.findByPhone', e.target.value, { quiet: true }).catch(() => null);
    if (c) {
      L.$('#custHit', view).innerHTML = `<div class="cust-hit" style="margin-bottom:10px"><span>Bu numara kayıtlı: <b>${L.esc(c.first_name)} ${L.esc(c.last_name || '')}</b></span><button class="btn sm" id="useCust">Bilgileri doldur</button></div>`;
      L.$('#useCust', view).onclick = () => fillCustomer(c);
    }
  };
  L.$('#pickCustomer', view).onclick = (e) => { e.preventDefault(); L.pickCustomer(fillCustomer); };
  drawHit();

  // ---- sepet
  const lines = L.$('#cartLines', view);
  const drawCart = () => {
    L.$('#cartCount', view).textContent = cart.items.length ? `${cart.items.reduce((a, i) => a + i.qty, 0)} ürün` : '';
    lines.innerHTML = cart.items.length ? cart.items.map((i) => `<div class="cart-line" data-k="${i.key}">
      <div><div class="ttl">${L.esc(i.name)}</div><div class="muted small">${i.variant_name ? L.esc(i.variant_name) + ' · ' : ''}${L.money(i.unit_price_kurus)} / adet${(() => { const pr = i.product_id && products.find((x) => x.id === i.product_id); return pr && pr.stock_qty > 0 ? ` · <span style="color:var(--teal)">rafta ${pr.stock_qty}</span>` : ''; })()}</div></div>
      <div class="right"><b>${L.money(i.qty * i.unit_price_kurus - (i.discount_kurus || 0))}</b><div><button class="btn ghost sm" data-rm title="Çıkar">${L.icon('x')}</button></div></div>
      <div class="ctrls"><span class="qty"><button data-q="-1">−</button><input data-qty value="${i.qty}" inputmode="numeric"><button data-q="1">+</button></span>
        <label class="small muted">Fiyat <input data-price value="${L.kurusToInput(i.unit_price_kurus)}" inputmode="decimal"></label>
        <label class="small muted">İndirim <input data-disc value="${i.discount_kurus ? L.kurusToInput(i.discount_kurus) : ''}" placeholder="0" inputmode="decimal"></label>
        <input data-note value="${L.esc(i.note || '')}" placeholder="Not" style="flex:1;min-width:120px;width:auto"></div></div>`).join('')
      : L.emptyState('Sepet boş', 'Soldaki katalogdan ürün seçin.', '', 'cart');
    L.$$('.cart-line', lines).forEach((row) => {
      const it = cart.items.find((x) => x.key === row.dataset.k);
      L.$('[data-rm]', row).onclick = () => { cart.items = cart.items.filter((x) => x !== it); drawCart(); };
      L.$$('[data-q]', row).forEach((b) => { b.onclick = () => { it.qty = Math.max(1, it.qty + Number(b.dataset.q)); drawCart(); }; });
      L.$('[data-qty]', row).onchange = (e) => { const v = parseInt(e.target.value, 10); it.qty = v > 0 ? v : 1; drawCart(); };
      L.$('[data-price]', row).onchange = (e) => { const v = L.parseMoney(e.target.value); if (v === null || Number.isNaN(v)) { L.toast('Fiyat geçersiz.', 'error'); drawCart(); return; } it.unit_price_kurus = v; drawCart(); };
      L.$('[data-disc]', row).onchange = (e) => { const v = L.parseMoney(e.target.value); if (Number.isNaN(v)) { L.toast('İndirim geçersiz.', 'error'); drawCart(); return; } it.discount_kurus = v || 0; drawCart(); };
      L.$('[data-note]', row).oninput = (e) => { it.note = e.target.value; };
    });
    refreshTotals();
  };

  // ---- ekler ve toplamlar
  L.$$('[data-x]', view).forEach((el) => {
    const k = el.dataset.x;
    el.value = cart.extras[k] ? L.kurusToInput(cart.extras[k]) : '';
    el.onchange = () => { const v = L.parseMoney(el.value); if (Number.isNaN(v)) { L.toast('Tutar geçersiz.', 'error'); el.value = ''; cart.extras[k] = 0; } else cart.extras[k] = v || 0; refreshTotals(); };
  });
  const bind = (id, obj, key, ev = 'oninput') => { const el = L.$(id, view); el.value = obj[key] ?? ''; el[ev] = () => { obj[key] = el.value; }; };
  bind('#extraLabel', cart.extras, 'extra_label');
  bind('#dueDate', cart, 'due_date', 'onchange');
  bind('#priority', cart, 'priority', 'onchange');
  const ch = L.$('#channel', view);
  if (!cart.channel) cart.channel = L.channels()[0];
  ch.value = cart.channel;
  const chHelp = () => {
    L.$('#channelHelp', view).textContent = {
      Trendyol: 'Kârdan Trendyol kesintisi düşer: komisyon, hizmet bedeli ve stopaj. Oranlar Pazar yeri fiyatı sayfasındadır. Kargoyu siparişte "Kargoya ödenen" olarak girin.',
      Dolap: 'Kârdan Dolap kesintisi düşer: satıcı komisyonu ve stopaj. Oranlar Pazar yeri fiyatı sayfasındadır. Kazancınızdan kesilen kargo payını siparişte "Kargoya ödenen" olarak girin.',
    }[cart.channel] || '';
  };
  ch.onchange = () => { cart.channel = ch.value; chHelp(); refreshTotals(); };
  chHelp();
  bind('#orderNote', cart, 'note');
  bind('#startStatus', cart, 'status', 'onchange');
  bind('#payMethod', cart.pay, 'method', 'onchange');
  L.$('#payAccount', view).value = cart.pay.account_id || '';
  L.$('#payAccount', view).onchange = (e) => { cart.pay.account_id = Number(e.target.value); };
  const payEl = L.$('#payAmount', view);
  payEl.value = cart.pay.amount_kurus ? L.kurusToInput(cart.pay.amount_kurus) : '';
  payEl.onchange = () => { const v = L.parseMoney(payEl.value); cart.pay.amount_kurus = Number.isNaN(v) ? 0 : v || 0; if (Number.isNaN(v)) { payEl.value = ''; L.toast('Tutar geçersiz.', 'error'); } refreshTotals(); };

  const itemsPayload = () => cart.items.map((i) => (i.product_id
    ? { id: edit ? i.id : undefined, product_id: i.product_id, variant_id: i.variant_id, qty: i.qty, unit_price_kurus: i.unit_price_kurus, discount_kurus: i.discount_kurus || 0, note: i.note }
    : { name: i.name, qty: i.qty, unit_price_kurus: i.unit_price_kurus, unit_cost_kurus: i.unit_cost_kurus, discount_kurus: i.discount_kurus || 0, note: i.note }));
  const totalsEl = L.$('#totals', view);
  const refreshTotals = L.debounce(async () => {
    if (!cart.items.length) { totalsEl.innerHTML = ''; return; }
    try {
      const t = await L.call('orders.cartTotals', { items: itemsPayload(), ...cart.extras, channel: cart.channel, commission_rate: edit ? cart.commission_rate : undefined, edit_order_id: edit ? cart.edit_order_id : undefined }, { quiet: true });
      const paidNow = edit ? cart.paid_kurus : (cart.pay.amount_kurus || 0);
      const rest = t.total_kurus - paidNow;
      const shortHtml = t.shortages && t.shortages.length ? `<div class="note-box stock-short" style="margin-bottom:10px">${L.icon('alert')} <b>Filament stoğu yetmeyebilir</b> <span class="muted small">(diğer açık siparişlerin ayırdığı miktar düşüldü)</span>${t.shortages.map((x) => `<div class="small"><span class="swatch" style="display:inline-block;width:10px;height:10px;border-radius:3px;background:${L.esc(x.color_hex || '#ddd')}"></span> ${L.esc(x.name)}: gerekli ${L.grams(x.need_g)}, kullanılabilir ${L.grams(x.available_g)} → <b class="neg">${L.grams(x.missing_g)} eksik</b></div>`).join('')}<div class="small muted">Raftan verilecek ürünler varsa bu uyarıyı dikkate almayın. Sipariş yine de oluşturulabilir.</div></div>` : '';
      totalsEl.innerHTML = shortHtml + `
        <div class="sum-row"><span class="muted">Ara toplam</span><span>${L.money(t.subtotal_kurus)}</span></div>
        ${t.item_discount_kurus ? `<div class="sum-row small"><span class="muted">(Satır indirimleri dahil: -${L.money(t.item_discount_kurus)})</span></div>` : ''}
        ${t.order_discount_kurus ? `<div class="sum-row"><span class="muted">Sipariş indirimi</span><span>-${L.money(t.order_discount_kurus)}</span></div>` : ''}
        ${t.shipping_kurus ? `<div class="sum-row"><span class="muted">Kargo</span><span>${L.money(t.shipping_kurus)}</span></div>` : ''}
        ${t.extra_kurus ? `<div class="sum-row"><span class="muted">${L.esc(cart.extras.extra_label || 'Ek ücret')}</span><span>${L.money(t.extra_kurus)}</span></div>` : ''}
        <div class="sum-row total"><span>Genel toplam</span><span>${L.money(t.total_kurus)}</span></div>
        ${paidNow ? `<div class="sum-row"><span class="muted">${edit ? 'Daha önce tahsil edilen' : 'Alınan'}</span><span>${L.money(paidNow)}</span></div><div class="sum-row"><b>Kalan</b><b class="${rest > 0 ? 'neg' : ''}">${L.money(Math.max(0, rest))}</b></div>` : ''}
        ${edit && rest < 0 ? `<div class="note-box mt-s">Tahsil edilen tutar yeni toplamdan ${L.money(-rest)} fazla. Kaydettikten sonra gerekirse "Para iadesi" ile müşteriye iade kaydı girin.</div>` : ''}
        <div class="profit-box"><div class="row"><b>İşletmeye özel</b><span class="spacer"></span><span class="muted">müşteriye gösterilmez</span></div>
          <div class="sum-row"><span>Tahmini maliyet</span><span>${L.money(t.cost_kurus)}</span></div>
          ${t.commission_kurus ? `<div class="sum-row"><span>${L.esc(L.feeLabel(cart.channel))} (${L.feeText(t)})</span><span>${L.money(t.commission_kurus)}</span></div>` : ''}
          <div class="sum-row"><span>Tahmini kâr</span><b class="${t.profit_kurus >= 0 ? 'pos' : 'neg'}">${L.money(t.profit_kurus)} (${L.pct(t.margin)})</b></div>
          <div class="sum-row"><span>Filament / baskı süresi</span><span>${L.grams(t.weight_g)} · ${L.minutes(t.print_minutes)}</span></div></div>`;
    } catch (e) { totalsEl.innerHTML = `<div class="note-box">${L.esc(e.message)}</div>`; }
  }, 180);

  if (edit) {
    L.$('#cancelEdit', view).onclick = () => { const id = cart.edit_order_id; L.state.editCart = null; L.go('#/siparisler'); setTimeout(() => L.openOrder(id), 150); };
  } else {
    L.$('#clearCart', view).onclick = async () => {
      if (cart.items.length && !(await L.confirm('Sepet ve alıcı bilgileri temizlensin mi?'))) return;
      L.state.cart = newCart();
      L.render();
    };
  }
  L.$('#submitOrder', view).onclick = async (e) => {
    const btn = e.currentTarget;
    if (!cart.items.length) { L.toast('Sepet boş.', 'error'); return; }
    if (edit) {
      btn.disabled = true;
      try {
        await L.call('orders.editItems', { id: cart.edit_order_id, items: itemsPayload(), ...cart.extras });
        L.toast(`${cart.order_no}: ürünler güncellendi.`, 'success');
        const id = cart.edit_order_id;
        L.state.editCart = null;
        L.go('#/siparisler');
        setTimeout(() => L.openOrder(id), 150);
      } finally { btn.disabled = false; }
      return;
    }
    if (!String(cart.customer.first_name || '').trim()) { L.toast('Alıcı adı zorunludur.', 'error'); L.$('[name=first_name]', cf).focus(); return; }
    btn.disabled = true;
    try {
      const c = cart.customer;
      const res = await L.call('orders.create', {
        client_ref: cart.client_ref,
        customer: { id: cart.customer_id, ...c },
        update_customer: !!cart.customer_id,
        ship: { name: [c.first_name, c.last_name].filter((x) => String(x || '').trim()).join(' '), phone: c.phone, city: c.city, district: c.district, address: c.address },
        items: itemsPayload(),
        ...cart.extras,
        due_date: cart.due_date || null, channel: cart.channel, priority: cart.priority, note: cart.note, status: cart.status,
        initial_payment: cart.pay.amount_kurus > 0 ? { amount_kurus: cart.pay.amount_kurus, method: cart.pay.method, account_id: cart.pay.account_id } : null,
      });
      L.state.cart = newCart();
      L.go('#/siparisler');
      if (res.queued) { L.toast('Sipariş telefonda bekliyor. Bilgisayara bağlanınca kendiliğinden kaydedilecek.', 'info', 6000); return; }
      L.toast(`Sipariş oluşturuldu: ${res.order_no || ''}`, 'success');
      setTimeout(() => L.openOrder(res.id), 150);
    } finally { btn.disabled = false; }
  };

  drawChips();
  drawGrid();
  drawCart();
}

// Kayıtlı müşteri seçme penceresi (yeni sipariş ve başka yerlerde kullanılır)
L.pickCustomer = (onPick) => {
  const m = L.modal({
    title: 'Müşteri seç', size: 'wide',
    body: '<input type="search" id="cq" placeholder="Ad, telefon, @instagram veya il ile ara…"><div id="cres" class="mt"></div>',
    onOpen: (root, close) => {
      const run = L.debounce(async () => {
        const rows = await L.call('customers.list', { search: L.$('#cq', root).value });
        L.table(L.$('#cres', root), {
          rows, pageSize: 10, empty: 'Müşteri bulunamadı.',
          columns: [
            { key: 'name', label: 'Müşteri', render: (c) => `<b>${L.esc(c.first_name)} ${L.esc(c.last_name || '')}</b>`, sort: (c) => c.first_name },
            { key: 'phone', label: 'Telefon' },
            { key: 'instagram', label: 'Instagram', render: (c) => (c.instagram ? '@' + L.esc(c.instagram) : '') },
            { key: 'city', label: 'İl' },
            { key: 'order_count', label: 'Sipariş', cls: 'n' },
          ],
          onRow: (c) => { onPick(c); close(); },
        });
      }, 200);
      L.$('#cq', root).oninput = run;
      run();
    },
  });
  return m;
};
