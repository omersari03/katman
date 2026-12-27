'use strict';
// Yazdırılabilir belgeler. Müşteri belgelerinde maliyet/kâr bilgisi YER ALMAZ.
// Bu belgeler fatura değildir ve öyle adlandırılmaz.
L.print = {};
const PRINT_CSS = `
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #2B2340; margin: 0; font-size: 12px; }
  .serif { font-weight: 600; }
  .head { display: flex; align-items: center; gap: 16px; border-bottom: 2px solid #7B2FE0; padding-bottom: 12px; }
  .head img { width: 74px; height: 74px; border-radius: 50%; object-fit: cover; }
  .head h1 { font-weight: 700; font-size: 24px; margin: 0; color: #5E1FB8; }
  .muted { color: #6A6280; }
  table { width: 100%; border-collapse: collapse; margin-top: 14px; }
  th { text-align: left; background: #EFE6FD; color: #5E1FB8; padding: 7px 8px; font-size: 11px; }
  td { padding: 7px 8px; border-bottom: 1px solid #E4E0F0; vertical-align: top; }
  .n { text-align: right; white-space: nowrap; }
  .tot td { border: 0; padding: 3px 8px; }
  .tot .big td { font-size: 16px; font-weight: 700; border-top: 2px solid #7B2FE0; padding-top: 8px; }
  .box { border: 1px solid #E4E0F0; border-radius: 10px; padding: 10px 12px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
  .foot { margin-top: 26px; text-align: center; color: #6A6280; font-size: 11px; }
`;
const docHtml = (title, body, extraCss = '') => `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${L.esc(title)}</title><style>${PRINT_CSS}${extraCss}</style></head><body>${body}</body></html>`;

L.print.orderSummary = (o) => {
  const s = L.state.settings;
  const body = `
  <div class="head"><img src="${L.logoUrl()}"><div style="flex:1"><h1>${L.esc(s.business_name)}</h1><div class="muted">${L.esc(s.business_tagline || '')}</div></div>
    <div style="text-align:right"><div class="serif" style="font-size:18px">Sipariş Özeti</div><div><b>${L.esc(o.order_no)}</b></div><div class="muted">${L.date(o.order_date)}</div></div></div>
  <div class="grid">
    <div class="box"><div class="muted" style="font-size:10px;letter-spacing:1px">ALICI</div><b>${L.esc(o.ship_name)}</b><br>${L.esc(o.ship_phone || '')}<br>${L.esc(o.ship_address || '')}<br>${L.esc([o.ship_district, o.ship_city].filter(Boolean).join(' / '))} ${L.esc(o.ship_postal || '')}</div>
    <div class="box"><div class="muted" style="font-size:10px;letter-spacing:1px">SİPARİŞ</div>Durum: <b>${L.esc(o.status_label)}</b><br>${o.due_date ? `Tahmini teslim: ${L.date(o.due_date)}<br>` : ''}${o.cargo_company ? `Kargo: ${L.esc(o.cargo_company)} ${L.esc(o.tracking_no || '')}<br>` : ''}Ödeme: ${L.esc(o.payment_status)}</div>
  </div>
  <table><thead><tr><th>Ürün</th><th class="n">Adet</th><th class="n">Birim fiyat</th><th class="n">İndirim</th><th class="n">Tutar</th></tr></thead><tbody>
  ${o.items.map((i) => `<tr><td><b>${L.esc(i.name)}</b>${i.variant_name ? ` — ${L.esc(i.variant_name)}` : ''}${i.note ? `<br><span class="muted">${L.esc(i.note)}</span>` : ''}</td><td class="n">${i.qty}</td><td class="n">${L.money(i.unit_price_kurus)}</td><td class="n">${i.discount_kurus ? '-' + L.money(i.discount_kurus) : ''}</td><td class="n">${L.money(i.line_total_kurus)}</td></tr>`).join('')}
  </tbody></table>
  <table class="tot" style="width:46%;margin-left:auto">
    <tr><td>Ara toplam</td><td class="n">${L.money(o.items_subtotal_kurus)}</td></tr>
    ${o.order_discount_kurus ? `<tr><td>İndirim</td><td class="n">-${L.money(o.order_discount_kurus)}</td></tr>` : ''}
    ${o.shipping_kurus ? `<tr><td>Kargo</td><td class="n">${L.money(o.shipping_kurus)}</td></tr>` : ''}
    ${o.extra_kurus ? `<tr><td>${L.esc(o.extra_label || 'Ek hizmet')}</td><td class="n">${L.money(o.extra_kurus)}</td></tr>` : ''}
    <tr class="big"><td>Genel toplam</td><td class="n">${L.money(o.total_kurus)}</td></tr>
    <tr><td>Ödenen</td><td class="n">${L.money(o.paid_kurus)}</td></tr>
    ${o.balance_kurus ? `<tr><td><b>Kalan</b></td><td class="n"><b>${L.money(o.balance_kurus)}</b></td></tr>` : ''}
  </table>
  ${o.note ? `<div class="box" style="margin-top:14px"><b>Not:</b> ${L.esc(o.note)}</div>` : ''}
  <div class="foot">Bizi tercih ettiğiniz için teşekkür ederiz.${s.business_instagram ? ` · Instagram: @${L.esc(String(s.business_instagram).replace(/^@/, ''))}` : ''}${s.business_phone ? ` · ${L.esc(s.business_phone)}` : ''}<br>Bu belge sipariş özetidir, fatura yerine geçmez.</div>`;
  return docHtml(`Sipariş ${o.order_no}`, `<div style="padding:8px">${body}</div>`);
};

