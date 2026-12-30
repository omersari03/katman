'use strict';
// Siparişler: liste + kanban panosu + sipariş detayı.
const KANBAN_KEYS = ['alindi', 'tasarim', 'sirada', 'uretimde', 'uretildi', 'son_islem', 'kalite', 'paketlendi', 'kargoda', 'teslim'];

L.pages.siparisler = async (view, params) => {
  const mode = params[0] === 'kanban' ? 'kanban' : 'liste';
  const f = L.state.orderFilters || (L.state.orderFilters = { search: '', status: 'acik', payment: '', from: '', to: '', late: false, includeArchived: false });
  if (params[0] === 'odeme-acik') Object.assign(f, { search: '', status: '', payment: 'acik', from: '', to: '', late: false, includeArchived: true });
  view.innerHTML = `
  <div class="page-head"><div><h1>Siparişler</h1><div class="sub">Tüm siparişleriniz, durumları ve ödemeleri</div></div>
    <div class="actions"><div class="seg"><button data-m="liste" class="${mode === 'liste' ? 'on' : ''}">${L.icon('list')} Liste</button><button data-m="kanban" class="${mode === 'kanban' ? 'on' : ''}">${L.icon('board')} Pano</button></div>
    </div></div>
  <div id="ordersBody"></div>`;
  L.$$('[data-m]', view).forEach((b) => { b.onclick = () => L.go(b.dataset.m === 'kanban' ? '#/siparisler/kanban' : '#/siparisler'); });
  const body = L.$('#ordersBody', view);
  if (mode === 'kanban') return drawKanban(body);

  body.innerHTML = `<div class="card" style="padding:14px 16px;margin-bottom:14px"><div class="filters" style="margin:0">
    <label class="field" style="flex:1;min-width:220px"><span>Ara</span><input type="search" id="fSearch" placeholder="Sipariş no, alıcı, telefon, @instagram, ürün, takip no" value="${L.esc(f.search)}"></label>
    <label class="field"><span>Durum</span><select id="fStatus"><option value="">Tümü</option><option value="acik">Açık (teslim edilmemiş)</option>${L.state.statuses.map((s) => `<option value="${s.key}">${L.esc(s.label)}</option>`).join('')}</select></label>
    <label class="field"><span>Ödeme</span><select id="fPay"><option value="">Tümü</option><option value="acik">Alacağı olanlar</option>${Object.keys(L.PAY_COLOR).map((p) => `<option>${p}</option>`).join('')}</select></label>
    <label class="field"><span>Başlangıç</span><input type="date" id="fFrom" value="${f.from}"></label>
    <label class="field"><span>Bitiş</span><input type="date" id="fTo" value="${f.to}"></label>
    <label class="check" style="padding-bottom:9px"><input type="checkbox" id="fLate" ${f.late ? 'checked' : ''}> Gecikenler</label>
    <label class="check" style="padding-bottom:9px"><input type="checkbox" id="fArch" ${f.includeArchived ? 'checked' : ''}> Arşiv dahil</label>
  </div></div><div id="oTable"></div>`;
  L.$('#fStatus', body).value = f.status;
  L.$('#fPay', body).value = f.payment;
  const load = L.latest(() => L.call('orders.list', f), (rows) => {
    const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
    L.table(L.$('#oTable', body), {
      id: 'orders', rows, onRow: (o) => L.openOrder(o.id), empty: 'Bu filtrelere uyan sipariş yok.',
      card: (o) => `${L.prodThumbs(o.item_images, { max: 1, cls: 'lg' })}<div class="li-main">
        <div class="li-top"><b>${L.esc(o.ship_name || '—')}</b><b class="nowrap">${L.money(o.total_kurus)}</b></div>
        <div class="li-sub">${L.esc(o.order_no)} · ${L.date(o.order_date)}${o.balance_kurus && o.balance_kurus !== o.total_kurus ? `<span class="neg nowrap">Kalan ${L.money(o.balance_kurus)}</span>` : ''}</div>
        <div class="li-text">${L.esc(o.item_summary || '')}</div>
        <div class="li-tags">${o.priority === 'acil' ? '<span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}${L.statusPill(o.status)}${L.payPill(o.payment_status)}${o.due_date ? `<span class="small nowrap ${o.is_late ? 'neg' : 'muted'}">${o.is_late ? 'Gecikti' : 'Teslim'} ${L.date(o.due_date).slice(0, 5)}</span>` : ''}</div></div>`,
      footer: { order_no: `${rows.length} sipariş`, total_kurus: L.money(sum('total_kurus')), balance_kurus: L.money(sum('balance_kurus')) },
      columns: [
        { key: 'order_no', label: 'Sipariş', render: (o) => `<b class="nowrap">${L.esc(o.order_no)}</b>${o.priority === 'acil' ? ' <span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}${o.archived ? ' <span class="muted small">(arşiv)</span>' : ''}` },
        { key: 'order_date', label: 'Tarih', render: (o) => L.date(o.order_date) },
        { key: 'ship_name', label: 'Alıcı', render: (o) => `<div class="prod-cell">${L.esc(o.ship_name)}${o.instagram ? `<div class="muted small">@${L.esc(o.instagram)}</div>` : ''}</div>` },
        { key: 'item_summary', label: 'Ürünler', render: (o) => `<div class="order-prods">${L.prodThumbs(o.item_images)}<span class="small">${L.esc((o.item_summary || '').slice(0, 80))}${(o.item_summary || '').length > 80 ? '…' : ''}</span></div>` },
        { key: 'status', label: 'Durum', render: (o) => L.statusPill(o.status), sort: (o) => L.state.statuses.findIndex((s) => s.key === o.status) },
        { key: 'payment_status', label: 'Ödeme', render: (o) => L.payPill(o.payment_status) },
        { key: 'total_kurus', label: 'Tutar', cls: 'n', render: (o) => L.money(o.total_kurus) },
        { key: 'balance_kurus', label: 'Kalan', cls: 'n', render: (o) => (o.balance_kurus ? `<b class="neg">${L.money(o.balance_kurus)}</b>` : '<span class="muted">—</span>') },
        { key: 'due_date', label: 'Teslim', render: (o) => (o.due_date ? `<span class="nowrap ${o.is_late ? 'neg' : ''}">${L.date(o.due_date)}${o.is_late ? ' ⚠' : ''}</span>` : '<span class="muted">—</span>') },
      ],
    });
  });
  const upd = (k, v) => { f[k] = v; load(); };
  L.$('#fSearch', body).oninput = L.debounce((e) => upd('search', e.target.value), 250);
  L.$('#fStatus', body).onchange = (e) => upd('status', e.target.value);
  L.$('#fPay', body).onchange = (e) => upd('payment', e.target.value);
  L.$('#fFrom', body).onchange = (e) => upd('from', e.target.value);
  L.$('#fTo', body).onchange = (e) => upd('to', e.target.value);
  L.$('#fLate', body).onchange = (e) => upd('late', e.target.checked);
  L.$('#fArch', body).onchange = (e) => upd('includeArchived', e.target.checked);
  await load();
};

