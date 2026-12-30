'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const { Database } = require('../src/main/db');
const { createServices, today } = require('../src/main/services');
const { buildXlsx, buildCsv, buildReportHtml } = require('../src/main/exporter');

async function setup() {
  const db = await Database.open(null);
  const api = createServices(db);
  const acc = api['accounts.list']()[0];
  const o = api['orders.create']({ customer: { first_name: 'Şükrü', last_name: 'Çağlayan', instagram: 'ığüşöç' }, items: [{ name: 'Işıklı Gölge Vazo', qty: 2, unit_price_kurus: 123456, unit_cost_kurus: 20000 }] });
  api['payments.add']({ order_id: o.id, amount_kurus: 100000, method: 'Nakit', account_id: acc.id });
  return { db, api };
}
const meta = { business: 'Katman', from: today(), to: today(), created: '2026-12-08 14:30:00', logoPath: path.join(__dirname, '../assets/logo.png') };

test('Test 17 — Excel: Türkçe karakter, tutar ve tarih doğru', async () => {
  const { api } = await setup();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lume-x-')), 'rapor.xlsx');
  await buildXlsx(api['reports.table']({ type: 'siparisler', from: today(), to: today() }), meta, file);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const row = ws.getRow(6).values;
  assert.ok(row.includes('Şükrü Çağlayan'));
  assert.ok(row.includes('@ığüşöç'));
  assert.ok(row.includes(2469.12)); // 2 x 1.234,56 TL
  assert.ok(row.includes(1000));
  const dateCell = ws.getRow(6).getCell(2);
  assert.equal(dateCell.numFmt, 'dd.mm.yyyy');
  assert.equal(ws.getRow(1).getCell(1).value, 'Katman');
});

test('Test 17 — CSV: UTF-8 BOM, ; ayraç, Türkçe biçim', async () => {
  const { api } = await setup();
  const csv = buildCsv(api['reports.table']({ type: 'siparisler', from: today(), to: today() }), meta);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /Şükrü Çağlayan/);
  assert.match(csv, /"2\.469,12"|2\.469,12/);
  assert.match(csv, new RegExp(`${today().slice(8, 10)}\\.${today().slice(5, 7)}\\.${today().slice(0, 4)}`));
});

test('PDF HTML: logo, aralık, toplam satırı ve uyarı notu içerir', async () => {
  const { api } = await setup();
  api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ name: 'Anahtarlık', qty: 1, unit_price_kurus: 5000, unit_cost_kurus: 1000 }] });
  const html = buildReportHtml(api['reports.table']({ type: 'urunler', from: today(), to: today() }), meta);
  assert.match(html, /data:image\/png;base64,/);
  assert.match(html, /Işıklı Gölge Vazo/);
  assert.match(html, /TOPLAM/);
  assert.match(html, /fatura yerine geçmez/);
});

test('Rapor toplamları: iptal edilen siparişin tutarı ciroya, transfer gelir veya gidere karışmaz; boş tutar 0 yazılmaz (0.33.0)', async () => {
  const { api } = await setup(); // 2.469,12 TL'lik sipariş, 1.000 TL tahsilat
  const x = api['orders.create']({ customer: { first_name: 'Ayşe' }, items: [{ name: 'Vazo', qty: 1, unit_price_kurus: 50000 }] });
  api['orders.setStatus']({ id: x.id, status: 'iptal' });
  const range = { from: today(), to: today() };
  const foot = (html) => [...html.match(/<tfoot>.*<\/tfoot>/s)[0].matchAll(/<td[^>]*>([^<]*)<\/td>/g)].map((m) => m[1].replace(/\s/g, ' '));
  const orders = foot(buildReportHtml(api['reports.table']({ type: 'siparisler', ...range }), meta));
  assert.match(orders[0], /iptal ve iade tutarı hariç/);
  assert.match(orders[6], /2\.469,12/);
  assert.equal(api['reports.summary'](range).revenue_kurus, 246912);
  const [kasa, banka] = api['accounts.list']().map((a) => a.id);
  const add = (kind, tl) => api['transactions.add']({ kind, category: 'Diğer', amount_kurus: tl * 100, account_id: kasa, to_account_id: banka });
  add('gelir', 70); add('gider', 40); add('transfer', 500);
  const table = api['reports.table']({ type: 'giderler', ...range });
  const html = buildReportHtml(table, meta);
  assert.deepEqual(foot(html).slice(4, 7).map((v) => v.replace(/[^\d,]/g, '')), ['70,00', '40,00', '500,00']);
  assert.ok(!html.includes('0,00</td><td class="n">₺0,00'), 'boş tutarlar 0 görünmez');
  assert.ok(!/(^|;)"?0,00/m.test(buildCsv(table, meta).split('\n').slice(1).join('\n')), 'CSV\'de boş tutar 0 değildir');
});

test('Test 18 — yedek baytları ayrı ortamda açılır ve veriler eksiksizdir', async () => {
  const { db, api } = await setup();
  const bytes = db.exportBytes();
  const copy = await Database.openBytes(bytes);
  assert.ok(copy.integrityOk());
  const api2 = createServices(copy);
  const a = api['orders.list']({});
  const b = api2['orders.list']({});
  assert.deepEqual(b.map((o) => [o.order_no, o.total_kurus, o.paid_kurus]), a.map((o) => [o.order_no, o.total_kurus, o.paid_kurus]));
  assert.equal(api2['accounts.list']()[0].balance_kurus, 100000);
});

test('Bütün raporlar Excel, CSV ve PDF olarak çıkar (iki sütunlu "Genel özet" dahil)', async () => {
  const { api } = await setup();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lume-x-'));
  const src = fs.readFileSync(path.join(__dirname, '../src/renderer/js/pages/reports.js'), 'utf8');
  const types = [...src.slice(0, src.indexOf('];')).matchAll(/^ {2}\['([\w-]+)'/gm)].map((m) => m[1]);
  assert.ok(types.length >= 14);
  for (const type of types) {
    const table = api['reports.table']({ type, from: today(), to: today() });
    const file = path.join(dir, `${type}.xlsx`);
    await buildXlsx(table, meta, file);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file);
    assert.equal(wb.worksheets[0].getRow(5).getCell(1).value, table.columns[0].split('|')[0], type);
    assert.ok(buildCsv(table, meta).length > 10, type);
    assert.match(buildReportHtml(table, meta), /<table/, type);
  }
});
