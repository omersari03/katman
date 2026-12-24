'use strict';
// Dilimlenmiş dosya okuyucu: dilimleyicinin hesapladığı süre, filament başına gram, renk / tür, destek filamenti,
// tabladaki ürün adedi ve önizleme resmi.
// Desteklenen: Orca tabanlı dilimleyiciler (Anycubic Slicer Next, OrcaSlicer, Bambu Studio), PrusaSlicer, SuperSlicer, Cura.
//  - .gcode (düz metin): başlık ve sondaki "; anahtar = değer" yorumları
//  - .gcode.3mf (Bambu / Orca "dilimlenmiş plakayı dışa aktar"): Metadata/slice_info.config + plate_N.gcode + plate_N.png
const { readZip, plateList, plateTitle } = require('./threemf');

const r2 = (x) => Math.round(x * 100) / 100;
const r1 = (x) => Math.round(x * 10) / 10;
// "1d 2h 3m 4s" / "2h 39m 29s" / "45m" / "01:02:03" / saniye sayısı → dakika
function parseDuration(s) {
  if (s === undefined || s === null) return null;
  const str = String(s).trim();
  if (/^\d+(\.\d+)?$/.test(str)) return Math.round(Number(str) / 60); // saniye
  let m = /^(\d+):(\d{1,2}):(\d{1,2})$/.exec(str);
  if (m) return Number(m[1]) * 60 + Number(m[2]) + Math.round(Number(m[3]) / 60);
  let total = 0; let any = false;
  const re = /(\d+(?:\.\d+)?)\s*(d|h|m|s)\b/gi;
  while ((m = re.exec(str))) { any = true; const v = Number(m[1]); total += m[2].toLowerCase() === 'd' ? v * 1440 : m[2].toLowerCase() === 'h' ? v * 60 : m[2].toLowerCase() === 'm' ? v : v / 60; }
  return any ? Math.round(total) : null;
}
// "a;b", "a, b", '"x";"y"' → dizi
const list = (v, sep = /[;,]/) => (v === undefined || v === null ? [] : String(v).split(sep).map((x) => x.trim().replace(/^"(.*)"$/, '$1')));
const nums = (v) => list(v).map((x) => Number(x)).filter((x) => Number.isFinite(x));
const hexColor = (c) => { const m = /#?([0-9a-f]{6})/i.exec(String(c || '')); return m ? '#' + m[1].toUpperCase() : null; };

// G-code metninden "; anahtar = değer" ve "; anahtar: değer" satırları (ilk görülen değer kalır, sondaki ayar bloğu önceliklidir)
function commentMap(text) {
  const map = new Map();
  const re = /^;\s*([A-Za-z][^=:\r\n]{0,80}?)\s*[=:]\s*(.*?)\s*$/gm;
  let m;
  while ((m = re.exec(text))) {
    const k = m[1].trim().toLowerCase();
    if (!map.has(k)) map.set(k, m[2]);
  }
  return map;
}
function thumbnails(text) {
  const out = [];
  const re = /^; thumbnail(?:_(PNG|JPG|QOI))? begin (\d+)x(\d+) \d+[^\r\n]*\r?\n([\s\S]*?)^; thumbnail(?:_\w+)? end/gm;
  let m;
  while ((m = re.exec(text))) {
    const buf = Buffer.from(m[4].replace(/^;\s?/gm, '').replace(/\s+/g, ''), 'base64');
    if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) out.push({ w: Number(m[2]), h: Number(m[3]), png: buf });
  }
  out.sort((a, b) => b.w * b.h - a.w * a.h);
  return out[0] ? out[0].png : null;
}

