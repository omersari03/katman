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
    const crc = buf.readUInt32LE(p + 16);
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
    entries.set(name.toLowerCase(), { name, method, crc, csize, usize, local });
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

// ZIP'in kopyası, yalnız bir dosyanın içeriği değişmiş hâlde. Diğer dosyalar sıkıştırılmış hâlleriyle aynen taşınır.
function zipReplace(buf, name, data) {
  const zip = readZip(buf);
  const key = String(name).toLowerCase();
  const parts = []; const dir = [];
  let at = 0;
  for (const [k, e] of zip.entries) {
    const raw = k === key ? zlib.deflateRawSync(data) : buf.subarray(e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28)).subarray(0, e.csize);
    const crc = k === key ? zlib.crc32(data) : e.crc;
    const usize = k === key ? data.length : e.usize;
    if (at + raw.length > 0xfffffff0 || usize > 0xfffffff0) throw new Error('3MF dosyası çok büyük.');
    const nm = Buffer.from(e.name, 'utf8');
    const head = (sig, extra) => {
      const h = Buffer.alloc(extra ? 46 : 30);
      const o = extra ? 2 : 0;
      h.writeUInt32LE(sig, 0); if (extra) h.writeUInt16LE(20, 4);
      h.writeUInt16LE(20, 4 + o); h.writeUInt16LE(0x0800, 6 + o); h.writeUInt16LE(k === key ? 8 : e.method, 8 + o); h.writeUInt32LE(0x00210000, 10 + o);
      h.writeUInt32LE(crc, 14 + o); h.writeUInt32LE(raw.length, 18 + o); h.writeUInt32LE(usize, 22 + o); h.writeUInt16LE(nm.length, 26 + o);
      if (extra) h.writeUInt32LE(at, 42);
      return h;
    };
    dir.push(head(0x02014b50, true), nm);
    parts.push(head(0x04034b50, false), nm, raw);
    at += 30 + nm.length + raw.length;
  }
  const cd = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(zip.entries.size, 8); end.writeUInt16LE(zip.entries.size, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, end]);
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

