'use strict';
// Ürün barkodu (0.31.0): formdaki alan, kopyalama, okuyucuyla bulma ve etiket. Kodu ana süreç üretir (src/main/barcode.js).
L.barcode = (() => {
  const COLOR = { CRK: 'çok renkli', STD: 'renk seçilmemiş' };
  // Programın verdiği barkodun parçaları: [[kod, anlamı], …]; elle yazılmış başka biçimdeki barkodda null
  const parts = (code) => {
    const m = /^([A-Z0-9]{2,6})-([A-Z0-9]+)-([A-Z0-9]+)-(V\d{2,})-([A-Z0-9]{3})-((\d\d)(\d\d)(\d\d))-([A-Z0-9]{3})$/.exec(code || '');
    if (!m) return null;
    return [[m[1], 'firma'], [m[2], 'ürün'], [m[3], 'stok kodu'], [m[4], m[4] === 'V00' ? 'ürünün kendisi' : 'varyasyon'], [m[5], COLOR[m[5]] || 'renk'], [m[6], `giriş: ${m[7]}.${m[8]}.20${m[9]}`], [m[10], 'size özel ek']];
  };
  const chain = (code) => { const p = parts(code); return p ? p.map(([k, t]) => `<span><b>${L.esc(k)}</b> ${L.esc(t)}</span>`).join('') : ''; };
  const copyButton = (code, label = '') => `<button type="button" class="btn sm" data-code="${L.esc(code || '')}" title="Barkodu kopyala" aria-label="Barkodu kopyala">${L.icon('copy')}${label ? ` ${label}` : ''}</button>`;
  const copy = async (code) => {
    if (!code) { L.toast('Barkod, ürün kaydedilince verilir.', 'info'); return; }
    const ok = await L.copyText(code);
    L.toast(ok ? `Barkod kopyalandı: ${code}` : 'Kopyalanamadı.', ok ? 'success' : 'error', 2500);
  };
  // Formdaki kopyala düğmesi yanındaki kutuyu, listedeki kendi kodunu kopyalar
  const bind = (root) => root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-code]');
    if (!b) return;
    const box = b.parentElement.querySelector('input[data-barcode]');
    copy((box ? box.value : b.dataset.code).trim());
  });
  const input = (attrs, code, label = '') => `<input type="text" data-barcode ${attrs} value="${L.esc(code || '')}" maxlength="60" spellcheck="false" autocomplete="off" placeholder="Kaydedince otomatik verilir">${copyButton('', label)}`;

  // Klavye düzeni farklı okuyucu tireyi "*" yazabilir: yalnız harf ve rakam karşılaştırılır
  const key = (s) => String(s || '').toLocaleUpperCase('tr').normalize('NFD').replace(/[^A-Z0-9]/g, '');
  // Yazarak arama: kısa metinde barkodun yalnız tamamı eşleşir (hepsi firma adıyla başlar); services.js productsList ile aynı kural
  const has = (p, q) => { const k = key(q); const part = k.length >= 8 && /\d/.test(k); return !!k && [p, ...p.variants].some((x) => { const c = key(x.barcode); return c === k || (part && c.includes(k)); }); };
  // Okutulan barkod: { p, v } (v: varyasyon veya null); tam eşleşme yoksa null
  const find = (products, code) => {
    const k = key(code);
    if (k.length < 4) return null;
    for (const p of products) {
      const v = p.variants.find((x) => key(x.barcode) === k);
      if (v) return { p, v };
      if (key(p.barcode) === k) return { p, v: null };
    }
    return null;
  };

  const MAX_LABELS = 300;
  const labels = async (productId) => {
    const rows = await L.call('products.labels', { id: productId });
    const many = rows.length > 1;
    L.modal({
      title: 'Barkod etiketi',
      body: `<p class="muted small" style="margin-top:0">Etiket 94 × 44 mm. A4 kâğıda yan yana dizilir; etiket yazıcısında (100 × 50 mm) her etiket ayrı sayfadır.</p>
        ${L.pickList(rows.map((r, i) => ({ id: r.id, no: r.id ? i : '★', title: r.variant_name || r.name, sub: L.esc(r.barcode), checked: many ? !!r.id : true })), { qty: true })}`,
      onOpen: (root) => L.pickBind(root),
      actions: [{ label: 'Vazgeç' }, { label: `${L.icon('printer')} ${L.phone ? 'PDF hazırla' : 'Yazdır'}`, cls: 'primary', onClick: async (root) => {
        let picks;
        try { picks = L.pickRead(root); } catch (e) { L.toast(e.message, 'error'); return false; }
        if (!picks.length) { L.toast('En az bir etiket seçin.', 'error'); return false; }
        if (picks.reduce((a, x) => a + x.qty, 0) > MAX_LABELS) { L.toast(`Bir seferde en fazla ${MAX_LABELS} etiket yazdırılabilir.`, 'error'); return false; }
        const list = picks.flatMap((x) => Array(x.qty).fill(rows.find((r) => r.id === x.id)));
        await L.print.run(L.print.barcodeLabels(list), { filename: `Barkod-${rows[0].name}` });
        return true;
      } }],
    });
  };
  return { parts, chain, copyButton, copy, bind, input, key, has, find, labels };
})();