// Tek bir G-code metninden plaka bilgisi
function fromGcodeText(text) {
  const c = commentMap(text);
  const get = (...keys) => { for (const k of keys) if (c.has(k)) return c.get(k); return undefined; };
  let grams = nums(get('filament used [g]', 'total filament weight [g]'));
  const mm = nums(get('filament used [mm]', 'total filament length [mm]'));
  const density = nums(get('filament_density', 'filament density'));
  const diameter = nums(get('filament_diameter'));
  // Cura: ";Filament used: 1.23m, 0.5m" (metre); gram yoksa uzunluk ve yoğunluktan hesaplanır
  if (!grams.length) {
    const cura = get('filament used');
    const meters = cura ? list(cura, /,/).map((x) => Number(String(x).replace(/m$/i, ''))).filter(Number.isFinite) : [];
    const lens = mm.length ? mm : meters.map((x) => x * 1000);
    grams = lens.map((L, i) => { const d = diameter[i] || diameter[0] || 1.75; const rho = density[i] || density[0] || 1.24; return r1((Math.PI * (d / 2) ** 2 * L * rho) / 1000); });
  }
  // Bambu Studio iki süreyi tek satıra yazar ("model printing time: …; total estimated time: …"); toplam süre esastır
  const bambu = /^; model printing time:[^;\r\n]*;\s*total estimated time:\s*([^;\r\n]+)/m.exec(text);
  const minutes = bambu ? parseDuration(bambu[1]) : parseDuration(get('estimated printing time (normal mode)', 'total estimated time', 'estimated printing time', 'model printing time', 'print_time', 'time'));
  const colors = list(get('filament_colour', 'extruder_colour')).map(hexColor);
  const types = list(get('filament_type'));
  const names = list(get('filament_settings_id'), /;/);
  const vendors = list(get('filament_vendor'));
  const supportIdx = Number(get('support_filament', 'support_material_extruder')) || 0;
  const ifaceIdx = Number(get('support_interface_filament', 'support_material_interface_extruder')) || 0;
  const wipe = nums(get('total filament used for wipe tower [g]', 'filament used for wipe tower [g]'));
  const filaments = grams.map((g, i) => ({
    index: i + 1, grams: r1(g), type: types[i] || types[0] || null, color: colors[i] || null,
    name: names[i] || null, vendor: vendors[i] || vendors[0] || null,
    support: (supportIdx === i + 1 || ifaceIdx === i + 1) && grams.length > 1,
  }));
  let objects = Number(String(get('model_instances') || '').trim()) || 0;
  if (!objects) {
    const oi = get('objects_info');
    try { const j = JSON.parse(oi); if (Array.isArray(j.objects)) objects = j.objects.length; } catch (_) { /* yok */ }
  }
  const generator = (/^; generated by (.+?)(?: on \d|$)/m.exec(text) || /^;\s*Generated with (.+)$/m.exec(text) || /^; (BambuStudio [\d.]+)\s*$/m.exec(text) || [])[1] || null;
  const total = nums(get('total filament used [g]'))[0];
  return {
    generator: generator ? generator.trim() : (/;FLAVOR:/.test(text) ? 'Cura' : null),
    minutes, filaments, objects: objects || null,
    total_g: r1(total || grams.reduce((a, x) => a + x, 0)), wipe_g: wipe.length ? r1(wipe[0]) : null,
    printer: get('printer_model', 'printer_settings_id') ? String(get('printer_model') || get('printer_settings_id')).replace(/^"|"$/g, '') : null,
    settings: {
      layer_mm: Number(get('layer_height')) || null,
      nozzle_mm: Number(list(get('nozzle_diameter'))[0]) || null,
      infill: get('sparse_infill_density', 'fill_density', 'infill_sparse_density') || null,
      support: get('enable_support', 'support_material') !== undefined ? ['1', 'true'].includes(String(get('enable_support', 'support_material')).trim()) : null,
      height_mm: Number(get('max_z_height')) || null,
    },
    thumbnail: thumbnails(text),
  };
}