async function drawKanban(body) {
  const rows = await L.call('orders.list', { status: 'pano' });
  const cols = [...KANBAN_KEYS, 'beklemede'];
  body.innerHTML = `<p class="muted small" style="margin-top:-6px">${L.phone ? 'Durumunu değiştirmek için karta dokunun.' : 'Kartları sürükleyip bırakarak sipariş durumunu değiştirin.'} Teslim edilenler sütununda son 14 gün gösterilir.</p>
  <div class="kanban">${cols.map((k) => {
    const list = rows.filter((o) => o.status === k);
    return `<div class="kcol" data-col="${k}"><div class="kcol-head">${L.statusPill(k)}<b class="muted">${list.length}</b></div><div class="kcol-body">
      ${list.map((o) => `<div class="kcard" draggable="true" data-id="${o.id}" style="--c:${L.STATUS_COLOR[k]}">
        <div class="top"><span>${L.esc(o.order_no)}</span><span>${o.due_date ? `<span class="${o.is_late ? 'neg' : ''}">${L.date(o.due_date)}</span>` : ''}</span></div>
        <div class="who">${L.esc(o.ship_name)}${o.priority === 'acil' ? ' <span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}</div>
        <div class="items order-prods">${L.prodThumbs(o.item_images, { cls: 'lg' })}<span>${L.esc((o.item_summary || '').slice(0, 90))}</span></div>
        <div class="bottom"><b>${L.money(o.total_kurus)}</b>${L.payPill(o.payment_status)}</div></div>`).join('') || '<div class="muted small" style="text-align:center;padding:14px">—</div>'}
    </div></div>`;
  }).join('')}</div>`;
  let dragId = null;
  L.$$('.kcard', body).forEach((c) => {
    c.ondragstart = (e) => { dragId = Number(c.dataset.id); e.dataTransfer.effectAllowed = 'move'; };
    c.onclick = () => L.openOrder(Number(c.dataset.id), () => drawKanban(body));
  });
  L.$$('.kcol', body).forEach((col) => {
    col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async (e) => {
      e.preventDefault();
      col.classList.remove('over');
      const o = rows.find((x) => x.id === dragId);
      const to = col.dataset.col;
      if (!o || o.status === to) return;
      // Kargo bilgisi veya üretim kaydı sorulacaksa pencere açılır; vazgeçilirse kart yerinde kalır
      await L.orderStatus(o, to, { note: 'Panodan taşındı', quick: true, onDone: () => drawKanban(body) });
    };
  });
}

// Kargoya verme penceresi (sipariş detayı ve pano ortak kullanır).
// Kargo bilgisi, kargoya ödenen tutar ve ödendiği kasa/banka ile durum tek işlemde kaydedilir.
L.shipOrder = async (o, { note = '', onDone } = {}) => {
  const [part, all] = await Promise.all([L.flowAsk(o, 'kargoda'), L.call('accounts.list')]);
  if (!part) return;
  const accounts = all.filter((a) => a.active || a.id === o.shipping_account_id);
  const m = L.form({
    title: `${o.order_no} — Kargoya ver`, submit: 'Kargoya verildi olarak kaydet',
    intro: `${part.html}<p class="muted small" style="margin-top:0">Kargoya ödediğiniz tutar seçtiğiniz kasa/bankadan düşer ve bu siparişin kârından bir kez düşülür. Aynı tutarı ayrıca gider olarak girmeyin.</p>`,
    fields: [
      { name: 'cargo_company', label: 'Kargo firması', type: 'select', options: ['', ...L.state.settings.cargo_companies], value: o.cargo_company || '', col: 'c6' },
      { name: 'tracking_no', label: 'Takip numarası', value: o.tracking_no || '', col: 'c6' },
      { name: 'shipping_cost_kurus', label: 'Kargoya ödenen tutar', type: 'money', value: o.shipping_cost_kurus || '', col: 'c6', help: 'Ücretsiz / elden teslimde boş bırakın.' },
      { name: 'shipping_account_id', label: 'Ödendiği kasa / banka', type: 'select', options: [['', '— Seçin —'], ...accounts.map((a) => [a.id, a.name])], value: o.shipping_account_id || '', col: 'c6' },
      { name: 'note', label: 'Açıklama (isteğe bağlı)', value: note },
    ],
    onSubmit: async (v, root) => {
      if (v.shipping_cost_kurus > 0 && !v.shipping_account_id) { L.toast('Kargo ücretini ödediğiniz kasa/banka hesabını seçin.', 'error'); return false; }
      const res = await L.call('orders.ship', { id: o.id, cargo_company: v.cargo_company, tracking_no: v.tracking_no, shipping_cost_kurus: v.shipping_cost_kurus || 0, shipping_account_id: v.shipping_account_id ? Number(v.shipping_account_id) : null, note: v.note, ...part.read(root) });
      L.toast(`${o.order_no}: Kargoya verildi`, 'success');
      if (onDone) onDone(res);
      return true;
    },
  });
  part.bind(m.root);
};

