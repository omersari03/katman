'use strict';
// Sürüm 0.14 — yazıcı kataloğunda ortalama baskı gücü
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { parseCatalogCsv } = require('../src/main/catalog');

test('katalog dosyasındaki her yazıcının gücü var ve makul aralıkta', () => {
  const { rows, errors } = parseCatalogCsv(fs.readFileSync(require.resolve('../assets/yazici-katalogu.csv'), 'utf8'));
  assert.equal(errors.length, 0);
  assert.ok(rows.length >= 50);
  for (const r of rows) {
    assert.ok(r.power_w >= 40 && r.power_w <= 600, `${r.brand} ${r.model}: ${r.power_w}`);
    assert.match(r.note, /Güç \d+ W: (üretici ortalaması|ölçüm|tahmini)/);
  }
});

test('yeni kurulumda katalog güçleri dolu; katalogdan eklenen yazıcı gücü alır', async () => {
  const db = await Database.open(null);
  const api = createServices(db);
  const s1 = db.get(`SELECT * FROM printer_catalog WHERE brand='Anycubic' AND model='Kobra S1'`);
  assert.equal(s1.power_w, 180);
  assert.equal(db.value('SELECT COUNT(*) FROM printer_catalog WHERE power_w IS NULL'), 0);
  const p = api['printers.save']({ name: 'Y1', catalog_id: s1.id });
  assert.equal(db.get('SELECT power_w FROM printers WHERE id=?', [p.id]).power_w, 180);
});

test('güncellemede kullanıcının girdiği güç korunur, boş olanlar dolar', async () => {
  const db = await Database.open(null);
  const a1 = db.get(`SELECT id FROM printer_catalog WHERE model='A1'`).id;
  const p1s = db.get(`SELECT id FROM printer_catalog WHERE model='P1S'`).id;
  // 0.13 durumuna geri al: güçler boş, bir kayıt kullanıcı tarafından girilmiş
  db.run('UPDATE printer_catalog SET power_w=NULL');
  db.run('UPDATE printer_catalog SET power_w=77, edited=1, note=? WHERE id=?', ['benim notum', a1]);
  const ts = '2026-12-01 10:00:00';
  db.run(`INSERT INTO printers(name, catalog_id, power_w, created_at, updated_at) VALUES ('Boş', ?, NULL, ?, ?)`, [p1s, ts, ts]);
  db.run(`INSERT INTO printers(name, catalog_id, power_w, created_at, updated_at) VALUES ('Dolu', ?, 130, ?, ?)`, [p1s, ts, ts]);
  require('../src/main/schema').migrations.find((m) => m.version === 10).seed(db);
  const a = db.get('SELECT power_w, note FROM printer_catalog WHERE id=?', [a1]);
  assert.equal(a.power_w, 77);
  assert.equal(a.note, 'benim notum');
  assert.equal(db.get('SELECT power_w FROM printer_catalog WHERE id=?', [p1s]).power_w, 105);
  assert.equal(db.get(`SELECT power_w FROM printers WHERE name='Boş'`).power_w, 105);
  assert.equal(db.get(`SELECT power_w FROM printers WHERE name='Dolu'`).power_w, 130);
});