// Bambu / Orca slice_info.config
function fromSliceInfo(xml) {
  const plates = [];
  const pre = /<plate>([\s\S]*?)<\/plate>/g;
  let pm;
  while ((pm = pre.exec(xml))) {
    const body = pm[1];
    const meta = {};
    const mre = /<metadata\s+key="([^"]+)"\s+value="([^"]*)"\s*\/>/g;
    let m;
    while ((m = mre.exec(body))) meta[m[1]] = m[2];
    const filaments = [];
    const fre = /<filament\s+([^>]*?)\/?>/g;
    while ((m = fre.exec(body))) {
      const a = {};
      m[1].replace(/(\w+)="([^"]*)"/g, (_, k, v) => { a[k] = v; return ''; });
      filaments.push({ index: Number(a.id) || filaments.length + 1, grams: r2(Number(a.used_g) || 0), type: a.type || null, color: hexColor(a.color), name: a.tray_info_idx || null, vendor: null,
        support: a.used_for_support === 'true' && a.used_for_object === 'false' }); // yalnız destekte kullanılan filament
    }
    const objects = (body.match(/<object\s[^>]*?(?:skipped="false"|\/>)/g) || []).length || (body.match(/<object\s/g) || []).length;
    const { copies, title } = plateTitle((body.match(/<object\s[^>]*>/g) || []).filter((o) => !/skipped="true"/.test(o)).map((o) => (/\sname="([^"]*)"/.exec(o) || [])[1] || ''));
    plates.push({ index: Number(meta.index) || plates.length + 1, minutes: meta.prediction ? Math.round(Number(meta.prediction) / 60) : null, total_g: r2(Number(meta.weight) || filaments.reduce((a, f) => a + f.grams, 0)), filaments, objects: objects || null, copies, title, support_used: meta.support_used === 'true' });
  }
  return plates;
}

// Tablanın ölçüsü (mm): en büyük nesnenin tabandaki kutusu + baskı yüksekliği
function plateDims(zip, p) {
  const raw = zip.read(`Metadata/plate_${p.index}.json`);
  if (!raw) return null;
  let boxes = [];
  try { boxes = (JSON.parse(raw.toString('utf8')).bbox_objects || []).filter((o) => Array.isArray(o.bbox) && !/wipe_tower/i.test(o.name || '')).map((o) => [o.bbox[2] - o.bbox[0], o.bbox[3] - o.bbox[1]]); } catch (_) { return null; }
  const big = boxes.filter((b) => b[0] > 0 && b[1] > 0).sort((a, b) => b[0] * b[1] - a[0] * a[1])[0];
  return big ? [big[0], big[1], (p.settings && p.settings.height_mm) || 0].map((x) => Math.round(x * 10) / 10) : null;
}

// Desteğin payı: G-code'daki "FEATURE: Support" bölümlerinde itilen filament / toplam (0–1)
function supportShare(text) {
  let total = 0; let sup = 0; let on = false; let rel = true; let last = 0;
  let at = 0;
  while (at < text.length) {
    let nl = text.indexOf('\n', at);
    if (nl < 0) nl = text.length;
    const c = text.charCodeAt(at);
    if (c === 59) { // ;
      if (text.startsWith('; FEATURE:', at) || text.startsWith(';TYPE:', at)) on = /support/i.test(text.slice(at, nl));
    } else if (c === 77) { if (text.startsWith('M83', at)) rel = true; else if (text.startsWith('M82', at)) rel = false; } else if (c === 71 && (text.charCodeAt(at + 1) === 49 || text.charCodeAt(at + 1) === 50 || text.charCodeAt(at + 1) === 51)) { // G1 G2 G3
      const e = text.lastIndexOf('E', nl);
      if (e > at) {
        const v = parseFloat(text.slice(e + 1, nl));
        const d = rel ? v : v - last;
        if (!rel) last = v;
        if (d) { total += d; if (on) sup += d; } // geri çekmeler artı ve eksi olarak birbirini götürür
      }
    } else if (!rel && text.startsWith('G92 E', at)) last = parseFloat(text.slice(at + 5, nl)) || 0;
    at = nl + 1;
  }
  return total > 0 ? Math.min(1, Math.max(0, sup / total)) : 0;
}

