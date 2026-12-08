'use strict';
// 3MF okuyucu (ek kütüphane yok). 3MF bir ZIP arşividir; model "3D/3dmodel.model" (veya _rels/.rels'te
// gösterilen) XML dosyasındadır. Desteklenen: birden çok nesne, bileşenler (components, başka .model
// dosyalarına p:path ile referans — Bambu Studio / Orca), dönüşüm matrisleri (transform) ve birimler.
// Sonuç STL okuyucusuyla aynı biçimdedir: { triangles, pos: Float32Array (her üçgen 9 sayı, mm) }.
// Plakadaki bütün nesneler (build item) yerleştirildikleri gibi tek model olarak okunur; aynı nesne
// plakada 4 kez varsa 4 kez sayılır.
const zlib = require('zlib');

const MAX_UNZIPPED = 1024 * 1024 * 1024; // 1 GB: bozuk/zararlı arşive karşı üst sınır
const MAX_TRIANGLES = 20e6;

// ------------------------------------------------------------------ ZIP
function readZip(buf) {
  // Merkezi dizin sonu kaydı (EOCD) dosyanın sonundan aranır
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('3MF dosyası okunamadı (ZIP arşivi değil veya bozuk).');
  const u64 = (o) => Number(buf.readBigUInt64LE(o));
  let count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  // ZIP64 (Fusion 360 gibi bazı programlar küçük dosyalarda da kullanır)
  if ((p === 0xffffffff || count === 0xffff) && eocd >= 20 && buf.readUInt32LE(eocd - 20) === 0x07064b50) {
    const z = u64(eocd - 20 + 8);
    if (z + 56 > buf.length || buf.readUInt32LE(z) !== 0x06064b50) throw new Error('3MF dosyası bozuk (ZIP64 kaydı).');
    count = u64(z + 32);
    p = u64(z + 48);
  }
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw new Error('3MF dosyasının içindekiler listesi bozuk.');
    const method = buf.readUInt16LE(p + 10);
    let csize = buf.readUInt32LE(p + 20);
    let usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    let local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8').replace(/\\/g, '/').replace(/^\//, '');
    if (usize === 0xffffffff || csize === 0xffffffff || local === 0xffffffff) {
      // ZIP64 ek alanı (0x0001): yalnızca 0xFFFFFFFF olan değerler, bu sırayla
      let x = p + 46 + nlen;
      const xend = x + xlen;
      while (x + 4 <= xend) {
        const id = buf.readUInt16LE(x), sz = buf.readUInt16LE(x + 2);
        if (id === 0x0001) {
          let q = x + 4;
          if (usize === 0xffffffff) { usize = u64(q); q += 8; }
          if (csize === 0xffffffff) { csize = u64(q); q += 8; }
          if (local === 0xffffffff) { local = u64(q); q += 8; }
          break;
        }
        x += 4 + sz;
      }
    }
    entries.set(name.toLowerCase(), { name, method, csize, usize, local });
    p += 46 + nlen + xlen + clen;
  }
  let total = 0;
  const read = (name) => {
    const e = entries.get(String(name).replace(/\\/g, '/').replace(/^\//, '').toLowerCase());
    if (!e) return null;
    if (e.csize === 0xffffffff || e.usize === 0xffffffff || e.local === 0xffffffff) throw new Error('3MF dosyası bozuk (ZIP64 boyut bilgisi eksik).');
    if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 0x04034b50) throw new Error('3MF dosyası bozuk.');
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.csize);
    total += e.usize;
    if (total > MAX_UNZIPPED) throw new Error('3MF dosyasının içeriği çok büyük.');
    if (e.method === 0) return data;
    if (e.method === 8) return zlib.inflateRawSync(data, { maxOutputLength: Math.max(e.usize, 1) + 1024 });
    throw new Error('3MF dosyası desteklenmeyen bir yöntemle sıkıştırılmış.');
  };
  return { entries, read };
}

