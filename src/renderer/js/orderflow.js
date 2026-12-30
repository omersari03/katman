'use strict';
// Sipariş durumu ile üretim hattının birlikte değişmesi (0.33.0). Sipariş ekranı, Pano ve kargo penceresi ortak kullanır:
// durum üretim kaydını etkiliyorsa ne olacağı sorulur (kurallar: src/main/orderflow.js), etkilemiyorsa sorulmaz.
const itemNames = (list, qty) => list.map((i) => `${L.esc(i.name)}${i.variant_name ? ` · ${L.esc(i.variant_name)}` : ''} (${qty(i)})`).join(', ');
const total = (list, k) => list.reduce((a, i) => a + i[k], 0);
const flowBox = (html) => `<div class="note-box flow-box">${html}</div>`;
const flowCheck = (name, on, html) => `<label class="check"><input type="checkbox" name="${name}" ${on ? 'checked' : ''}><span>${html}</span></label>`;
const REOPEN_HELP = {
  geri_al: 'Üretim kaydı geri alınır: filament stoğa, raftan verilen ürün rafa döner.',
  yeniden: 'Harcanan filament fire yazılır; ürün yeniden basılmak üzere hatta döner.',
};

/**
 * plan: orders.flowPlan yanıtı. html pencereye konur, bind(kök) bağlar, read(kök) işlemin ek alanlarını verir
 * (eksik seçimde uyarı gösterip null döner). html boşsa sorulacak bir şey yoktur.
 */
L.flowPart = (plan, defects = []) => {
  const out = [];
  const say = [];
  const open = plan.open;
  if (plan.lost && plan.running.length) say.push(`${plan.running.map((r) => `"${L.esc(r.title)}" ${L.esc(r.printer)} yazıcısında`).join(', ')} hâlâ basılıyor. Baskı bitince üretim hattında "Bitir" deyin; filamenti zarara yazılır.`);
  if (open && plan.to !== 'uretimde' && plan.running.length) say.push(`${plan.running.map((r) => `"${L.esc(r.title)}" (${L.esc(r.printer)})`).join(', ')} baskısı başlatılmamış sayılır; filament düşmez.`);
  if (['alindi', 'tasarim'].includes(plan.to) && (plan.queued || plan.running.length)) say.push('Üretim hattındaki işler yazıcı sırasından kalkar, "Atanmayı bekleyenler" listesine döner.');
  if (plan.lost && plan.queued) say.push(`Yazıcı sırasındaki ${plan.queued} adet hattan kalkar.`);
  if (plan.from === 'teslim' && plan.to === 'kargoda') say.push('Teslim tarihi silinir.');
  if (plan.from === 'kargoda' && !plan.lost && plan.to !== 'teslim') say.push('Kargoya verilme tarihi silinir. Kargoya ödenen tutar kayıtlı kalır.');
  if (say.length) out.push(flowBox(say.join('<br>')));
  if (plan.finish.length) {
    const rack = total(plan.finish, 'rack_qty');
    out.push(flowBox(`<b>${total(plan.finish, 'left')} adet henüz üretilmedi:</b> ${itemNames(plan.finish, (i) => i.left)}. Kaydedince üretilmiş sayılır ve üretim hattından çıkar.
      ${rack ? flowCheck('from_rack', true, `Raftaki hazır üründen kullan (${rack} adet)`) : ''}
      ${plan.finish_grams > 0 ? flowCheck('deduct', true, 'Filament stoğundan düş <span class="muted" data-fg></span>') : ''}`));
  }
  if (plan.reopen.length) {
    out.push(`<div class="flow-box"><div class="section-title" style="margin-top:0">Hangileri yeniden üretilecek?</div>
      ${L.pickList(plan.reopen.map((i) => ({ id: i.item_id, title: `${i.name}${i.variant_name ? ` · ${i.variant_name}` : ''}`, sub: `Üretilmiş: ${i.produced_qty} / ${i.qty}${i.from_stock_qty ? ` (${i.from_stock_qty} raftan)` : ''}`, image: i.product_image, qty: i.produced_qty, checked: true })), { qty: true })}
      <div class="form-grid mt-s">${L.fieldHtml({ name: 'mode', label: 'Önceki üretim kaydı', type: 'select', options: [['geri_al', 'Yanlış işaretlendi, basılmadı'], ['yeniden', 'Basıldı ama yeniden basılacak']], help: REOPEN_HELP.geri_al })}
      ${L.fieldHtml({ name: 'reopen_reason', label: 'Yeniden basma nedeni', type: 'select', options: [['', '— Neden seçin —'], ...defects.map((d) => [d.key, d.label])], required: true })}</div></div>`);
  }
  if (plan.rack.length) out.push(flowBox(`${flowCheck('to_rack', false, `Üretilmiş ürünleri rafa koy: ${itemNames(plan.rack, (i) => i.qty)}`)}<div class="small muted">Ürün satılabilir hâlde elinizdeyse işaretleyin. Raf stoğuna girer, filamenti zarara yazılmaz.</div>`));
  return {
    html: out.join(''),
    bind: (root) => {
      const fg = L.$('[data-fg]', root);
      const rack = L.$('[name=from_rack]', root);
      if (fg) {
        const draw = () => { // hepsi raftan verilirse düşecek filament yoktur
          const g = plan.finish.reduce((a, i) => a + i.grams * (1 - (rack && rack.checked ? i.rack_qty : 0) / i.left), 0);
          fg.textContent = `(≈ ${L.grams(g)})`; fg.closest('label').hidden = g < 0.05;
        };
        if (rack) rack.addEventListener('change', draw);
        draw();
      }
      const mode = L.$('[name=mode]', root);
      if (mode) {
        const sync = () => { L.$('[name=reopen_reason]', root).closest('.field').hidden = mode.value !== 'yeniden'; L.$('small', mode.closest('.field')).textContent = REOPEN_HELP[mode.value]; };
        mode.onchange = sync;
        L.pickBind(root);
        sync();
      }
    },
    read: (root) => {
      const on = (n) => { const el = L.$(`[name=${n}]`, root); return el ? el.checked : undefined; };
      const extra = { from_rack: on('from_rack'), deduct: on('deduct'), to_rack: on('to_rack') };
      if (plan.reopen.length) {
        let items;
        try { items = L.pickRead(root); } catch (e) { L.toast(e.message, 'error'); return null; }
        if (!items.length) { L.toast('Yeniden üretilecek en az bir ürün işaretleyin.', 'error'); return null; }
        const mode = L.$('[name=mode]', root).value;
        const reason = L.$('[name=reopen_reason]', root).value;
        if (mode === 'yeniden' && !reason) { L.toast('Yeniden basma nedenini seçin.', 'error'); return null; }
        extra.reopen = { items, mode, reason: mode === 'yeniden' ? reason : null };
      }
      return extra;
    },
  };
};
// Sorulacakları hazırlar; basılan iş varken sipariş bitmiş sayılamaz, o zaman null döner
L.flowAsk = async (o, status = null) => {
  const plan = await L.call('orders.flowPlan', { id: o.id, status });
  if (plan.done && plan.running.length) {
    L.toast(`"${plan.running[0].title}" ${plan.running[0].printer} yazıcısında hâlâ basılıyor. Önce üretim hattında "Bitir" ya da "Fire" ile kapatın.`, 'error', 6000);
    return null;
  }
  return L.flowPart(plan, plan.reopen.length ? await L.call('production.defects') : []);
};
const waitingText = (o) => {
  const n = ['alindi', 'tasarim', 'sirada', 'uretimde'].includes(o.status) ? o.items.reduce((a, i) => a + i.qty - i.produced_qty - (i.line_qty || 0), 0) : 0;
  return n > 0 ? ` · ${n} adet üretim hattında atanmayı bekliyor` : '';
};

