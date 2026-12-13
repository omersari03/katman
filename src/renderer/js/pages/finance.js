'use strict';
// Finans: hesaplar (kasa/banka), gelir-gider, transfer. Sipariş tahsilatları sipariş ekranından girilir.
const TX_KIND = { gelir: ['Gelir', 'var(--green)'], gider: ['Gider', 'var(--red)'], transfer: ['Transfer', 'var(--blue)'], sermaye: ['Sermaye girişi', 'var(--purple)'], cekim: ['Sahip para çekimi', 'var(--slate)'] };

L.pages.finans = async (view) => {
  const t = L.today();
  const f = L.state.finFilters || (L.state.finFilters = { from: t.slice(0, 8) + '01', to: t, kind: '' });
  const [accounts, s] = await Promise.all([L.call('accounts.list'), L.call('reports.summary', { from: f.from, to: f.to })]);
  const pc = (v) => `<span class="${v >= 0 ? 'pos' : 'neg'}">${L.money(v)}</span>`;
  view.innerHTML = `
  <div class="page-head"><div><h1>Finans</h1><div class="sub">Kasa, banka, gelir-gider ve kâr</div></div>
    <div class="actions">
      <button class="btn" data-tx="gider">${L.icon('minus')} Gider</button><button class="btn" data-tx="gelir">${L.icon('plus')} Gelir</button>
      <button class="btn" data-tx="transfer">${L.icon('refresh')} Transfer</button><button class="btn ghost" data-tx="sermaye">Sermaye girişi</button><button class="btn ghost" data-tx="cekim">Para çekimi</button>
    </div></div>
  <div class="row wrap" style="margin-bottom:14px">${accounts.filter((a) => a.active).map((a) => `<div class="card stat clickable" data-acc="${a.id}" style="min-width:210px;flex:1;--c:${a.type === 'banka' ? 'var(--blue)' : 'var(--accent)'}"><div class="lbl"><i>${L.icon(a.type === 'banka' ? 'wallet' : 'money')}</i>${L.esc(a.name)}</div><div class="val">${L.money(a.balance_kurus)}</div><div class="foot">Açılış: ${L.money(a.opening_kurus)}</div></div>`).join('')}
    <div class="card stat clickable" id="newAcc" style="min-width:160px;display:grid;place-items:center;color:var(--muted)">${L.icon('plus')} Hesap ekle</div></div>
  <div class="card" style="padding:14px 16px;margin-bottom:14px"><div class="filters" style="margin:0">
    <label class="field"><span>Başlangıç</span><input type="date" id="ff" value="${f.from}"></label><label class="field"><span>Bitiş</span><input type="date" id="ft" value="${f.to}"></label>
    <div class="chips" style="padding-bottom:6px">${[['ay', 'Bu ay'], ['gecen', 'Geçen ay'], ['yil', 'Bu yıl']].map(([k, l]) => `<span class="chip" data-rng="${k}">${l}</span>`).join('')}</div></div></div>
  <div class="grid g-2-1">
    <div class="card"><h3>Kâr / zarar <small>${L.date(f.from)} – ${L.date(f.to)}</small></h3>
      <table class="cost-table" style="width:100%">
        <tr><td>Ciro <span class="muted small">(${s.order_count} sipariş, sipariş tarihine göre)</span></td><td>${L.money(s.revenue_kurus)}</td></tr>
        <tr><td>Satılan ürünlerin tahmini maliyeti + kargoya ödenen</td><td>${L.money(-s.cogs_kurus)}</td></tr>
        ${s.commission_kurus ? `<tr><td>Satış komisyonu</td><td>${L.money(-s.commission_kurus)}</td></tr>` : ''}
        <tr class="total"><td>Brüt kâr <span class="muted small">(marj ${L.pct(s.gross_margin)})</span></td><td>${pc(s.gross_profit_kurus)}</td></tr>
        <tr><td>Diğer gelirler</td><td>${L.money(s.other_income_kurus)}</td></tr>
        <tr><td>Faaliyet giderleri</td><td>${L.money(-s.expense_pl_kurus)}</td></tr>
        <tr><td>Gerçekleşen fire maliyeti</td><td>${L.money(-s.waste_actual_kurus)}</td></tr>
        <tr><td>İade / iptal zararı <span class="muted small">(${s.lost_count} sipariş · kargo ${L.money(s.lost_shipping_kurus)} + harcanan filament ${L.money(s.lost_material_kurus)})</span></td><td>${L.money(-s.lost_total_kurus)}</td></tr>
        <tr class="total"><td>Vergi öncesi işletme kârı <span class="muted small">(marj ${L.pct(s.operating_margin)})</span></td><td>${pc(s.operating_profit_kurus)}</td></tr>
      </table>
      <div class="section-title">Nakit akışı</div>
      <table class="cost-table" style="width:100%">
        <tr><td>Müşteri tahsilatları</td><td>${L.money(s.collected_kurus)}</td></tr><tr><td>Diğer gelir + sermaye girişi</td><td>${L.money(s.other_income_kurus + s.capital_in_kurus)}</td></tr>
        <tr><td>Müşteriye iadeler</td><td>${L.money(-s.refunds_kurus)}</td></tr><tr><td>Tüm giderler (stok ve makine alımı dahil)</td><td>${L.money(-s.expense_all_kurus)}</td></tr>
        <tr><td>Sahip para çekimi</td><td>${L.money(-s.owner_draw_kurus)}</td></tr>
        <tr class="total"><td>Net nakit değişimi</td><td>${pc(s.cash_in_kurus - s.cash_out_kurus)}</td></tr></table>
      <p class="muted small">Kasadan düşen ama kâr hesabına ikinci kez gider olarak girmeyen kalemler: siparişte girilen kargo ücretleri (sipariş maliyetinde sayılır); filament, ambalaj ve makine alımları (tüketilen malzeme ürün maliyetinde); elektrik ve makine bakımı (ürün maliyetindeki elektrik ve makine payında); satış komisyonu (siparişte hesaplanır). Bu liste Ayarlar → Listeler'den değiştirilebilir. Bu ekran resmî muhasebe yerine geçmez.</p>
    </div>
    <div class="card"><h3>Gider dağılımı</h3><div class="bar-list">${s.expenses_by_category.length ? s.expenses_by_category.map((e) => `<div class="item"><span>${L.esc(e.category)}${e.in_pl ? '' : ` <span class="muted small">(${e.reason === 'siparis' ? 'siparişlerin kargosu, sipariş maliyetinde' : 'kâra ayrıca girmez'})</span>`}</span><b>${L.money(e.total_kurus)}</b><div class="bar"><i style="width:${(e.total_kurus / s.expenses_by_category[0].total_kurus) * 100}%"></i></div></div>`).join('') : '<div class="muted small">Bu aralıkta gider yok.</div>'}</div></div>
  </div>
  <div class="section-title">Hareketler</div>
  <div class="row" style="margin-bottom:10px"><div class="seg" id="kindSeg">${[['', 'Tümü'], ...Object.entries(TX_KIND).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<button data-k="${k}" class="${f.kind === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  <div id="txT"></div>`;

  const rows = await L.call('transactions.list', f);
  L.table(L.$('#txT', view), {
    id: 'tx', rows, empty: 'Bu aralıkta gelir/gider kaydı yok. Sipariş tahsilatları sipariş detayında görünür.',
    columns: [
      { key: 'tx_date', label: 'Tarih', render: (x) => L.date(x.tx_date) },
      { key: 'kind', label: 'Tür', render: (x) => `<span class="pill" style="--c:${TX_KIND[x.kind][1]}">${TX_KIND[x.kind][0]}</span>${x.reversed ? ' <span class="muted small">iptal</span>' : ''}` },
      { key: 'category', label: 'Kategori', render: (x) => L.esc(x.category || '—') },
      { key: 'account_name', label: 'Hesap', render: (x) => L.esc(x.account_name + (x.to_account_name ? ' → ' + x.to_account_name : '')) },
      { key: 'note', label: 'Açıklama', render: (x) => `<span class="small">${L.esc(x.note || '')}</span>` },
      { key: 'amount_kurus', label: 'Tutar', cls: 'n', render: (x) => `<span style="${x.reversed ? 'text-decoration:line-through;opacity:.5' : ''}" class="${['gider', 'cekim'].includes(x.kind) ? 'neg' : ['gelir', 'sermaye'].includes(x.kind) ? 'pos' : ''}">${L.money(x.amount_kurus)}</span>` },
      { key: 'act', label: '', nosort: true, render: (x) => (x.reversed ? '' : `<button class="btn ghost sm" data-rev="${x.id}">İptal</button>`) },
    ],
  });
  L.$$('[data-rev]', view).forEach((b) => { b.onclick = () => L.form({ title: 'Kaydı iptal et', submit: 'İptal et', intro: '<p class="muted small" style="margin-top:0">Kayıt silinmez; iptal edildi olarak işaretlenir.</p>', fields: [{ name: 'reason', label: 'Neden', required: true }], onSubmit: async (v) => { await L.call('transactions.reverse', { id: Number(b.dataset.rev), reason: v.reason }); L.render(); } }); });
  L.$$('[data-tx]', view).forEach((b) => { b.onclick = () => L.txDialog(b.dataset.tx, L.render); });
  L.$$('#kindSeg [data-k]', view).forEach((b) => { b.onclick = () => { f.kind = b.dataset.k; L.render(); }; });
  L.$('#ff', view).onchange = (e) => { f.from = e.target.value; L.render(); };
  L.$('#ft', view).onchange = (e) => { f.to = e.target.value; L.render(); };
  L.$$('[data-rng]', view).forEach((c) => { c.onclick = () => {
    const k = c.dataset.rng;
    if (k === 'ay') { f.from = t.slice(0, 8) + '01'; f.to = t; }
    if (k === 'gecen') { const first = L.addDays(t.slice(0, 8) + '01', -1); f.from = first.slice(0, 8) + '01'; f.to = first; }
    if (k === 'yil') { f.from = t.slice(0, 5) + '01-01'; f.to = t; }
    L.render();
  }; });
  L.$('#newAcc', view).onclick = () => L.editAccount(null);
  L.$$('[data-acc]', view).forEach((c) => { c.onclick = () => L.openAccount(accounts.find((a) => a.id === Number(c.dataset.acc))); });
};

