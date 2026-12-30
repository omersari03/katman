'use strict';
// Rapor dışa aktarma: Excel (.xlsx), CSV (Excel uyumlu, UTF-8 BOM, ; ayraçlı) ve PDF için HTML.
const fs = require('fs');
const ExcelJS = require('exceljs');

function parseColumns(table) {
  return table.columns.map((c) => {
    const [label, type] = String(c).split('|');
    return { label, type: type || 'text' };
  });
}
const cellType = (table, cols, ri, ci) => (cols[ci].type === 'row' ? (table.rowTypes || [])[ri] || 'text' : cols[ci].type);
const trDate = (iso) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso || '');
const money = (k) => new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format((Number(k) || 0) / 100);
const numFmt = (n, d = 0) => new Intl.NumberFormat('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d }).format(Number(n) || 0);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function display(v, type) {
  if (v === '') return ''; // boş bırakılan tutar 0 değildir
  if (type === 'money') return money(v);
  if (type === 'int') return numFmt(v, 0);
  if (type === 'pct') return '%' + numFmt(v, 1);
  if (type === 'date') return trDate(v);
  return v ?? '';
}
const isNumeric = (t) => ['money', 'int', 'pct'].includes(t);

function totalsRow(table, cols) {
  if (table.noTotals || cols.some((c) => c.type === 'row')) return null;
  const sums = cols.map((c, ci) => (c.type === 'money' || (c.type === 'int' && !/stok|min/i.test(c.label)) ? table.rows.reduce((a, r) => a + (Number(r[ci]) || 0), 0) : null));
  for (const [ci, v] of Object.entries(table.totals || {})) if (ci !== 'label') sums[ci] = v; // satırların düz toplamı olmayan sütun
  return sums.some((x) => x !== null) && table.rows.length > 1 ? sums : null;
}
const totalLabel = (table) => (table.totals && table.totals.label) || 'TOPLAM';

async function buildXlsx(table, meta, file) {
  const cols = parseColumns(table);
  const wb = new ExcelJS.Workbook();
  wb.creator = meta.business;
  wb.created = new Date();
  const ws = wb.addWorksheet(table.title.replace(/[*?:\\/[\]]/g, '-').slice(0, 31));
  ws.addRow([meta.business]).font = { bold: true, size: 14, color: { argb: 'FF5E1FB8' } };
  ws.addRow([table.title]).font = { bold: true, size: 12 };
  ws.addRow([`Tarih aralığı: ${trDate(meta.from)} – ${trDate(meta.to)}`, '', `Oluşturma: ${trDate(meta.created.slice(0, 10))} ${meta.created.slice(11, 16)}`]);
  ws.addRow([]);
  const head = ws.addRow(cols.map((c) => c.label));
  head.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF7B2FE0' } };
    c.alignment = { vertical: 'middle' };
  });
  table.rows.forEach((r, ri) => {
    const row = ws.addRow(r.map((v, ci) => {
      const t = cellType(table, cols, ri, ci);
      if (v === '') return null;
      if (t === 'money') return (Number(v) || 0) / 100;
      if (t === 'pct') return (Number(v) || 0) / 100;
      if (t === 'date' && v) return new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, +v.slice(8, 10)));
      return v;
    }));
    row.eachCell((cell, colNo) => {
      const t = cellType(table, cols, ri, colNo - 1);
      if (t === 'money') cell.numFmt = '#,##0.00 "₺"';
      if (t === 'pct') cell.numFmt = '0.0%';
      if (t === 'int') cell.numFmt = '#,##0';
      if (t === 'date') cell.numFmt = 'dd.mm.yyyy';
    });
  });
  const tot = totalsRow(table, cols);
  if (tot) {
    const row = ws.addRow(tot.map((v, ci) => (ci === 0 ? totalLabel(table) : v === null ? '' : cols[ci].type === 'money' ? v / 100 : v)));
    row.font = { bold: true };
    row.eachCell((cell, colNo) => { if (cols[colNo - 1].type === 'money') cell.numFmt = '#,##0.00 "₺"'; });
  }
  ws.columns.forEach((col, i) => {
    if (!cols[i]) return; // başlık bloğu, az sütunlu raporda tablodan geniş olabilir
    const lens = table.rows.slice(0, 200).map((r) => String(display(r[i], cellType(table, cols, 0, i)) ?? '').length);
    col.width = Math.min(60, Math.max(12, cols[i].label.length + 2, ...lens.map((l) => l + 2)));
  });
  ws.views = [{ state: 'frozen', ySplit: 5 }];
  await wb.xlsx.writeFile(file);
}