L.print.shippingLabel = (o) => {
  const s = L.state.settings;
  const body = `<div class="label">
    <div class="from"><img src="${L.logoUrl()}"><div><b>GÖNDEREN</b><br>${L.esc(s.business_name)}<br>${L.esc(s.business_address || '')}<br>${L.esc(s.business_phone || '')}</div></div>
    <div class="to"><div class="muted" style="font-size:11px;letter-spacing:2px">ALICI</div>
      <div class="name">${L.esc(o.ship_name)}</div>
      <div class="addr">${L.esc(o.ship_address || '')}<br>${L.esc([o.ship_district, o.ship_city].filter(Boolean).join(' / '))} ${L.esc(o.ship_postal || '')}</div>
      <div class="tel">Tel: ${L.esc(o.ship_phone || '—')}</div></div>
    <div class="meta"><div>Sipariş: <b>${L.esc(o.order_no)}</b></div><div>${L.esc(o.cargo_company || '')} ${L.esc(o.tracking_no || '')}</div><div>${o.balance_kurus && o.payment_status !== 'Tamamı ödendi' ? `Tahsil edilecek: <b>${L.money(o.balance_kurus)}</b>` : ''}</div></div>
  </div>`;
  const css = `@page { size: 100mm 150mm; margin: 4mm; }
    .label { width: 92mm; height: 142mm; border: 2px dashed #7B2FE0; border-radius: 6mm; padding: 6mm; display: flex; flex-direction: column; gap: 6mm; }
    .from { display: flex; gap: 4mm; font-size: 10px; border-bottom: 1px solid #E4E0F0; padding-bottom: 4mm; }
    .from img { width: 16mm; height: 16mm; border-radius: 50%; object-fit: cover; }
    .to { flex: 1; } .to .name { font-size: 20px; font-weight: 700; margin: 2mm 0; } .to .addr { font-size: 15px; line-height: 1.35; } .to .tel { font-size: 15px; margin-top: 3mm; font-weight: 600; }
    .meta { border-top: 1px solid #E4E0F0; padding-top: 3mm; font-size: 11px; display: grid; gap: 1mm; }`;
  return docHtml(`Kargo etiketi ${o.order_no}`, body, css);
};

