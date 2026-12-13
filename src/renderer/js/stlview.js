'use strict';
// STL önizleme: bağımlılıksız yazılımsal z-buffer çizici (WebGL gerekmez).
L.stl = {};

const hexRgb = (hex, d = [212, 166, 87]) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return d;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

// Modelin sınırları bir kez hesaplanır (her karede milyonlarca köşe yeniden taranmaz)
const boundsCache = new WeakMap();
const boundsOf = (pos) => {
  let b = boundsCache.get(pos);
  if (b) return b;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  b = { minX, minY, minZ, maxX, maxY, maxZ };
  boundsCache.set(pos, b);
  return b;
};
// Çizim tamponları (aynı boyutta yeniden kullanılır)
let buffers = null;
const buffersFor = (W, H) => {
  if (!buffers || buffers.W !== W || buffers.H !== H) {
    const tmp = document.createElement('canvas');
    tmp.width = W; tmp.height = H;
    const ctx = tmp.getContext('2d');
    const img = ctx.createImageData(W, H);
    buffers = { W, H, tmp, ctx, img, px: new Uint32Array(img.data.buffer), zb: new Float32Array(W * H) };
  }
  buffers.px.fill(0); buffers.zb.fill(Infinity);
  return buffers;
};

// pos: Float32Array (üçgen başına 9 sayı). opts: yaw, pitch (derece), color, overhangSin, inverted, highlight, bg,
// triRgb (Uint8Array, üçgen başına 3 bayt renk — renklendirme), idBuf (Int32Array W*H: piksel başına üçgen no — seçim için)
L.stl.draw = (canvas, pos, opts = {}) => {
  const W = canvas.width, H = canvas.height;
  const ctx = canvas.getContext('2d');
  const { tmp, ctx: tctx, img, px, zb } = buffersFor(W, H);
  const idBuf = opts.idBuf && opts.idBuf.length === W * H ? opts.idBuf.fill(-1) : null;
  const triRgb = opts.triRgb || null;
  const n = pos.length / 9;
  const { minX, minY, minZ, maxX, maxY, maxZ } = boundsOf(pos);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2, cz = (minZ + maxZ) / 2;
  const radius = Math.max(1e-6, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2);
  const scale = (Math.min(W, H) * 0.46) / radius;
  const yaw = ((opts.yaw ?? -35) * Math.PI) / 180, pitch = ((opts.pitch ?? 28) * Math.PI) / 180;
  const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Siyah ve koyu filamentte ayrıntı görünsün: renk en az bu parlaklığa yükseltilir
  const raw = hexRgb(opts.color);
  const lift = Math.max(0, 74 - (raw[0] * 0.299 + raw[1] * 0.587 + raw[2] * 0.114));
  const base = raw.map((v) => Math.min(255, v + lift));
  const lx = -0.45, ly = 0.6, lz = 0.66; // ışık (görüş uzayı, izleyiciye doğru +z)
  const flip = opts.inverted ? -1 : 1;
  const highlight = !!opts.highlight, ohSin = opts.overhangSin;
  // Ön yüzler arka yüzlerin önünde kalır: sadeleştirilmiş ince duvarlarda iki yüz üst üste gelebilir
  const backBias = radius * 0.004;
  const hw = W / 2, hh = H / 2;

  // Görüş uzayı: x sağ, y yukarı, d derinlik (büyük = uzak). Döngüde bellek ayrılmaz.
  for (let t = 0, o = 0; t < n; t++, o += 9) {
    const x0 = pos[o] - cx, y0 = pos[o + 1] - cy, z0 = pos[o + 2] - cz;
    const x1 = pos[o + 3] - cx, y1 = pos[o + 4] - cy, z1 = pos[o + 5] - cz;
    const x2 = pos[o + 6] - cx, y2 = pos[o + 7] - cy, z2 = pos[o + 8] - cz;
    const sx0 = hw + (x0 * cyw - y0 * syw) * scale, sx1 = hw + (x1 * cyw - y1 * syw) * scale, sx2 = hw + (x2 * cyw - y2 * syw) * scale;
    // Piksel merkezi içermeyen üçgenler erken atlanır
    const px0 = Math.max(0, Math.ceil(Math.min(sx0, sx1, sx2) - 0.5)), px1 = Math.min(W - 1, Math.floor(Math.max(sx0, sx1, sx2) - 0.5));
    if (px0 > px1) continue;
    const r0 = x0 * syw + y0 * cyw, r1 = x1 * syw + y1 * cyw, r2 = x2 * syw + y2 * cyw;
    const sy0 = hh - (r0 * sp + z0 * cp) * scale, sy1 = hh - (r1 * sp + z1 * cp) * scale, sy2 = hh - (r2 * sp + z2 * cp) * scale;
    const py0 = Math.max(0, Math.ceil(Math.min(sy0, sy1, sy2) - 0.5)), py1 = Math.min(H - 1, Math.floor(Math.max(sy0, sy1, sy2) - 0.5));
    if (py0 > py1) continue;
    const area = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
    if (area < 1e-9 && area > -1e-9) continue;

    // dünya normali (çıkıntı vurgusu için) ve görüş normali (ışık için)
    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0, vx = x2 - x0, vy = y2 - y0, vz = z2 - z0;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = flip / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
    nx *= len; ny *= len; nz *= len;
    const vny1 = nx * syw + ny * cyw;
    const vnx = nx * cyw - ny * syw, vny = vny1 * sp + nz * cp, vnz = nz * sp - vny1 * cp;
    const front = vnz > 0;
    const diff = Math.abs(vnx * lx + vny * ly + vnz * lz);
    const d2 = diff * diff, d4 = d2 * d2;
    const shade = 0.32 + 0.6 * diff + 0.18 * d4 * d4 * d4;
    let r, g, b;
    if (triRgb) { r = triRgb[t * 3]; g = triRgb[t * 3 + 1]; b = triRgb[t * 3 + 2]; }
    else if (highlight && front && nz < ohSin && Math.min(z0, z1, z2) + cz - minZ > 0.15) { r = 226; g = 88; b = 62; }
    else { r = base[0]; g = base[1]; b = base[2]; }
    r = Math.min(255, r * shade); g = Math.min(255, g * shade); b = Math.min(255, b * shade);
    const rgba = (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;

    const bias = front ? 0 : backBias;
    const dep0 = r0 * cp - z0 * sp + bias, dep1 = r1 * cp - z1 * sp + bias, dep2 = r2 * cp - z2 * sp + bias;
    const inv = 1 / area;
    const w0x = (sy1 - sy2) * inv, w0y = (sx2 - sx1) * inv, w1x = (sy2 - sy0) * inv, w1y = (sx0 - sx2) * inv;
    const fx = px0 + 0.5, fy = py0 + 0.5;
    let w0r = ((sx1 - fx) * (sy2 - fy) - (sx2 - fx) * (sy1 - fy)) * inv;
    let w1r = ((sx2 - fx) * (sy0 - fy) - (sx0 - fx) * (sy2 - fy)) * inv;
    for (let y = py0; y <= py1; y++, w0r += w0y, w1r += w1y) {
      let w0 = w0r, w1 = w1r;
      for (let x = px0, i = y * W + px0; x <= px1; x++, i++, w0 += w0x, w1 += w1x) {
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-9 || w1 < -1e-9 || w2 < -1e-9) continue;
        const d = w0 * dep0 + w1 * dep1 + w2 * dep2;
        if (d >= zb[i]) continue;
        zb[i] = d;
        if (idBuf) idBuf[i] = t;
        px[i] = rgba;
      }
    }
  }
  ctx.clearRect(0, 0, W, H);
  if (opts.bg) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#FFFFFF'); g.addColorStop(1, '#E9E4F6');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // zemin gölgesi
  const footY = H / 2 + (cz - minZ) * cp * scale + 4;
  const sh = ctx.createRadialGradient(W / 2, footY, 2, W / 2, footY, W * 0.36);
  sh.addColorStop(0, 'rgba(45,28,96,0.22)'); sh.addColorStop(1, 'rgba(45,28,96,0)');
  ctx.save(); ctx.translate(W / 2, footY); ctx.scale(1, 0.22); ctx.translate(-W / 2, -footY);
  ctx.fillStyle = sh; ctx.beginPath(); ctx.arc(W / 2, footY, W * 0.36, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  tctx.putImageData(img, 0, 0);
  ctx.drawImage(tmp, 0, 0);
};

// getPos(light): çizilecek model; light doğruysa döndürürken kullanılacak hafif kopya verilebilir.
// Etkileşimli önizleme: sürükleyerek döndür. Çizim yavaşsa (büyük model) döndürürken düşük çözünürlükte çizer.
// opts.onPick(t, e): verilirse "boyama" kipinde sürüklemek döndürmez, tıklanan üçgeni bildirir (sağ tık / orta tık döndürür).
L.stl.viewer = (canvas, getPos, getOpts, hooks = {}) => {
  const state = { yaw: -35, pitch: 28 };
  // Çizim, ekranda kapladığı alan kadar ayrıntılı yapılır (ölçek %125–150 ekranlarda bulanık kalmasın)
  const shown = canvas.getBoundingClientRect();
  if (shown.width > 0) {
    const w = Math.min(1600, Math.max(canvas.width, Math.round(shown.width * (window.devicePixelRatio || 1))));
    canvas.height = Math.round((canvas.height * w) / canvas.width); canvas.width = w;
  }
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
    const t0 = performance.now();
    L.stl.draw(canvas, p, { ...getOpts(), ...state, idBuf });
    cost = performance.now() - t0;
  };
  let drag = null;
  let raf = 0;
  let cost = 0; // son tam çizimin süresi (ms)
  const small = document.createElement('canvas');
  small.width = Math.round(canvas.width / 2); small.height = Math.round(canvas.height / 2);
  const fast = () => {
    if (cost < 24) { full(); return; }
    const p = getPos(true); // varsa hafif kopya
    if (!p) return;
    if (p !== getPos()) { L.stl.draw(canvas, p, { ...getOpts(), ...state }); return; }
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
