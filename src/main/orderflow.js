'use strict';
// Sipariş durumu ile üretim hattı arasındaki bağ (0.33.0).
// Kural: "Sipariş alındı … Baskıda" durumundaki siparişin üretilecek ürünü vardır ve hatta görünür;
// "Üretim tamamlandı … Teslim edildi" durumundaki siparişin bütün ürünleri üretilmiştir ve hatta işi yoktur.
// Durum elle değişince üretim kaydı, üretim hattı değişince durum buna göre düzeltilir. "Beklemede" ikisiyle de çelişmez.
const { REASON } = require('./workshop');

const OPEN = ['alindi', 'tasarim', 'sirada', 'uretimde'];
const DONE = ['uretildi', 'son_islem', 'kalite', 'paketlendi', 'kargoda', 'teslim'];
const SHIPPED = ['kargoda', 'teslim'];
const LOST = ['iptal', 'iade'];
// Üretim hattı işlemlerinin durumu ilerletebildiği yerler. Hatta vermek ve başlatmak beklemedeki siparişi de yürütür.
const AUTO_FROM = {
  sirada: ['alindi', 'tasarim', 'beklemede', 'uretildi', 'son_islem', 'kalite', 'paketlendi'],
  uretimde: ['alindi', 'tasarim', 'sirada', 'beklemede', 'uretildi', 'son_islem', 'kalite', 'paketlendi'],
  uretildi: ['alindi', 'tasarim', 'sirada', 'uretimde'],
};
const AUTO = '(otomatik)';
const r1 = (x) => Math.round(x * 10) / 10;
const gr = (x) => `${String(r1(x)).replace('.', ',')} g`;

