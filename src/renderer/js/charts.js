'use strict';
// Bağımlılıksız SVG grafikler (çubuk + çizgi). Değerler gerçek veriden gelir.
L.chart = (el, { labels, series, format = L.moneyShort, height = 230, labelEvery = null }) => {
  const W = Math.max(320, el.clientWidth || 700);
  const H = height;
  const pad = { l: 58, r: 12, t: 12, b: 26 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const all = series.flatMap((s) => s.values);
  const max = Math.max(1, ...all);
  const nice = (() => { const p = Math.pow(10, Math.floor(Math.log10(max))); const m = max / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p; })();
  const y = (v) => pad.t + ih - (v / nice) * ih;
  const n = labels.length || 1;
  const step = iw / n;
  const bars = series.filter((s) => s.type !== 'line');
  const bw = Math.max(2, Math.min(28, (step * 0.72) / Math.max(1, bars.length)));
  const every = labelEvery || Math.ceil(n / Math.max(1, Math.floor(iw / 62)));
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="height:${H}px">`;
  for (let i = 0; i <= 4; i++) {
    const v = (nice / 4) * i;
    svg += `<line class="grid-line" x1="${pad.l}" x2="${W - pad.r}" y1="${y(v)}" y2="${y(v)}"/><text x="${pad.l - 8}" y="${y(v) + 4}" text-anchor="end">${L.esc(format(v))}</text>`;
  }
  labels.forEach((lab, i) => {
    const cx = pad.l + step * i + step / 2;
    bars.forEach((s, j) => {
      const v = s.values[i] || 0;
      const x = cx - (bw * bars.length) / 2 + j * bw;
      const h = Math.max(v > 0 ? 1.5 : 0, pad.t + ih - y(v));
      svg += `<rect x="${x + 0.5}" y="${pad.t + ih - h}" width="${bw - 1}" height="${h}" rx="${Math.min(4, bw / 3)}" fill="${s.color}"><title>${L.esc(lab)} · ${L.esc(s.name)}: ${L.esc(format(v))}</title></rect>`;
    });
    if (i % every === 0) svg += `<text x="${cx}" y="${H - 8}" text-anchor="middle">${L.esc(lab)}</text>`;
  });
  series.filter((s) => s.type === 'line').forEach((s) => {
    const pts = s.values.map((v, i) => `${pad.l + step * i + step / 2},${y(v || 0)}`);
    svg += `<polyline points="${pts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
    s.values.forEach((v, i) => { svg += `<circle cx="${pad.l + step * i + step / 2}" cy="${y(v || 0)}" r="3" fill="${s.color}"><title>${L.esc(labels[i])} · ${L.esc(s.name)}: ${L.esc(format(v))}</title></circle>`; });
  });
  svg += '</svg>';
  el.innerHTML = `<div class="legend" style="margin-bottom:6px">${series.map((s) => `<span style="--c:${s.color}">${L.esc(s.name)}</span>`).join('')}</div>${svg}`;
};

// Halka grafik (durum dağılımı vb.)
L.donut = (el, items, { center = '' } = {}) => {
  const total = items.reduce((a, i) => a + i.value, 0);
  const R = 52; const C = 2 * Math.PI * R;
  let off = 0;
  const arcs = total ? items.filter((i) => i.value > 0).map((i) => {
    const len = (i.value / total) * C;
    const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${i.color}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${L.esc(i.label)}: ${i.value}</title></circle>`;
    off += len;
    return s;
  }).join('') : `<circle r="${R}" cx="70" cy="70" fill="none" stroke="var(--line)" stroke-width="18"/>`;
  el.innerHTML = `<div class="row" style="gap:18px;align-items:center"><svg viewBox="0 0 140 140" width="140" height="140">${arcs}<text x="70" y="68" text-anchor="middle" style="font-family:var(--display);font-weight:800;font-size:24px;fill:var(--text)">${total}</text><text x="70" y="86" text-anchor="middle" style="font-size:10px;fill:var(--muted)">${L.esc(center)}</text></svg>
    <div style="display:grid;gap:5px;font-size:12.5px">${items.filter((i) => i.value > 0).map((i) => `<div><span class="swatch" style="background:${i.color};border:0"></span> ${L.esc(i.label)} <b>${i.value}</b></div>`).join('') || '<span class="muted">Henüz kayıt yok</span>'}</div></div>`;
};