function buildCsv(table, meta) {
  const cols = parseColumns(table);
  const q = (v) => { const s = String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csvVal = (v, t) => {
    if (v === '') return '';
    if (t === 'money') return numFmt((Number(v) || 0) / 100, 2);
    if (t === 'pct') return numFmt(v, 1);
    if (t === 'int') return numFmt(v, 0).replace(/\./g, '');
    if (t === 'date') return trDate(v);
    return v;
  };
  const lines = [
    q(`${meta.business} — ${table.title}`),
    q(`Tarih aralığı: ${trDate(meta.from)} - ${trDate(meta.to)}`),
    '',
    cols.map((c) => q(c.label)).join(';'),
    ...table.rows.map((r, ri) => r.map((v, ci) => q(csvVal(v, cellType(table, cols, ri, ci)))).join(';')),
  ];
  return '﻿' + lines.join('\r\n');
}

function buildReportHtml(table, meta) {
  const cols = parseColumns(table);
  let logo = '';
  try { const ext = String(meta.logoPath).toLowerCase().split('.').pop(); const mime = ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg'; logo = `data:${mime};base64,` + fs.readFileSync(meta.logoPath).toString('base64'); } catch (_) { /* */ }
  const tot = totalsRow(table, cols);
  return `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><title>${esc(table.title)}</title>
<style>
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #2B2340; font-size: 10.5px; margin: 0; }
  header { display: flex; align-items: center; gap: 14px; border-bottom: 2px solid #7B2FE0; padding-bottom: 10px; margin-bottom: 12px; }
  header img { width: 58px; height: 58px; border-radius: 50%; object-fit: cover; }
  h1 { font-size: 20px; margin: 0; color: #5E1FB8; font-weight: 700; }
  .meta { color: #6A6280; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #7B2FE0; color: #fff; text-align: left; padding: 6px; font-weight: 600; }
  td { padding: 5px 6px; border-bottom: 1px solid #E4E0F0; }
  tr:nth-child(even) td { background: #FAF9FD; }
  .n { text-align: right; white-space: nowrap; }
  tfoot td { font-weight: 700; border-top: 2px solid #7B2FE0; background: #F3F1FA; }
  .empty { padding: 30px; text-align: center; color: #6A6280; }
</style></head><body>
<header>${logo ? `<img src="${logo}">` : ''}<div><h1>${esc(meta.business)} — ${esc(table.title)}</h1>
<div class="meta">Tarih aralığı: ${trDate(meta.from)} – ${trDate(meta.to)} · Oluşturma: ${trDate(meta.created.slice(0, 10))} ${meta.created.slice(11, 16)}</div></div></header>
<table><thead><tr>${cols.map((c) => `<th class="${isNumeric(c.type) ? 'n' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
<tbody>${table.rows.length ? table.rows.map((r, ri) => `<tr>${r.map((v, ci) => { const t = cellType(table, cols, ri, ci); return `<td class="${isNumeric(t) ? 'n' : ''}">${esc(display(v, t))}</td>`; }).join('')}</tr>`).join('') : `<tr><td class="empty" colspan="${cols.length}">Seçilen tarih aralığında kayıt yok.</td></tr>`}</tbody>
${tot ? `<tfoot><tr>${tot.map((v, ci) => `<td class="${ci ? 'n' : ''}">${ci === 0 ? esc(totalLabel(table)) : v === null ? '' : esc(display(v, cols[ci].type))}</td>`).join('')}</tr></tfoot>` : ''}
</table>
<p class="meta" style="margin-top:14px">Bu rapor işletme içi takip amaçlıdır; resmî muhasebe kaydı veya fatura yerine geçmez.</p>
</body></html>`;
}

module.exports = { buildXlsx, buildCsv, buildReportHtml };
