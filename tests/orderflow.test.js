'use strict';
// 0.33.0 — Sipariş durumu ile üretim hattı aynı şeyi söyler: durum geri alınınca ürün hatta döner, ileri alınınca
// üretilmiş sayılır ve filamenti düşer; hattan çıkan, fire olan veya yanlış başlatılan iş siparişin durumunu da düzeltir.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Database } = require('../src/main/db');
const { createServices } = require('../src/main/services');

const TL = (x) => Math.round(x * 100);
// 1 kg = 1000 TL → 1 g = 1 TL; Vazo 100 g, Kutu 40 g (30 g siyah + 10 g altın)
async function shop() {
  const db = await Database.open(null);
  const api = createServices(db);
  api['settings.set']({ electricity_kwh_kurus: 0, machine_hour_kurus: 0, labor_hour_kurus: 0, default_fail_rate: 0, default_packaging_kurus: 0 });
  const siyah = api['filaments.save']({ name: 'Siyah', material: 'PLA', price_kg_kurus: TL(1000), initial_g: 5000 }).id;
  const altin = api['filaments.save']({ name: 'Altın', material: 'PLA', price_kg_kurus: TL(1000), initial_g: 5000 }).id;
  const vazo = api['products.save']({ name: 'Vazo', price_kurus: TL(300), filament_id: siyah, weight_g: 100, print_minutes: 60, packaging_kurus: 0 }).id;
  const kutu = api['products.save']({ name: 'Kutu', price_kurus: TL(200), filament_id: siyah, weight_g: 40, print_minutes: 30, packaging_kurus: 0, materials: [{ filament_id: altin, grams: 10, role: 'renk' }] }).id;
  const p1 = api['printers.save']({ name: 'Sol', bed_x_mm: 200, bed_y_mm: 200, bed_z_mm: 200 }).id;
  const p2 = api['printers.save']({ name: 'Sağ', bed_x_mm: 200, bed_y_mm: 200, bed_z_mm: 200 }).id;
  const kasa = api['accounts.list']()[0].id;
  const t = {
    db, api, siyah, altin, vazo, kutu, p1, p2, kasa,
    order: (items, extra = {}) => api['orders.create']({ customer: { first_name: 'Ayşe' }, items, ...extra }).id,
    get: (id) => api['orders.get'](id),
    set: (id, status, extra = {}) => api['orders.setStatus']({ id, status, ...extra }),
    item: (id, i = 0) => api['orders.get'](id).items[i],
    pending: (id) => api['production.board']().pending.filter((x) => x.order_id === id),
    jobs: () => api['production.board']().printers.flatMap((p) => p.jobs),
    stock: (f) => api['filaments.list']({ includeInactive: true }).find((x) => x.id === f).stock_g,
    rack: (p) => api['products.get'](p).stock.reduce((a, x) => a + x.qty, 0),
    // Üretim hattından baskı: ata → başlat → bitir
    print: (item_id, printer_id, qty, grams, extra = {}) => {
      const j = api['jobs.assign']({ item_id, printer_id, qty });
      api['jobs.start']({ id: j.id });
      return api['jobs.finish']({ id: j.id, grams, minutes: 10, result: 'sorunsuz', ...extra });
    },
  };
  // Defter her zaman stokla aynı kalmalı
  t.ledger = () => { for (const f of [siyah, altin]) assert.ok(Math.abs(t.stock(f) - db.value('SELECT SUM(grams) FROM filament_movements WHERE filament_id=?', [f])) < 0.05, 'hareket toplamı stokla aynı'); };
  return t;
}

