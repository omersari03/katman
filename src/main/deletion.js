'use strict';
// Kalıcı silme. Kural: bir kayıt başka bir kayıtta kullanıldıysa (sipariş, ödeme, stok hareketi, üretim…) silinmez;
// geçmiş siparişlerin, raporların ve stoğun hesabı bozulmasın diye. Engel varsa nedenleri ve varsa alternatif
// ("Pasife al", "İptal et + arşivle") söylenir. Her silme tek işlemdir ve denetim kaydına yazılır.
// Silmeden hemen önceki yedek main.js'de alınır ('*.delete' çağrılarında önce '*.deleteCheck', sonra yedek, sonra silme).

function createDeletion(db, ctx) {
  const { fail, audit } = ctx;
  const n = (sql, params) => Number(db.value(sql, params)) || 0;
  const result = (entity, row, label, reasons, alternative = null) => ({
    entity, id: row.id, label, ok: reasons.length === 0, reasons, alternative,
  });
  const must = (row, msg) => row || fail(msg);

  // ------------------------------------------------------------ filament
  // Ek renk / destek malzemesi olarak kullanım JSON alanlarında durur (0.21.0): silinirse o iş bir daha bitirilemezdi
  const inJson = (table, cols, id) => {
    const hit = cols.map((c) => `${c} LIKE ? OR ${c} LIKE ?`).join(' OR ');
    return n(`SELECT COUNT(*) FROM ${table} WHERE (${table === 'products' ? '' : 'filament_id IS NOT ? AND '}(${hit}))`,
      [...(table === 'products' ? [] : [id]), ...cols.flatMap(() => [`%"filament_id":${Number(id)},%`, `%"filament_id":${Number(id)}}%`])]);
  };
  function filamentCheck({ id }) {
    const f = must(db.get('SELECT * FROM filaments WHERE id=?', [id]), 'Filament bulunamadı.');
    const r = [];
    const used = n(`SELECT COUNT(*) FROM filament_movements WHERE filament_id=? AND (kind NOT IN ('giris','duzeltme') OR order_id IS NOT NULL OR job_id IS NOT NULL)`, [id]);
    if (used) r.push(`${used} üretim/fire/tüketim hareketinde kullanılmış.`);
    const prod = n('SELECT COUNT(*) FROM products WHERE filament_id=?', [id]) + n('SELECT COUNT(DISTINCT product_id) FROM product_variants WHERE filament_id=?', [id]);
    if (prod) r.push(`${prod} üründe (veya ürün seçeneğinde) seçili.`);
    const extra = inJson('products', ['materials', 'stl_parts'], id)
      + db.all('SELECT materials FROM product_variants WHERE materials IS NOT NULL').filter((v) => JSON.parse(v.materials).some((x) => Number(x) === Number(id))).length;
    if (extra) r.push(`${extra} üründe (veya ürün seçeneğinde) ek renk / destek malzemesi olarak seçili.`);
    const items = n('SELECT COUNT(*) FROM order_items WHERE filament_id=?', [id]) + inJson('order_items', ['materials'], id);
    if (items) r.push(`${items} sipariş satırında kullanılmış.`);
    const printers = n('SELECT COUNT(*) FROM printers WHERE filament_id=?', [id]);
    if (printers) r.push(`${printers} yazıcıda takılı filament olarak seçili.`);
    const jobs = n('SELECT COUNT(*) FROM print_jobs WHERE filament_id=?', [id]) + inJson('print_jobs', ['materials', 'plates'], id);
    if (jobs) r.push(`${jobs} üretim işinde kullanılmış.`);
    return result('filament', f, f.name, r, r.length ? (f.active ? 'Pasife alırsanız listelerden gizlenir, geçmiş kayıtlar korunur.' : 'Filament zaten pasif; listelerde görünmez.') : null);
  }
  function filamentDelete({ id }) {
    return db.tx(() => {
      const c = filamentCheck({ id });
      if (!c.ok) fail(`"${c.label}" silinemez: ${c.reasons.join(' ')}`);
      const moves = n('SELECT COUNT(*) FROM filament_movements WHERE filament_id=?', [id]);
      db.run('DELETE FROM filament_movements WHERE filament_id=?', [id]);
      db.run('DELETE FROM filaments WHERE id=?', [id]);
      audit('filament_sil', 'filaments', id, { name: c.label, movements: moves });
      return { deleted: true, label: c.label };
    });
  }

  // ------------------------------------------------------------ müşteri
  function customerCheck({ id }) {
    const c = must(db.get('SELECT * FROM customers WHERE id=?', [id]), 'Müşteri bulunamadı.');
    const r = [];
    const orders = n('SELECT COUNT(*) FROM orders WHERE customer_id=?', [id]);
    if (orders) r.push(`${orders} siparişi var (arşivdekiler dahil).`);
    return result('customer', c, c.name, r, r.length ? 'Siparişi olan müşteri silinmez; siparişlerin alıcı ve adres bilgisi bu kayda bağlı.' : null);
  }
  function customerDelete({ id }) {
    return db.tx(() => {
      const c = customerCheck({ id });
      if (!c.ok) fail(`"${c.label}" silinemez: ${c.reasons.join(' ')}`);
      db.run('DELETE FROM customers WHERE id=?', [id]);
      audit('musteri_sil', 'customers', id, { name: c.label });
      return { deleted: true, label: c.label };
    });
  }

  // ------------------------------------------------------------ sipariş (yanlış açılan)
  function orderCheck({ id }) {
    const o = must(db.get('SELECT * FROM orders WHERE id=?', [id]), 'Sipariş bulunamadı.');
    const r = [];
    const pays = n('SELECT COUNT(*) FROM payments WHERE order_id=?', [id]);
    if (pays) r.push(`${pays} ödeme kaydı var (iptal edilmiş olsa bile kasa izi kalır).`);
    const tx = n('SELECT COUNT(*) FROM transactions WHERE order_id=?', [id]);
    if (tx || o.shipping_tx_id) r.push('Kargo ücreti kasadan düşülmüş.');
    const produced = n('SELECT COALESCE(SUM(produced_qty),0) FROM order_items WHERE order_id=?', [id]);
    if (produced) r.push(`${produced} adet üretim kaydı var.`);
    const moves = n('SELECT COUNT(*) FROM filament_movements WHERE order_id=?', [id]);
    if (moves) r.push(`${moves} filament (üretim/fire) hareketi var.`);
    const jobs = n('SELECT COUNT(*) FROM print_jobs j JOIN order_items oi ON oi.id=j.order_item_id WHERE oi.order_id=?', [id]);
    if (jobs) r.push(`${jobs} üretim hattı işi var (sıradakileri önce hattan çıkarın).`);
    return result('order', o, o.order_no, r, r.length ? 'Bu siparişi "İptal edildi" durumuna alıp arşivleyebilirsiniz; kayıtlar korunur.' : null);
  }
  function orderDelete({ id }) {
    return db.tx(() => {
      const c = orderCheck({ id });
      if (!c.ok) fail(`${c.label} silinemez: ${c.reasons.join(' ')}`);
      const o = db.get('SELECT order_no, customer_id, total_kurus FROM orders WHERE id=?', [id]);
      db.run('DELETE FROM order_status_history WHERE order_id=?', [id]);
      db.run('DELETE FROM order_items WHERE order_id=?', [id]);
      db.run('DELETE FROM orders WHERE id=?', [id]);
      audit('siparis_sil', 'orders', id, o);
      return { deleted: true, label: c.label };
    });
  }

  // ------------------------------------------------------------ ürün
  function productCheck({ id }) {
    const p = must(db.get('SELECT * FROM products WHERE id=?', [id]), 'Ürün bulunamadı.');
    const r = [];
    const items = n('SELECT COUNT(*) FROM order_items WHERE product_id=?', [id]);
    if (items) r.push(`${items} sipariş satırında kullanılmış.`);
    const jobs = n('SELECT COUNT(*) FROM print_jobs WHERE product_id=?', [id]);
    if (jobs) r.push(`${jobs} üretim işinde kullanılmış.`);
    return result('product', p, p.name, r, r.length ? (p.active ? 'Pasife alırsanız katalogda görünmez, geçmiş siparişler korunur.' : 'Ürün zaten pasif.') : null);
  }
  function productDelete({ id }) {
    return db.tx(() => {
      const c = productCheck({ id });
      if (!c.ok) fail(`"${c.label}" silinemez: ${c.reasons.join(' ')}`);
      db.run('DELETE FROM product_cost_history WHERE product_id=?', [id]);
      db.run('DELETE FROM product_variants WHERE product_id=?', [id]);
      db.run('DELETE FROM products WHERE id=?', [id]);
      audit('urun_sil', 'products', id, { name: c.label });
      return { deleted: true, label: c.label };
    });
  }

  // ------------------------------------------------------------ yazıcılarım
  function printerCheck({ id }) {
    const p = must(db.get('SELECT * FROM printers WHERE id=?', [id]), 'Yazıcı bulunamadı.');
    const r = [];
    const jobs = n('SELECT COUNT(*) FROM print_jobs WHERE printer_id=?', [id]);
    if (jobs) r.push(`${jobs} üretim işi kaydı var (sıradaki, basılan veya geçmiş).`);
    return result('printer', p, p.name, r, r.length ? 'Yazıcıyı düzenleyip "Kullanımda" işaretini kaldırırsanız üretim hattında görünmez, geçmişi korunur.' : null);
  }
  function printerDelete({ id }) {
    return db.tx(() => {
      const c = printerCheck({ id });
      if (!c.ok) fail(`"${c.label}" silinemez: ${c.reasons.join(' ')}`);
      // Ürünlerde yalnızca güç bilgisini doldurmak için seçili; ürünün kendi güç değeri korunur.
      const products = n('SELECT COUNT(*) FROM products WHERE printer_id=?', [id]);
      db.run('UPDATE products SET printer_id=NULL WHERE printer_id=?', [id]);
      // Kalibrasyon yazıcıya özeldir: yazıcı silinince değerler durur ama hiçbir yazıcıda kullanılmaz
      db.run('UPDATE filaments SET calib_printer_id=NULL WHERE calib_printer_id=?', [id]);
      db.run('DELETE FROM printers WHERE id=?', [id]);
      audit('yazici_sil', 'printers', id, { name: c.label, products_cleared: products });
      return { deleted: true, label: c.label, products_cleared: products };
    });
  }

  // ------------------------------------------------------------ yazıcı kataloğu
  function catalogCheck({ id }) {
    const m = must(db.get('SELECT * FROM printer_catalog WHERE id=?', [id]), 'Katalog kaydı bulunamadı.');
    const r = [];
    const printers = n('SELECT COUNT(*) FROM printers WHERE catalog_id=?', [id]);
    if (printers) r.push(`${printers} yazıcınız bu modele bağlı.`);
    return result('catalog', m, `${m.brand} ${m.model}`, r, null);
  }
  function catalogDelete({ id }) {
    return db.tx(() => {
      const c = catalogCheck({ id });
      if (!c.ok) fail(`"${c.label}" silinemez: ${c.reasons.join(' ')}`);
      db.run('DELETE FROM printer_catalog WHERE id=?', [id]);
      audit('katalog_sil', 'printer_catalog', id, { label: c.label });
      return { deleted: true, label: c.label };
    });
  }

  return {
    read: {
      'filaments.deleteCheck': filamentCheck,
      'customers.deleteCheck': customerCheck,
      'orders.deleteCheck': orderCheck,
      'products.deleteCheck': productCheck,
      'printers.deleteCheck': printerCheck,
      'printerCatalog.deleteCheck': catalogCheck,
    },
    write: {
      'filaments.delete': filamentDelete,
      'customers.delete': customerDelete,
      'orders.delete': orderDelete,
      'products.delete': productDelete,
      'printers.delete': printerDelete,
      'printerCatalog.delete': catalogDelete,
    },
  };
}

module.exports = { createDeletion };
