'use strict';
// Ürün dosyasını Bambu Studio'da açma ve orada kaydedilen projeyi ürüne alma (0.30.0). Yalnız bilgisayarda; telefonda düğme çıkmaz.
// Açılan, programdaki dosyanın kopyasıdır (slicerview.js): Bambu Studio'da ne yapılırsa yapılsın, kullanıcı onaylamadan ürün değişmez.
L.bambu = (() => {
  const on = () => !L.phone && !!(L.state.info && L.state.info.bambu);
  const button = (attrs, name = '') => (on() ? `<button type="button" class="btn sm" ${attrs} title="Dosyayı indirmeden Bambu Studio'nun hazırlık alanında açar"${name ? ` aria-label="${L.esc(name)}: Bambu Studio'da aç"` : ''}>${L.icon('open')} Bambu'da aç</button>` : '');

  // files: [{ file, name }]; hepsi tek pencerede açılır
  const open = async (files, { productId = null, button: b = null } = {}) => {
    if (b) b.disabled = true;
    try {
      const r = await L.sys('sys.bambuOpen', { files: files.map(({ file, name }) => ({ file, name })), product_id: productId });
      L.toast(`Bambu Studio açılıyor: ${files.length > 1 ? `${files.length} dosya` : files[0].name}. Pencerenin gelmesi yarım dakikayı bulabilir.`, 'success', 6000);
      if (r.heavy_mb) L.toast(`Bu model çok ayrıntılı (${r.heavy_mb} MB). Bambu Studio belleği doldurup bilgisayarı yavaşlatabilir: dilimlemeden önce modele sağ tıklayıp "Modeli Basitleştir" deyin.`, 'warn', 15000);
      if (b) await new Promise((r) => { setTimeout(r, 4000); }); // çift tıklama ikinci pencere açmasın
    } finally { if (b) b.disabled = false; }
  };
  // Üretim hattındaki iş: ürünün dosyaları. Modeller birlikte, projeler ve dilimlenmiş dosyalar tek tek açılır
  const openProduct = async (productId, variantId = null, b = null) => {
    const p = await L.call('products.get', productId);
    const files = L.productFiles(p, (p.variants.find((v) => v.id === variantId) || {}).plate);
    if (!files.length) { L.toast('Bu ürüne dosya eklenmemiş.', 'error'); return; }
    const model = (f) => /\.(stl|step|stp)$/i.test(f.file);
    const models = files.filter(model);
    const sets = [...files.filter((f) => !model(f)).map((f) => [f]), ...(models.length ? [models] : [])];
    if (sets.length === 1) { await open(sets[0], { productId, button: b }); return; }
    const m = L.modal({
      title: 'Hangi dosya açılsın?',
      body: `<div class="open-list">${sets.map((s, i) => `<button type="button" class="btn" data-open="${i}">${L.icon(s.length > 1 ? 'layers' : 'file')} <span>${L.esc(s.length > 1 ? `${s.length} model birlikte: ${s.map((f) => f.name).join(', ')}` : s[0].name)}</span></button>`).join('')}</div>`,
      actions: [{ label: 'Vazgeç' }],
    });
    L.$$('[data-open]', m.root).forEach((x) => { x.onclick = () => { const s = sets[Number(x.dataset.open)]; m.close(); return open(s, { productId }); }; });
  };

  // ---- kaydedilen projeyi ürüne alma. Program penceresi her öne geldiğinde bakılır.
  const held = new Set(); // şu an sorulan veya açık formda kaydedilmeyi bekleyen kayıtlar
  const productOf = async (c) => {
    const get = (id) => L.call('products.get', id, { quiet: true }).catch(() => null); // ürün silinmiş olabilir
    const p = c.product_id ? await get(c.product_id) : null;
    if (p) return p;
    const [first] = await L.call('products.byFile', { files: c.files }, { quiet: true });
    return first ? get(first.id) : null;
  };
  // Kayıtlı ürüne doğrudan yazar; kullanıcının karar vermesi gerekiyorsa false döner
  const swap = async (c, p0) => {
    const filaments = await L.call('filaments.list', { includeInactive: true });
    const r = await L.sys('sys.fileImport', { path: c.path, filament_id: p0.filament_id, small: true, job: L.uuid() });
    for (let i = 0, p = p0; i < 4 && p; i++) {
      const n = L.fileSwap(p, c, r, filaments);
      if (!n) return false;
      await L.plateImages(n.sliced.plates);
      const s = await L.call('products.calc', { id: p.id, stamp: p.updated_at, sliced: n.sliced, ...(n.stl_parts.length ? { stl_parts: n.stl_parts } : {}), fields: n.fields });
      if (!s.stale) {
        if (n.job) L.calc.group(p.id).adopt(p, [{ ...n.job, tell: true }]);
        L.toast(`${p.name}: dosya güncellendi.${n.job ? ' Gram ve süre arka planda hesaplanıyor.' : ''}`, 'success', 6000);
        L.refresh();
        return true;
      }
      p = await L.call('products.get', p.id);
    }
    throw new Error('Ürün bu sırada başka yerden değiştirildi. Dosya alınamadı, yeniden deneyin.');
  };
  const ask = async (c) => {
    const key = `${c.id}|${c.name}|${c.hash}`;
    if (held.has(key)) return;
    const f = L.state.productForm;
    const top = L.$$('.modal-back .modal').pop();
    if (f && top !== f.root) return; // formun üstünde başka pencere açık; kapanınca yeniden bakılır
    const form = f && ((c.product_id && f.id === c.product_id) || f.has(c.files)) ? f : null;
    const p = form ? null : await productOf(c);
    if (!form && !p) return; // ürün silinmiş veya hiç kaydedilmemiş
    held.add(key);
    const settle = (accept) => { held.delete(key); return accept === null ? null : L.sys('sys.bambuSettle', { id: c.id, name: c.name, hash: c.hash, accept }, { quiet: true }); };
    // Ürün form üzerinden değişiyorsa kayıt, ürün kaydedilince kesinleşir; kaydedilmeden kapatılırsa yeniden sorulur
    const formDone = (saved) => { settle(saved || null); };
    const yes = await L.confirm(c.own ? `"${c.name}" Bambu Studio'da değişti. Üründeki dosya güncellensin mi?` : `"${c.name}" Bambu Studio'da kaydedildi. Ürüne eklensin mi?`, {
      title: p ? p.name : c.own ? 'Dosya değişti' : 'Yeni proje', ok: c.own ? 'Evet, güncelle' : 'Evet, ekle', no: 'Hayır',
      detail: c.own ? 'Gram ve süre yeni dosyadan hesaplanır; fiyat ve filament seçimleri korunur. Hayır derseniz ürün olduğu gibi kalır.' : 'Hayır derseniz ürün olduğu gibi kalır.',
    });
    if (yes === null) return; // yanıtlanmadan kapatıldı: program yeniden açılınca sorulur
    if (!yes) { await settle(false); return; }
    if (form) { await form.take(c, formDone); return; }
    try {
      if (c.own && await swap(c, p)) { await settle(true); return; }
    } catch (e) { if (!(e instanceof L.Handled)) L.toast(e.message, 'error', 6000); return; } // aynı kayıt bu oturumda yeniden sorulmaz
    await L.editProduct(p.id, () => L.refresh());
    await L.state.productForm.take(c, formDone);
  };
  let looking = null;
  const look = async () => { for (const c of await L.sys('sys.bambuChanges', {}, { quiet: true })) await ask(c); };
  const check = () => { if (on() && !looking) looking = look().catch((e) => console.error(e)).finally(() => { looking = null; }); return looking; };
  return { button, open, openProduct, check };
})();
