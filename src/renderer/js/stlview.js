'use strict';
// STL önizleme: bağımlılıksız yazılımsal z-buffer çizici (WebGL gerekmez).
L.stl = {};

const hexRgb = (hex, d = [212, 166, 87]) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return d;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// pos: Float32Array (üçgen başına 9 sayı). opts: yaw, pitch (derece), color, overhangSin, inverted, highlight, bg,
// triRgb (Uint8Array, üçgen başına 3 bayt renk — renklendirme), idBuf (Int32Array W*H: piksel başına üçgen no — seçim için)
L.stl.draw = (canvas, pos, opts = {}) => {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const px = img.data;
  const zb = new Float32Array(W * H).fill(Infinity);
  const idBuf = opts.idBuf && opts.idBuf.length === W * H ? opts.idBuf.fill(-1) : null;
  const triRgb = opts.triRgb || null;
  const n = pos.length / 9;

  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    if (pos[i] < minX) minX = pos[i]; if (pos[i] > maxX) maxX = pos[i];
    if (pos[i + 1] < minY) minY = pos[i + 1]; if (pos[i + 1] > maxY) maxY = pos[i + 1];
    if (pos[i + 2] < minZ) minZ = pos[i + 2]; if (pos[i + 2] > maxZ) maxZ = pos[i + 2];
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const radius = Math.max(1e-6, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2);
  const scale = (Math.min(W, H) * 0.46) / radius;
  const yaw = ((opts.yaw ?? -35) * Math.PI) / 180, pitch = ((opts.pitch ?? 28) * Math.PI) / 180;
  const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // ekran: x sağ, y yukarı, d derinlik (büyük = uzak)
  const proj = (x, y, z) => {
    x -= cx; y -= cy; z -= cz;
    const x1 = x * cyw - y * syw, y1 = x * syw + y * cyw;
    return [x1, y1 * sp + z * cp, y1 * cp - z * sp];
  };
  const base = hexRgb(opts.color);
  const warn = [226, 88, 62];
  const lx = -0.45, ly = 0.6, lz = 0.66; // ışık (görüş uzayı, izleyiciye doğru +z)
  const flip = opts.inverted ? -1 : 1;
  const sx = new Float32Array(3), sy = new Float32Array(3), sd = new Float32Array(3);

  for (let t = 0; t < n; t++) {
    const o = t * 9;
    for (let k = 0; k < 3; k++) {
      const p = proj(pos[o + k * 3], pos[o + k * 3 + 1], pos[o + k * 3 + 2]);
      sx[k] = W / 2 + p[0] * scale; sy[k] = H / 2 - p[1] * scale; sd[k] = p[2];
    }
    // dünya normali (çıkıntı vurgusu için) ve görüş normali (ışık için)
    const ux = pos[o + 3] - pos[o], uy = pos[o + 4] - pos[o + 1], uz = pos[o + 5] - pos[o + 2];
    const vx = pos[o + 6] - pos[o], vy = pos[o + 7] - pos[o + 1], vz = pos[o + 8] - pos[o + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx = (nx / len) * flip; ny = (ny / len) * flip; nz = (nz / len) * flip;
    const vnx = nx * cyw - ny * syw, vny1 = nx * syw + ny * cyw;
    const vny = vny1 * sp + nz * cp, vnz = -(vny1 * cp - nz * sp);
    const diff = Math.abs(vnx * lx + vny * ly + vnz * lz);
    const shade = 0.32 + 0.6 * diff + 0.18 * Math.pow(diff, 12);
    const col = triRgb ? [triRgb[t * 3], triRgb[t * 3 + 1], triRgb[t * 3 + 2]]
      : opts.highlight && nz < opts.overhangSin && (Math.min(pos[o + 2], pos[o + 5], pos[o + 8]) - minZ) > 0.15 ? warn : base;
    const r = Math.min(255, col[0] * shade), g = Math.min(255, col[1] * shade), b = Math.min(255, col[2] * shade);

    const area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(sx[0], sx[1], sx[2]))), x1 = Math.min(W - 1, Math.ceil(Math.max(sx[0], sx[1], sx[2])));
    const y0 = Math.max(0, Math.floor(Math.min(sy[0], sy[1], sy[2]))), y1 = Math.min(H - 1, Math.ceil(Math.max(sy[0], sy[1], sy[2])));
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const pxx = x + 0.5;
        const w0 = ((sx[1] - pxx) * (sy[2] - py) - (sx[2] - pxx) * (sy[1] - py)) / area;
        const w1 = ((sx[2] - pxx) * (sy[0] - py) - (sx[0] - pxx) * (sy[2] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const d = w0 * sd[0] + w1 * sd[1] + w2 * sd[2];
        const i = y * W + x;
        if (d >= zb[i]) continue;
        zb[i] = d;
        if (idBuf) idBuf[i] = t;
        px[i * 4] = r; px[i * 4 + 1] = g; px[i * 4 + 2] = b; px[i * 4 + 3] = 255;
      }
    }
  }
  ctx.clearRect(0, 0, W, H);
  if (opts.bg) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#FFFBF6'); g.addColorStop(1, '#F1E4D3');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // zemin gölgesi
  const footY = H / 2 + (proj(cx, cy, minZ)[1] * -scale) + 4;
  const sh = ctx.createRadialGradient(W / 2, footY, 2, W / 2, footY, W * 0.36);
  sh.addColorStop(0, 'rgba(90,60,30,0.22)'); sh.addColorStop(1, 'rgba(90,60,30,0)');
  ctx.save(); ctx.translate(W / 2, footY); ctx.scale(1, 0.22); ctx.translate(-W / 2, -footY);
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(W / 2, footY, W * 0.36, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  const tmp = document.createElement('canvas');
  tmp.width = W; tmp.height = H;
  tmp.getContext('2d').putImageData(img, 0, 0);
  ctx.drawImage(tmp, 0, 0);
};

