'use strict';
// Ürün baskı tarifi (0.17.0): products.print_recipe alanındaki JSON'un doğrulanması ve okunur metni.
// Destek eşiği Katman içinde dikeyden saklanır; dilimleyiciye yazılırken tabladan değere çevrilir (Y5).
const RULES = require('./advisor-rules.json');

const SUPPORTS = { yok: 'Yok', normal: 'Normal', agac: 'Ağaç (organic)' };
const RESULTS = { denenmedi: 'Denenmedi', sorunsuz: 'Sorunsuz', sorunlu: 'Sorunlu' };
// [alan, etiket, en az, en çok, tam sayı mı]
const NUMBERS = [
  ['layer_mm', 'Katman yüksekliği', 0.04, 1.2], ['walls', 'Duvar sayısı', 1, 50, true],
  ['top_layers', 'Üst katman', 0, 100, true], ['bottom_layers', 'Alt katman', 0, 100, true],
  ['infill_pct', 'Dolgu', 0, 100], ['support_deg', 'Destek eşiği (dikeyden)', 1, 89], ['brim_mm', 'Brim', 0, 50],
  ['nozzle_c', 'Nozul sıcaklığı', 150, 500], ['bed_c', 'Tabla sıcaklığı', 0, 150], ['fan_pct', 'Fan', 0, 100],
];
const SETTING_KEYS = [...NUMBERS.map((n) => n[0]), 'infill_pattern', 'support'];
const filamentName = (x) => [x.brand, x.material, x.feature, x.color].filter(Boolean).join(' · ') || x.name;
const fmt = (v, d = 2) => String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');
const has = (v) => v !== null && v !== undefined;
const isDate = (s) => { const d = new Date(`${s}T12:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };

// Y5: dikeyden ölçülen eşik → dilimleyiciye yazılacak değer (Orca ailesi ve PrusaSlicer tabladan ölçer)
function slicerAngle(printer, deg) {
  const b = String((printer && printer.brand) || '').toLowerCase();
  const hit = b && Object.entries(RULES.printer_brands).find(([k]) => b.includes(k.toLowerCase()) || k.toLowerCase().includes(b));
  const pb = hit ? hit[1] : RULES.default_printer_brand;
  const fromBed = pb.family === 'orca' || pb.family === 'prusa';
  return { value: fromBed ? Math.round((90 - deg) * 10) / 10 : deg, ref: fromBed ? 'tabladan' : 'dikeyden', slicer: pb.slicer };
}

// Boş tarif → null. look.printer(id) / look.filament(id): kayıt veya null; fail(mesaj) hata fırlatır.
// Yazıcı veya filament sonradan silinse bile tarif okunabilsin diye adları da saklanır.
function clean(input, look, fail) {
  if (input === null || input === undefined || input === '') return null;
  let r = input;
  if (typeof r === 'string') { try { r = JSON.parse(r); } catch (_) { fail('Baskı tarifi okunamadı.'); } }
  if (!r || typeof r !== 'object' || Array.isArray(r)) fail('Baskı tarifi geçersiz.');
  const text = (v, max) => { const s = String(v ?? '').trim(); if (s.length > max) fail(`Baskı tarifi: metin en fazla ${max} karakter olabilir.`); return s || null; };
  const out = {};
  for (const [kind, nameOf] of [['printer', (x) => x.name], ['filament', filamentName]]) {
    const rec = r[`${kind}_id`] ? look[kind](Number(r[`${kind}_id`])) : null;
    out[`${kind}_id`] = rec ? rec.id : null;
    out[`${kind}_name`] = rec ? nameOf(rec) : text(r[`${kind}_name`], 200);
  }
  for (const [k, label, lo, hi, int] of NUMBERS) {
    const raw = r[k];
    if (raw === null || raw === undefined || String(raw).trim() === '') { out[k] = null; continue; }
    const v = Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(v) || v < lo || v > hi) fail(`Baskı tarifi: ${label} ${fmt(lo)}–${fmt(hi)} arasında olmalı.`);
    if (int && !Number.isInteger(v)) fail(`Baskı tarifi: ${label} tam sayı olmalı.`);
    out[k] = v;
  }
  out.infill_pattern = text(r.infill_pattern, 60);
  out.note = text(r.note, 2000);
  out.support = r.support ? (SUPPORTS[r.support] ? r.support : fail('Baskı tarifi: destek türü geçersiz.')) : null;
  out.result = r.result ? (RESULTS[r.result] ? r.result : fail('Baskı tarifi: sonuç geçersiz.')) : 'denenmedi';
  out.date = text(r.date, 10);
  if (out.date && !isDate(out.date)) fail('Baskı tarifi: tarih geçersiz.');
  const empty = out.result === 'denenmedi' && Object.entries(out).every(([k, v]) => k === 'result' || v === null);
  return empty ? null : out;
}

// İş başlarken tarif fotoğrafı (0.18.0): tarif olduğu gibi kopyalanır; yazıcı/filament yazmıyorsa işin gerçekleri yazılır.
function snapshot(r, printer, filament) {
  if (!r) return null;
  const out = { ...r };
  if (!out.printer_id && !out.printer_name && printer) { out.printer_id = printer.id; out.printer_name = printer.name; }
  if (!out.filament_id && !out.filament_name && filament) { out.filament_id = filament.id; out.filament_name = filamentName(filament); }
  return out;
}

// Okunur satırlar: [[etiket, değer], …] — yalnız dolu alanlar
function lines(r, printer) {
  const L = [];
  const add = (label, v, text) => { if (has(v)) L.push([label, text]); };
  add('Yazıcı', r.printer_name, r.printer_name);
  add('Filament', r.filament_name, r.filament_name);
  add('Katman yüksekliği', r.layer_mm, `${fmt(r.layer_mm)} mm`);
  add('Duvar sayısı', r.walls, fmt(r.walls));
  if (has(r.top_layers) || has(r.bottom_layers)) L.push(['Üst / alt katman', `${has(r.top_layers) ? fmt(r.top_layers) : '—'} / ${has(r.bottom_layers) ? fmt(r.bottom_layers) : '—'}`]);
  if (has(r.infill_pct) || r.infill_pattern) L.push(['Dolgu', [has(r.infill_pct) ? `%${fmt(r.infill_pct)}` : null, r.infill_pattern].filter(Boolean).join(' · ')]);
  add('Destek', r.support, SUPPORTS[r.support]);
  if (r.support && r.support !== 'yok' && has(r.support_deg)) {
    const a = slicerAngle(printer, r.support_deg);
    L.push(['Destek eşiği', a.ref === 'tabladan' ? `${fmt(a.value)}° (tabladan ölçülür)` : `${fmt(a.value)}° (dikeyden ölçülür)`]);
  }
  add('Brim', r.brim_mm, r.brim_mm > 0 ? `${fmt(r.brim_mm)} mm` : 'Yok');
  add('Nozul sıcaklığı', r.nozzle_c, `${fmt(r.nozzle_c)} °C`);
  add('Tabla sıcaklığı', r.bed_c, `${fmt(r.bed_c)} °C`);
  add('Fan', r.fan_pct, `%${fmt(r.fan_pct)}`);
  add('Not', r.note, r.note);
  return L;
}
const dateTr = (d) => (d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : '');
const resultText = (r) => `${RESULTS[r.result]}${r.date ? ` (${dateTr(r.date)})` : ''}`;

// Panoya kopyalanacak düz metin
function toText(r, printer, title) {
  return [`Baskı tarifi${title ? ` — ${title}` : ''}`, ...lines(r, printer).map(([k, v]) => `${k}: ${v}`), `Sonuç: ${resultText(r)}`].join('\n');
}
// İş kartındaki tek satırlık özet
function summary(r) {
  return [has(r.layer_mm) ? `${fmt(r.layer_mm)} mm` : null, has(r.walls) ? `${fmt(r.walls)} duvar` : null, has(r.infill_pct) ? `%${fmt(r.infill_pct)} dolgu` : null,
    r.support ? (r.support === 'yok' ? 'desteksiz' : `${r.support === 'agac' ? 'ağaç' : 'normal'} destek`) : null,
    has(r.nozzle_c) || has(r.bed_c) ? `${has(r.nozzle_c) ? fmt(r.nozzle_c) : '—'}/${has(r.bed_c) ? fmt(r.bed_c) : '—'} °C` : null].filter(Boolean).join(' · ');
}

module.exports = { clean, lines, toText, summary, resultText, slicerAngle, isDate, snapshot, filamentName, SETTING_KEYS, SUPPORTS, RESULTS };