// buf: dosyanın tamamı (3MF) veya baş + son kısmı (G-code metni). name: dosya adı
// support: true → tablalara desteğin gramı da yazılır (G-code'un tamamı okunur)
function parseSliced(buf, name = '', { support = false } = {}) {
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;
  if (!isZip) {
    if (buf.length > 4 && buf.subarray(0, 4).toString('latin1') === 'GCDE') throw new Error('İkili G-code (.bgcode) okunamıyor. Dilimleyicide "ikili G-code" seçeneğini kapatıp düz .gcode olarak kaydedin.');
    const text = buf.toString('utf8');
    if (!/^;/m.test(text)) throw new Error('Bu dosya dilimlenmiş bir G-code dosyasına benzemiyor.');
    const p = fromGcodeText(text);
    if (!p.filaments.length && !p.minutes) throw new Error('Dosyada dilimleyici bilgisi (süre / filament gramı) bulunamadı. Dilimleyicinin yorum satırlarını kaldırmadığından emin olun.');
    return { kind: 'gcode', file: name, generator: p.generator, printer: p.printer, settings: p.settings, plates: [{ index: 1, ...p }] };
  }
  const zip = readZip(buf);
  const names = [...zip.entries.keys()];
  const si = zip.read('Metadata/slice_info.config');
  let plates = si ? fromSliceInfo(si.toString('utf8')) : [];
  const gcodes = names.filter((n) => /^Metadata\/plate_\d+\.gcode$/i.test(n));
  if (!plates.length && !gcodes.length) throw Object.assign(new Error('Bu 3MF dosyası dilimlenmemiş (içinde G-code yok).'), { code: 'UNSLICED' });
  let generator = null; let printer = null; let settings = null;
  const byIndex = new Map(plates.map((p) => [p.index, p]));
  let budget = 800e6; // çok tablalı dosyada G-code'ların toplamı arşiv sınırını aşabilir; gramı ve süresi bilinen tablada G-code şart değildir
  for (const g of gcodes) {
    const idx = Number(/plate_(\d+)/i.exec(g)[1]);
    budget -= zip.entries.get(g).usize;
    const known = byIndex.get(idx);
    if (budget < 0 && known && known.minutes && known.filaments.length) continue;
    const raw = zip.read(g);
    // Büyük G-code'larda yalnızca baş ve son yeterli
    const text = raw.length > 6e6 ? raw.subarray(0, 3e6).toString('utf8') + '\n' + raw.subarray(raw.length - 3e6).toString('utf8') : raw.toString('utf8');
    const t = fromGcodeText(text);
    generator = generator || t.generator; printer = printer || t.printer; settings = settings || t.settings;
    const p = byIndex.get(idx);
    if (!p) { const np = { index: idx, ...t }; plates.push(np); byIndex.set(idx, np); continue; }
    if (!p.minutes) p.minutes = t.minutes;
    if (!p.filaments.length) p.filaments = t.filaments;
    // slice_info'da destek filamenti yazmaz; G-code ayarından işaretlenir (sıra numarası filament id ile eşleşir)
    for (const f of p.filaments) { const tf = t.filaments.find((x) => x.index === f.index); if (tf) { f.support = f.support || tf.support; f.name = f.name || tf.name; f.vendor = tf.vendor; f.type = f.type || tf.type; f.color = f.color || tf.color; } }
    if (!p.objects) p.objects = t.objects;
    p.settings = t.settings;
    p.wipe_g = t.wipe_g;
    if (support) p.support_g = r2(p.total_g * supportShare(raw.toString('latin1')));
  }
  for (const p of plates) {
    const png = zip.read(`Metadata/plate_${p.index}.png`) || zip.read(`Metadata/plate_no_light_${p.index}.png`);
    p.thumbnail = p.thumbnail || (png && png.readUInt32BE(0) === 0x89504e47 ? png : null);
  }
  plates.sort((a, b) => a.index - b.index);
  plates = plates.filter((p) => p.filaments.some((f) => f.grams > 0) || p.minutes);
  // Projede olup dilimlenmemiş tablalar: toplam eksik kalacağı için pencerede uyarılır
  const all = plateList(zip);
  for (const p of plates) {
    const known = all.find((x) => x.index === p.index) || {};
    // Tablaya ad verilmemişse üzerindeki parçanın adı kullanılır; kopya sayısı bilinmiyorsa null
    p.name = known.name || p.title || known.title || null;
    p.copies = p.copies || (known.objects ? known.copies : null);
    p.dims = plateDims(zip, p);
    delete p.title;
  }
  const unsliced = all.filter((x) => x.objects > 0 && !plates.some((p) => p.index === x.index)).map((x) => x.index);
  return { kind: '3mf', file: name, generator, printer, settings, plates, unsliced };
}

module.exports = { supportShare, parseSliced, parseDuration, fromGcodeText };