test('Bildirilen hata: üretildi işaretlenen sipariş "Baskıda" veya "Sipariş alındı" yapılınca üretim hattına döner', async () => {
  for (const to of ['uretimde', 'alindi', 'tasarim', 'sirada']) {
    const t = await shop();
    const id = t.order([{ product_id: t.vazo, qty: 2 }]);
    t.print(t.item(id).id, t.p1, 2, 210);
    assert.equal(t.get(id).status, 'uretildi');
    assert.equal(t.pending(id).length, 0);
    assert.equal(t.stock(t.siyah), 4790);
    const g = t.set(id, to);
    assert.equal(g.status, to);
    assert.equal(g.items[0].produced_qty, 0);
    assert.equal(t.pending(id)[0].remaining, 2, `${to}: ürün "Atanmayı bekleyenler" listesinde`);
    // Yanlış işaretlenmişti: filament stoğa, kayıt geçmişten geri alınır
    assert.equal(t.stock(t.siyah), 5000);
    assert.equal(g.profit.actual_material_kurus, 0);
    assert.equal(t.api['products.printHistory']({ product_id: t.vazo }).rows.length, 0);
    t.ledger();
    // Yeniden basılınca bir kez düşer
    t.print(t.item(id).id, t.p1, 2, 205);
    assert.equal(t.get(id).status, 'uretildi');
    assert.equal(t.stock(t.siyah), 4795);
    t.ledger();
  }
});

test('Yeniden basılacak ürün: harcanan filament fire yazılır, ürün hatta döner', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.kutu, qty: 1 }]);
  t.print(t.item(id).id, t.p1, 1, 40);
  assert.equal(t.stock(t.siyah), 4970);
  assert.equal(t.stock(t.altin), 4990);
  assert.throws(() => t.set(id, 'sirada', { reopen: { mode: 'yeniden' } }), /neden/i);
  const g = t.set(id, 'sirada', { reopen: { mode: 'yeniden', reason: 'katman' } });
  assert.equal(t.pending(id)[0].remaining, 1);
  assert.equal(t.stock(t.siyah), 4970, 'harcanan filament stoğa dönmez');
  assert.equal(g.profit.waste_kurus, TL(40));
  assert.equal(g.profit.actual_material_kurus, TL(40));
  const h = t.api['products.printHistory']({ product_id: t.kutu });
  assert.equal(h.stats.fire, 1);
  assert.equal(h.stats.ok, 0);
  t.ledger();
  // İkinci baskı da geri alınırsa yalnız kendi filamenti döner
  t.print(t.item(id).id, t.p1, 1, 42);
  t.set(id, 'uretimde');
  assert.equal(t.stock(t.siyah) + t.stock(t.altin), 9960);
  t.ledger();
});

test('Yazıcı seçmeden girilen "Üretildi" kayıtları da sondan başlayarak geri alınır; kısmi adet orantılıdır', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 5 }, { product_id: t.kutu, qty: 1 }]);
  const vazo = t.item(id).id;
  t.api['orders.produce']({ item_id: vazo, qty: 2, grams: 200 });
  assert.equal(t.get(id).status, 'sirada', 'bir kısmı üretilen sipariş "Sipariş alındı" görünmez');
  t.api['orders.produce']({ item_id: vazo, qty: 3, grams: 330 });
  assert.equal(t.stock(t.siyah), 4470);
  let g = t.api['orders.reopen']({ id, items: [{ id: vazo, qty: 1 }] });
  assert.equal(g.items[0].produced_qty, 4);
  assert.equal(t.stock(t.siyah), 4580);
  g = t.api['orders.reopen']({ id, items: [{ id: vazo, qty: 3 }] }); // 2 × 110 + 1 × 100
  assert.equal(t.stock(t.siyah), 4900);
  g = t.api['orders.reopen']({ id, items: [{ id: vazo, qty: 1 }] });
  assert.equal(t.stock(t.siyah), 5000);
  assert.equal(g.items[0].produced_qty, 0);
  assert.equal(g.status, 'alindi', 'hiç üretimi kalmayan sipariş başladığı duruma döner');
  assert.equal(g.editable_items, true, 'yanlış kayıt geri alınınca ürünler yeniden düzenlenebilir');
  t.api['orders.editItems']({ id, items: [{ id: vazo, product_id: t.vazo, qty: 1 }] });
  assert.equal(t.get(id).items.length, 1);
  assert.throws(() => t.api['orders.reopen']({ id, items: [{ id: t.item(id).id, qty: 1 }] }), /en fazla 0/);
  t.ledger();
});

