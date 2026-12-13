'use strict';
// Yönetim paneli: tüm rakamlar veritabanından anlık hesaplanır.
L.pages.panel = async (view) => {
  const t = L.today();
  const range = L.state.dashRange || { from: t.slice(0, 8) + '01', to: t };
  const d = await L.call('dashboard', range);
  const m = d.month_summary;
  const r = d.range_summary;
  const sc = d.status_counts;
  const isEmpty = !d.year_summary.order_count && !(await L.call('products.list', {})).length;
  const stat = (label, val, foot, icon, c, href) => `<div class="card stat ${href ? 'clickable' : ''}" ${href ? `data-href="${href}"` : ''} style="--c:${c}"><div class="lbl"><i>${L.icon(icon)}</i>${L.esc(label)}</div><div class="val">${val}</div><div class="foot">${foot}</div></div>`;
  const pc = (v) => `<span class="${v >= 0 ? 'pos' : 'neg'}">${L.money(v)}</span>`;

  view.innerHTML = `
  <div class="page-head">
    <div><h1>Hoş geldiniz</h1><div class="sub">${L.esc(L.state.settings.business_name)} · ${L.date(t)}</div></div>
    <div class="actions">
      <label class="field"><span>Başlangıç</span><input type="date" id="dFrom" value="${range.from}"></label>
      <label class="field"><span>Bitiş</span><input type="date" id="dTo" value="${range.to}"></label>
    </div>
  </div>
  ${isEmpty ? `<div class="card welcome" style="margin-bottom:16px"><img src="${L.logoUrl()}"><div><h2>İlk adımlar</h2>
    <ol class="steps-list"><li><a href="#/ayarlar">Ayarlar</a> bölümünden işletme bilgilerini, elektrik fiyatını ve saatlik işçilik ücretini girin.</li>
    <li><a href="#/stok">Filament</a> ekleyin (kg fiyatı ve stok).</li><li><a href="#/urunler">Ürünlerinizi</a> gramaj ve baskı süresiyle ekleyin; maliyet otomatik hesaplanır.</li>
    <li><a href="#/yeni-siparis">Yeni sipariş</a> ekranından ilk siparişinizi oluşturun.</li></ol></div></div>` : ''}
  <div class="grid g4">
    ${stat('Bugünkü satış', L.money(d.today_summary.revenue_kurus), `${d.today_summary.order_count} sipariş`, 'cart', 'var(--accent)', '#/siparisler')}
    ${stat('Son 7 gün', L.money(d.week_summary.revenue_kurus), `${d.week_summary.order_count} sipariş`, 'trend', 'var(--accent)')}
    ${stat('Bu ay ciro', L.money(m.revenue_kurus), `Yıllık: ${L.money(d.year_summary.revenue_kurus)}`, 'chart', 'var(--accent)', '#/raporlar')}
    ${stat('Bekleyen tahsilat', L.money(d.receivables_kurus), 'Müşterilerden alacak', 'clock', 'var(--orange)', '#/siparisler/odeme-acik')}
  </div>
  <div class="grid g4 mt">
    ${stat('Seçili aralık brüt kâr', pc(r.gross_profit_kurus), `Marj ${L.pct(r.gross_margin)} · Ciro ${L.money(r.revenue_kurus)}`, 'money', 'var(--green)')}
    ${stat('Vergi öncesi işletme kârı', pc(r.operating_profit_kurus), `Giderler ${L.money(r.expense_pl_kurus)} · Marj ${L.pct(r.operating_margin)}`, 'wallet', 'var(--green)', '#/finans')}
    ${stat('Tahsil edilen (aralık)', L.money(r.collected_kurus - r.refunds_kurus), `İadeler ${L.money(r.refunds_kurus)}`, 'check', 'var(--cyan)', '#/finans')}
    ${stat('Kasa + banka', L.money(d.cash_total_kurus), d.accounts.map((a) => `${L.esc(a.name)}: ${L.moneyShort(a.balance_kurus)}`).join(' · '), 'wallet', 'var(--cyan)', '#/finans')}
  </div>
  <div class="grid g-2-1 mt">
    <div class="card"><h3>Satış ve tahsilat <small>son 30 gün / seçili aralık</small></h3><div id="salesChart"></div></div>
    <div class="card"><h3>Sipariş durumları <small><a href="#/siparisler/kanban">Panoya git</a></small></h3><div id="statusDonut"></div>
      <hr class="sep"><div class="row small"><span class="muted">Üretim bekleyen adet</span><span class="spacer"></span><b>${L.num(d.production.waiting_qty)}</b></div>
      <div class="row small mt-s"><span class="muted">Tahmini baskı süresi</span><span class="spacer"></span><b>${L.minutes(d.production.waiting_minutes)}</b></div>
      <div class="row small mt-s"><span class="muted">Bugünkü filament tüketimi</span><span class="spacer"></span><b>${L.grams(d.filament_today_g)}</b></div></div>
  </div>
  <div class="grid g3 mt">
    <div class="card"><h3>Geciken siparişler <small>${d.late_orders.length}</small></h3>${d.late_orders.length ? d.late_orders.map((o) => `<div class="row small" style="padding:7px 0;border-bottom:1px dashed var(--line);cursor:pointer" data-order="${o.id}"><b>${L.esc(o.order_no)}</b><span>${L.esc(o.ship_name)}</span><span class="spacer"></span><span class="neg">${L.date(o.due_date)}</span></div>`).join('') : '<div class="muted small">Geciken sipariş yok. 🎉</div>'}
      ${d.upcoming.length ? `<div class="section-title" style="font-size:14px">Yaklaşan teslimler (3 gün)</div>${d.upcoming.map((o) => `<div class="row small" style="padding:5px 0;cursor:pointer" data-order="${o.id}"><b>${L.esc(o.order_no)}</b><span>${L.esc(o.ship_name)}</span><span class="spacer"></span>${L.date(o.due_date)}</div>`).join('')}` : ''}</div>
    <div class="card"><h3>En çok satanlar <small>seçili aralık</small></h3><div class="bar-list">${d.top_products.length ? d.top_products.map((p) => `<div class="item"><span>${L.esc(p.name)} <span class="muted small">x${p.qty}</span></span><b>${L.money(p.revenue_kurus)}</b><div class="bar"><i style="width:${Math.max(3, (p.revenue_kurus / d.top_products[0].revenue_kurus) * 100)}%"></i></div></div>`).join('') : '<div class="muted small">Bu aralıkta satış yok.</div>'}</div></div>
    <div class="card"><h3>Kritik stok <small><a href="#/stok">Stoklar</a></small></h3>${d.low_stock.length ? d.low_stock.map((f) => `<div class="row small" style="padding:7px 0;border-bottom:1px dashed var(--line)"><span class="swatch" style="background:${L.esc(f.color_hex || '#ccc')}"></span>${L.esc(f.name)}<span class="spacer"></span><b class="neg">${L.grams(f.stock_g)}</b></div>`).join('') : '<div class="muted small">Tüm filamentler minimum seviyenin üzerinde.</div>'}
      <div class="section-title" style="font-size:14px">Hızlı işlemler</div>
      <div class="row wrap"><button class="btn sm" data-href="#/urunler/yeni">${L.icon('box')} Ürün</button><button class="btn sm" data-href="#/musteriler/yeni">${L.icon('users')} Müşteri</button><button class="btn sm" data-quick="gider">${L.icon('minus')} Gider</button><button class="btn sm" data-quick="gelir">${L.icon('plus')} Gelir</button><button class="btn sm" data-href="#/stok/giris">${L.icon('spool')} Filament girişi</button><button class="btn sm" data-href="#/raporlar">${L.icon('chart')} Rapor</button></div></div>
  </div>`;

  const series = d.series;
  L.chart(L.$('#salesChart', view), {
    labels: series.map((x) => x.date.slice(8, 10) + '.' + x.date.slice(5, 7)),
    series: [
      { name: 'Ciro', color: 'var(--accent)', values: series.map((x) => x.revenue_kurus) },
      { name: 'Tahsilat', color: 'var(--cyan)', type: 'line', values: series.map((x) => x.collected_kurus) },
    ],
  });
  L.donut(L.$('#statusDonut', view), L.state.statuses.filter((s) => !['teslim', 'iptal', 'iade'].includes(s.key)).map((s) => ({ label: s.label, value: sc[s.key] || 0, color: L.STATUS_COLOR[s.key] })), { center: 'açık sipariş' });

  const apply = () => { L.state.dashRange = { from: L.$('#dFrom', view).value, to: L.$('#dTo', view).value }; L.render(); };
  L.$('#dFrom', view).onchange = apply;
  L.$('#dTo', view).onchange = apply;
  L.$$('[data-href]', view).forEach((b) => { b.onclick = () => L.go(b.dataset.href); });
  L.$$('[data-order]', view).forEach((b) => { b.onclick = () => L.openOrder(Number(b.dataset.order)); });
  L.$$('[data-quick]', view).forEach((b) => { b.onclick = () => L.txDialog(b.dataset.quick, L.render); });
};
