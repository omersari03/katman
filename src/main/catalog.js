'use strict';
// Yazıcı kataloğu CSV okuyucu (saf fonksiyon). Biçim: UTF-8 (BOM olabilir), ";" ayraç, tırnaklı alanlarda ";" ve "" kaçışı.
// Boş alanlar boş (null) kalır; hiçbir değer tahmin edilmez. Sayı olması gereken alanda sayı değilse satır hatalı sayılır.

const COLUMNS = {
  marka: 'brand', model: 'model', baski_x_mm: 'bed_x_mm', baski_y_mm: 'bed_y_mm', baski_z_mm: 'bed_z_mm', kasa: 'enclosure',
  max_nozzle_c: 'max_nozzle_c', max_tabla_c: 'max_bed_c', max_oda_c: 'max_chamber_c', not: 'note', kaynak_turu: 'source_type', kaynak: 'source_url', guc_w: 'power_w',
};
const NUMERIC = ['bed_x_mm', 'bed_y_mm', 'bed_z_mm', 'max_nozzle_c', 'max_bed_c', 'max_chamber_c', 'power_w'];
const FIELDS = Object.values(COLUMNS);

function splitRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else { if (c === '\n') line++; cell += c; }
    } else if (c === '"' && cell === '') q = true;
    else if (c === ';') { row.push(cell); cell = ''; }
    else if (c === '\r') { /* yoksay */ }
    else if (c === '\n') { row.push(cell); rows.push({ line: rowLine, cells: row }); row = []; cell = ''; line++; rowLine = line; }
    else cell += c;
  }
  if (q) throw new Error('CSV dosyasında kapanmamış tırnak var.');
  if (cell !== '' || row.length) { row.push(cell); rows.push({ line: rowLine, cells: row }); }
  return rows.filter((r) => r.cells.some((x) => x.trim() !== ''));
}

const toNum = (s) => {
  const t = String(s).trim().replace(',', '.');
  if (t === '') return null;
  if (!/^-?\d+(\.\d+)?$/.test(t)) return NaN;
  return Number(t);
};

/** @returns {{rows: object[], errors: {line:number, message:string}[]}} */
function parseCatalogCsv(text) {
  const all = splitRows(String(text || '').replace(/^﻿/, ''));
  if (!all.length) throw new Error('CSV dosyası boş.');
  const header = all[0].cells.map((h) => h.trim().toLowerCase());
  const missing = ['marka', 'model'].filter((h) => !header.includes(h));
  if (missing.length) throw new Error(`CSV başlığında zorunlu sütun yok: ${missing.join(', ')}. Beklenen sütunlar: ${Object.keys(COLUMNS).join(';')}`);
  const rows = [];
  const errors = [];
  for (const r of all.slice(1)) {
    const o = {};
    for (const f of FIELDS) o[f] = null;
    header.forEach((h, i) => { if (COLUMNS[h]) { const v = (r.cells[i] ?? '').trim(); o[COLUMNS[h]] = v === '' ? null : v; } });
    if (!o.brand || !o.model) { errors.push({ line: r.line, message: 'Marka ve model zorunludur.' }); continue; }
    let bad = null;
    for (const f of NUMERIC) {
      if (o[f] === null) continue;
      const n = toNum(o[f]);
      if (Number.isNaN(n)) { bad = `${f} sayı değil: "${o[f]}"`; break; }
      o[f] = n;
    }
    if (bad) { errors.push({ line: r.line, message: bad }); continue; }
    rows.push({ ...o, line: r.line });
  }
  return { rows, errors };
}

// parseCatalogCsv'nin okuduğu biçimde yazar (dışa aktarılan dosya yeniden içe aktarılabilir)
function toCatalogCsv(rows) {
  const q = (v) => { const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? ''); return /[;"\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '\ufeff' + [Object.keys(COLUMNS).join(';'), ...rows.map((r) => Object.values(COLUMNS).map((f) => q(r[f])).join(';'))].join('\r\n');
}

module.exports = { parseCatalogCsv, toCatalogCsv, FIELDS, NUMERIC };