// Barkod etiketi: karekod + çizgi barkod. A4'te yan yana dizilir, etiket yazıcısında her biri ayrı sayfaya düşer.
L.print.barcodeLabels = (rows) => {
  const firm = L.state.settings.business_name;
  const css = `@page { margin: 3mm; }
    .codes { display: flex; flex-wrap: wrap; gap: 3mm; }
    .code { width: 94mm; height: 44mm; padding: 2mm 1mm 1mm; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; color: #000; break-inside: avoid; outline: 1px dotted #bbb; }
    .code .top { display: flex; gap: 3mm; padding: 0 2mm; } .code .top svg { width: 19mm; height: 19mm; flex: none; }
    .code .firm { font-size: 9px; } .code .name { font-size: 14px; font-weight: 700; line-height: 1.2; max-height: 2.4em; overflow: hidden; } .code .var { font-size: 12px; }
    .code .bars { width: 92mm; height: 13mm; display: block; }
    .code .no { text-align: center; font: 600 10.5px Consolas, monospace; overflow-wrap: anywhere; }`;
  const one = (r) => `<div class="code"><div class="top">${r.qr}<div><div class="firm">${L.esc(firm)}</div><div class="name">${L.esc(r.name)}</div>${r.variant_name ? `<div class="var">${L.esc(r.variant_name)}</div>` : ''}${r.sku ? `<div class="firm">Stok kodu: ${L.esc(r.sku)}</div>` : ''}</div></div>${r.bars || ''}<div class="no">${L.esc(r.barcode)}</div></div>`;
  return docHtml('Barkod etiketi', `<div class="codes">${rows.map(one).join('')}</div>`, css);
};

L.print.productionSheet = (o) => {
  const body = `<div class="head"><h1 style="font-size:20px">Üretim Föyü</h1><div style="margin-left:auto;text-align:right"><b>${L.esc(o.order_no)}</b><br>${L.esc(o.ship_name)}<br>${o.due_date ? 'Teslim: ' + L.date(o.due_date) : ''}${o.priority === 'acil' ? '<br><b style="color:#EF4444">ACİL</b>' : ''}</div></div>
  <table><thead><tr><th>Ürün</th><th>Varyasyon</th><th class="n">Adet</th><th class="n">Üretilen</th><th class="n">Gramaj (adet)</th><th class="n">Süre (adet)</th><th>Not</th><th>✓</th></tr></thead><tbody>
  ${o.items.map((i) => `<tr><td><b>${L.esc(i.name)}</b></td><td>${L.esc(i.variant_name || '')}</td><td class="n">${i.qty}</td><td class="n">${i.produced_qty}</td><td class="n">${L.num(i.weight_g, 1)} g</td><td class="n">${L.minutes(i.print_minutes)}</td><td>${L.esc(i.note || '')}</td><td style="width:30px;border:1px solid #E4E0F0"></td></tr>`).join('')}
  </tbody></table>${o.items.filter((i) => i.plates).map((i) => `<h2 style="font-size:14px;margin:16px 0 6px">${L.esc(i.name)} — ${i.plates.length} tabla</h2>
  <table><thead><tr><th>Tabla</th><th class="n">Baskı</th><th class="n">Süre</th><th>Renkler</th><th class="n">Toplam</th><th>✓</th></tr></thead><tbody>
  ${i.plates.map((p) => `<tr><td><b>${L.esc(p.label)}</b></td><td class="n">${p.need} kez</td><td class="n">${p.minutes ? L.minutes(p.minutes) : '—'}</td><td>${p.colors.map((c) => `${L.esc(c.name)} ${L.num(c.grams, 1)} g`).join(' · ')}</td><td class="n">${L.num(p.grams, 1)} g</td><td style="width:30px;border:1px solid #E4E0F0"></td></tr>`).join('')}
  </tbody></table>`).join('')}${o.note ? `<div class="box" style="margin-top:14px"><b>Sipariş notu:</b> ${L.esc(o.note)}</div>` : ''}`;
  return docHtml(`Üretim ${o.order_no}`, `<div style="padding:8px">${body}</div>`);
};

