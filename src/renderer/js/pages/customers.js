'use strict';
L.pages.musteriler = async (view, params) => {
  const f = L.state.customerFilters || (L.state.customerFilters = { search: '' });
  view.innerHTML = `
  <div class="page-head"><div><h1>Müşteriler</h1><div class="sub">İletişim, adres ve alışveriş geçmişi</div></div>
    <div class="actions"><button class="btn primary" id="newC">${L.icon('plus')} Yeni müşteri</button></div></div>
  <div class="card" style="padding:14px 16px;margin-bottom:14px"><label class="field"><span>Ara</span><input type="search" id="cq" value="${L.esc(f.search)}" placeholder="Ad, telefon, @instagram veya il"></label></div>
  <div id="ct"></div>`;
  const load = L.latest(() => L.call('customers.list', f), (rows) => {
    L.table(L.$('#ct', view), {
      id: 'customers', rows, onRow: (c) => L.openCustomer(c.id, load),
      card: (c) => `<span class="thumb" style="border-radius:50%">${L.initial(c.first_name)}</span><div class="li-main">
        <div class="li-top"><b>${L.esc(c.first_name)} ${L.esc(c.last_name || '')}</b><b class="nowrap">${L.money(c.total_kurus)}</b></div>
        <div class="li-sub">${L.esc([c.phone, [c.district, c.city].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') || (c.instagram ? `@${c.instagram}` : '—'))}</div>
        <div class="li-sub">${L.num(c.order_count)} sipariş${c.last_order ? ` · son ${L.date(c.last_order)}` : ''}</div></div>`, empty: 'Henüz müşteri yok. Sipariş oluştururken müşteriler otomatik kaydedilir.',
      columns: [
        { key: 'first_name', label: 'Müşteri', render: (c) => `<div class="row"><span class="thumb" style="border-radius:50%">${L.initial(c.first_name)}</span><div><b>${L.esc(c.first_name)} ${L.esc(c.last_name || '')}</b>${c.instagram ? `<div class="muted small">@${L.esc(c.instagram)}</div>` : ''}</div></div>` },
        { key: 'phone', label: 'Telefon', render: (c) => L.esc(c.phone || '—') },
        { key: 'city', label: 'İl / İlçe', render: (c) => L.esc([c.city, c.district].filter(Boolean).join(' / ') || '—') },
        { key: 'order_count', label: 'Sipariş', cls: 'n' },
        { key: 'total_kurus', label: 'Toplam alışveriş', cls: 'n', render: (c) => L.money(c.total_kurus) },
        { key: 'last_order', label: 'Son sipariş', render: (c) => (c.last_order ? L.date(c.last_order) : '—') },
      ],
    });
  });
  L.$('#cq', view).oninput = L.debounce((e) => { f.search = e.target.value; load(); });
  L.$('#newC', view).onclick = () => L.editCustomer(null, load);
  await load();
  if (params[0] === 'yeni') { history.replaceState(null, '', '#/musteriler'); L.editCustomer(null, load); } else if (params[0]) { history.replaceState(null, '', '#/musteriler'); L.openCustomer(Number(params[0]), load); }
};

L.editCustomer = (c, after) => {
  c = c || {};
  L.form({
    title: c.id ? 'Müşteriyi düzenle' : 'Yeni müşteri', size: 'wide',
    intro: c.id ? '<p class="muted small" style="margin-top:0">Adres değişikliği geçmiş siparişlerin teslimat adresini değiştirmez.</p>' : '',
    fields: [
      { name: 'first_name', label: 'Ad', value: c.first_name, required: true, col: 'c4' },
      { name: 'last_name', label: 'Soyad', value: c.last_name, col: 'c4' },
      { name: 'phone', label: 'Telefon', type: 'tel', value: c.phone, col: 'c4' },
      { name: 'instagram', label: 'Instagram', value: c.instagram ? '@' + c.instagram : '', col: 'c4' },
      { name: 'email', label: 'E-posta', type: 'email', value: c.email, col: 'c4' },
      { name: 'postal_code', label: 'Posta kodu', value: c.postal_code, col: 'c4' },
      { name: 'city', label: 'İl', value: c.city, col: 'c6' },
      { name: 'district', label: 'İlçe', value: c.district, col: 'c6' },
      { name: 'address', label: 'Açık adres', type: 'textarea', value: c.address },
      { name: 'notes', label: 'Müşteri notları', type: 'textarea', value: c.notes },
    ],
    onSubmit: async (v) => { await L.call('customers.save', { ...v, id: c.id || null }); L.toast('Müşteri kaydedildi.', 'success'); if (after) after(); },
  });
};