test('Çok ürünlü siparişte yalnız seçilen ürün üretime döner; raftan verilen ürün rafa döner', async () => {
  const t = await shop();
  t.api['products.stockMove']({ product_id: t.vazo, qty: 3, note: 'sayım' });
  const id = t.order([{ product_id: t.vazo, qty: 2 }, { product_id: t.kutu, qty: 1 }]);
  t.api['orders.fromStock']({ item_id: t.item(id).id, qty: 2 });
  t.print(t.item(id, 1).id, t.p1, 1, 40);
  assert.equal(t.get(id).status, 'uretildi');
  const g = t.set(id, 'sirada', { reopen: { items: [{ id: t.item(id).id, qty: 1 }], mode: 'geri_al' } });
  assert.deepEqual(g.items.map((i) => [i.produced_qty, i.from_stock_qty]), [[1, 1], [1, 0]]);
  assert.equal(t.rack(t.vazo), 2);
  assert.deepEqual(t.pending(id).map((x) => [x.item_id, x.remaining]), [[t.item(id).id, 1]]);
  assert.equal(t.stock(t.siyah), 4970, 'öteki ürünün kaydı durur');
  // Üretilmiş hiçbir ürün seçilmezse durum geri alınamaz: yine hatta görünmeyen bir sipariş olurdu
  t.api['orders.fromStock']({ item_id: t.item(id).id, qty: 1 });
  assert.throws(() => t.set(id, 'alindi', { reopen: { items: [], mode: 'geri_al' } }), /en az bir ürün/i);
});

test('Durum ileri alınınca üretilmemiş ürün üretilmiş sayılır, filamenti düşer, hattaki işi kapanır', async () => {
  for (const to of ['uretildi', 'paketlendi', 'kargoda', 'teslim']) {
    const t = await shop();
    const id = t.order([{ product_id: t.vazo, qty: 3 }, { product_id: t.kutu, qty: 1 }]);
    t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 2, colors: [{ key: t.item(id).colors[0].key, filament_id: t.altin }] });
    const plan = t.api['orders.flowPlan']({ id, status: to });
    assert.equal(plan.finish.reduce((a, x) => a + x.left, 0), 4);
    assert.equal(plan.finish_grams, 340);
    const g = t.set(id, to);
    assert.ok(g.items.every((i) => i.produced_qty === i.qty), to);
    assert.equal(t.pending(id).length, 0);
    assert.equal(t.jobs().length, 0, 'sırada iş kalmaz');
    // 2 vazo hatta seçilen altınla, 1 vazo ve kutu tanımlı renkleriyle düşer
    assert.equal(t.stock(t.altin), 5000 - 200 - 10);
    assert.equal(t.stock(t.siyah), 5000 - 100 - 30);
    assert.equal(t.api['filaments.list']().reduce((a, f) => a + f.reserved_g, 0), 0);
    assert.equal(g.history.filter((h) => h.to_status === 'uretildi').length, to === 'uretildi' ? 1 : 0, 'ara durum satırı yazılmaz');
    t.ledger();
  }
});

test('Durum ileri alınırken filament düşülmeyebilir veya raftaki hazır ürün kullanılır; kargoya verme penceresi de aynı', async () => {
  const t = await shop();
  t.api['products.stockMove']({ product_id: t.vazo, qty: 2, note: 'sayım' });
  const a = t.order([{ product_id: t.vazo, qty: 3 }]);
  assert.equal(t.api['orders.flowPlan']({ id: a, status: 'kargoda' }).finish[0].rack_qty, 2);
  const g = t.api['orders.ship']({ id: a, cargo_company: 'PTT Kargo', shipping_cost_kurus: 0, from_rack: true });
  assert.equal(g.status, 'kargoda');
  assert.equal(g.items[0].from_stock_qty, 2);
  assert.equal(t.rack(t.vazo), 0);
  assert.equal(t.stock(t.siyah), 4900, 'yalnız raftan karşılanamayan 1 adet düşer');
  const b = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.set(b, 'paketlendi', { deduct: false });
  assert.equal(t.item(b).produced_qty, 1);
  assert.equal(t.stock(t.siyah), 4900);
  t.ledger();
});

test('Stok yetmezse durum değişmez ve hiçbir şey yarım kalmaz', async () => {
  const t = await shop();
  t.api['filaments.move']({ filament_id: t.siyah, kind: 'duzeltme', grams: -4950, note: 'sayım' });
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  assert.throws(() => t.set(id, 'paketlendi'), /yetersiz/);
  assert.equal(t.get(id).status, 'sirada');
  assert.equal(t.jobs().length, 1);
  assert.equal(t.set(id, 'paketlendi', { deduct: false }).items[0].produced_qty, 1);
});