// Müşteri teklifi: fiyatlar ve geçerlilik süresi. Maliyet / kâr bilgisi yer almaz.
L.print.quote = (q) => {
  const s = L.state.settings;
  const body = `
  <div class="head"><img src="${L.logoUrl()}"><div style="flex:1"><h1>${L.esc(s.business_name)}</h1><div class="muted">${L.esc(s.business_tagline || '')}</div></div>
    <div style="text-align:right"><div class="serif" style="font-size:18px">Fiyat Teklifi</div><div><b>${L.esc(q.no)}</b></div><div class="muted">${L.date(q.date)}</div></div></div>
  <div class="grid">
    <div class="box"><div class="muted" style="font-size:10px;letter-spacing:1px">SAYIN</div><b>${L.esc(q.customer || '—')}</b>${q.contact ? `<br>${L.esc(q.contact)}` : ''}</div>
    <div class="box"><div class="muted" style="font-size:10px;letter-spacing:1px">TEKLİF</div>Geçerlilik: <b>${L.date(q.valid_until)}</b> tarihine kadar${q.lead ? `<br>Tahmini hazırlık süresi: ${L.esc(q.lead)}` : ''}</div>
  </div>
  <table><thead><tr><th></th><th>Ürün</th><th class="n">Adet</th><th class="n">Birim fiyat</th><th class="n">İndirim</th><th class="n">Tutar</th></tr></thead><tbody>
  ${q.items.map((i) => `<tr><td style="width:46px">${i.image ? `<img src="${i.image}" style="width:40px;height:40px;object-fit:cover;border-radius:6px">` : ''}</td><td><b>${L.esc(i.name)}</b>${i.variant_name ? ` — ${L.esc(i.variant_name)}` : ''}${i.note ? `<br><span class="muted">${L.esc(i.note)}</span>` : ''}</td><td class="n">${i.qty}</td><td class="n">${L.money(i.unit_price_kurus)}</td><td class="n">${i.discount_kurus ? '-' + L.money(i.discount_kurus) : ''}</td><td class="n">${L.money(i.qty * i.unit_price_kurus - (i.discount_kurus || 0))}</td></tr>`).join('')}
  </tbody></table>
  <table class="tot" style="width:46%;margin-left:auto">
    <tr><td>Ara toplam</td><td class="n">${L.money(q.t.subtotal_kurus)}</td></tr>
    ${q.t.order_discount_kurus ? `<tr><td>İndirim</td><td class="n">-${L.money(q.t.order_discount_kurus)}</td></tr>` : ''}
    ${q.t.shipping_kurus ? `<tr><td>Kargo</td><td class="n">${L.money(q.t.shipping_kurus)}</td></tr>` : ''}
    <tr class="big"><td>Teklif toplamı</td><td class="n">${L.money(q.t.total_kurus)}</td></tr>
  </table>
  ${q.note ? `<div class="box" style="margin-top:14px"><b>Not:</b> ${L.esc(q.note)}</div>` : ''}
  <div class="foot">Teklifimizi değerlendirdiğiniz için teşekkür ederiz.${s.business_instagram ? ` · Instagram: @${L.esc(String(s.business_instagram).replace(/^@/, ''))}` : ''}${s.business_phone ? ` · ${L.esc(s.business_phone)}` : ''}<br>Bu belge fiyat teklifidir, fatura yerine geçmez. Fiyatlar belirtilen tarihe kadar geçerlidir.</div>`;
  return docHtml(`Teklif ${q.no}`, `<div style="padding:8px">${body}</div>`);
};
L.print.run = async (html, { pdf = false, filename = 'belge' } = {}) => {
  const r = await L.sys('sys.print', { html, pdf, filename });
  if (pdf && r) L.toast('PDF kaydedildi.', 'success');
};
