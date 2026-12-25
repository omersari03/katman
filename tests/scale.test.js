'use strict';
// Sürüm 0.28.0 — kayıt çoğalınca doğruluk ve hız: binlerce siparişte hiçbir toplam eksik çıkmamalı.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices, today, addDays } = require('../src/main/services');
const { setupVersion } = require('../src/main/update');

async function many(n) {
  const db = await Database.open(null);
  const api = createServices(db);
  const acc = api['accounts.list']()[0].id;
  db.tx(() => {
    for (let i = 0; i < n; i++) {
      const day = addDays(today(), -Math.floor((n - i) / 8));
      const { lastId } = db.run('INSERT INTO orders(order_no,status,order_date,ship_name,items_subtotal_kurus,total_kurus,delivered_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)', [`T${i}`, i % 3 ? 'teslim' : 'alindi', day, `Alıcı ${i}`, 1000, 1000, i % 3 ? `${day} 10:00:00` : null, day, day]);
      if (i % 3) db.run('INSERT INTO payments(order_id,kind,amount_kurus,method,account_id,paid_at,created_at) VALUES (?,?,?,?,?,?,?)', [lastId, 'tahsilat', i % 3 === 1 ? 1000 : 400, 'Nakit', acc, day, day]);
    }
  });
  return { db, api };
}

test('2000 siparişten sonra da alacak toplamı, alacak raporu ve sipariş raporu eksiksizdir', async () => {
  const { api } = await many(2400);
  const owed = 800 * 1000 + 800 * 600; // hiç ödenmeyen 800 sipariş + 600 kuruşu kalan 800 sipariş
  assert.equal(api.dashboard({}).receivables_kurus, owed);
  const r = api['reports.table']({ type: 'alacaklar', from: '2000-01-01', to: today() });
  assert.equal(r.rows.length, 1600);
  assert.equal(r.rows.reduce((a, x) => a + x[7], 0), owed);
  assert.equal(api['reports.table']({ type: 'siparisler', from: '2000-01-01', to: today() }).rows.length, 2400);
});

test('pano bütün açık siparişleri ve son 14 günde teslim edilenleri alır; eski teslimleri taşımaz', async () => {
  const { api } = await many(2400);
  const rows = api['orders.list']({ status: 'pano' });
  assert.equal(rows.filter((o) => o.status === 'alindi').length, 800, 'en eski açık sipariş de panoda');
  const done = rows.filter((o) => o.status === 'teslim');
  assert.ok(done.length > 0 && done.length < 100);
  assert.ok(done.every((o) => o.delivered_at.slice(0, 10) >= addDays(today(), -14)));
});

test('ödeme durumu listede ve sipariş ayrıntısında aynıdır (kısmi, fazla, iade, iptal edilen ödeme)', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const acc = api['accounts.list']()[0].id;
  const make = (pays, status) => {
    const o = api['orders.create']({ client_ref: `r${Math.random()}`, customer: { first_name: 'Ada' }, items: [{ name: 'Özel iş', qty: 1, unit_price_kurus: 1000, unit_cost_kurus: 100 }] });
    for (const [kind, amount, undo] of pays) {
      api['payments.add']({ order_id: o.id, kind, amount_kurus: amount, method: 'Nakit', account_id: acc });
      if (undo) api['payments.reverse']({ id: db.value('SELECT MAX(id) FROM payments'), reason: 'yanlış' });
    }
    if (status) api['orders.setStatus']({ id: o.id, status, note: '' });
    return o.id;
  };
  const ids = [make([]), make([['tahsilat', 400]]), make([['tahsilat', 1000]]), make([['tahsilat', 1000], ['iade', 1000]]), make([['tahsilat', 700, true]]), make([['tahsilat', 500]], 'iptal')];
  const list = new Map(api['orders.list']({}).map((o) => [o.id, o]));
  for (const id of ids) {
    const a = list.get(id); const b = api['orders.get'](id);
    for (const k of ['paid_kurus', 'balance_kurus', 'overpaid_kurus', 'payment_status']) assert.equal(a[k], b[k], `${id} ${k}`);
  }
  assert.deepEqual(ids.map((id) => list.get(id).payment_status), ['Ödenmedi', 'Kısmi ödendi', 'Tamamı ödendi', 'Ödenmedi', 'Ödenmedi', 'İade bekliyor']);
});