// ------------------------------------------------------------------ XML yardımcıları
const attrs = (s) => {
  const o = {};
  const re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) {
    const full = m[1];
    const v = m[3] !== undefined ? m[3] : m[4];
    o[full] = v;
    const local = full.includes(':') ? full.slice(full.indexOf(':') + 1) : full;
    if (!(local in o)) o[local] = v;
  }
  return o;
};
const UNITS = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseTransform = (s) => {
  if (!s) return IDENTITY;
  const v = String(s).trim().split(/\s+/).map(Number);
  return v.length === 12 && v.every(Number.isFinite) ? v : IDENTITY;
};
// 3MF matrisi: x' = x*m0 + y*m3 + z*m6 + m9 (satır vektörü × 4x3 matris)
const mul = (a, b) => [ // önce a, sonra b uygulanır
  a[0] * b[0] + a[1] * b[3] + a[2] * b[6], a[0] * b[1] + a[1] * b[4] + a[2] * b[7], a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
  a[3] * b[0] + a[4] * b[3] + a[5] * b[6], a[3] * b[1] + a[4] * b[4] + a[5] * b[7], a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
  a[6] * b[0] + a[7] * b[3] + a[8] * b[6], a[6] * b[1] + a[7] * b[4] + a[8] * b[7], a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  a[9] * b[0] + a[10] * b[3] + a[11] * b[6] + b[9], a[9] * b[1] + a[10] * b[4] + a[11] * b[7] + b[10], a[9] * b[2] + a[10] * b[5] + a[11] * b[8] + b[11],
];

// <vertex x= y= z=/> veya <triangle v1= v2= v3=/> etiketlerinden 3'lü sayı dizisi (Float64Array).
// Hızlı yol: öznitelikler alışılmış sırada ise tek düzenli ifade; değilse genel okuma.
const countTags = (s, tag) => {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b`, 'g');
  let n = 0;
  while (re.exec(s)) n++;
  return n;
};
function readTriples(body, tag, keys, scale) {
  const n = countTags(body, tag);
  const out = new Float64Array(n * 3);
  const fast = new RegExp(`<(?:\\w+:)?${tag}\\s+${keys[0]}="([^"]*)"\\s+${keys[1]}="([^"]*)"\\s+${keys[2]}="([^"]*)"`, 'g');
  let m, i = 0;
  while (i < n && (m = fast.exec(body))) { out[i * 3] = +m[1] * scale; out[i * 3 + 1] = +m[2] * scale; out[i * 3 + 2] = +m[3] * scale; i++; }
  if (i === n) return out;
  // Genel yol (farklı öznitelik sırası, ek öznitelikler önde vb.)
  const re = new RegExp(`<(?:\\w+:)?${tag}\\b([^>]*)\\/?>`, 'g');
  i = 0;
  while ((m = re.exec(body))) { const t = attrs(m[1]); out[i * 3] = +t[keys[0]] * scale; out[i * 3 + 1] = +t[keys[1]] * scale; out[i * 3 + 2] = +t[keys[2]] * scale; i++; }
  return out;
}

// Bir .model dosyasındaki nesneler: id -> { verts, tris } veya { components: [{objectid, path, transform}] }
function parseModelXml(xml, selfPath) {
  const unitM = /<(?:\w+:)?model\b([^>]*)>/.exec(xml);
  const unit = UNITS[(unitM && attrs(unitM[1]).unit) || 'millimeter'] || 1;
  const objects = new Map();
  const objRe = /<(?:\w+:)?object\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?object>)/g;
  let m;
  while ((m = objRe.exec(xml))) {
    const a = attrs(m[1]);
    const body = m[3] || '';
    const obj = { id: a.id, verts: null, tris: null, paint: null, components: [] };
    if (/<(?:\w+:)?mesh\b/.test(body)) {
      obj.verts = readTriples(body, 'vertex', ['x', 'y', 'z'], unit);
      obj.tris = readTriples(body, 'triangle', ['v1', 'v2', 'v3'], 1);
      // Çok renkli boyama (Bambu Studio / Orca: paint_color, PrusaSlicer: slic3rpe:mmu_segmentation)
      if (/(paint_color|mmu_segmentation)=/.test(body)) {
        obj.paint = new Map();
        const pRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/g;
        let tm, ti = 0;
        while ((tm = pRe.exec(body))) {
          const pm = /(?:paint_color|mmu_segmentation)="([0-9A-Fa-f]+)"/.exec(tm[1]);
          if (pm) obj.paint.set(ti, pm[1]);
          ti++;
        }
      }
    }
    const cRe = /<(?:\w+:)?component\b([^>]*)\/?>/g;
    let c;
    while ((c = cRe.exec(body))) {
      const t = attrs(c[1]);
      obj.components.push({ objectid: t.objectid, path: t.path || null, transform: parseTransform(t.transform) });
    }
    obj.name = a.name || null;
    objects.set(String(a.id), obj);
  }
  const items = [];
  const buildM = /<(?:\w+:)?build\b[^>]*>([\s\S]*?)<\/(?:\w+:)?build>/.exec(xml);
  if (buildM) {
    const iRe = /<(?:\w+:)?item\b([^>]*)\/?>/g;
    let it;
    while ((it = iRe.exec(buildM[1]))) {
      const t = attrs(it[1]);
      items.push({ objectid: t.objectid, path: t.path || null, transform: parseTransform(t.transform) });
    }
  }
  return { path: selfPath, objects, items };
}

