'use strict';
// Ayrı bir ÖRNEK veritabanı oluşturur (gerçek veriye dokunmaz).
// Kullanım: node scripts/seed-demo.js <klasör>
const fs = require('fs');
const path = require('path');
const { Database } = require('../src/main/db');
const { createServices, today, addDays } = require('../src/main/services');

(async () => {
  const dir = process.argv[2];
  if (!dir) { console.error('Klasör belirtin.'); process.exit(1); }
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'lume.db');
  if (fs.existsSync(file)) { console.error('Bu klasörde zaten veritabanı var, üzerine yazılmadı.'); process.exit(1); }
  const db = await Database.open(file);
  const api = createServices(db);
  const TL = (x) => Math.round(x * 100);
  api['settings.set']({ business_phone: '0555 000 00 00', business_instagram: '@ornek_atolye', business_address: 'Örnek Mah. Atölye Sok. No:1 Kadıköy / İstanbul', labor_hour_kurus: TL(150), machine_hour_kurus: TL(4) });
  const [kasa, banka] = api['accounts.list']();
  api['transactions.add']({ kind: 'sermaye', amount_kurus: TL(5000), account_id: banka.id, note: 'Başlangıç sermayesi', tx_date: addDays(today(), -40) });
  const fil = {};
  for (const [name, mat, color, hex, price, g, brand, feature] of [
    ['PLA Siyah', 'PLA', 'Siyah', '#1f1f1f', 450, 2600, 'Elegoo'], ['PLA Beyaz', 'PLA', 'Beyaz', '#f5f5f5', 450, 1800, 'Elegoo'], ['PLA Silk Altın', 'PLA Silk', 'Altın', '#c9a24b', 620, 900, 'Elegoo', 'Silk'],
    ['PLA Matte Krem', 'PLA Matte', 'Krem', '#efe3d0', 520, 150, 'Elegoo', 'Mat'], ['PETG Şeffaf', 'PETG', 'Şeffaf', '#cfe8ef', 480, 1000, 'Esun'],
    // Aynı marka/türde birden çok renk: ürün formundaki renk seçimini denemek için
    ['Filamix PLA+ Kırmızı', 'PLA+', 'Kırmızı', '#c62828', 480, 1000, 'Filamix'], ['Filamix PLA+ Mavi', 'PLA+', 'Mavi', '#1e5bb8', 480, 800, 'Filamix'],
    ['Filamix PLA+ Yeşil', 'PLA+', 'Yeşil', '#2e7d32', 480, 650, 'Filamix'], ['Filamix PLA+ Gri Mat', 'PLA+', 'Gri', '#8a8d91', 510, 1000, 'Filamix', 'Mat'],
    ['Filamix PLA+ Turuncu', 'PLA+', 'Turuncu', '#ef6c00', 480, 0, 'Filamix'], ['Esun PLA+ Siyah', 'PLA+', 'Siyah', '#202020', 500, 1000, 'Esun'],
  ]) fil[name] = api['filaments.save']({ name, material: mat, brand, feature, color, color_hex: hex, price_kg_kurus: TL(price), initial_g: g, min_g: 250 });
  const cats = Object.fromEntries(api['categories.list']().map((c) => [c.name, c.id]));
  const P = (o) => api['products.save'](o);
  const p1 = P({ name: 'İsimli Anahtarlık', category_id: cats['Anahtarlık'], price_kurus: TL(120), filament_id: fil['PLA Siyah'].id, weight_g: 9, support_g: 0, waste_g: 2, print_minutes: 35, labor_minutes: 6, extras_kurus: TL(6), packaging_kurus: TL(5), personalized: 1, variants: [{ name: 'Siyah' }, { name: 'Beyaz', filament_id: fil['PLA Beyaz'].id }, { name: 'Altın', filament_id: fil['PLA Silk Altın'].id, price_kurus: TL(140) }] });
  const p2 = P({ name: 'Dalgalı Vazo', category_id: cats['Vazo'], price_kurus: TL(450), filament_id: fil['PLA Matte Krem'].id, weight_g: 145, support_g: 0, waste_g: 5, print_minutes: 380, labor_minutes: 10, packaging_kurus: TL(25), variants: [{ name: 'Krem' }, { name: 'Altın', filament_id: fil['PLA Silk Altın'].id, price_kurus: TL(520) }] });
  const p3 = P({ name: 'Mum Standı Seti', category_id: cats['Dekorasyon'], price_kurus: TL(380), filament_id: fil['PLA Silk Altın'].id, weight_g: 85, support_g: 12, waste_g: 4, print_minutes: 240, labor_minutes: 20, packaging_kurus: TL(20) });
  const p4 = P({ name: 'Mini Figür Boyama Seti', category_id: cats['Boyama Seti'], price_kurus: TL(260), filament_id: fil['PLA Beyaz'].id, weight_g: 60, support_g: 8, waste_g: 2, print_minutes: 200, labor_minutes: 15, extras_kurus: TL(35), packaging_kurus: TL(15) });
  const custs = [
    ['Elif', 'Kaya', '0532 111 22 33', 'elifkaya', 'İstanbul', 'Kadıköy'], ['Mert', 'Demir', '0541 222 33 44', 'mertdmr', 'Ankara', 'Çankaya'],
    ['Zeynep', 'Arslan', '0505 333 44 55', 'zeyneparslan', 'İzmir', 'Karşıyaka'], ['Can', 'Yıldız', '0530 444 55 66', 'canyildiz', 'Bursa', 'Nilüfer'],
  ];
  const orders = [
    [0, -20, [[p1, 0, 3], [p2, 0, 1]], 'teslim', 1], [1, -14, [[p3, null, 1]], 'teslim', 1], [2, -9, [[p2, 1, 2]], 'kargoda', 1],
    [3, -6, [[p4, null, 2], [p1, 2, 1]], 'paketlendi', 0.5], [0, -3, [[p1, 1, 5]], 'uretimde', 0.4], [1, -1, [[p3, null, 2]], 'sirada', 0],
    [2, 0, [[p1, 0, 2]], 'alindi', 0], [3, 0, [[p2, 0, 1], [p4, null, 1]], 'tasarim', 0.3],
  ];
  for (const [ci, day, items, status, payRatio] of orders) {
    const [fn, ln, ph, ig, city, dist] = custs[ci];
    const o = api['orders.create']({
      customer: { first_name: fn, last_name: ln, phone: ph, instagram: ig, city, district: dist, address: 'Örnek Cad. No:' + (ci + 3) },
      items: items.map(([p, vi, qty]) => ({ product_id: p.id, variant_id: vi === null ? null : p.variants[vi].id, qty })),
      shipping_kurus: TL(60), order_date: addDays(today(), day), due_date: addDays(today(), day + 5), note: ci === 0 && day === -3 ? 'İsimler: Ada, Ece, Su, Nil, Ela' : '',
    });
    const full = api['orders.get'](o.id);
    if (payRatio > 0) api['payments.add']({ order_id: o.id, amount_kurus: Math.round(full.total_kurus * payRatio), method: 'Havale/EFT', account_id: banka.id, paid_at: addDays(today(), day) });
    const flow = ['sirada', 'uretimde', 'paketlendi', 'kargoda', 'teslim'];
    const target = flow.indexOf(status);
    if (status === 'tasarim') api['orders.setStatus']({ id: o.id, status: 'tasarim' });
    for (let i = 0; i <= target; i++) {
      if (flow[i] === 'paketlendi') for (const it of full.items) api['orders.produce']({ item_id: it.id, qty: it.qty });
      if (flow[i] === 'kargoda') api['orders.updateInfo']({ id: o.id, ship: { name: full.ship_name, phone: full.ship_phone, city: full.ship_city, district: full.ship_district, address: full.ship_address }, cargo_company: 'Yurtiçi Kargo', tracking_no: '10' + (700000 + o.id), shipping_cost_kurus: TL(55), shipping_account_id: kasa.id, due_date: full.due_date });
      api['orders.setStatus']({ id: o.id, status: flow[i] });
    }
  }
  api['transactions.add']({ kind: 'gider', category: 'Filament alımı', amount_kurus: TL(2850), account_id: banka.id, tx_date: addDays(today(), -30), note: '6 makara' });
  api['transactions.add']({ kind: 'gider', category: 'Reklam', amount_kurus: TL(400), account_id: banka.id, tx_date: addDays(today(), -10), note: 'Instagram reklam' });
  api['transactions.add']({ kind: 'gider', category: 'Elektrik', amount_kurus: TL(320), account_id: kasa.id, tx_date: addDays(today(), -5) });
  api['transactions.add']({ kind: 'transfer', amount_kurus: TL(500), account_id: banka.id, to_account_id: kasa.id, tx_date: addDays(today(), -4), note: 'Bozdurma' });
  db.close();
  console.log('Örnek veritabanı oluşturuldu:', file);
})();