test('sonuç sayısı sınırlanabilir (genel arama yalnız gösterdiği kadarını ister)', async () => {
  const { api } = await many(60);
  assert.equal(api['orders.list']({ search: 'Alıcı', limit: 6 }).length, 6);
  assert.equal(api['orders.list']({}).length, 60);
});

test('rezerve filament tek sorguda da aynı hesaplanır: iptal ve teslim edilen sipariş sayılmaz', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const f = api['filaments.save']({ name: 'PLA Siyah', material: 'PLA', color: 'Siyah', price_kg_kurus: 45000, initial_g: 1000, min_g: 100 });
  const g = api['filaments.save']({ name: 'PLA Beyaz', material: 'PLA', color: 'Beyaz', price_kg_kurus: 45000, initial_g: 500, min_g: 100 });
  const p = api['products.save']({ name: 'Kutu', price_kurus: 5000, filament_id: f.id, weight_g: 20, support_g: 0, waste_g: 0, print_minutes: 30 });
  const order = (qty) => api['orders.create']({ client_ref: `f${Math.random()}`, customer: { first_name: 'Ada' }, items: [{ product_id: p.id, qty }] }).id;
  order(3); const gone = order(5);
  api['orders.setStatus']({ id: gone, status: 'iptal', note: '' });
  const list = api['filaments.list']({});
  assert.equal(list.find((x) => x.id === f.id).reserved_g, 60);
  assert.equal(list.find((x) => x.id === f.id).available_g, 940);
  assert.equal(list.find((x) => x.id === g.id).reserved_g, 0);
});

test('güncelleme denetimi GitHub\'dan inen kurulumun adını da tanır', () => {
  assert.equal(setupVersion('Katman Setup 0.28.0.exe', 'Katman'), '0.28.0');
  assert.equal(setupVersion('Katman.Setup.0.28.0.exe', 'Katman'), '0.28.0', 'GitHub boşlukları noktaya çevirir');
  assert.equal(setupVersion('Katman.Setup.0.28.0 (1).exe', 'Katman'), '0.28.0', 'tarayıcının ikinci indirmesi');
  assert.equal(setupVersion('Lumé Studio Sipariş Setup 0.28.0.exe', 'Lumé Studio Sipariş'), '0.28.0');
  assert.equal(setupVersion('Baska Setup 9.9.9.exe', 'Katman'), null);
  assert.equal(setupVersion('Katman.Setup.0.28.0.exe.crdownload', 'Katman'), null);
});

test('500\'den çok müşteri ve 2000\'den çok gelir-gider kaydı eksiksiz listelenir; adlar Türkçe sıralanır', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  db.tx(() => {
    for (let i = 0; i < 620; i++) db.run("INSERT INTO customers(first_name, last_name, created_at, updated_at) VALUES (?, ?, '2026-01-01', '2026-01-01')", ['Müşteri', String(i)]);
    for (const n of ['Zeynep', 'Şule', 'Çağla', 'Ali', 'İrem', 'Işıl', 'Ömer']) db.run("INSERT INTO customers(first_name, created_at, updated_at) VALUES (?, '2026-01-01', '2026-01-01')", [n]);
    for (let i = 0; i < 2100; i++) db.run("INSERT INTO transactions(kind, category, amount_kurus, account_id, tx_date, created_at) VALUES ('gider', 'Kira', 100, 1, '2026-03-01', '2026-03-01')");
  });
  assert.equal(api['customers.list']({}).length, 627);
  assert.deepEqual(api['customers.list']({}).map((c) => c.first_name).filter((n) => n !== 'Müşteri'), ['Ali', 'Çağla', 'Işıl', 'İrem', 'Ömer', 'Şule', 'Zeynep']);
  assert.equal(api['customers.list']({ search: 'Müşteri', limit: 5 }).length, 5);
  assert.equal(api['transactions.list']({ from: '2026-01-01', to: '2026-12-31' }).length, 2100);
  const o = api['orders.create']({ customer: { first_name: 'Ece' }, items: [{ name: 'Vazo', qty: 2, unit_price_kurus: 500 }] });
  const id = api['orders.get'](o.id).customer_id;
  api['orders.setStatus']({ id: api['orders.create']({ customer: { id }, ship: { name: 'Ece' }, items: [{ name: 'Vazo', qty: 1, unit_price_kurus: 500 }] }).id, status: 'iptal' });
  const ece = api['customers.list']({ search: 'Ece' });
  assert.deepEqual([ece[0].order_count, ece[0].total_kurus, ece[0].last_order], [1, 1000, api['orders.get'](o.id).order_date]);
});