function rootModelPath(zip) {
  const rels = zip.read('_rels/.rels');
  if (rels) {
    const re = /<(?:\w+:)?Relationship\b([^>]*)\/?>/g;
    let m;
    while ((m = re.exec(rels.toString('utf8')))) {
      const a = attrs(m[1]);
      if (/3dmodel/i.test(a.Type || '') && a.Target) return a.Target.replace(/^\//, '');
    }
  }
  if (zip.entries.has('3d/3dmodel.model')) return '3D/3dmodel.model';
  const any = [...zip.entries.values()].find((e) => /\.model$/i.test(e.name));
  if (any) return any.name;
  throw new Error('3MF dosyasında 3B model bulunamadı.');
}

// Boyama verisi (PrusaSlicer TriangleSelector biçimi): onaltılık dizi sondan başa okunur, her karakter
// bir 4 bitlik grup. Grubun düşük 2 biti bölünen kenar sayısı (0 = yaprak). Yaprakta üst 2 bit durum
// (3 ise sonraki grup + 3); bölünmüşte çocuklar sırayla gelir. Durum 0 = nesnenin kendi filamenti,
// k = k. filament. Dönen değer: durum -> alan oranı (çocuklar eşit alan sayılır; yaklaşık).
function decodePaint(hex) {
  const nib = [];
  for (let i = hex.length - 1; i >= 0; i--) nib.push(parseInt(hex[i], 16));
  let p = 0;
  const out = new Map();
  const node = (w, depth) => {
    if (p >= nib.length || depth > 24) return;
    const code = nib[p++];
    const sides = code & 3;
    if (sides === 0) {
      let st = code >> 2;
      if (st === 3) st = (p < nib.length ? nib[p++] : 0) + 3;
      out.set(st, (out.get(st) || 0) + w);
      return;
    }
    const kids = sides + 1;
    for (let c = 0; c < kids; c++) node(w / kids, depth + 1);
  };
  node(1, 0);
  return out;
}
// Bambu Studio / Orca: Metadata/model_settings.config -> nesne ve parça filament numarası; project_settings -> filament renkleri
function readBambuMeta(zip) {
  const meta = { objects: new Map(), colors: [] };
  const ms = zip.read('Metadata/model_settings.config');
  if (ms) {
    const xml = ms.toString('utf8');
    const oRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
    let m;
    while ((m = oRe.exec(xml))) {
      const id = attrs(m[1]).id;
      const inner = m[2];
      const own = /<metadata\b[^>]*key="extruder"[^>]*value="(\d+)"/.exec(inner.replace(/<part\b[\s\S]*?<\/part>/g, ''));
      const nm = /<metadata\b[^>]*key="name"[^>]*value="([^"]*)"/.exec(inner.replace(/<part\b[\s\S]*?<\/part>/g, ''));
      const parts = new Map();
      const names = new Map();
      const pRe = /<part\b([^>]*)>([\s\S]*?)<\/part>/g;
      let pm;
      while ((pm = pRe.exec(inner))) {
        const e = /<metadata\b[^>]*key="extruder"[^>]*value="(\d+)"/.exec(pm[2]);
        const pid = String(attrs(pm[1]).id);
        if (e && Number(e[1]) > 0) parts.set(pid, Number(e[1]));
        const pn = /<metadata\b[^>]*key="name"[^>]*value="([^"]*)"/.exec(pm[2]);
        if (pn) names.set(pid, pn[1]);
      }
      meta.objects.set(String(id), { ext: own ? Number(own[1]) : 0, parts, names, name: nm ? nm[1] : null });
    }
  }
  const ps = zip.read('Metadata/project_settings.config');
  if (ps) {
    try {
      const j = JSON.parse(ps.toString('utf8'));
      const c = j.filament_colour || j.filament_color;
      if (Array.isArray(c)) meta.colors = c.map((x) => String(x).slice(0, 7));
    } catch (_) { /* ayar dosyası okunamazsa renksiz devam */ }
  }
  return meta;
}