/** Siparişin durumunu değiştirir. quick: sorulacak bir şey yoksa pencere açılmaz (Pano) */
L.orderStatus = async (o, to, { note = '', quick = false, onDone = () => {} } = {}) => {
  if (to === 'kargoda' && o.status !== 'teslim') { await L.shipOrder(o, { note, onDone }); return; }
  const part = await L.flowAsk(o, to);
  if (!part) return;
  const save = async (extra, text) => {
    const fresh = await L.call('orders.setStatus', { id: o.id, status: to, note: text, ...extra });
    L.toast(`${o.order_no}: ${L.statusLabel(to)}${waitingText(fresh)}`, 'success', 3500);
    onDone(fresh);
  };
  if (quick && !part.html) { await save({}, note); return; }
  const lost = to === 'iptal' ? '<p class="muted small" style="margin-top:0">İptal edilen sipariş ciroya girmez ve yeniden açılamaz. Kargoya ödenen tutar ve harcanan filament raporda "İade/iptal zararı" olur. Alınan ödeme varsa "Para iadesi" ile ayrıca kaydedin.</p>' : '';
  const m = L.form({
    title: `${o.order_no} — ${L.statusLabel(to)}`, submit: 'Durumu değiştir', intro: lost + part.html,
    fields: [{ name: 'note', label: 'Açıklama (isteğe bağlı)', value: note }],
    onSubmit: async (v, root) => {
      const extra = part.read(root);
      if (!extra) return false;
      await save(extra, v.note);
      return true;
    },
  });
  part.bind(m.root);
};

/** Durumu değiştirmeden ürünü üretime geri alır. items: sipariş satırları */
L.orderReopen = async (o, items, onDone) => {
  const part = L.flowPart({ from: o.status, to: o.status, running: [], queued: 0, finish: [], rack: [], reopen: items.map((i) => ({ ...i, item_id: i.id })) }, await L.call('production.defects'));
  const m = L.form({
    title: items.length === 1 ? `Üretime geri al — ${items[0].name}` : `${o.order_no} — Üretime geri al`, submit: 'Üretime geri al', intro: part.html, fields: [],
    onSubmit: async (_, root) => {
      const extra = part.read(root);
      if (!extra) return false;
      const fresh = await L.call('orders.reopen', { id: o.id, ...extra.reopen });
      L.toast(`Üretime geri alındı${waitingText(fresh)}`, 'success', 3500);
      onDone(fresh);
      return true;
    },
  });
  part.bind(m.root);
};

/** Durumu ileri olduğu hâlde üretilmemiş görünen siparişi tamamlar */
L.orderSettle = async (o, onDone) => {
  const part = await L.flowAsk(o);
  if (!part) return;
  const m = L.form({
    title: `${o.order_no} — Üretildi say`, submit: 'Üretildi say', intro: part.html, fields: [],
    onSubmit: async (_, root) => {
      const { deduct, from_rack } = part.read(root);
      const fresh = await L.call('orders.settle', { id: o.id, deduct, from_rack });
      L.toast('Üretim kaydı tamamlandı.', 'success');
      onDone(fresh);
      return true;
    },
  });
  part.bind(m.root);
};
