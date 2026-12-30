'use strict';
const REPORTS = [
  ['ozet', 'Genel özet', 'Ciro, kâr, tahsilat, gider, alacak'],
  ['gunluk', 'Günlük satış', 'Gün gün sipariş, ciro, tahsilat, gider'],
  ['siparisler', 'Sipariş listesi', 'Tüm siparişler, ödeme ve tahmini kâr'],
  ['urunler', 'Ürün kârlılığı', 'Ürün bazında adet, ciro, maliyet, kâr'],
  ['varyasyon', 'Renk / varyasyon', 'Hangi renk ve seçenek ne kadar sattı'],
  ['kanallar', 'Satış kanalları', 'Instagram, Trendyol, Dolap… kanal bazında ciro, kesinti ve kâr'],
  ['musteriler', 'Müşteri satışları', 'En çok alışveriş yapan müşteriler'],
  ['tahsilat', 'Tahsilatlar', 'Tarih ve hesap bazında tahsilat ve iadeler'],
  ['alacaklar', 'Açık alacaklar', 'Ödemesi tamamlanmamış siparişler'],
  ['giderler', 'Gelir - gider', 'Sipariş dışı gelir, gider ve transferler'],
  ['filament', 'Filament stok ve tüketim', 'Stok, tüketim, fire ve stok değeri'],
  ['urun-listesi', 'Ürün listesi', 'Bütün ürün kayıtları (tarihten bağımsız)'],
  ['musteri-listesi', 'Müşteri listesi', 'Bütün müşteri kayıtları (tarihten bağımsız)'],
  ['pazaryeri', 'Pazar yeri fiyat listesi', 'Ürün başına Trendyol ve Dolap fiyatı, başabaş ve kâr (tarihten bağımsız)'],
];

L.pages.raporlar = async (view) => {
  const t = L.today();
  const st = { type: L.state.repType || 'ozet', ...L.range() };
  const year = Number(t.slice(0, 4));
  const [monthly, table] = await Promise.all([L.call('reports.monthly', { year }), L.call('reports.table', st)]);
  view.innerHTML = `
  <div class="page-head"><div><h1>Raporlar</h1><div class="sub">Rapor seçin, tarih aralığını belirleyin, Excel / PDF / CSV olarak indirin</div></div>
    <div class="actions"><button class="btn" data-exp="xlsx">${L.icon('download')} Excel</button><button class="btn" data-exp="pdf">${L.icon('file')} PDF</button><button class="btn ghost" data-exp="csv">CSV</button></div></div>
  <div class="card"><h3>${year} aylık ciro, maliyet ve giderler</h3><div id="yearChart"></div></div>
  <div class="grid mt" style="grid-template-columns:280px minmax(0,1fr)">
    <div class="card" style="padding:10px">${REPORTS.map(([k, l, d]) => `<a href="#" data-rep="${k}" class="nav-like" style="display:block;padding:10px 12px;border-radius:10px;text-decoration:none;color:var(--text);${st.type === k ? 'background:var(--accent-soft);color:var(--accent-ink)' : ''}"><b>${l}</b><div class="small muted">${d}</div></a>`).join('')}</div>
    <div>
      ${L.rangeHtml()}
      <div id="repOut"></div>
    </div>
  </div>`;
  const MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
  L.chart(L.$('#yearChart', view), { labels: MONTHS, labelEvery: 1, series: [
    { name: 'Ciro', color: 'var(--accent)', values: monthly.map((x) => x.revenue_kurus) },
    { name: 'Ürün maliyeti', color: 'var(--l2)', values: monthly.map((x) => x.cost_kurus) },
    { name: 'Giderler', color: 'var(--red)', values: monthly.map((x) => x.expense_kurus) },
    { name: 'Brüt kâr', color: 'var(--green)', type: 'line', values: monthly.map((x) => x.revenue_kurus - x.cost_kurus) },
  ] });

  const cols = table.columns.map((c) => { const [label, type] = String(c).split('|'); return { label, type: type || 'text' }; });
  const fmt = (v, type) => (v === '' ? '' : type === 'money' ? L.money(v) : type === 'int' ? L.num(v) : type === 'pct' ? L.pct(v) : type === 'date' ? L.date(v) : L.esc(v ?? ''));
  L.$('#repOut', view).innerHTML = `<div class="row" style="margin-bottom:8px"><h2 style="font-size:20px">${L.esc(table.title)}</h2><span class="spacer"></span><span class="muted small">${L.date(st.from)} – ${L.date(st.to)}</span></div><div id="repT"></div>`;
  L.table(L.$('#repT', view), {
    rows: table.rows.map((r, ri) => ({ _r: r, _ri: ri })), pageSize: 100, empty: 'Seçilen aralıkta kayıt yok.',
    columns: cols.map((c, ci) => ({ key: 'c' + ci, label: c.label, cls: ['money', 'int', 'pct', 'row'].includes(c.type) ? 'n' : '', sort: (x) => x._r[ci],
      render: (x) => fmt(x._r[ci], c.type === 'row' ? table.rowTypes[x._ri] : c.type) })),
  });

  L.$$('[data-rep]', view).forEach((a) => { a.onclick = (e) => { e.preventDefault(); L.state.repType = a.dataset.rep; L.render(); }; });
  L.bindRange(view);
  L.$$('[data-exp]', view).forEach((b) => { b.onclick = async () => {
    b.disabled = true;
    try { const p = await L.sys('sys.export', { ...st, format: b.dataset.exp }); if (p) L.toast('Rapor kaydedildi.', 'success'); } finally { b.disabled = false; }
  }; });
};