L.openCustomer = async (id, after) => {
  const c = await L.call('customers.get', id);
  const st = c.stats;
  const m = L.modal({
    title: `${c.first_name} ${c.last_name || ''}`, size: 'wide', onClose: after,
    body: `<div class="grid g4">
      <div class="card stat" style="--c:var(--accent)"><div class="lbl">Sipariş</div><div class="val">${st.order_count}</div></div>
      <div class="card stat" style="--c:var(--blue)"><div class="lbl">Toplam alışveriş</div><div class="val">${L.moneyShort(st.total_kurus)}</div></div>
      <div class="card stat" style="--c:var(--green)"><div class="lbl">Tahsil edilen</div><div class="val">${L.moneyShort(st.paid_kurus)}</div></div>
      <div class="card stat" style="--c:var(--red)"><div class="lbl">Açık borç</div><div class="val ${st.balance_kurus ? 'neg' : ''}">${L.moneyShort(st.balance_kurus)}</div></div></div>
      <div class="grid g2 mt"><div class="card" style="padding:14px"><dl class="kv">
        <dt>Telefon</dt><dd>${L.esc(c.phone || '—')}</dd><dt>Instagram</dt><dd>${c.instagram ? '@' + L.esc(c.instagram) : '—'}</dd><dt>E-posta</dt><dd>${L.esc(c.email || '—')}</dd>
        <dt>Adres</dt><dd>${L.esc(c.address || '—')}<br>${L.esc([c.district, c.city].filter(Boolean).join(' / '))} ${L.esc(c.postal_code || '')}</dd>
        <dt>Son sipariş</dt><dd>${st.last_order ? L.date(st.last_order) : '—'}</dd><dt>İade</dt><dd>${st.refunded_count}</dd></dl>
        ${L.contactHtml({ phone: c.phone, instagram: c.instagram, address: c.address ? [c.address, c.district, c.city].filter(Boolean).join(', ') : '' })}
        ${c.notes ? `<div class="note-box mt-s">${L.esc(c.notes)}</div>` : ''}</div>
      <div class="card" style="padding:14px"><h3>Ödeme geçmişi</h3>${c.payments.length ? c.payments.slice(0, 12).map((p) => `<div class="row small" style="padding:5px 0;border-bottom:1px dashed var(--line)"><span>${L.date(p.paid_at)}</span><span class="muted">${L.esc(p.order_no)} · ${L.esc(p.method)}</span><span class="spacer"></span><b class="${p.kind === 'iade' ? 'neg' : ''}">${p.kind === 'iade' ? '-' : ''}${L.money(p.amount_kurus)}</b></div>`).join('') : '<div class="muted small">Ödeme yok.</div>'}</div></div>
      <div class="section-title">Siparişler</div><div id="cOrders"></div>`,
    actions: [{ label: `${L.icon('trash')} Kalıcı sil`, cls: 'ghost danger', onClick: async (root, close) => {
      await L.deleteRecord('customers', c.id, { onDone: () => { close(); if (after) after(); } });
      return false;
    } }, { label: `${L.icon('cart')} Bu müşteriye sipariş`, cls: 'ghost', onClick: () => {
      L.state.cart = newCart();
      L.state.cart.customer_id = c.id;
      L.state.cart.customer = { first_name: c.first_name, last_name: c.last_name || '', phone: c.phone || '', instagram: c.instagram ? '@' + c.instagram : '', city: c.city || '', district: c.district || '', address: c.address || '' };
      L.go('#/yeni-siparis');
    } }, { label: `${L.icon('edit')} Düzenle`, cls: 'primary', onClick: () => { L.editCustomer(c, after); } }],
  });
  L.contactBind(m.root);
  L.table(L.$('#cOrders', m.root), {
    rows: c.orders, pageSize: 10, empty: 'Sipariş yok.', onRow: (o) => L.openOrder(o.id, () => {}),
    card: (o) => `<div class="li-main"><div class="li-top"><b>${L.esc(o.order_no)}</b><b class="nowrap">${L.money(o.total_kurus)}</b></div>
      <div class="li-tags">${L.statusPill(o.status)}${L.payPill(o.payment_status)}<span class="small muted nowrap">${L.date(o.order_date)}</span></div></div>`,
    columns: [{ key: 'order_no', label: 'Sipariş' }, { key: 'order_date', label: 'Tarih', render: (o) => L.date(o.order_date) }, { key: 'status', label: 'Durum', render: (o) => L.statusPill(o.status) },
      { key: 'payment_status', label: 'Ödeme', render: (o) => L.payPill(o.payment_status) }, { key: 'total_kurus', label: 'Tutar', cls: 'n', render: (o) => L.money(o.total_kurus) }, { key: 'balance_kurus', label: 'Kalan', cls: 'n', render: (o) => L.money(o.balance_kurus) }],
  });
};
