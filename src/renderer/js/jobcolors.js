'use strict';
// Baskı renkleri (0.32.0): "Ata", "Elle iş ekle", "Bitir", "Fire" ve siparişteki "Üretildi" pencerelerinde ortak liste.
// Her satır bir ürünün bir rengidir; kendi rengiyle dolu gelir. Stok burada seçili filamentten düşer, ürünün rengi değişmez.
const COLOR_ROLE = { ana: 'Ana renk', renk: 'Ek renk', destek: 'Destek' };

// Seçilen tablaların renkleri tek listede; aynı renk toplanır (per: bir takımdan çıkan ürün)
L.mergeColors = (plates, per = 1) => {
  const by = new Map();
  for (const c of plates.flatMap((p) => p.colors)) by.set(c.key, { ...c, grams: (by.has(c.key) ? by.get(c.key).grams : 0) + c.grams / per });
  return [...by.values()];
};

/**
 * after: listenin altına ekleneceği form alanının adı. unit(gram): satırın sağındaki gram yazısı.
 * draw([{ id, title, colors }]) listeyi çizer (yapılmış seçimler korunur), read() yalnız değiştirilenleri verir.
 */
L.colorBox = (root, after, filaments, { title, unit }) => {
  const host = document.createElement('div');
  host.className = 'c12 color-box';
  L.$(`[name=${after}]`, root).closest('.field').after(host);
  const list = filaments.filter((f) => f.active).sort(L.filamentSort);
  const chosen = new Map(); // satır → seçilen filament
  let rows = [];
  const paint = (r, el) => {
    const f = filaments.find((x) => x.id === Number(L.$('select', el).value));
    L.$('.swatch', el).style.background = (f && f.color_hex) || (f ? '#ddd' : r.c.color_hex) || '#ddd';
    const own = r.c.own_name || (r.c.filament_id ? r.c.name : null);
    const same = Number(L.$('select', el).value) === (r.c.own_id || r.c.filament_id);
    const note = L.$('[data-own]', el);
    note.hidden = !own || same;
    note.textContent = own && !same ? `Ürünün tanımlı rengi: ${own}` : '';
  };
  const draw = (groups) => {
    rows = groups.flatMap((g) => g.colors.map((c) => ({ g, c, id: `${g.id}/${c.key}`,
      label: [groups.length > 1 ? g.title : '', g.colors.length > 1 ? COLOR_ROLE[c.role] : ''].filter(Boolean).join(' · ') || 'Renk' })));
    host.hidden = !rows.length;
    host.innerHTML = rows.length ? `<div class="section-title" style="margin:4px 0 8px">${L.esc(title)}</div>${rows.map((r, i) => {
      const now = chosen.get(r.id) || r.c.filament_id;
      const known = !r.c.filament_id || list.some((f) => f.id === r.c.filament_id);
      const opts = [...(r.c.filament_id ? [] : [['', '— Filament seçin —']]), ...(known ? [] : [[r.c.filament_id, `${r.c.name} (kullanımda değil)`]]), ...list.map((f) => L.filamentOption(f))];
      return `<div class="color-row" data-color="${i}"><span class="swatch"></span><label><span>${L.esc(r.label)}</span>
        <select aria-label="${L.esc(`${r.g.title} — ${r.label}`)}">${opts.map(([v, l]) => `<option value="${v}" ${String(v) === String(now || '') ? 'selected' : ''}>${L.esc(l)}</option>`).join('')}</select><small data-own hidden></small></label>
        <span class="muted small nowrap">${r.c.grams > 0 ? unit(r.c.grams) : ''}</span></div>`;
    }).join('')}` : '';
    host.querySelectorAll('[data-color]').forEach((el) => {
      const r = rows[Number(el.dataset.color)];
      paint(r, el);
      L.$('select', el).onchange = (e) => { chosen.set(r.id, Number(e.target.value) || null); paint(r, el); };
    });
  };
  const read = () => rows.filter((r) => chosen.get(r.id) && chosen.get(r.id) !== r.c.filament_id).map((r) => ({ group: r.g.id, key: r.c.key, filament_id: chosen.get(r.id) }));
  return { host, draw, read };
};
// Filamenti hiç seçilmemiş işte renk seçilince "stoktan düş" de işaretlenir
L.colorDeduct = (box, root) => { box.host.addEventListener('change', () => { if (box.read().length) L.$('[name=deduct]', root).checked = true; }); };