// ------------------------------------------------------------------ ağ verisi (bayt düzeyinde)
// Büyük modellerde XML'in neredeyse tamamı <vertex>/<triangle> etiketidir (yüzlerce MB). Bu bölümler metne
// çevrilmeden doğrudan baytlardan okunur: daha hızlıdır, az bellek ister ve tek metin sınırına (512 MB) takılmaz.
const LT = 60, GT = 62, SLASH = 47, EQ = 61, COLON = 58, QUOT = 34, APOS = 39;
const isSpace = (c) => c === 32 || c === 10 || c === 13 || c === 9;
const isNameEnd = (c) => isSpace(c) || c === GT || c === SLASH || c === undefined;
const POW10 = Array.from({ length: 23 }, (_, i) => Number('1e' + i));
// buf[a, b) aralığındaki ondalık sayı. Kısa sayılar doğrudan hesaplanır (tam sayı ÷ 10^k doğru yuvarlanır);
// üstel gösterim veya 15 basamaktan uzun sayılar Number() ile okunur. Sonuç her durumda Number() ile aynıdır.
function readNumber(buf, a, b) {
  let i = a, neg = false, v = 0, digits = 0, frac = -1;
  if (buf[i] === 45) { neg = true; i++; } else if (buf[i] === 43) i++;
  for (; i < b; i++) {
    const c = buf[i];
    if (c >= 48 && c <= 57) { v = v * 10 + (c - 48); if (v > 0) digits++; if (frac >= 0) frac++; }
    else if (c === 46 && frac < 0) frac = 0;
    else { digits = 99; break; }
  }
  if (digits > 15 || frac > 22 || i === a) { const s = buf.toString('latin1', a, b).trim(); return s ? Number(s) : NaN; }
  if (frac > 0) v /= POW10[frac];
  return neg ? -v : v;
}
// Büyüyen sayı dizisi (etiket sayısı baştan bilinmez)
function numberList(guess) {
  let a = new Float64Array(Math.max(guess, 48));
  let n = 0;
  return {
    push3(x, y, z) {
      if (n + 3 > a.length) { const b = new Float64Array(a.length * 2); b.set(a); a = b; }
      a[n] = x; a[n + 1] = y; a[n + 2] = z; n += 3;
    },
    get length() { return n; },
    done: () => a.slice(0, n),
  };
}
// <mesh> … </mesh> bölümü (buf[a, b)): köşeler, üçgenler ve varsa boyama (üçgen no -> onaltılık dizi)
function readMesh(buf, a, b, scale) {
  const verts = numberList(((b - a) / 90) | 0), tris = numberList(((b - a) / 45) | 0);
  const paint = new Map();
  let p = a;
  while (p < b) {
    p = buf.indexOf(LT, p);
    if (p < 0 || p >= b) break;
    p++;
    let s = p;
    while (p < b && !isNameEnd(buf[p])) { if (buf[p] === COLON) s = p + 1; p++; }
    const len = p - s, c0 = buf[s];
    const isV = len === 6 && c0 === 118 && buf.latin1Slice(s, p) === 'vertex';
    const isT = !isV && len === 8 && c0 === 116 && buf.latin1Slice(s, p) === 'triangle';
    if (!isV && !isT) continue;
    let v0 = NaN, v1 = NaN, v2 = NaN, hex = null;
    while (p < b) {
      while (p < b && (isSpace(buf[p]) || buf[p] === SLASH)) p++;
      if (buf[p] === GT || p >= b) break;
      let ns = p;
      while (p < b && buf[p] !== EQ && buf[p] !== GT) { if (buf[p] === COLON) ns = p + 1; p++; }
      if (buf[p] !== EQ) break;
      let ne = p;
      while (ne > ns && isSpace(buf[ne - 1])) ne--;
      p++;
      while (p < b && isSpace(buf[p])) p++;
      const quote = buf[p];
      if (quote !== QUOT && quote !== APOS) throw new Error('3MF dosyası bozuk (model verisi okunamadı).');
      const vs = ++p;
      while (p < b && buf[p] !== quote) p++;
      const ve = p++;
      const nl = ne - ns;
      if (isV) {
        if (nl !== 1) continue;
        const c = buf[ns];
        if (c === 120) v0 = readNumber(buf, vs, ve); else if (c === 121) v1 = readNumber(buf, vs, ve); else if (c === 122) v2 = readNumber(buf, vs, ve);
      } else if (nl === 2 && buf[ns] === 118) {
        const c = buf[ns + 1];
        if (c === 49) v0 = readNumber(buf, vs, ve); else if (c === 50) v1 = readNumber(buf, vs, ve); else if (c === 51) v2 = readNumber(buf, vs, ve);
      } else if (nl === 11 || nl === 16) {
        // Çok renkli boyama (Bambu Studio / Orca: paint_color, PrusaSlicer: slic3rpe:mmu_segmentation)
        const name = buf.latin1Slice(ns, ne);
        if (name === 'paint_color' || name === 'mmu_segmentation') { const h = buf.latin1Slice(vs, ve); if (/^[0-9A-Fa-f]+$/.test(h)) hex = h; }
      }
    }
    if (isV) verts.push3(v0 * scale, v1 * scale, v2 * scale);
    else { if (hex) paint.set(tris.length / 3, hex); tris.push3(v0, v1, v2); }
  }
  return { verts: verts.done(), tris: tris.done(), paint: paint.size ? paint : null };
}
// Belgeyi ikiye ayırır: ağ bölümleri (bayt aralığı) ve geri kalan kısa metin. Metinde her ağın yerine
// <mesh k="sıra"/> konur; nesne, bileşen ve yerleşim bilgisi bu metinden okunur.
function splitMeshes(buf) {
  const ranges = [];
  let text = '', from = 0, open = -1, p = 0;
  for (;;) {
    p = buf.indexOf('mesh', p, 'latin1');
    if (p < 0) break;
    let s = p;
    while (s > 0 && /[\w:.-]/.test(String.fromCharCode(buf[s - 1]))) s--;
    const prefixOk = s === p || buf[p - 1] === COLON;
    const after = p + 4;
    p = after;
    if (!prefixOk || !isNameEnd(buf[after])) continue;
    const closing = buf[s - 1] === SLASH && buf[s - 2] === LT;
    if (open < 0 && buf[s - 1] === LT) {
      const end = buf.indexOf(GT, after);
      if (end < 0) break;
      text += buf.toString('utf8', from, s - 1) + `<mesh k="${ranges.length}"/>`;
      if (buf[end - 1] === SLASH) { ranges.push([end, end]); from = end + 1; } else { open = end + 1; }
      p = end + 1;
    } else if (open >= 0 && closing) {
      ranges.push([open, s - 2]);
      from = buf.indexOf(GT, after) + 1 || buf.length;
      open = -1;
    }
  }
  if (open >= 0) throw new Error('3MF dosyası bozuk (model verisi yarım kalmış).');
  return { text: text + buf.toString('utf8', from), ranges };
}