L.txDialog = async (kind, after) => {
  const [accounts] = await Promise.all([L.call('accounts.list')]);
  const s = L.state.settings;
  const accOpts = accounts.filter((a) => a.active).map((a) => [a.id, `${a.name} (${L.money(a.balance_kurus)})`]);
  const fields = [
    { name: 'amount_kurus', label: 'Tutar', type: 'money', required: true, col: 'c6' },
    { name: 'tx_date', label: 'Tarih', type: 'date', value: L.today(), col: 'c6' },
  ];
  if (kind === 'gider') fields.push({ name: 'category', label: 'Kategori', type: 'select', options: s.expense_categories, col: 'c6' });
  if (kind === 'gelir') fields.push({ name: 'category', label: 'Kategori', type: 'select', options: s.income_categories, col: 'c6' });
  fields.push({ name: 'account_id', label: kind === 'transfer' ? 'Kaynak hesap' : kind === 'gider' || kind === 'cekim' ? 'Ödenen hesap' : 'Giriş yapılan hesap', type: 'select', options: accOpts, col: 'c6' });
  if (kind === 'transfer') fields.push({ name: 'to_account_id', label: 'Hedef hesap', type: 'select', options: accOpts, value: accOpts[1] ? accOpts[1][0] : '', col: 'c6' });
  fields.push({ name: 'note', label: 'Açıklama' });
  const intro = {
    gider: '<p class="muted small" style="margin-top:0">Siparişe bağlı kargo ödemesini burada değil, sipariş detayında "Kargoya ödenen gerçek tutar" alanında girin.</p>',
    transfer: '<p class="muted small" style="margin-top:0">Hesaplar arası aktarım gelir veya gider değildir; toplam para değişmez.</p>',
    sermaye: '<p class="muted small" style="margin-top:0">İşletmeye sizin koyduğunuz para. Satış geliri sayılmaz.</p>',
    cekim: '<p class="muted small" style="margin-top:0">İşletmeden kişisel kullanım için çekilen para. Faaliyet gideri sayılmaz.</p>',
  }[kind] || '';
  L.form({
    title: TX_KIND[kind][0] + ' ekle', intro, fields, size: 'wide',
    onSubmit: async (v) => {
      if (!(v.amount_kurus > 0)) { L.toast('Tutar sıfırdan büyük olmalı.', 'error'); return false; }
      await L.call('transactions.add', { ...v, kind, account_id: Number(v.account_id), to_account_id: v.to_account_id ? Number(v.to_account_id) : null, client_ref: L.uuid() });
      L.toast('Kaydedildi.', 'success');
      if (after) after();
    },
  });
};

