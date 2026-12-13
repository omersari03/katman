'use strict';
// Modelde renklendirme: parçaya (gövdeye) renk verme, Bambu Studio / Orca / PrusaSlicer 3MF boyamasını okuma,
// fırça / akıllı doldurma ile yüzey boyama. Her renk bir "yuva"dır (slot) ve stoktaki bir filamente bağlanır.
// Gram tahmini: gövdenin gramı hacim payıyla bölünür; yüzeye boyanan renk, o yüzeyin kabuk (duvar / üst-alt
// katman) kalınlığı kadar malzeme sayılır ve gövdenin ana renginden düşülür. Dilimleyici kadar kesin değildir.
// Kayıt biçimi (stl_parts[i].color): { v:1, tris, slots:[{filament_id, ext, hint}], bodies:[yuva], user:"RLE"|null, grams:[g] }
L.paint = {};

const NONE = 255;
L.paint.rleEncode = (arr) => {
  let out = ''; let i = 0;
  let any = false;
  while (i < arr.length) {
    const v = arr[i]; let j = i + 1;
    while (j < arr.length && arr[j] === v) j++;
    if (v !== NONE) any = true;
    out += (out ? ',' : '') + v + ':' + (j - i);
    i = j;
  }
  return any ? out : null;
};
L.paint.rleDecode = (s, n) => {
  const a = new Uint8Array(n).fill(NONE);
  if (!s) return a;
  let i = 0;
  for (const part of String(s).split(',')) {
    const [v, c] = part.split(':').map(Number);
    if (!(c > 0)) continue;
    a.fill(v, i, Math.min(n, i + c)); i += c;
    if (i >= n) break;
  }
  return a;
};
const DEFAULT_COLORS = ['#D4A657', '#F5F5F0', '#2B2B2B', '#D93B3B', '#2F6FD6', '#3FA34D', '#F2C230', '#8E5AC8', '#F08A24', '#7A7A7A'];
const rgbOf = (hex) => { const m = /^#?([0-9a-f]{6})/i.exec(String(hex || '')); const n = m ? parseInt(m[1], 16) : 0xD4A657; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

// Üçgen başına alan, normal z ve kabuk hacmi (analizdeki formülle aynı)
L.paint.geometry = (pos, P) => {
  const n = pos.length / 9;
  const area = new Float32Array(n), nz = new Float32Array(n), cen = new Float32Array(n * 3);
  const wallTh = (Number(P.walls) || 2) * (Number(P.line_mm) || 0.42), tbTh = (Number(P.top_bottom_layers) || 4) * (Number(P.layer_mm) || 0.2);
  const shell = new Float32Array(n);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    const len = Math.hypot(cx, cy, cz);
    area[t] = len / 2; nz[t] = len ? cz / len : 0;
    const z = Math.abs(nz[t]);
    shell[t] = area[t] * (z * tbTh + Math.sqrt(Math.max(0, 1 - z * z)) * wallTh);
    cen[t * 3] = (pos[o] + pos[o + 3] + pos[o + 6]) / 3; cen[t * 3 + 1] = (pos[o + 1] + pos[o + 4] + pos[o + 7]) / 3; cen[t * 3 + 2] = (pos[o + 2] + pos[o + 5] + pos[o + 8]) / 3;
  }
  return { n, area, nz, cen, shell };
};