// Bir .model dosyasındaki nesneler: id -> { verts, tris } veya { components: [{objectid, path, transform}] }
function parseModelXml(buf, selfPath) {
  const { text: xml, ranges } = splitMeshes(buf);
  const unitM = /<(?:\w+:)?model\b([^>]*)>/.exec(xml);
  const unit = UNITS[(unitM && attrs(unitM[1]).unit) || 'millimeter'] || 1;
  const objects = new Map();
  const objRe = /<(?:\w+:)?object\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:\w+:)?object>)/g;
  let m;
  while ((m = objRe.exec(xml))) {
    const a = attrs(m[1]);
    const body = m[3] || '';
    const obj = { id: a.id, verts: null, tris: null, paint: null, components: [] };
    const mm = /<mesh k="(\d+)"\/>/.exec(body);
    if (mm) {
      const [from, to] = ranges[Number(mm[1])];
      Object.assign(obj, readMesh(buf, from, to, unit));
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

const plain = (s) => s.replace(/&(lt|gt|quot|apos|amp);/g, (_, k) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[k]));
// Nesne adı → ürün adı: "02_Kucuk_Vazo_Desteksiz.stl_A" gibi adların uzantısı atılır, alt çizgiler boşluk olur
const objectTitle = (s) => plain(String(s || '')).replace(/\.(stl|3mf|step|stp|obj|amf)(?=$|[\s_:-])/gi, ' ').replace(/[_+]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
// Tabladaki nesne adlarından: hepsi aynı parçaysa kaç kopya olduğu (değilse 1) ve tablanın adı yoksa önerilecek ad
function plateTitle(names) {
  const list = names.map(objectTitle);
  const uniq = [...new Set(list)];
  const same = uniq.length === 1 && !!uniq[0];
  return { copies: same ? list.length : 1, title: same ? uniq[0] : null };
}

// Dilimleyici projesindeki tablalar (Bambu Studio / Orca / Anycubic): sıra no, ad, üzerindeki nesneler
function plateList(zip) {
  const ms = zip.read('Metadata/model_settings.config');
  if (!ms) return [];
  const xml = ms.toString('utf8');
  const names = new Map();
  const oRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
  let m;
  while ((m = oRe.exec(xml))) names.set(String(attrs(m[1]).id), (/<metadata\b[^>]*key="name"[^>]*value="([^"]*)"/.exec(m[2].replace(/<part\b[\s\S]*?<\/part>/g, '')) || [])[1] || '');
  return (xml.match(/<plate>[\s\S]*?<\/plate>/g) || []).map((body, i) => {
    const get = (key, s = body) => (new RegExp(`<metadata\\s+key="${key}"\\s+value="([^"]*)"`).exec(s) || [])[1];
    const items = (body.match(/<model_instance>[\s\S]*?<\/model_instance>/g) || []).map((x) => ({ id: String(get('object_id', x) || ''), instance: Number(get('instance_id', x)) || 0 }));
    return { index: Number(get('plater_id')) || i + 1, name: plain(get('plater_name') || '').trim() || null, objects: items.length, items, ...plateTitle(items.map((x) => names.get(x.id) || '')) };
  });
}

// 3MF'in içindeki dilimleme ayarları (project_settings.config). Tahmin, varsayılan ayar yerine dosyanın kendi ayarıyla yapılır.
function projectSettings(zip) {
  const ps = zip.read('Metadata/project_settings.config');
  if (!ps) return null;
  try { const j = JSON.parse(ps.toString('utf8')); return j && typeof j === 'object' ? j : null; } catch (_) { return null; }
}
function projectParams(j) {
  if (!j) return null;
  const n = (k) => { const v = parseFloat(Array.isArray(j[k]) ? j[k][0] : j[k]); return Number.isFinite(v) ? v : null; };
  const nozzle = n('nozzle_diameter') || 0.4;
  const line = String(j.sparse_infill_line_width || j.line_width || '').includes('%') ? null : n('sparse_infill_line_width') || n('line_width');
  const top = n('top_shell_layers'); const bottom = n('bottom_shell_layers');
  const out = {
    layer_mm: n('layer_height') || null, walls: n('wall_loops'), infill_pct: n('sparse_infill_density'), line_mm: line > 0.1 ? line : nozzle * 1.05,
    top_bottom_layers: top !== null && bottom !== null ? (top + bottom) / 2 : null, support: j.enable_support === undefined ? null : ['1', 'true'].includes(String(j.enable_support)),
  };
  return out.layer_mm ? Object.fromEntries(Object.entries(out).filter(([, v]) => v !== null)) : null;
}

// plates: true → modele ek olarak tablaların üçgen aralıkları da döner (plateRanges); nesneler tabla sırasıyla dizilir
function parse3mf(buf, { colors = false, plates = false } = {}) {
  if (!Buffer.isBuffer(buf)) buf = Buffer.from(buf);
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('Dosya 3MF değil (ZIP arşivi değil) veya bozuk.');
  const zip = readZip(buf);
  const models = new Map();
  const load = (p) => {
    const key = String(p).replace(/^\//, '').toLowerCase();
    if (models.has(key)) return models.get(key);
    const data = zip.read(p);
    if (!data) throw new Error(`3MF dosyasında "${p}" bulunamadı.`);
    const mdl = parseModelXml(data, String(p).replace(/^\//, ''));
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
  const place = (it) => {
    const o = root.objects.get(String(it.objectid));
    emit(it.path || root.path, it.objectid, it.transform, 0, { root: it.objectid, name: o && o.name });
  };
  const plateRanges = [];
  if (plates) {
    // Aynı nesnenin n. yerleşimi = instance_id n
    const byKey = new Map(); const seen = new Map();
    for (const it of items) { const id = String(it.objectid); const k = seen.get(id) || 0; seen.set(id, k + 1); byKey.set(`${id}|${k}`, it); }
    for (const p of plateList(zip)) {
      const from = len;
      for (const x of p.items) { const it = byKey.get(`${x.id}|${x.instance}`); if (it) { place(it); byKey.delete(`${x.id}|${x.instance}`); } }
      // Dilimleyicinin projeye koyduğu tabla resmi (dosya dilimlenmemiş olsa da vardır)
      const png = zip.read(`Metadata/plate_${p.index}.png`);
      if (len > from) plateRanges.push({ index: p.index, name: p.name || p.title, objects: p.objects, copies: p.copies, png: png && png.length < 4e6 && png.length > 8 && png.readUInt32BE(0) === 0x89504e47 ? png : null, from: from / 9, to: len / 9 });
    }
    if (!plateRanges.length) items.forEach(place);
  } else items.forEach(place);
  if (!len) {
    // .gcode.3mf yalnız dilimlenmiş sonucu taşır, model içermez
    if ([...zip.entries.keys()].some((n) => /^metadata\/plate_\d+\.gcode$/.test(n))) throw Object.assign(new Error('Bu dilimlenmiş bir dosya, içinde 3B model yok; gram ve süreleri "Dosya ekle" ile ürüne yazılır.'), { code: 'NO_MODEL' });
    throw Object.assign(new Error('3MF dosyasında üçgen bulunamadı.'), { code: 'NO_MODEL' });
  }
  const res = { triangles: len / 9, pos: out.slice(0, len), plates: plateList(zip).filter((p) => p.objects > 0).length || 1 };
  if (plates) { res.plateRanges = plateRanges; res.settings = projectParams(projectSettings(zip)); }
  if (colors) res.colors = { bodyOf: bodyOf.slice(0, len / 9), extOf: extOf.slice(0, len / 9), bodies, paint, filamentColors: meta.colors };
  return res;
}

module.exports = { parse3mf, readZip, zipReplace, decodePaint, plateList, plateTitle, projectSettings, projectParams };
