'use strict';
// Sürüm 0.31.1 — beyaz ekran: ekran süreci kapanınca yeniden açma; diske yazılamayan kaydın bellekte kalmaması; ağır model uyarısı.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createWindowGuard, WAITS } = require('../src/main/windowguard');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');
const { createSlicerView } = require('../src/main/slicerview');

const tick = () => new Promise((r) => { setImmediate(r); });
function guard({ answers = [], wanted = true } = {}) {
  const s = { t: 0, wanted, reloads: [], waits: [], asked: 0, pending: [] };
  s.g = createWindowGuard({
    now: () => s.t, wanted: () => s.wanted, reload: (o) => s.reloads.push(o.home), ask: async () => { s.asked++; return answers.shift(); },
    later: (fn, ms) => { s.waits.push(ms); s.pending.push(fn); },
  });
  s.run = () => { const f = s.pending.shift(); s.t += 1000; f(); };
  return s;
}

test('ekran süreci kapanınca pencere kendiliğinden yeniden yüklenir, kaldığı sayfaya döner', () => {
  const s = guard();
  s.g.gone();
  assert.equal(s.g.dead, true);
  s.g.gone(); // aynı kapanış iki olayla bildirilebilir (süreç kapandı + sayfa yüklenemedi)
  assert.deepEqual(s.waits, [WAITS[0]]);
  s.run(); s.g.loaded();
  assert.deepEqual([s.reloads, s.g.dead, s.asked], [[false], false, 0]);
});

test('art arda kapanırsa bekleme uzar, ana sayfaya dönülür, sonunda kullanıcıya sorulur', async () => {
  const s = guard({ answers: [true, false] });
  for (let i = 0; i < WAITS.length; i++) { s.g.gone(); s.run(); }
  assert.deepEqual([s.waits, s.reloads, s.asked], [WAITS, [false, true, true], 0]);
  s.g.gone(); await tick();
  assert.deepEqual([s.asked, s.reloads.length], [1, WAITS.length + 1]); // "Yeniden dene"
  for (let i = 0; i < WAITS.length; i++) { s.g.gone(); s.run(); }
  s.g.gone(); await tick();
  assert.deepEqual([s.asked, s.pending.length, s.reloads.length], [2, 0, WAITS.length * 2 + 1]); // "Programı kapat": bir daha yüklenmez
});

test('uzun süre çalışan ekranın eski kapanışları sayılmaz', () => {
  const s = guard();
  for (let i = 0; i < 6; i++) { s.g.gone(); s.run(); s.g.loaded(); s.t += 10 * 60 * 1000; }
  assert.deepEqual([s.asked, s.waits.every((w) => w === WAITS[0]), s.reloads.length], [0, true, 6]);
});

test('saatin yanına gizliyken soru çıkmaz; pencere açılınca beyaz ekran yerine yeniden yüklenir', async () => {
  const s = guard({ wanted: false });
  for (let i = 0; i < WAITS.length; i++) { s.g.gone(); s.run(); }
  s.g.gone(); await tick();
  assert.deepEqual([s.asked, s.reloads.length], [0, WAITS.length]);
  s.wanted = true; s.g.wake();
  assert.equal(s.reloads.length, WAITS.length + 1);
  s.g.loaded(); s.g.wake();
  assert.equal(s.reloads.length, WAITS.length + 1); // çalışan ekran yeniden yüklenmez: açık form silinmesin
});

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

test('kayıt dosyasına yazılamazsa işlem bellekte de kalmaz; yeniden denenince kayıt bir kez oluşur', async (t) => {
  const file = path.join(tmp(t), 'lume.db');
  const db = await Database.open(file);
  const api = createServices(db);
  api['customers.save']({ first_name: 'Ayşe' });
  const names = (d) => d.all('SELECT first_name AS n FROM customers ORDER BY id').map((x) => x.n);
  const write = fs.writeFileSync;
  t.after(() => { fs.writeFileSync = write; });
  fs.writeFileSync = () => { throw Object.assign(new Error('ENOSPC'), { code: 'ENOSPC' }); };
  assert.throws(() => api['customers.save']({ first_name: 'Mehmet' }), (e) => e.unsaved === true && e.code === 'ENOSPC');
  fs.writeFileSync = write;
  assert.deepEqual(names(db), ['Ayşe']);
  assert.equal(db.value('PRAGMA foreign_keys'), 1);
  api['customers.save']({ first_name: 'Mehmet' });
  assert.deepEqual(names(db), ['Ayşe', 'Mehmet']);
  assert.deepEqual(names(await Database.openBytes(fs.readFileSync(file))), ['Ayşe', 'Mehmet']);
});

test('ilk kayıttan önce yazılamazsa da açılıştaki dosyaya dönülür', async (t) => {
  const file = path.join(tmp(t), 'lume.db');
  createServices(await Database.open(file))['customers.save']({ first_name: 'Ayşe' });
  const db = await Database.open(file); // program yeniden açıldı
  const rename = fs.renameSync; const copy = fs.copyFileSync;
  t.after(() => { fs.renameSync = rename; fs.copyFileSync = copy; });
  fs.renameSync = fs.copyFileSync = () => { throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' }); }; // eşitleme dosyayı kilitlemiş
  const api = createServices(db);
  for (const n of ['Mehmet', 'Zeynep']) { // ikinci başarısızlıkta da aynı hâle dönülür
    assert.throws(() => api['customers.save']({ first_name: n }), /EBUSY/);
    assert.equal(db.value('SELECT COUNT(*) FROM customers'), 1);
  }
});

test('çok ayrıntılı STL Bambu Studio\'da açılırken boyutu bildirilir, küçük modelde bildirilmez', async (t) => {
  const dir = tmp(t);
  const put = (n) => { const b = Buffer.alloc(n, 7); const f = `${crypto.createHash('sha256').update(b).digest('hex')}.stl`; fs.writeFileSync(path.join(dir, f), b); return f; };
  const view = createSlicerView({ dir: path.join(dir, 'bambu'), exe: () => 'bambu.exe', run: async () => {}, locate: (f) => ({ path: path.join(dir, f) }) });
  const small = { file: put(1000), name: 'Küp.stl' };
  assert.deepEqual(await view.open({ files: [small] }), { count: 1, heavy_mb: null });
  assert.deepEqual(await view.open({ files: [small, { file: put(60e6), name: 'Vazo.stl' }] }), { count: 2, heavy_mb: 60 });
});