function parse3mf(buf, { colors = false } = {}) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('Dosya 3MF değil (ZIP arşivi değil) veya bozuk.');
  const zip = readZip(buf);
  const models = new Map();
  const load = (p) => {
    const key = String(p).replace(/^\//, '').toLowerCase();
    if (models.has(key)) return models.get(key);
    const data = zip.read(p);
    if (!data) throw new Error(`3MF dosyasında "${p}" bulunamadı.`);
    const mdl = parseModelXml(data.toString('utf8'), String(p).replace(/^\//, ''));
    models.set(key, mdl);
    return mdl;
  };
  const root = load(rootModelPath(zip));

  let out = new Float32Array(9 * 1024);
  let len = 0;
  let tris = 0;
  // Renk bilgisi (colors: true): üçgen başına gövde no, filament no (0 = belirsiz) ve boyama
  const meta = colors ? readBambuMeta(zip) : null;
  let bodyOf = colors ? new Uint16Array(1024) : null;
  let extOf = colors ? new Uint8Array(1024) : null;
  const bodies = [];
  const paint = []; // [üçgen no, Map(durum -> oran)]
  const emit = (modelPath, objectid, tf, depth, ctx = {}) => {
    if (depth > 16) throw new Error('3MF dosyasında iç içe bileşenler çok derin (döngü olabilir).');
    const mdl = load(modelPath);
    const obj = mdl.objects.get(String(objectid));
    if (!obj) throw new Error(`3MF dosyasında ${objectid} numaralı nesne bulunamadı.`);
    if (obj.verts && obj.tris && obj.tris.length) {
      const V = obj.verts, T = obj.tris;
      tris += T.length / 3;
      if (tris > MAX_TRIANGLES) throw new Error('3MF modeli çok büyük (20 milyondan fazla üçgen).');
      if (len + T.length * 3 > out.length) { // büyüt
        const bigger = new Float32Array(Math.max(out.length * 2, len + T.length * 3));
        bigger.set(out.subarray(0, len)); out = bigger;
      }
      if (colors) {
        const first = len / 9;
        const cnt = T.length / 3;
        if (bodyOf.length < first + cnt) {
          const nb = new Uint16Array(Math.max(bodyOf.length * 2, first + cnt)); nb.set(bodyOf); bodyOf = nb;
          const ne = new Uint8Array(Math.max(extOf.length * 2, first + cnt)); ne.set(extOf); extOf = ne;
        }
        const om = meta.objects.get(String(ctx.root));
        const ext = om ? (om.parts.get(String(objectid)) || om.ext || 0) : 0;
        const b = Math.min(bodies.length, 65535);
        const nm = om ? (om.names.get(String(objectid)) || om.name) : null;
        bodies.push({ name: nm || ctx.name || obj.name || `Nesne ${bodies.length + 1}`, ext });
        bodyOf.fill(b, first, first + cnt);
        extOf.fill(Math.min(ext, 255), first, first + cnt);
        if (obj.paint) for (const [ti, hex] of obj.paint) paint.push([first + ti, decodePaint(hex)]);
      }
      for (let i = 0; i < T.length; i++) {
        const k = T[i] * 3;
        if (!(k >= 0 && k + 2 < V.length)) throw new Error('3MF dosyasında geçersiz üçgen.');
        const x = V[k], y = V[k + 1], z = V[k + 2];
        out[len++] = x * tf[0] + y * tf[3] + z * tf[6] + tf[9];
        out[len++] = x * tf[1] + y * tf[4] + z * tf[7] + tf[10];
        out[len++] = x * tf[2] + y * tf[5] + z * tf[8] + tf[11];
      }
    }
    for (const c of obj.components) emit(c.path || mdl.path, c.objectid, mul(c.transform, tf), depth + 1, { root: ctx.root, name: ctx.name });
  };
  const items = root.items.length ? root.items : [...root.objects.keys()].map((id) => ({ objectid: id, path: null, transform: IDENTITY }));
  for (const it of items) {
    const o = root.objects.get(String(it.objectid));
    emit(it.path || root.path, it.objectid, it.transform, 0, { root: it.objectid, name: o && o.name });
  }
  if (!len) throw new Error('3MF dosyasında üçgen bulunamadı.');
  const res = { triangles: len / 9, pos: out.slice(0, len) };
  if (colors) res.colors = { bodyOf: bodyOf.slice(0, len / 9), extOf: extOf.slice(0, len / 9), bodies, paint, filamentColors: meta.colors };
  return res;
}

module.exports = { parse3mf, readZip, decodePaint };