test('Basılan iş varken sipariş bitmiş sayılamaz; geri alınınca baskı başlatılmamış sayılır', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  const j = t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  t.api['jobs.start']({ id: j.id });
  assert.throws(() => t.set(id, 'kargoda'), /hâlâ basılıyor/);
  assert.equal(t.get(id).status, 'uretimde');
  t.set(id, 'sirada');
  assert.equal(t.jobs()[0].status, 'sirada');
  assert.equal(t.api['printers.get'](t.p1).status, 'bosta');
  t.set(id, 'alindi');
  assert.equal(t.jobs().length, 0);
  assert.equal(t.pending(id)[0].remaining, 1);
  assert.equal(t.stock(t.siyah), 5000);
});

test('Yanlışlıkla başlatılan iş sıraya geri alınır: filament düşmez, geçmişe yazılmaz', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }, { product_id: t.kutu, qty: 1 }]);
  const a = t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  const b = t.api['jobs.assign']({ item_id: t.item(id, 1).id, printer_id: t.p1, qty: 1 });
  t.api['jobs.plate']({ ids: [a.id, b.id] });
  t.api['jobs.start']({ id: a.id });
  assert.equal(t.get(id).status, 'uretimde');
  t.api['jobs.unstart']({ id: a.id });
  assert.deepEqual(t.jobs().map((j) => [j.status, j.plate_id]), [['sirada', a.id], ['sirada', a.id]], 'tabla bozulmaz');
  assert.equal(t.get(id).status, 'sirada');
  assert.equal(t.api['printers.get'](t.p1).status, 'bosta');
  assert.equal(t.db.value('SELECT COUNT(*) FROM filament_movements WHERE order_id=?', [id]), 0);
  assert.throws(() => t.api['jobs.unstart']({ id: a.id }), /basılan/);
  // Sipariş iptal edildiyse yanlış başlatılmış iş sıraya dönmez, hattan çıkar
  t.api['jobs.start']({ id: a.id });
  t.set(id, 'iptal');
  assert.match(t.jobs()[0].warnings.join(' '), /Baskı bitince "Bitir"/);
  t.api['jobs.unstart']({ id: a.id });
  assert.equal(t.jobs().length, 0);
  assert.equal(t.api['printers.get'](t.p1).status, 'bosta');
});

test('Farklı renkle girilen iki "Üretildi" kaydı aynı anda geri alınınca sonraki geri alma şaşırmaz', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 5 }]);
  const it = t.item(id).id;
  const key = t.item(id).colors[0].key;
  const produce = (grams, at, extra = {}) => { // kayıtlar ayrı zamanlarda girilir
    t.api['orders.produce']({ item_id: it, qty: 1, grams, ...extra });
    t.db.run('UPDATE filament_movements SET created_at=? WHERE id=(SELECT MAX(id) FROM filament_movements)', [`2026-12-01 1${at}:00:00`]);
  };
  produce(90, 0);
  produce(100, 1);
  produce(110, 2, { colors: [{ key, filament_id: t.altin }] });
  t.api['orders.reopen']({ id, items: [{ id: it, qty: 2 }] });
  assert.equal(t.stock(t.altin), 5000);
  assert.equal(t.stock(t.siyah), 4910, 'yalnız ilk kaydın filamenti düşmüş durumda');
  t.api['orders.reopen']({ id, items: [{ id: it, qty: 1 }] });
  assert.equal(t.stock(t.siyah), 5000);
  t.ledger();
});

test('Raftaki ürün yetmezse kalanı hatta seçilen renkle sayılır', async () => {
  const t = await shop();
  t.api['products.stockMove']({ product_id: t.vazo, qty: 2, note: 'sayım' });
  const id = t.order([{ product_id: t.vazo, qty: 3 }]);
  const key = t.item(id).colors[0].key;
  for (const qty of [1, 2]) t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty, colors: [{ key, filament_id: t.altin }] });
  t.set(id, 'paketlendi', { from_rack: true });
  assert.equal(t.rack(t.vazo), 0);
  assert.equal(t.stock(t.altin), 4900);
  assert.equal(t.stock(t.siyah), 5000);
  assert.equal(t.jobs().length, 0);
});