// ---------------------------------------------------------------- sipariş detayı
// WhatsApp iletisi: siparişin durumuna göre hazır metin; gönderilmeden önce WhatsApp'ta düzenlenebilir
L.orderMessage = (o) => {
  const hi = `Merhaba${o.first_name ? ` ${o.first_name}` : ''}, ${o.order_no} numaralı siparişiniz `;
  if (o.status === 'kargoda') return `${hi}kargoya verildi.${[o.cargo_company, o.tracking_no].some(Boolean) ? ` ${[o.cargo_company, o.tracking_no && `takip no: ${o.tracking_no}`].filter(Boolean).join(', ')}` : ''}`;
  if (o.status === 'paketlendi') return `${hi}hazırlandı ve paketlendi.`;
  if (['uretimde', 'uretildi', 'son_islem', 'kalite'].includes(o.status)) return `${hi}hazırlanıyor.`;
  return `${hi}hakkında yazıyorum.`;
};
const contact = (o) => L.contactHtml({ phone: o.ship_phone, instagram: o.instagram, address: [o.ship_address, o.ship_district, o.ship_city].filter(Boolean).length > 1 ? [o.ship_address, o.ship_district, o.ship_city].filter(Boolean).join(', ') : '', text: L.orderMessage(o) });
L.openOrder = async (id, onChange) => {
  const after = onChange || (() => { if (/^#\/?(siparisler|panel|uretim|$)/.test(location.hash) || !location.hash) L.render(); });
  let [o, accounts] = await Promise.all([L.call('orders.get', id), L.call('accounts.list')]); // eslint-disable-line prefer-const
  const m = L.modal({ title: o.order_no, size: 'xwide', body: '<div id="od"></div>', onClose: after });
  const root = m.root;
  const reload = async (fresh) => { o = fresh || (await L.call('orders.get', id)); draw(); };

  // Ürün satırının altındaki düğmeler: yalnız o an yapılabilecek işler
  const acts = (i) => {
    const lost = ['iptal', 'iade'].includes(o.status);
    const gone = lost || ['kargoda', 'teslim'].includes(o.status);
    const left = i.qty - i.produced_qty - (i.line_qty || 0);
    return [
      left > 0 && !lost && `<button class="btn sm" data-prod="${i.id}">Üretildi</button>`,
      left > 0 && !gone && i.product_id && i.rack_qty > 0 && `<button class="btn sm" data-rack="${i.id}" title="Raftaki hazır üründen karşıla">Raftan ver (${i.rack_qty})</button>`,
      !lost && i.filament_id && `<button class="btn sm ghost" data-waste="${i.id}" title="Başarısız baskı / fire">Fire</button>`,
      !gone && i.produced_qty > 0 && `<button class="btn sm ghost" data-reopen="${i.id}" title="Yanlış &quot;Üretildi&quot; kaydını geri al ya da ürünü yeniden bas">Geri al</button>`,
    ].filter(Boolean).join('');
  };
  const draw = () => {
    root.querySelector('.modal-head h2').innerHTML = `${L.esc(o.order_no)} <span style="font-size:14px">${L.statusPill(o.status)} ${L.payPill(o.payment_status)}${o.priority === 'acil' ? ' <span class="pill nodot" style="--c:var(--red)">ACİL</span>' : ''}</span>`;
    const p = o.profit;
    L.$('#od', root).innerHTML = `
    <div class="status-steps">${L.state.statuses.map((s) => `<button style="--c:${L.STATUS_COLOR[s.key]}" class="${s.key === o.status ? 'cur' : ''}" data-st="${s.key}" ${o.status === 'iptal' || o.status === 'iade' || (o.status === 'teslim' && !['kargoda', 'iade', 'teslim'].includes(s.key)) ? 'disabled' : ''}>${L.esc(s.label)}</button>`).join('')}</div>
    ${o.flow_mismatch ? `<div class="note-box mt-s">${o.flow_mismatch === 'uretilmis'
    ? `Bu sipariş "${L.esc(L.statusLabel(o.status))}" durumunda ama bütün ürünleri üretilmiş kayıtlı; bu yüzden üretim hattında görünmüyor.<div class="flow-actions"><button class="btn sm primary" data-fix="reopen">${L.icon('refresh')} Yeniden üretime al</button><button class="btn sm" data-fix="done">Üretim tamamlandı yap</button></div>`
    : `Bu sipariş "${L.esc(L.statusLabel(o.status))}" durumunda ama ${o.items.reduce((a, i) => a + i.qty - i.produced_qty, 0)} adedi üretilmemiş görünüyor; filamenti stoktan düşmemiş.<div class="flow-actions"><button class="btn sm primary" data-fix="settle">${L.icon('check')} Üretildi say</button></div>`}</div>` : ''}
    ${L.phone ? contact(o) : ''}
    <div class="grid g-2-1 mt">
      <div>
        <div class="card" style="padding:14px"><h3>Ürünler <small>Üretim: ${o.items.reduce((a, i) => a + i.produced_qty, 0)} / ${o.items.reduce((a, i) => a + i.qty, 0)} adet</small>${o.editable_items ? ` <button class="btn ghost sm" id="editItems" title="Üretime başlanmadığı için ürün, adet ve fiyat değiştirilebilir">${L.icon('edit')} Ürünleri düzenle</button>` : ''}</h3>
          <div class="table-wrap"><table class="t"><thead><tr><th>Ürün</th><th class="n">Adet</th><th class="n">Birim</th><th class="n">Tutar</th><th class="n">Birim maliyet</th><th>Üretim</th></tr></thead><tbody>
          ${o.items.map((i) => `<tr class="${acts(i) ? 'has-acts' : ''}"><td><div class="order-prods">${L.prodImg(i.product_image, 'lg')}<div class="prod-cell"><b>${L.esc(i.name)}</b>${i.variant_name ? ` <span class="muted">· ${L.esc(i.variant_name)}</span>` : ''}${i.note ? `<div class="small muted">${L.esc(i.note)}</div>` : ''}</div></div></td>
            <td class="n">${i.qty}</td><td class="n">${L.money(i.unit_price_kurus)}</td><td class="n">${L.money(i.line_total_kurus)}${i.discount_kurus ? `<div class="small muted">-${L.money(i.discount_kurus)} ind.</div>` : ''}</td>
            <td class="n">${L.money(i.unit_cost_kurus)}</td>
            <td><div class="meter" title="${i.produced_qty}/${i.qty}"><i style="width:${(i.produced_qty / i.qty) * 100}%;background:${i.produced_qty >= i.qty ? 'var(--green)' : 'var(--orange)'}"></i></div><span class="small muted">${i.produced_qty}/${i.qty}</span>${i.from_stock_qty ? `<div class="small" style="color:var(--teal)">Raftan: ${i.from_stock_qty}</div>` : ''}${i.line_qty ? `<div class="small" style="color:var(--blue)" title="Üretim hattında yazıcı sırasında">Hatta: ${i.line_qty}</div>` : ''}</td>
            </tr>${acts(i) ? `<tr class="acts"><td colspan="6"><div class="item-acts">${acts(i)}</div></td></tr>` : ''}`).join('')}
          </tbody></table></div>
          <div class="grid g2 mt">
            <div><div class="sum-row"><span class="muted">Ara toplam</span><span>${L.money(o.items_subtotal_kurus)}</span></div>
              ${o.order_discount_kurus ? `<div class="sum-row"><span class="muted">Sipariş indirimi</span><span>-${L.money(o.order_discount_kurus)}</span></div>` : ''}
              ${o.shipping_kurus ? `<div class="sum-row"><span class="muted">Kargo ücreti</span><span>${L.money(o.shipping_kurus)}</span></div>` : ''}
              ${o.extra_kurus ? `<div class="sum-row"><span class="muted">${L.esc(o.extra_label || 'Ek ücret')}</span><span>${L.money(o.extra_kurus)}</span></div>` : ''}
              <div class="sum-row total"><span>Toplam</span><span>${L.money(o.total_kurus)}</span></div></div>
            <div class="profit-box" style="margin-top:0"><b>${p.lost ? 'Zarar (iptal / iade)' : 'Kârlılık (işletmeye özel)'}</b>
              ${p.lost ? `<div class="sum-row"><span>Ciro</span><span>${L.money(0)}</span></div>
              <div class="sum-row"><span>Kargoya ödenen</span><span>${L.money(p.shipping_cost_kurus)}${o.shipping_account_name ? ` <span class="muted small">(${L.esc(o.shipping_account_name)})</span>` : ''}</span></div>
              <div class="sum-row"><span>Üretimde harcanan filament</span><span>${L.money(p.lost_material_kurus)}</span></div>
              <div class="sum-row"><span>Toplam zarar</span><b class="neg">${L.money(-p.profit_kurus)}</b></div>` : `
              <div class="sum-row"><span>Tahmini ürün maliyeti</span><span>${L.money(p.estimated_cost_kurus)}</span></div>
              <div class="sum-row"><span>Kargoya ödenen</span><span>${L.money(p.shipping_cost_kurus)}${o.shipping_account_name ? ` <span class="muted small">(${L.esc(o.shipping_account_name)})</span>` : ''}</span></div>
              ${p.commission_kurus ? `<div class="sum-row"><span>${L.esc(L.feeLabel(o.channel))} <span class="muted small">(${L.feeText(o)})</span></span><span>${L.money(p.commission_kurus)}</span></div>` : ''}
              <div class="sum-row"><span>Tahmini kâr</span><b class="${p.profit_kurus >= 0 ? 'pos' : 'neg'}">${L.money(p.profit_kurus)} (${L.pct(p.margin)})</b></div>`}
              ${p.actual_material_kurus ? `<div class="sum-row"><span>Gerçekleşen filament (fire dahil)</span><span>${L.money(p.actual_material_kurus)}</span></div>` : ''}
              ${p.waste_kurus ? `<div class="sum-row"><span>Bunun fire kısmı</span><span class="neg">${L.money(p.waste_kurus)}</span></div>` : ''}</div>
          </div>
        </div>
        <div class="card mt" style="padding:14px"><h3>Ödemeler <small>Tahsil edilen ${L.money(o.paid_kurus)} · Kalan <b class="${o.balance_kurus ? 'neg' : ''}">${L.money(o.balance_kurus)}</b>${o.overpaid_kurus ? ` · Fazla: ${L.money(o.overpaid_kurus)}` : ''}</small></h3>
          ${o.payments.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Tarih</th><th>Tür</th><th>Yöntem</th><th>Hesap</th><th class="n">Tutar</th><th></th></tr></thead><tbody>
          ${o.payments.map((x) => `<tr style="${x.reversed_by ? 'opacity:.45;text-decoration:line-through' : ''}"><td>${L.date(x.paid_at)}</td><td>${x.kind === 'iade' ? '<span class="pill" style="--c:var(--wine)">İade</span>' : '<span class="pill" style="--c:var(--green)">Tahsilat</span>'}</td><td>${L.esc(x.method)}</td><td>${L.esc(x.account_name)}</td><td class="n">${x.kind === 'iade' ? '-' : ''}${L.money(x.amount_kurus)}</td><td class="right">${x.reversed_by ? '<span class="small">iptal</span>' : `<button class="btn ghost sm" data-rev="${x.id}" title="Hatalı kaydı iptal et">İptal</button>`}</td></tr>${x.note ? `<tr><td colspan="6" class="small muted" style="padding-top:0">${L.esc(x.note)}</td></tr>` : ''}`).join('')}
          </tbody></table></div>` : '<div class="muted small">Henüz ödeme kaydı yok.</div>'}
          <div class="row mt-s"><button class="btn sm primary" data-pay="tahsilat" ${['iptal', 'iade'].includes(o.status) ? 'disabled' : ''}>${L.icon('plus')} Tahsilat ekle</button><button class="btn sm" data-pay="iade" ${o.paid_kurus > 0 ? '' : 'disabled'}>Para iadesi</button></div>
        </div>
      </div>
      <div>
        <div class="card" style="padding:14px"><h3>Alıcı ve teslimat <button class="btn ghost sm" id="editInfo">${L.icon('edit')} Düzenle</button></h3>
          <dl class="kv"><dt>Alıcı</dt><dd><b>${L.esc(o.ship_name)}</b>${o.customer_id ? ` · <a href="#/musteriler/${o.customer_id}" data-cust>kart</a>` : ''}</dd>
          <dt>Telefon</dt><dd>${L.esc(o.ship_phone || '—')}</dd>
          ${o.instagram ? `<dt>Instagram</dt><dd>@${L.esc(o.instagram)}</dd>` : ''}
          <dt>Adres</dt><dd>${L.esc(o.ship_address || '—')}<br>${L.esc([o.ship_district, o.ship_city].filter(Boolean).join(' / '))}</dd>
          <dt>Sipariş tarihi</dt><dd>${L.date(o.order_date)}</dd>
          <dt>Teslim tarihi</dt><dd>${o.due_date ? L.date(o.due_date) : '—'}</dd>
          <dt>Kargo</dt><dd>${L.esc(o.cargo_company || '—')} ${o.tracking_no ? `· <b>${L.esc(o.tracking_no)}</b>` : ''}</dd>
          ${o.shipped_at ? `<dt>Kargoya verildi</dt><dd>${L.dateTime(o.shipped_at)}</dd>` : ''}${o.delivered_at ? `<dt>Teslim edildi</dt><dd>${L.dateTime(o.delivered_at)}</dd>` : ''}</dl>
          ${L.phone ? '' : contact(o)}
          ${o.note ? `<div class="note-box mt-s">${L.esc(o.note)}</div>` : ''}
        </div>
        <div class="card mt" style="padding:14px"><h3>Belgeler</h3><div class="row wrap">
          <button class="btn sm" data-print="summary">${L.icon('printer')} Sipariş özeti</button><button class="btn sm" data-print="summary-pdf">${L.icon('file')} Özet PDF</button>
          <button class="btn sm" data-print="label">${L.icon('truck')} Kargo etiketi</button><button class="btn sm" data-print="prod">${L.icon('layers')} Üretim föyü</button></div></div>
        <div class="card mt" style="padding:14px"><h3>Zaman çizelgesi</h3><div class="timeline">${o.history.slice().reverse().map((h) => `<div class="tl-item" style="--c:${L.STATUS_COLOR[h.to_status]}"><b>${h.from_status === h.to_status ? 'Düzenleme' : L.esc(h.to_label)}</b>${h.from_label && h.from_status !== h.to_status ? ` <span class="muted small">← ${L.esc(h.from_label)}</span>` : ''}<div class="when">${L.dateTime(h.created_at)}${h.note ? ' · ' + L.esc(h.note) : ''}</div></div>`).join('')}</div></div>
        <div class="row wrap mt"><button class="btn sm ghost" id="copyOrder">${L.icon('copy')} Siparişi kopyala</button>${o.archived || ['teslim', 'iptal', 'iade'].includes(o.status) ? `<button class="btn sm ghost" id="archiveOrder">${L.icon('archive')} ${o.archived ? 'Arşivden çıkar' : 'Arşivle'}</button>` : ''}<button class="btn sm ghost danger" id="deleteOrder" title="Yanlışlıkla açılan, ödemesi ve üretimi olmayan siparişi kalıcı siler">${L.icon('trash')} Kalıcı sil</button></div>
      </div>
    </div>`;
    wire();
  };

  const wire = () => {
    L.contactBind(root);
    L.$$('[data-st]', root).forEach((b) => { b.onclick = () => { if (b.dataset.st !== o.status) L.orderStatus(o, b.dataset.st, { onDone: reload }); }; });
    L.$$('[data-fix]', root).forEach((b) => { b.onclick = () => {
      if (b.dataset.fix === 'done') L.orderStatus(o, 'uretildi', { quick: true, onDone: reload });
      if (b.dataset.fix === 'reopen') L.orderReopen(o, o.items, reload);
      if (b.dataset.fix === 'settle') L.orderSettle(o, reload);
    }; });
    L.$$('[data-reopen]', root).forEach((b) => { b.onclick = () => L.orderReopen(o, o.items.filter((i) => i.id === Number(b.dataset.reopen)), reload); });
    L.$$('[data-prod]', root).forEach((b) => { b.onclick = () => produce(o.items.find((i) => i.id === Number(b.dataset.prod))); });
    L.$$('[data-rack]', root).forEach((b) => { b.onclick = () => fromRack(o.items.find((i) => i.id === Number(b.dataset.rack))); });
    L.$$('[data-waste]', root).forEach((b) => { b.onclick = () => waste(o.items.find((i) => i.id === Number(b.dataset.waste))); });
    L.$$('[data-pay]', root).forEach((b) => { b.onclick = () => payment(b.dataset.pay); });
    L.$$('[data-rev]', root).forEach((b) => { b.onclick = () => L.form({ title: 'Ödeme kaydını iptal et', submit: 'İptal et', intro: '<p class="muted small" style="margin-top:0">Kayıt silinmez; iptal edildi olarak işaretlenir ve bakiyelerden düşer.</p>', fields: [{ name: 'reason', label: 'İptal nedeni', required: true }], onSubmit: async (v) => reload(await L.call('payments.reverse', { id: Number(b.dataset.rev), reason: v.reason })) }); });
    L.$$('[data-print]', root).forEach((b) => { b.onclick = () => {
      const k = b.dataset.print;
      if (k === 'summary') L.print.run(L.print.orderSummary(o));
      if (k === 'summary-pdf') L.print.run(L.print.orderSummary(o), { pdf: true, filename: `Siparis-${o.order_no}` });
      if (k === 'label') L.print.run(L.print.shippingLabel(o));
      if (k === 'prod') L.print.run(L.print.productionSheet(o));
    }; });
    const cust = L.$('[data-cust]', root);
    if (cust) cust.onclick = () => m.close();
    L.$('#editInfo', root).onclick = editInfo;
    const ei = L.$('#editItems', root);
    if (ei) ei.onclick = () => { L.state.editCart = L.cartFromOrder(o); m.close(); L.go('#/siparis-duzenle'); };
    const ar = L.$('#archiveOrder', root);
    if (ar) ar.onclick = async () => reload(await L.call('orders.archive', { id: o.id, archived: !o.archived }));
    L.$('#deleteOrder', root).onclick = () => L.deleteRecord('orders', o.id, { onDone: () => m.close() });
    L.$('#copyOrder', root).onclick = () => {
      L.state.cart = { client_ref: L.uuid(), items: o.items.map((i) => ({ key: L.uuid(), product_id: i.product_id, variant_id: i.variant_id, name: i.name, variant_name: i.variant_name, qty: i.qty, unit_price_kurus: i.unit_price_kurus, unit_cost_kurus: i.unit_cost_kurus, discount_kurus: i.discount_kurus, note: i.note || '', weight_g: i.weight_g, print_minutes: i.print_minutes })),
        customer: { first_name: o.first_name || o.ship_name, last_name: o.last_name || '', phone: o.ship_phone || '', instagram: o.instagram ? '@' + o.instagram : '', city: o.ship_city || '', district: o.ship_district || '', address: o.ship_address || '' },
        customer_id: o.customer_id, extras: { order_discount_kurus: o.order_discount_kurus, shipping_kurus: o.shipping_kurus, extra_kurus: o.extra_kurus, extra_label: o.extra_label || '' }, due_date: '', channel: o.channel || '', priority: o.priority, note: o.note || '', status: 'alindi', pay: { amount_kurus: 0, method: 'Havale/EFT', account_id: null } };
      m.close();
      L.go('#/yeni-siparis');
      L.toast('Sipariş sepete kopyalandı. Kontrol edip oluşturun.', 'success');
    };
  };

  // Üretildi ve Fire, üretim hattındaki Bitir / Fire ile aynı alanları kullanır ve yazıcı seçilince baskı geçmişine yazılır (0.20.0).
  // Yazıcı hiç eklenmemişse eskisi gibi yalnız adet ve stok kaydı yapılır.
  const printerField = async (i) => {
    const printers = await L.call('printers.list', {});
    if (!printers.length) return null;
    const pick = printers.some((p) => p.id === i.product_printer_id) ? i.product_printer_id : printers.length === 1 ? printers[0].id : '';
    return { name: 'printer_id', label: 'Hangi yazıcıda basıldı?', type: 'select', options: [['', '— Yazıcı seçin —'], ...printers.map((p) => [p.id, p.name])], value: pick, col: 'c12' };
  };
  const historyNote = (pf) => (pf ? 'Kayıt, üretim hattındaki gibi baskı geçmişine yazılır; danışman bundan öğrenir.' : 'Yazıcı eklenmediği için kayıt baskı geçmişine yazılamaz (Üretim → Yazıcılarım).');
  const produce = async (i) => {
    const pf = await printerField(i);
    const [defect, filaments] = await Promise.all([pf ? L.defectFields('Kusurun nedeni') : [], L.call('filaments.list')]);
    const left = i.qty - i.produced_qty - (i.line_qty || 0);
    const m = L.form({
      title: `Üretildi — ${i.name}`, submit: 'Kaydet',
      intro: `<p class="muted small" style="margin-top:0">Kalan: ${left} adet${i.line_qty ? ` (hattaki ${i.line_qty} adet "Bitir" ile kaydedilir)` : ''}. Gerçek filament tüketimini girin; boş bırakırsanız tahmini değer (${L.num(i.weight_g, 1)} g/adet) kullanılır. ${historyNote(pf)}</p>`,
      fields: [
        ...(pf ? [pf] : []),
        { name: 'qty', label: 'Üretilen sağlam adet', type: 'number', value: left, col: 'c4' },
        { name: 'grams', label: 'Gerçek filament (toplam)', type: 'number', suffix: 'g', col: 'c4', placeholder: L.num(i.weight_g * left, 1) },
        { name: 'minutes', label: 'Baskı süresi (isteğe bağlı)', type: 'number', suffix: 'dk', col: 'c4' },
        ...(pf ? [L.RESULT_FIELD, ...defect] : []),
        { name: 'deduct', label: 'Filament stoğundan düş', type: 'check', value: i.colors.some((c) => c.filament_id) },
      ],
      onSubmit: async (v) => {
        if (pf && !v.printer_id) { L.toast('Hangi yazıcıda basıldığını seçin.', 'error'); return false; }
        if (pf && !v.result) { L.toast('Baskı sonucunu seçin.', 'error'); return false; }
        if (v.result === 'kusurlu' && !v.reason) { L.toast('Kusurun nedenini seçin.', 'error'); return false; }
        await reload(await L.call('orders.produce', { item_id: i.id, qty: v.qty, grams: v.grams, minutes: v.minutes, deduct_stock: v.deduct, client_ref: L.uuid(), colors: box.read(),
          ...(pf ? { printer_id: Number(v.printer_id), result: v.result, reason: v.result === 'kusurlu' ? v.reason : null, note: v.note, photo: v.photo } : {}) }));
        L.toast('Üretim kaydedildi.', 'success');
      },
    });
    if (pf) { L.bindResultPhoto(m.root); L.bindResultReason(m.root); }
    const box = L.colorBox(m.root, 'minutes', filaments, { title: 'Hangi renkle basıldı?', unit: (g) => `${L.num(g, 1)} g / adet` });
    box.draw([{ id: 0, title: i.name, colors: i.colors }]);
    L.colorDeduct(box, m.root);
  };
  const fromRack = (i) => {
    const max = Math.min(i.rack_qty, i.qty - i.produced_qty - (i.line_qty || 0));
    L.form({
      title: `Raftan ver — ${i.name}`, submit: 'Raftan karşıla',
      intro: `<p class="muted small" style="margin-top:0">Rafta ${i.rack_qty} adet hazır ${L.esc(i.name)}${i.variant_name ? ' (' + L.esc(i.variant_name) + ')' : ''} var. Raftan verilen adet "üretildi" sayılır; filament düşmez (stok için basılırken düşmüştü). Sipariş iptal edilirse raf stoğuna geri döner.</p>`,
      fields: [{ name: 'qty', label: 'Raftan verilecek adet', type: 'number', value: max }],
      onSubmit: async (v) => {
        if (!Number.isInteger(v.qty) || v.qty <= 0 || v.qty > max) { L.toast(`1 ile ${max} arasında adet girin.`, 'error'); return false; }
        await reload(await L.call('orders.fromStock', { item_id: i.id, qty: v.qty }));
        L.toast('Raftan karşılandı.', 'success');
      },
    });
  };
  const waste = async (i) => {
    const pf = await printerField(i);
    const [defect, filaments] = await Promise.all([L.defectFields('Neden'), L.call('filaments.list')]);
    const m = L.form({
      title: `Fire / başarısız baskı — ${i.name}`, submit: 'Fireyi kaydet',
      intro: `<p class="muted small" style="margin-top:0">Harcanan filament stoktan düşer ve bu siparişin gerçek maliyetine eklenir. Yeniden basılan ürün için ayrıca "Üretildi" kaydı girin. ${historyNote(pf)}</p>`,
      fields: [...(pf ? [pf] : []),
        ...(i.plates ? [{ name: 'plate', label: 'Hangi tabla fire oldu?', type: 'select', options: [['', 'Belirtilmedi (bütün ürün)'], ...i.plates.map((p) => [p.index, `${p.label} — ${L.num(p.grams, 1)} g`])], help: 'Seçerseniz filament yalnız o tablanın renklerinden düşer.' }] : []),
        { name: 'grams', label: 'Harcanan filament', type: 'number', suffix: 'g', required: true }, ...defect],
      onSubmit: async (v) => {
        if (pf && !v.printer_id) { L.toast('Hangi yazıcıda basıldığını seçin.', 'error'); return false; }
        if (!(v.grams > 0)) { L.toast('Fire gramını girin.', 'error'); return false; }
        if (!v.reason) { L.toast('Fire nedenini seçin.', 'error'); return false; }
        await reload(await L.call('orders.waste', { item_id: i.id, grams: v.grams, reason: v.reason, note: v.note, plate: v.plate ? Number(v.plate) : null, colors: box.read(), ...(pf ? { printer_id: Number(v.printer_id), photo: v.photo } : {}) }));
        L.toast('Fire kaydedildi.', 'success');
      },
    });
    if (pf) L.bindResultPhoto(m.root);
    const box = L.colorBox(m.root, 'grams', filaments, { title: 'Hangi renkle basıldı?', unit: (g) => `${L.num(g, 1)} g / adet` });
    const plate = L.$('[name=plate]', m.root);
    const draw = () => { const p = plate && i.plates.find((x) => String(x.index) === plate.value); box.draw([{ id: p ? p.index : 0, title: i.name, colors: p ? p.colors : i.colors }]); };
    if (plate) plate.addEventListener('change', draw);
    draw();
  };
  const payment = (kind) => L.form({
    title: kind === 'iade' ? 'Müşteriye para iadesi' : 'Tahsilat ekle', submit: 'Kaydet',
    fields: [
      { name: 'amount_kurus', label: 'Tutar', type: 'money', value: kind === 'iade' ? o.paid_kurus : o.balance_kurus, col: 'c6' },
      { name: 'paid_at', label: 'Tarih', type: 'date', value: L.today(), col: 'c6' },
      { name: 'method', label: 'Yöntem', type: 'select', options: L.state.settings.payment_methods, col: 'c6' },
      { name: 'account_id', label: kind === 'iade' ? 'Çıkış yapılan hesap' : 'Giriş yapılan hesap', type: 'select', options: accounts.filter((a) => a.active).map((a) => [a.id, a.name]), col: 'c6' },
      { name: 'note', label: 'Açıklama' },
    ],
    onSubmit: async (v) => {
      if (!(v.amount_kurus > 0)) { L.toast('Tutar sıfırdan büyük olmalı.', 'error'); return false; }
      await reload(await L.call('payments.add', { ...v, account_id: Number(v.account_id), order_id: o.id, kind, client_ref: L.uuid() }));
      L.toast(kind === 'iade' ? 'İade kaydedildi.' : 'Tahsilat kaydedildi.', 'success');
    },
  });
  const editInfo = () => L.form({
    title: 'Alıcı ve teslimat bilgileri', size: 'wide',
    intro: '<p class="muted small" style="margin-top:0">Buradaki değişiklik yalnızca bu siparişi etkiler; müşteri kartı değişmez.</p>',
    fields: [
      { name: 'name', label: 'Alıcı adı soyadı', value: o.ship_name, required: true, col: 'c6' },
      { name: 'phone', label: 'Telefon', value: o.ship_phone || '', col: 'c6' },
      { name: 'city', label: 'İl', value: o.ship_city || '', col: 'c4' },
      { name: 'district', label: 'İlçe', value: o.ship_district || '', col: 'c4' },
      { name: 'postal', label: 'Posta kodu', value: o.ship_postal || '', col: 'c4' },
      { name: 'address', label: 'Açık adres', type: 'textarea', value: o.ship_address || '' },
      { name: 'due_date', label: 'Teslim tarihi', type: 'date', value: o.due_date || '', col: 'c4' },
      { name: 'priority', label: 'Öncelik', type: 'select', options: [['normal', 'Normal'], ['acil', 'Acil']], value: o.priority, col: 'c4' },
      { name: 'cargo_company', label: 'Kargo firması', type: 'select', options: ['', ...L.state.settings.cargo_companies], value: o.cargo_company || '', col: 'c4' },
      { name: 'tracking_no', label: 'Takip numarası', value: o.tracking_no || '', col: 'c6' },
      { name: 'shipping_cost_kurus', label: 'Kargoya ödenen tutar', type: 'money', value: o.shipping_cost_kurus || '', col: 'c6' },
      { name: 'shipping_account_id', label: 'Ödendiği kasa / banka', type: 'select', options: [['', o.shipping_cost_kurus && !o.shipping_account_id ? '— (eski kayıt, hesap yok) —' : '— Seçin —'], ...accounts.filter((a) => a.active || a.id === o.shipping_account_id).map((a) => [a.id, a.name])], value: o.shipping_account_id || '', col: 'c6', help: 'Tutar bu hesaptan düşer. Değiştirirseniz eski kayıt iptal edilip yenisi açılır.' },
      { name: 'note', label: 'Sipariş notu', value: o.note || '' },
    ],
    onSubmit: async (v) => reload(await L.call('orders.updateInfo', { id: o.id, due_date: v.due_date || null, priority: v.priority, note: v.note, cargo_company: v.cargo_company, tracking_no: v.tracking_no, shipping_cost_kurus: v.shipping_cost_kurus || 0, shipping_account_id: v.shipping_account_id ? Number(v.shipping_account_id) : null, ship: { name: v.name, phone: v.phone, city: v.city, district: v.district, postal: v.postal, address: v.address } })),
  });

  draw();
};