L.editAccount = (a) => {
  a = a || { type: 'banka', opening_kurus: 0, active: 1 };
  L.form({
    title: a.id ? 'Hesabı düzenle' : 'Yeni hesap',
    fields: [
      { name: 'name', label: 'Hesap adı', value: a.name, required: true, placeholder: 'Örn. Ziraat Bankası, Shopier bakiyesi' },
      { name: 'type', label: 'Tür', type: 'select', options: [['nakit', 'Nakit kasa'], ['banka', 'Banka'], ['pos', 'POS / ödeme sistemi'], ['diger', 'Diğer']], value: a.type, col: 'c6' },
      { name: 'opening_kurus', label: 'Açılış bakiyesi', type: 'money', value: a.opening_kurus, col: 'c6' },
      ...(a.id ? [{ name: 'active', label: 'Aktif', type: 'check', value: a.active }] : []),
    ],
    onSubmit: async (v) => { await L.call('accounts.save', { ...v, id: a.id || null, opening_kurus: v.opening_kurus || 0, active: a.id ? (v.active ? 1 : 0) : 1 }); L.toast('Hesap kaydedildi.', 'success'); L.render(); },
  });
};

L.openAccount = async (a) => {
  const rows = await L.call('accounts.movements', a.id);
  const m = L.modal({
    title: a.name, size: 'wide',
    body: `<div class="row"><div class="card stat" style="flex:1"><div class="lbl">Güncel bakiye</div><div class="val">${L.money(a.balance_kurus)}</div><div class="foot">Açılış ${L.money(a.opening_kurus)}</div></div></div><div id="am" class="mt"></div>`,
    actions: [{ label: `${L.icon('edit')} Düzenle`, cls: 'primary', onClick: () => { L.editAccount(a); } }],
  });
  L.table(L.$('#am', m.root), {
    rows, pageSize: 15, empty: 'Hareket yok.',
    columns: [{ key: 'date', label: 'Tarih', render: (r) => L.date(r.date) }, { key: 'type', label: 'Tür' }, { key: 'ref', label: 'Referans', render: (r) => L.esc(r.ref || '') },
      { key: 'note', label: 'Açıklama', render: (r) => `<span class="small">${L.esc(r.note || '')}</span>` }, { key: 'amount_kurus', label: 'Tutar', cls: 'n', render: (r) => `<span class="${r.amount_kurus < 0 ? 'neg' : 'pos'}">${L.money(r.amount_kurus)}</span>` }],
  });
};