test('Otomatik durum geriye de gider: hattan çıkan, fire olan ve kısmen biten iş; elle seçilen duruma dokunulmaz', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 4 }]);
  const it = t.item(id).id;
  t.set(id, 'tasarim');
  let j = t.api['jobs.assign']({ item_id: it, printer_id: t.p1, qty: 2 });
  assert.equal(t.get(id).status, 'sirada');
  t.api['jobs.remove']({ id: j.id });
  assert.equal(t.get(id).status, 'tasarim', 'hatta işi kalmayan sipariş eski durumuna döner');
  j = t.api['jobs.assign']({ item_id: it, printer_id: t.p1, qty: 2 });
  t.api['jobs.start']({ id: j.id });
  assert.equal(t.get(id).status, 'uretimde');
  t.api['jobs.waste']({ id: j.id, grams: 20, reason: 'spagetti' });
  assert.equal(t.get(id).status, 'sirada', 'yeniden basılmayı bekleyen iş "Baskıda" görünmez');
  t.api['jobs.start']({ id: j.id });
  t.api['jobs.finish']({ id: j.id, grams: 200, minutes: 60, result: 'sorunsuz' });
  assert.equal(t.get(id).status, 'sirada', 'kalan 2 adet bekliyor');
  const b = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.set(b, 'sirada');
  const k = t.api['jobs.assign']({ item_id: t.item(b).id, printer_id: t.p2, qty: 1 });
  t.api['jobs.remove']({ id: k.id });
  assert.equal(t.get(b).status, 'sirada', 'elle seçilmişti');
});

test('Çok tablalı işte tablalar arasında durum gidip gelmez; beklemedeki sipariş hatta verilince devam eder', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.set(id, 'beklemede');
  assert.equal(t.pending(id).length, 1);
  const j = t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  assert.equal(t.get(id).status, 'sirada');
  t.set(id, 'beklemede');
  assert.match(t.jobs()[0].warnings.join(' '), /beklemeye alındı/);
  t.db.run('UPDATE print_jobs SET plates=? WHERE id=?', [JSON.stringify({ per: 1, current: null, list: [1, 2].map((index) => ({ index, grams: 50, minutes: 30, materials: [{ filament_id: t.siyah, grams: 50, role: 'ana' }], need: 1, log: [] })) }), j.id]);
  t.api['jobs.start']({ id: j.id });
  t.api['jobs.finish']({ id: j.id, grams: 50, minutes: 30, result: 'sorunsuz' });
  assert.equal(t.get(id).status, 'uretimde');
  // Kalan tabla basılmadan paketlendi denirse yalnız kalan tablanın gramı düşer
  t.set(id, 'paketlendi');
  assert.equal(t.stock(t.siyah), 4900);
  assert.equal(t.item(id).produced_qty, 1);
  // Bütün iş tek kayıttır: geri alınca iki tablanın filamenti de döner
  t.set(id, 'sirada');
  assert.equal(t.stock(t.siyah), 5000);
  t.ledger();
});

test('İptal: sıradaki iş hattan kalkar, üretilmiş ürün istenirse rafa girer ve zarar yazılmaz', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 2 }]);
  t.print(t.item(id).id, t.p1, 1, 100);
  t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  assert.equal(t.api['orders.flowPlan']({ id, status: 'iptal' }).rack.reduce((a, x) => a + x.qty, 0), 1);
  const g = t.set(id, 'iptal', { to_rack: true });
  assert.equal(t.jobs().length, 0);
  assert.equal(t.rack(t.vazo), 1);
  assert.equal(g.profit.lost_material_kurus, 0, 'rafa giren ürünün filamenti bu siparişin zararı değil');
  assert.equal(t.stock(t.siyah), 4900);
  t.ledger();
  const b = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.print(t.item(b).id, t.p1, 1, 100);
  assert.equal(t.set(b, 'iptal').profit.lost_material_kurus, TL(100), 'rafa alınmazsa zarar yazılır');
  assert.equal(t.rack(t.vazo), 1);
});