// Etkileşimli önizleme: sürükleyerek döndür. Döndürürken düşük çözünürlükte çizer.
// opts.onPick(t, e): verilirse "boyama" kipinde sürüklemek döndürmez, tıklanan üçgeni bildirir (sağ tık / orta tık döndürür).
L.stl.viewer = (canvas, getPos, getOpts, hooks = {}) => {
  const state = { yaw: -35, pitch: 28 };
  let idBuf = null;
  const pickAt = (e) => {
    if (!idBuf) return -1;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * canvas.width), y = Math.floor(((e.clientY - r.top) / r.height) * canvas.height);
    if (x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return -1;
    return idBuf[y * canvas.width + x];
  };
  const full = () => {
    const p = getPos();
    if (!p) return;
    if (hooks.onPick) { if (!idBuf || idBuf.length !== canvas.width * canvas.height) idBuf = new Int32Array(canvas.width * canvas.height); } else idBuf = null;
    L.stl.draw(canvas, p, { ...getOpts(), ...state, idBuf });
  };
  let drag = null;
  let raf = 0;
  const fast = () => {
    const p = getPos();
    if (!p) return;
    const small = document.createElement('canvas');
    small.width = Math.round(canvas.width / 2); small.height = Math.round(canvas.height / 2);
    L.stl.draw(small, p, { ...getOpts(), ...state });
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.imageSmoothingEnabled = true;
    c.drawImage(small, 0, 0, canvas.width, canvas.height);
  };
  canvas.style.cursor = 'grab';
  let painting = false;
  canvas.addEventListener('contextmenu', (e) => { if (hooks.onPick) e.preventDefault(); });
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    if (hooks.onPick && hooks.active && hooks.active() && e.button === 0) { painting = true; const t = pickAt(e); if (t >= 0) hooks.onPick(t, e, false); return; }
    drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch }; canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (painting) { const t = pickAt(e); if (t >= 0) hooks.onPick(t, e, true); return; }
    if (!drag) return;
    state.yaw = drag.yaw - (e.clientX - drag.x) * 0.5;
    state.pitch = Math.max(-89, Math.min(89, drag.pitch + (e.clientY - drag.y) * 0.4));
    cancelAnimationFrame(raf); raf = requestAnimationFrame(fast);
  });
  const end = () => { if (painting) { painting = false; if (hooks.onEnd) hooks.onEnd(); return; } if (!drag) return; drag = null; canvas.style.cursor = 'grab'; cancelAnimationFrame(raf); full(); };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  full();
  return { redraw: full, fast, state };
};

// Ürün görseli: 2 kat çözünürlükte çizip küçültür (kenar yumuşatma)
L.stl.snapshot = (pos, opts = {}, size = 720) => {
  const big = document.createElement('canvas');
  big.width = big.height = size * 2;
  L.stl.draw(big, pos, { ...opts, bg: true });
  const out = document.createElement('canvas');
  out.width = out.height = size;
  const c = out.getContext('2d');
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
  c.drawImage(big, 0, 0, size, size);
  return out.toDataURL('image/png');
};