function createOrderFlow(db, ctx) {
  const { fail, str, nowTs, audit, settingsRaw, produceInTx, stockMoveInTx, stockQty, checkTransition, orderGet, rackToItem } = ctx;
  const orderOf = (id) => db.get('SELECT * FROM orders WHERE id=?', [id]) || fail('Sipariş bulunamadı.');
  const itemsOf = (id) => db.all('SELECT * FROM order_items WHERE order_id=? ORDER BY id', [id]);
  const jobsOf = (id, status, itemId = null) => db.all(`SELECT j.* FROM print_jobs j JOIN order_items oi ON oi.id=j.order_item_id
    WHERE oi.order_id=? AND j.status=? AND (? IS NULL OR oi.id=?) ORDER BY j.position, j.id`, [id, status, itemId, itemId]);
  const printerName = (id) => db.value('SELECT name FROM printers WHERE id=?', [id]);
  const pieces = (n) => `${n} adet`;

  // ------------------------------------------------------------ üretim hattından gelen otomatik durum
  function setStatus(o, to, note) {
    const ts = nowTs();
    db.run('UPDATE orders SET status=?, updated_at=? WHERE id=?', [to, ts, o.id]);
    db.run('INSERT INTO order_status_history(order_id, from_status, to_status, note, created_at) VALUES (?,?,?,?,?)', [o.id, o.status, to, `${note} ${AUTO}`, ts]);
    audit('siparis_durum_otomatik', 'orders', o.id, { from: o.status, to });
    return true;
  }
  function autoStatus(orderId, to, note) {
    const o = db.get('SELECT id, status FROM orders WHERE id=?', [orderId]);
    return !!o && AUTO_FROM[to].includes(o.status) && setStatus(o, to, note);
  }
  // Üretilen adet değişince: hepsi bittiyse "Üretim tamamlandı", bir kısmı bittiyse en az "Üretim sırasında"
  function syncProduced(orderId) {
    const s = db.get('SELECT SUM(produced_qty < qty) AS open, SUM(produced_qty) AS made FROM order_items WHERE order_id=?', [orderId]);
    if (!s.open) return autoStatus(orderId, 'uretildi', 'Tüm ürünlerin üretimi bitti');
    if (s.made > 0 && ['alindi', 'tasarim'].includes(orderOf(orderId).status)) return autoStatus(orderId, 'sirada', 'Üretimin bir kısmı bitti');
    return syncLine(orderId);
  }
  // Hattan iş çıkınca durum geriye de gider; yalnız otomatik konmuş durum değişir, elle seçilene dokunulmaz.
  function syncLine(orderId) {
    const o = orderOf(orderId);
    if (!['sirada', 'uretimde'].includes(o.status)) return false;
    // Çok tablalı işin tablaları arasında yazıcı boş kalsa da baskı sürüyordur
    if (jobsOf(orderId, 'basiyor').length || jobsOf(orderId, 'sirada').some((j) => ctx.production().platesDone(j) > 0)) return false;
    let from = null;
    for (const h of db.all('SELECT * FROM order_status_history WHERE order_id=? AND COALESCE(from_status,\'\')<>to_status ORDER BY id DESC', [orderId])) {
      if (!h.note || !h.note.endsWith(AUTO)) break;
      from = h.from_status;
    }
    if (!from) return false;
    const busy = jobsOf(orderId, 'sirada').length > 0 || itemsOf(orderId).some((i) => i.produced_qty > 0);
    if (busy) return o.status === 'uretimde' && setStatus(o, 'sirada', 'Yazıcıda basılan işi kalmadı');
    const back = OPEN.includes(from) || from === 'beklemede' ? from : 'sirada';
    return back !== o.status && setStatus(o, back, 'Üretim hattında işi kalmadı');
  }

  // ------------------------------------------------------------ üretim kaydını geri alma
  // Satırın üretim kayıtları, yeniden eskiye. Yazıcısı belli baskılar print_jobs'ta; yazıcı seçmeden girilen "Üretildi"
  // yalnız filament hareketidir, adedi notunun sonundadır ("… x3"). Geri alınanlar sondan düşülür.
  function records(it) {
    const list = db.all(`SELECT * FROM print_jobs WHERE order_item_id=? AND status='bitti' ORDER BY id DESC`, [it.id]).map((job) => ({
      job, qty: job.qty, at: job.finished_at || '',
      moves: db.all(`SELECT filament_id, SUM(grams) AS grams, SUM(cost_kurus) AS cost FROM filament_movements WHERE job_id=? AND order_item_id=? AND kind='tuketim' GROUP BY filament_id`, [job.id, it.id]),
    }));
    const stack = [];
    let last = null;
    for (const m of db.all(`SELECT * FROM filament_movements WHERE order_item_id=? AND job_id IS NULL AND kind='tuketim' ORDER BY id`, [it.id])) {
      const same = last && last.note === m.note && last.at === m.created_at && !last.fils.has(m.filament_id);
      if (!same) {
        const q = / x(\d+)$/.exec(m.note || '');
        last = { note: m.note, at: m.created_at, fils: new Set(), rec: null };
        if (m.grams < 0) { last.rec = { job: null, qty: q ? Number(q[1]) : it.qty, at: m.created_at, moves: [] }; stack.push(last.rec); }
        else for (let left = q ? Number(q[1]) : it.qty; left > 0 && stack.length;) { // geri alma satırı
          const top = stack[stack.length - 1];
          const n = Math.min(left, top.qty);
          top.moves = top.moves.map((x) => ({ ...x, grams: x.grams * (1 - n / top.qty), cost: x.cost * (1 - n / top.qty) }));
          top.qty -= n; left -= n;
          if (!top.qty) stack.pop();
        }
      }
      last.fils.add(m.filament_id);
      if (last.rec) last.rec.moves.push({ filament_id: m.filament_id, grams: m.grams, cost: m.cost_kurus });
    }
    return [...list, ...stack.reverse()].sort((a, b) => b.at.localeCompare(a.at));
  }
  const addMove = (filamentId, kind, grams, cost, refs, note) => db.run('INSERT INTO filament_movements(filament_id, kind, grams, cost_kurus, order_id, order_item_id, note, created_at, job_id) VALUES (?,?,?,?,?,?,?,?,?)',
    [filamentId, kind, grams, cost, refs.order_id || null, refs.item_id || null, note, nowTs(), refs.job_id || null]);
  // Tüketimi siparişten çıkarır (kendi alış değeriyle). to: 'stok' filament geri girer · 'fire' harcanmış kalır, fireye yazılır · 'raf' sipariş dışı tüketim olur
  function release(moves, ratio, refs, to, note, notes = {}) {
    let total = 0;
    for (const m of moves) {
      const g = r1(-m.grams * ratio);
      if (!(g > 0)) continue;
      const cost = Math.round(m.cost * ratio);
      addMove(m.filament_id, 'tuketim', g, -cost, refs, note);
      if (to === 'stok') db.run('UPDATE filaments SET stock_g = ROUND(stock_g + ?, 1), updated_at=? WHERE id=?', [g, nowTs(), m.filament_id]);
      else if (to === 'fire') addMove(m.filament_id, 'fire', -g, cost, refs, notes.fire);
      else addMove(m.filament_id, 'tuketim', -g, cost, {}, notes.raf);
      total += g;
    }
    return total;
  }
  function reopenItem(o, it, q, mode, reason) {
    const printed = it.produced_qty - it.from_stock_qty;
    const fromPrint = Math.min(q, printed);
    const fromRack = q - fromPrint;
    const again = mode === 'yeniden';
    let grams = 0;
    let left = fromPrint;
    let nth = 0;
    for (const r of records(it)) {
      if (left <= 0) break;
      const n = Math.min(left, r.qty);
      left -= n;
      nth += 1; // aynı anda geri alınan kayıtlar notundan ayrılır (records)
      const what = `${o.order_no} — ${it.name}: üretim kaydı geri alındı${nth > 1 ? ` (${nth}. kayıt)` : ''} x${n}`;
      grams += release(r.moves, n / r.qty, { order_id: o.id, item_id: it.id, job_id: r.job && r.job.id }, again ? 'fire' : 'stok', what,
        { fire: `${o.order_no} — ${it.name} x${n}: yeniden basılacak, ${REASON[reason] ? REASON[reason].label.toLocaleLowerCase('tr-TR') : 'neden yok'}` });
      if (r.job) ctx.production().undoJob(r.job, n, again ? reason : null);
    }
    if (fromRack && !again) stockMoveInTx(it.product_id, it.variant_id, 'iade', fromRack, { order_id: o.id, order_item_id: it.id }, `${o.order_no} — üretime geri alındı, rafa döndü`);
    db.run('UPDATE order_items SET produced_qty = produced_qty - ?, from_stock_qty = from_stock_qty - ? WHERE id=?', [q, fromRack, it.id]);
    return grams;
  }
  // picks: [{ id, qty }]; verilmezse üretilmiş bütün ürünler. Döner: durum geçmişine yazılacak açıklama
  function reopenItems(o, { items = null, mode = 'geri_al', reason = null } = {}) {
    if (!['geri_al', 'yeniden'].includes(mode)) fail('Üretim kaydının ne olacağını seçin.');
    if (mode === 'yeniden' && !REASON[str(reason)]) fail('Yeniden basma nedenini seçin.');
    const all = itemsOf(o.id);
    const picks = Array.isArray(items) ? items : all.filter((i) => i.produced_qty > 0).map((i) => ({ id: i.id, qty: i.produced_qty }));
    if (!picks.length) fail('Üretime geri alınacak en az bir ürün seçin.');
    let qty = 0; let grams = 0;
    for (const p of picks) {
      const it = all.find((x) => x.id === Number(p.id)) || fail('Sipariş satırı bulunamadı.');
      const q = Number(p.qty);
      if (!Number.isInteger(q) || q <= 0) fail('Adet geçersiz.');
      if (q > it.produced_qty) fail(`${it.name}: en fazla ${it.produced_qty} adet üretime geri alınabilir.`);
      grams += reopenItem(o, it, q, mode, str(reason));
      qty += q;
    }
    audit('uretim_geri_al', 'orders', o.id, { items: picks, mode, reason: str(reason) || undefined, grams: r1(grams) });
    return `${pieces(qty)} üretime geri alındı${grams > 0 ? mode === 'yeniden' ? `, harcanan ${gr(grams)} fire yazıldı` : `, ${gr(grams)} filament stoğa eklendi` : ''}`;
  }
  // Durum aynı kalsa da ne yapıldığı siparişin zaman çizelgesinde görünür
  const logSame = (o, text) => db.run('INSERT INTO order_status_history(order_id, from_status, to_status, note, created_at) VALUES (?,?,?,?,?)', [o.id, o.status, o.status, text, nowTs()]);
  // Durumu değiştirmeden seçilen ürünleri üretime geri alır (sipariş ekranındaki "Geri al")
  function orderReopen({ id, items, mode, reason }) {
    return db.tx(() => {
      const o = orderOf(id);
      if ([...LOST, ...SHIPPED].includes(o.status)) fail('Kargolanmış, teslim edilmiş veya iptal/iade edilmiş siparişin ürünü üretime geri alınamaz. Önce siparişin durumunu geri alın.');
      const text = reopenItems(o, { items, mode, reason });
      if (DONE.includes(o.status)) setStatus(o, 'sirada', text); else { logSame(o, text); syncLine(o.id); }
      return orderGet(o.id);
    });
  }

  // ------------------------------------------------------------ üretilmiş sayma
  // Sipariş ileri alınınca kalan adetler üretilmiş sayılır: sıradaki işler tahmini değerleriyle (kendi renkleriyle) biter,
  // hatta verilmemiş adet satırın tanımlı gramıyla kaydedilir. fromRack: raftaki hazır ürün önce kullanılır.
  function settle(o, { deduct = true, from_rack = false } = {}) {
    noRunning(o);
    const before = usedGrams(o.id);
    let made = 0; let rack = 0;
    for (const { id } of itemsOf(o.id)) {
      const fresh = () => db.get('SELECT * FROM order_items WHERE id=?', [id]);
      let it = fresh();
      const start = it.produced_qty;
      const ready = from_rack && it.product_id ? Math.max(0, stockQty(it.product_id, it.variant_id)) : 0;
      let print = Math.max(0, it.qty - start - ready); // raftan karşılanamayan adet; önce hattaki işler (kendi renkleriyle) sayılır
      for (const j of jobsOf(o.id, 'sirada', id)) {
        if (j.qty > print && !ctx.production().platesDone(j)) { ctx.production().dropJob(j); continue; }
        ctx.production().closeJob(j, deduct);
        print -= j.qty;
      }
      it = fresh();
      const take = Math.min(ready, it.qty - it.produced_qty);
      if (take > 0) { rackToItem(o, it, take); rack += take; it = fresh(); }
      if (it.qty > it.produced_qty) produceInTx(it, it.qty - it.produced_qty, null, { deduct });
      made += it.qty - start - Math.max(0, take);
    }
    if (!made && !rack) return '';
    const used = r1(usedGrams(o.id) - before);
    audit('uretildi_say', 'orders', o.id, { made, rack, grams: used });
    return [made ? `${pieces(made)} üretilmiş sayıldı${used > 0 ? `, ${gr(used)} filament stoktan düştü` : ''}` : '', rack ? `${pieces(rack)} raftan verildi` : ''].filter(Boolean).join(' · ');
  }
  const usedGrams = (id) => db.value(`SELECT COALESCE(SUM(-grams),0) FROM filament_movements WHERE order_id=? AND kind='tuketim'`, [id]);
  function noRunning(o) {
    const j = jobsOf(o.id, 'basiyor')[0];
    if (j) fail(`"${j.title}" ${printerName(j.printer_id)} yazıcısında hâlâ basılıyor. Önce üretim hattında "Bitir" ya da "Fire" ile kapatın.`);
  }
  // Durumu ileri olduğu hâlde üretilmemiş görünen (0.32.0 ve öncesinden kalan) siparişi düzeltir
  function orderSettle({ id, deduct, from_rack }) {
    return db.tx(() => {
      const o = orderOf(id);
      if (!DONE.includes(o.status)) fail('Bu işlem yalnız üretimi tamamlanmış durumdaki siparişte yapılır.');
      const text = settle(o, { deduct, from_rack }) || fail('Bu siparişte üretilmemiş ürün yok.');
      logSame(o, text);
      return orderGet(o.id);
    });
  }

  // ------------------------------------------------------------ iptal ve iade: ürünler rafa
  // Tablalarının yalnız bir kısmı üretilen satır hazır ürün değildir, rafa girmez
  const rackable = (o, to) => itemsOf(o.id).filter((i) => i.product_id && !i.plates).map((i) => ({
    item: i, made: i.produced_qty - i.from_stock_qty, back: i.from_stock_qty,
  })).filter((x) => x.made > 0 || (x.back > 0 && (to === 'iade' || o.status === 'kargoda')));
  function returnGoods(o, to, toRack) {
    // Gönderilmemiş siparişin raftan ayrılan ürünü zaten eldedir, sormadan döner
    if (to === 'iptal' && !SHIPPED.includes(o.status)) {
      for (const i of itemsOf(o.id).filter((x) => x.product_id && x.from_stock_qty > 0)) {
        stockMoveInTx(i.product_id, i.variant_id, 'iade', i.from_stock_qty, { order_id: o.id, order_item_id: i.id }, `${o.order_no} iptal edildi — rafa geri döndü`);
      }
    }
    if (!toRack) return '';
    let qty = 0;
    for (const { item: i, made, back } of rackable(o, to)) {
      const n = made + (to === 'iade' || SHIPPED.includes(o.status) ? back : 0);
      if (!n) continue;
      const why = to === 'iade' ? 'iade geldi' : 'iptal edildi';
      stockMoveInTx(i.product_id, i.variant_id, 'iade', n, { order_id: o.id, order_item_id: i.id }, `${o.order_no} ${why} — rafa eklendi`);
      // Ürün elde kaldı: harcanan filament bu siparişin zararı değil, raftaki ürünün üretimidir
      release(records(i).flatMap((r) => r.moves), 1, { order_id: o.id, item_id: i.id }, 'raf', `${o.order_no} — ${i.name} rafa eklendi`, { raf: `Raf ürünü: ${i.name} x${n} (${o.order_no} ${why})` });
      qty += n;
    }
    return qty ? `${pieces(qty)} rafa eklendi` : '';
  }

  // ------------------------------------------------------------ durum değişikliğinin üretime etkisi
  // o: eski durumdaki sipariş satırı; durum yazıldıktan sonra, aynı işlemin içinde çağrılır
  function apply(o, to, opts = {}) {
    const prod = ctx.production();
    if (DONE.includes(to)) return settle(o, opts);
    if (LOST.includes(to)) {
      const queued = jobsOf(o.id, 'sirada');
      queued.forEach((j) => prod.dropJob(j));
      return [queued.length ? 'Sıradaki işler hattan kaldırıldı' : '', returnGoods(o, to, !!opts.to_rack)].filter(Boolean).join(' · ');
    }
    if (!OPEN.includes(to)) return '';
    const out = [];
    if (to !== 'uretimde') {
      for (const j of jobsOf(o.id, 'basiyor')) { if (db.value('SELECT status FROM print_jobs WHERE id=?', [j.id]) === 'basiyor') { prod.unstartJob(j); out.push('Başlamış baskı geri alındı'); } }
    }
    if (['alindi', 'tasarim'].includes(to)) {
      const queued = jobsOf(o.id, 'sirada');
      queued.forEach((j) => prod.dropJob(j));
      if (queued.length) out.push('Hattaki işler "Atanmayı bekleyenler"e döndü');
    }
    if (itemsOf(o.id).every((i) => i.produced_qty >= i.qty)) out.push(reopenItems(o, opts.reopen || {}));
    return [...new Set(out)].join(' · ');
  }
  // Pencerede sorulacaklar: bu duruma geçince üretim kaydında ne değişecek?
  function flowPlan({ id, status = null }) {
    const o = orderOf(id);
    const to = status || o.status;
    if (status && status !== o.status) checkTransition(o.status, status);
    const row = (i) => ({ item_id: i.id, name: i.name, variant_name: i.variant_name, qty: i.qty, produced_qty: i.produced_qty, from_stock_qty: i.from_stock_qty, left: i.qty - i.produced_qty });
    const items = itemsOf(o.id);
    const queued = jobsOf(o.id, 'sirada');
    const open = items.filter((i) => i.produced_qty < i.qty);
    const finish = DONE.includes(to) ? open : [];
    const tracked = settingsRaw().stock_tracking === '1';
    const gramsLeft = (i) => { // hattaki işler kendi gramıyla, kalanı satırın gramıyla
      const jobs = queued.filter((j) => j.order_item_id === i.id);
      return tracked ? r1((i.qty - i.produced_qty - jobs.reduce((a, j) => a + j.qty, 0)) * i.weight_g + jobs.reduce((a, j) => a + ctx.production().leftGrams(j), 0)) : 0;
    };
    const shelf = new Map(); // ürün/varyasyon → raftan henüz ayrılmamış adet
    const fromRack = (i) => {
      if (!i.product_id) return 0;
      const key = `${i.product_id}/${i.variant_id || ''}`;
      const have = shelf.has(key) ? shelf.get(key) : Math.max(0, stockQty(i.product_id, i.variant_id));
      const n = Math.min(i.qty - i.produced_qty, have);
      shelf.set(key, have - n);
      return n;
    };
    const again = OPEN.includes(to) && !open.length ? items : [];
    const images = new Map(again.length ? orderGet(o.id).items.map((i) => [i.id, i.product_image]) : []);
    return {
      from: o.status, to, open: OPEN.includes(to), done: DONE.includes(to), lost: LOST.includes(to),
      running: jobsOf(o.id, 'basiyor').map((j) => ({ title: j.title, printer: printerName(j.printer_id) })),
      queued: queued.reduce((a, j) => a + j.qty, 0),
      reopen: again.map((i) => ({ ...row(i), product_image: images.get(i.id) })),
      finish: finish.map((i) => ({ ...row(i), grams: gramsLeft(i), rack_qty: fromRack(i) })),
      finish_grams: r1(finish.reduce((a, i) => a + gramsLeft(i), 0)),
      rack: LOST.includes(to) ? rackable(o, to).map((x) => ({ item_id: x.item.id, name: x.item.name, qty: x.made + (to === 'iade' || SHIPPED.includes(o.status) ? x.back : 0) })).filter((x) => x.qty > 0) : [],
    };
  }
  // Durum ile üretim kaydı çelişiyor mu (0.32.0 ve öncesinden kalan kayıtlar)
  function mismatch(o, items) {
    const open = items.some((i) => i.produced_qty < i.qty);
    return OPEN.includes(o.status) && items.length && !open ? 'uretilmis' : DONE.includes(o.status) && open ? 'uretilmemis' : null;
  }
  // Bu siparişler üretim hattında çıkmaz; üretim sayfasında söylenir ve sipariş ekranından düzeltilir
  const mismatched = () => db.all(`SELECT o.id, o.order_no, o.ship_name, o.status, SUM(oi.qty - oi.produced_qty) AS open_qty FROM orders o JOIN order_items oi ON oi.order_id=o.id
    WHERE o.archived=0 AND o.status IN (${[...OPEN, ...DONE].map((s) => `'${s}'`).join(',')}) GROUP BY o.id
    HAVING (o.status IN (${OPEN.map((s) => `'${s}'`).join(',')})) = (SUM(oi.produced_qty < oi.qty) = 0) ORDER BY o.id DESC`)
    .map((o) => ({ ...o, kind: OPEN.includes(o.status) ? 'uretilmis' : 'uretilmemis' }));

  return { autoStatus, syncProduced, syncLine, apply, mismatch, mismatched, read: { 'orders.flowPlan': flowPlan }, write: { 'orders.reopen': orderReopen, 'orders.settle': orderSettle } };
}

module.exports = { createOrderFlow, OPEN, DONE };