test('İade gelen ürün istenirse rafa girer; yanlış "Teslim edildi" ve "Kargoya verildi" geri alınır, tarihleri temizlenir', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 2 }]);
  t.print(t.item(id).id, t.p1, 2, 200);
  t.set(id, 'kargoda');
  let g = t.set(id, 'teslim');
  assert.ok(g.shipped_at && g.delivered_at);
  g = t.set(id, 'kargoda');
  assert.equal(g.delivered_at, null);
  g = t.set(id, 'paketlendi');
  assert.equal(g.shipped_at, null);
  assert.equal(g.items[0].produced_qty, 2, 'üretim kaydı durur');
  t.set(id, 'teslim');
  assert.throws(() => t.set(id, 'paketlendi'), /yalnızca/);
  g = t.set(id, 'iade', { to_rack: true });
  assert.equal(t.rack(t.vazo), 2);
  assert.equal(g.profit.lost_material_kurus, 0);
  // Kargodaki siparişin raf ürünü müşteridedir: iptalde kendiliğinden rafa dönmez
  const b = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.api['orders.fromStock']({ item_id: t.item(b).id, qty: 1 });
  t.set(b, 'kargoda');
  t.set(b, 'iptal');
  assert.equal(t.rack(t.vazo), 1);
});

test('Eski kayıtlardaki uyuşmazlık görünür ve düzeltilir', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.api['orders.produce']({ item_id: t.item(id).id, qty: 1, grams: 100 });
  t.db.run("UPDATE orders SET status='alindi' WHERE id=?", [id]); // 0.32.0 ve öncesi böyle bırakıyordu
  assert.equal(t.get(id).flow_mismatch, 'uretilmis');
  assert.deepEqual(t.api['production.board']().mismatch.map((x) => x.id), [id]);
  t.api['orders.reopen']({ id, items: [{ id: t.item(id).id, qty: 1 }] });
  assert.equal(t.get(id).flow_mismatch, null);
  assert.equal(t.pending(id).length, 1);
  assert.equal(t.api['production.board']().mismatch.length, 0);
  t.db.run("UPDATE orders SET status='teslim' WHERE id=?", [id]);
  assert.equal(t.get(id).flow_mismatch, 'uretilmemis');
  assert.deepEqual(t.api['production.board']().mismatch.map((x) => [x.id, x.kind, x.open_qty]), [[id, 'uretilmemis', 1]]);
  const g = t.api['orders.settle']({ id });
  assert.equal(g.flow_mismatch, null);
  assert.equal(g.status, 'teslim');
  assert.equal(t.stock(t.siyah), 4900);
});

test('Yazıcı: işi olan yazıcı kullanımdan kalkmaz, elle "Basıyor" yapılamaz; pasif yazıcıda kalmış iş görünür', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  const j = t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 1 });
  assert.throws(() => t.api['printers.save']({ ...t.api['printers.get'](t.p1), active: 0 }), /sırasında 1 iş/);
  assert.throws(() => t.api['printers.setStatus']({ id: t.p1, status: 'basiyor' }), /başlat/i);
  t.db.run('UPDATE printers SET active=0 WHERE id=?', [t.p1]); // 0.32.0 ve öncesinden kalan
  assert.deepEqual(t.jobs().map((x) => x.id), [j.id], 'iş gizli kalmaz');
  t.api['jobs.move']({ id: j.id, printer_id: t.p2 });
  assert.equal(t.api['production.board']().printers.length, 1);
});

test('Sıra değiştirme tablayı bölmez', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 4 }]);
  const it = t.item(id).id;
  const [a, b, c, d] = [1, 1, 1, 1].map((qty) => t.api['jobs.assign']({ item_id: it, printer_id: t.p1, qty }).id);
  t.api['jobs.plate']({ ids: [b, c] });
  const order = () => t.jobs().map((j) => j.id);
  t.api['jobs.step']({ id: d, dir: 'up' });
  assert.deepEqual(order(), [a, d, b, c]);
  t.api['jobs.step']({ id: a, dir: 'down' });
  t.api['jobs.step']({ id: a, dir: 'down' });
  assert.deepEqual(order(), [d, b, c, a]);
  t.api['jobs.step']({ id: c, dir: 'up' });
  assert.deepEqual(order(), [b, c, d, a], 'tabla bütün olarak yer değiştirir');
});