// Yuva başına gram (bir adet parça için). st: { slots, bodies, user(Uint8Array), paintMap(Map t->[[durum,oran]]) }
L.paint.grams = (cd, geo, st, analysis) => {
  const P = analysis.params;
  const g = (Number(P.density) || 1.24) / 1000 * (Number(P.weight_factor) || 1);
  const partG = Number(analysis.part_g) || 0;
  const out = new Array(st.slots.length).fill(0);
  const totalVol = cd.bodies.reduce((a, b) => a + b.vol_mm3, 0);
  const totalArea = cd.bodies.reduce((a, b) => a + b.area_mm2, 0) || 1;
  const bodyG = cd.bodies.map((b) => partG * (totalVol > 0 ? b.vol_mm3 / totalVol : b.area_mm2 / totalArea));
  const moved = cd.bodies.map(() => new Map()); // gövde -> yuva -> gram
  const slotOfExt = (k) => { const i = st.slots.findIndex((s) => s.ext === k); return i < 0 ? null : i; };
  for (let t = 0; t < geo.n; t++) {
    const b = cd.labels[t];
    const base = st.bodies[b] ?? 0;
    const u = st.user[t];
    const add = (slot, w) => { if (slot === null || slot === base) return; const m = moved[b]; m.set(slot, (m.get(slot) || 0) + geo.shell[t] * w * g); };
    if (u !== NONE) add(u, 1);
    else if (st.paintMap && st.paintMap.has(t)) for (const [state, ratio] of st.paintMap.get(t)) add(state === 0 ? base : slotOfExt(state), ratio);
  }
  cd.bodies.forEach((_, b) => {
    const base = st.bodies[b] ?? 0;
    let rest = bodyG[b];
    const m = moved[b];
    const sum = [...m.values()].reduce((a, x) => a + x, 0);
    const k = sum > rest && sum > 0 ? rest / sum : 1; // boyalı kabuk gövdenin tamamını aşamaz
    for (const [slot, x] of m) { out[slot] += x * k; rest -= x * k; }
    out[base] += Math.max(0, rest);
  });
  return out.map((x) => Math.round(x * 10) / 10);
};

// Yeni durum: gövdelerin 3MF filament numaraları ve boyamadaki numaralar için yuva açılır
L.paint.initState = (cd, saved, mainFilamentId) => {
  const n = cd.labels.length;
  if (saved && saved.v === 1 && saved.tris === n && Array.isArray(saved.slots) && saved.slots.length) {
    return { slots: saved.slots.map((s) => ({ ...s })), bodies: cd.bodies.map((_, b) => Math.min(saved.slots.length - 1, Number(saved.bodies?.[b]) || 0)), user: L.paint.rleDecode(saved.user, n) };
  }
  const exts = new Set(cd.bodies.map((b) => b.ext).filter((e) => e > 0));
  for (const [, fr] of cd.paint) for (const [s] of fr) if (s > 0) exts.add(s);
  const sorted = [...exts].sort((a, b) => a - b);
  const slots = sorted.length ? sorted.map((e, i) => ({ filament_id: i === 0 ? mainFilamentId : null, ext: e, hint: cd.filamentColors[e - 1] || null }))
    : [{ filament_id: mainFilamentId, ext: 0, hint: null }];
  const bodies = cd.bodies.map((b) => Math.max(0, slots.findIndex((s) => s.ext === b.ext)));
  return { slots, bodies, user: new Uint8Array(n).fill(NONE) };
};

// Komşuluk (akıllı doldurma için): kaynaşmış köşelerle kenar paylaşan üçgenler.
// Sayısal karma tablolar kullanılır: yüz binlerce üçgende metin anahtarlı Map arayüzü saniyelerce durduruyordu.
L.paint.adjacency = (pos) => {
  const n = pos.length / 9, m = n * 3;
  let size = 1;
  while (size < m * 2) size <<= 1;
  const mask = size - 1;
  const mix = (a, b, c) => { let h = Math.imul(a, 0x85ebca6b) ^ Math.imul(b, 0xc2b2ae35) ^ Math.imul(c, 0x27d4eb2f); h ^= h >>> 15; h = Math.imul(h, 0x9e3779b1); return (h ^ (h >>> 13)) & mask; };
  const q = new Int32Array(m * 3); // 0,001 mm'ye yuvarlanmış köşeler
  for (let i = 0; i < q.length; i++) q[i] = Math.round(pos[i] * 1000);
  const vid = new Int32Array(m), table = new Int32Array(size).fill(-1);
  for (let i = 0; i < m; i++) {
    const x = q[i * 3], y = q[i * 3 + 1], z = q[i * 3 + 2];
    let h = mix(x, y, z);
    while (table[h] !== -1) { const r = table[h] * 3; if (q[r] === x && q[r + 1] === y && q[r + 2] === z) break; h = (h + 1) & mask; }
    if (table[h] === -1) table[h] = i;
    vid[i] = table[h];
  }
  // Kenar tablosu: kenarı ilk kullanan üçgenin kenar numarası (üçgen × 3 + kenar)
  table.fill(-1);
  const nb = new Int32Array(m).fill(-1);
  const end = (e) => vid[e % 3 === 2 ? e - 2 : e + 1];
  for (let e = 0; e < m; e++) {
    const a = Math.min(vid[e], end(e)), b = Math.max(vid[e], end(e));
    let h = mix(a, b, 0);
    while (table[h] !== -1) { const o = table[h]; if (Math.min(vid[o], end(o)) === a && Math.max(vid[o], end(o)) === b) break; h = (h + 1) & mask; }
    if (table[h] === -1) table[h] = e;
    else { nb[e] = Math.floor(table[h] / 3); nb[table[h]] = Math.floor(e / 3); }
  }
  return nb;
};