test('Sipariş açılırken bitmiş veya kapanmış durum seçilirse üretim kaydı da tutulur; açık sipariş arşive kaldırılamaz', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }], { status: 'paketlendi' });
  assert.equal(t.get(id).status, 'paketlendi');
  assert.equal(t.item(id).produced_qty, 1);
  assert.equal(t.stock(t.siyah), 4900);
  assert.throws(() => t.order([{ product_id: t.vazo, qty: 1 }], { status: 'iptal' }), /başlangıç durumu/i);
  const b = t.order([{ product_id: t.vazo, qty: 1 }]);
  assert.throws(() => t.api['orders.archive']({ id: b, archived: true }), /Açık sipariş/);
  t.set(b, 'teslim');
  assert.equal(t.api['orders.archive']({ id: b, archived: true }).archived, 1);
});

test('Raporlar: geri alınan üretim tüketimden ve maliyetten düşer', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 1 }]);
  t.print(t.item(id).id, t.p1, 1, 100);
  assert.equal(t.api.dashboard().filament_today_g, 100);
  t.set(id, 'alindi');
  assert.equal(t.api.dashboard().filament_today_g, 0);
  t.set(id, 'iptal');
  const g = t.get(id);
  assert.equal(g.profit.profit_kurus === 0, true);
  assert.equal(t.api['reports.summary']({ from: '2000-01-01', to: '2999-12-31' }).lost_material_kurus, 0);
});

test('Basılırken iptal edilen siparişin işi, fire olunca veya bir tablası bitince sıraya dönmez', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 2 }]);
  const j = t.api['jobs.assign']({ item_id: t.item(id).id, printer_id: t.p1, qty: 2 });
  t.api['jobs.start']({ id: j.id });
  t.set(id, 'iptal');
  assert.equal(t.jobs().length, 1); // baskı sürüyor, sonucu yazılabilir
  t.api['jobs.waste']({ id: j.id, grams: 30, reason: t.api['production.defects']()[0].key });
  assert.equal(t.jobs().length, 0);
  assert.equal(t.api['printers.list']().find((p) => p.id === t.p1).status, 'bosta');
  assert.equal(t.get(id).profit.waste_kurus, TL(30));
  t.ledger();
  // Çok tablalı iş: biten tablanın filamenti yazılır, kalan tablalar basılmaz
  const fil = (index, grams) => ({ index, grams, grams0: grams, type: null, name: null, vendor: null, color: null, support: false });
  const plate = (index, grams) => ({ index, name: null, minutes: 30, minutes0: 30, total_g: grams, filaments: [fil(1, grams)], settings: {} });
  const set = t.api['products.save']({ name: 'Set', price_kurus: TL(100), filament_id: t.siyah, weight_g: 50, print_minutes: 60, packaging_kurus: 0,
    sliced: { file: null, picked: [1, 2], qty: 1, map: [{ index: 1, filament_id: t.siyah, role: 'ana' }], plates: [plate(1, 30), plate(2, 20)] } }).id;
  for (const deduct_stock of [true, false]) {
    const before = t.stock(t.siyah);
    const o = t.order([{ product_id: set, qty: 1 }]);
    const k = t.api['jobs.assign']({ item_id: t.item(o).id, printer_id: t.p1, qty: 1 });
    t.api['jobs.start']({ id: k.id });
    t.set(o, 'iptal');
    assert.equal(t.api['jobs.finish']({ id: k.id, grams: 31, minutes: 30, result: 'sorunsuz', deduct_stock }).status, 'iptal');
    assert.equal(t.jobs().length, 0);
    assert.equal(t.stock(t.siyah), before - (deduct_stock ? 31 : 0));
  }
  t.ledger();
});

test('Bir kısmı üretime geri alınan siparişin zaman çizelgesinde ne yapıldığı yazar', async () => {
  const t = await shop();
  const id = t.order([{ product_id: t.vazo, qty: 3 }]);
  t.print(t.item(id).id, t.p1, 2, 200);
  assert.equal(t.get(id).status, 'sirada');
  const g = t.api['orders.reopen']({ id, items: [{ id: t.item(id).id, qty: 1 }], mode: 'geri_al' });
  assert.equal(g.items[0].produced_qty, 1);
  assert.ok(g.history.some((h) => h.note === '1 adet üretime geri alındı, 100 g filament stoğa eklendi'));
});