// Renklendirme penceresi. part: { file, name, analysis, color }. Promise -> kayıt nesnesi | null
L.colorDialog = (part, { filaments, mainFilamentId }) => new Promise((resolve) => {
  (async () => {
    L.toast('Model renklendirme için hazırlanıyor…', 'info', 2500);
    let cd;
    try { cd = await L.sys('sys.modelColors', { file: part.file, rotate: part.analysis.params.rotate || 'none' }); } catch (_) { resolve(null); return; }
    const geo = L.paint.geometry(cd.pos, part.analysis.params);
    const st = L.paint.initState(cd, part.color, mainFilamentId);
    st.paintMap = part.color && part.color.cleared3mf ? new Map() : new Map(cd.paint);
    let adj = null;
    let mode = 'rotate';
    let active = 0;
    let brush = Math.max(2, Math.round(Math.max(part.analysis.width_mm, part.analysis.depth_mm, part.analysis.height_mm) / 25));
    let angle = 30;
    const stock = filaments.filter((f) => L.filamentInStock(f) || st.slots.some((s) => s.filament_id === f.id)).sort(L.filamentSort);
    const filOf = (id) => filaments.find((f) => f.id === id) || null;
    const slotColor = (i) => { const s = st.slots[i]; const f = s && filOf(s.filament_id); return (f && f.color_hex) || (s && s.hint) || DEFAULT_COLORS[i % DEFAULT_COLORS.length]; };
    const triRgb = new Uint8Array(geo.n * 3);
    const slotOfExt = (k) => { const i = st.slots.findIndex((s) => s.ext === k); return i < 0 ? null : i; };
    const triSlot = (t) => {
      const u = st.user[t];
      if (u !== NONE) return u;
      const pm = st.paintMap.get(t);
      if (pm) { let best = null, w = -1; for (const [s, r] of pm) if (r > w) { w = r; best = s; } const sl = best === 0 ? null : slotOfExt(best); if (sl !== null) return sl; }
      return st.bodies[cd.labels[t]] ?? 0;
    };
    let pal = [];
    const recolor = (list = null) => {
      pal = st.slots.map((_, i) => rgbOf(slotColor(i)));
      const one = (t) => { const c = pal[triSlot(t)] || pal[0]; triRgb[t * 3] = c[0]; triRgb[t * 3 + 1] = c[1]; triRgb[t * 3 + 2] = c[2]; };
      if (list) for (const t of list) one(t); else for (let t = 0; t < geo.n; t++) one(t);
    };
    recolor();

    const MODES = [['rotate', 'Döndür'], ['body', 'Parçayı boya'], ['brush', 'Fırça'], ['fill', 'Akıllı doldur'], ['erase', 'Silgi']];
    const m = L.modal({
      title: `Renk ver — ${L.esc(part.name || 'model')}`, size: 'xwide',
      onClose: () => resolve(null),
      body: `<div class="grid g-2-1">
        <div>
          <div class="seg paint-modes">${MODES.map(([k, l]) => `<button type="button" data-pm="${k}">${l}</button>`).join('')}</div>
          <div class="stl-stage mt-s"><canvas id="pCv" width="760" height="540"></canvas>
            <div class="stl-hint" id="pHint"></div></div>
          <div class="row mt-s paint-tools">
            <label class="field" id="pBrushF" style="flex:1"><span>Fırça çapı: <b id="pBrushV"></b></span><input type="range" id="pBrush" min="1" max="60" step="1"></label>
            <label class="field" id="pAngleF" style="flex:1"><span>Akıllı doldurma açısı: <b id="pAngleV"></b></span><input type="range" id="pAngle" min="5" max="80" step="1"></label>
          </div>
        </div>
        <div>
          <div class="section-title" style="margin-top:0">Renkler</div>
          <div id="pSlots" class="paint-slots"></div>
          <button type="button" class="btn sm mt-s" id="pAddSlot">${L.icon('plus')} Renk ekle</button>
          <div class="section-title">Parçalar <span class="muted small">(${cd.bodies.length})</span></div>
          <div id="pBodies" class="paint-bodies"></div>
          <p class="muted small" id="pNote"></p>
        </div></div>`,
      actions: [
        { label: 'Boyamayı temizle', cls: 'ghost', onClick: () => { st.user.fill(NONE); st.paintMap = new Map(); recolor(); viewer.redraw(); drawSide(); L.toast('Yüzey boyaması temizlendi (parça renkleri kaldı).', 'info'); return false; } },
        { label: 'Vazgeç' },
        { label: `${L.icon('check')} Renkleri kaydet`, cls: 'primary', onClick: () => {
          if (st.slots.some((s) => !s.filament_id)) { L.toast('Her renk için stoktan bir filament seçin.', 'error'); return false; }
          const grams = L.paint.grams(cd, geo, st, part.analysis);
          // 3MF'in kendi boyaması dosyada kalır; yalnızca kullanıcı boyaması saklanır. 3MF boyaması silindiyse kullanıcı katmanına işlenir.
          resolve({ v: 1, tris: geo.n, slots: st.slots.map(({ filament_id, ext, hint }) => ({ filament_id, ext: ext || 0, hint: hint || null })), bodies: st.bodies.slice(), user: L.paint.rleEncode(st.user), cleared3mf: cd.paint.length > 0 && st.paintMap.size === 0, grams });
        } },
      ],
    });
    const root = m.root;
    const cv = L.$('#pCv', root);
    let raf = 0;
    const touched = [];
    const viewer = L.stl.viewer(cv, () => cd.pos, () => ({ triRgb, inverted: part.analysis.inverted }), {
      active: () => mode !== 'rotate',
      onPick: (t, e, moving) => {
        const list = [];
        if (mode === 'body') { if (moving) return; const b = cd.labels[t]; st.bodies[b] = active; recolor(); viewer.redraw(); drawSide(); return; }
        if (mode === 'fill') {
          if (moving) return;
          if (!adj) { adj = L.paint.adjacency(cd.pos); }
          const lim = Math.cos((angle * Math.PI) / 180);
          const seen = new Uint8Array(geo.n); const stack = [t]; seen[t] = 1;
          const nrm = (x) => { const o = x * 9; const ux = cd.pos[o + 3] - cd.pos[o], uy = cd.pos[o + 4] - cd.pos[o + 1], uz = cd.pos[o + 5] - cd.pos[o + 2]; const vx = cd.pos[o + 6] - cd.pos[o], vy = cd.pos[o + 7] - cd.pos[o + 1], vz = cd.pos[o + 8] - cd.pos[o + 2]; const a = uy * vz - uz * vy, b = uz * vx - ux * vz, c = ux * vy - uy * vx; const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; };
          while (stack.length) {
            const x = stack.pop(); st.user[x] = active; list.push(x);
            const nx = nrm(x);
            for (let e2 = 0; e2 < 3; e2++) {
              const y = adj[x * 3 + e2];
              if (y < 0 || seen[y]) continue;
              const ny = nrm(y);
              if (nx[0] * ny[0] + nx[1] * ny[1] + nx[2] * ny[2] >= lim) { seen[y] = 1; stack.push(y); }
            }
          }
          recolor(list); viewer.redraw(); drawSide(); return;
        }
        // fırça / silgi: isabet eden üçgenin merkezine yakın üçgenler
        const r2 = (brush / 2) ** 2;
        const cx = geo.cen[t * 3], cy = geo.cen[t * 3 + 1], cz = geo.cen[t * 3 + 2];
        const val = mode === 'erase' ? NONE : active;
        for (let k = 0; k < geo.n; k++) {
          const dx = geo.cen[k * 3] - cx, dy = geo.cen[k * 3 + 1] - cy, dz = geo.cen[k * 3 + 2] - cz;
          // Silgi: dosyadaki boyamayı da siler (üçgen parçanın kendi rengine döner)
          if (dx * dx + dy * dy + dz * dz <= r2) { st.user[k] = mode === 'erase' && st.paintMap.has(k) ? (st.bodies[cd.labels[k]] ?? 0) : val; list.push(k); touched.push(k); }
        }
        if (!list.length) { st.user[t] = mode === 'erase' && st.paintMap.has(t) ? (st.bodies[cd.labels[t]] ?? 0) : val; list.push(t); }
        recolor(list);
        cancelAnimationFrame(raf); raf = requestAnimationFrame(() => viewer.fast());
      },
      onEnd: () => { viewer.redraw(); drawSide(); },
    });

    const setMode = (k) => {
      mode = k;
      L.$$('[data-pm]', root).forEach((b) => b.classList.toggle('on', b.dataset.pm === k));
      L.$('#pBrushF', root).hidden = !(k === 'brush' || k === 'erase');
      L.$('#pAngleF', root).hidden = k !== 'fill';
      L.$('#pHint', root).textContent = {
        rotate: 'Sürükleyerek döndürün.',
        body: 'Bir parçaya tıklayın: seçili renk o parçanın tamamına verilir. Döndürmek için sağ tıkla sürükleyin.',
        brush: 'Sürükleyerek boyayın. Döndürmek için sağ tıkla sürükleyin.',
        fill: 'Bir yüzeye tıklayın: açı sınırına kadar bitişik yüzeyler boyanır. Döndürmek için sağ tıkla sürükleyin.',
        erase: 'Sürükleyerek yüzey boyamasını silin (parça rengine döner). Döndürmek için sağ tıkla sürükleyin.',
      }[k];
      cv.style.cursor = k === 'rotate' ? 'grab' : 'crosshair';
    };
    L.$$('[data-pm]', root).forEach((b) => { b.onclick = () => setMode(b.dataset.pm); });
    const br = L.$('#pBrush', root), an = L.$('#pAngle', root);
    br.value = brush; an.value = angle;
    const showTools = () => { L.$('#pBrushV', root).textContent = `${brush} mm`; L.$('#pAngleV', root).textContent = `${angle}°`; };
    br.oninput = () => { brush = Number(br.value); showTools(); };
    an.oninput = () => { angle = Number(an.value); showTools(); };
    showTools();

    const drawSide = () => {
      const grams = L.paint.grams(cd, geo, st, part.analysis);
      L.$('#pSlots', root).innerHTML = st.slots.map((s, i) => `<div class="row paint-slot ${i === active ? 'on' : ''}" data-ps="${i}">
        <span class="swatch" style="background:${L.esc(slotColor(i))}"></span>
        <select data-psf="${i}" style="flex:1;min-width:0"><option value="">— Filament seçin${s.ext ? ` (dosyada ${s.ext}. filament)` : ''} —</option>${stock.map((f) => `<option value="${f.id}" ${f.id === s.filament_id ? 'selected' : ''}>${L.esc(L.filamentLabel(f))}</option>`).join('')}</select>
        <b class="nowrap">${L.num(grams[i] || 0, 1)} g</b>
        ${st.slots.length > 1 ? `<button type="button" class="btn ghost icon" data-psx="${i}" title="Bu rengi kaldır">${L.icon('x')}</button>` : ''}</div>`).join('');
      L.$$('[data-ps]', root).forEach((row) => { row.onclick = (e) => { if (e.target.closest('select,button')) return; active = Number(row.dataset.ps); drawSide(); }; });
      L.$$('[data-psf]', root).forEach((sel) => { sel.onchange = () => { st.slots[Number(sel.dataset.psf)].filament_id = sel.value ? Number(sel.value) : null; recolor(); viewer.redraw(); drawSide(); }; });
      L.$$('[data-psx]', root).forEach((b) => { b.onclick = () => {
        const i = Number(b.dataset.psx);
        st.slots.splice(i, 1);
        st.bodies = st.bodies.map((x) => (x === i ? 0 : x > i ? x - 1 : x));
        for (let t = 0; t < geo.n; t++) { const u = st.user[t]; if (u === i) st.user[t] = NONE; else if (u !== NONE && u > i) st.user[t] = u - 1; }
        active = Math.min(active, st.slots.length - 1);
        recolor(); viewer.redraw(); drawSide();
      }; });
      const shown = cd.bodies.slice(0, 60);
      L.$('#pBodies', root).innerHTML = shown.map((b, i) => `<div class="row paint-body"><span class="swatch" style="background:${L.esc(slotColor(st.bodies[i] ?? 0))}"></span>
        <span class="ellipsis" style="flex:1" title="${L.esc(b.name)}">${L.esc(b.name)} <span class="muted small">${L.num(b.vol_mm3 / 1000, 1)} cm³</span></span>
        <select data-pb="${i}">${st.slots.map((_, k) => `<option value="${k}" ${k === (st.bodies[i] ?? 0) ? 'selected' : ''}>Renk ${k + 1}</option>`).join('')}</select></div>`).join('')
        + (cd.bodies.length > 60 ? `<div class="muted small">… ve ${cd.bodies.length - 60} parça daha (modelde tıklayarak boyayın)</div>` : '');
      L.$$('[data-pb]', root).forEach((sel) => { sel.onchange = () => { st.bodies[Number(sel.dataset.pb)] = Number(sel.value); recolor(); viewer.redraw(); drawSide(); }; });
      const total = grams.reduce((a, x) => a + x, 0);
      L.$('#pNote', root).innerHTML = `Toplam ${L.num(total, 1)} g (parçanın tahmini ağırlığı ${L.num(part.analysis.part_g, 1)} g; destek dahil değil).
        ${cd.paint.length ? `<br>Dosyadaki boyama (Bambu Studio / Orca / PrusaSlicer) okundu: ${L.num(cd.paint.length)} üçgen.` : ''}
        <br>Parça renkleri hacimden hesaplanır. Yüzey boyaması dış kabuk kalınlığı kadar sayılır; dilimleyicinin sonucundan biraz sapabilir.`;
    };
    L.$('#pAddSlot', root).onclick = () => { st.slots.push({ filament_id: null, ext: 0, hint: null }); active = st.slots.length - 1; drawSide(); };
    setMode(cd.bodies.length > 1 ? 'body' : 'brush');
    drawSide();
  })();
});

// Ürün formu: parçaların renk gramlarını filament bazında toplar (adetle çarpılır)
L.paint.totals = (parts) => {
  const byFil = new Map();
  let colored = false;
  for (const x of parts) {
    if (!x.color || !Array.isArray(x.color.grams)) continue;
    colored = true;
    x.color.slots.forEach((s, i) => { if (s.filament_id) byFil.set(s.filament_id, (byFil.get(s.filament_id) || 0) + (Number(x.color.grams[i]) || 0) * (x.qty || 1)); });
  }
  return colored ? [...byFil].map(([filament_id, g]) => ({ filament_id, grams: Math.round(g * 10) / 10 })) : null;
};
