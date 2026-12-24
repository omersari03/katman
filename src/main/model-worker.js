'use strict';
// 3B model okuma ve hesaplarını ayrı bir iş parçacığında yapar; pencere bu sırada donmaz.
// Her iş için ayrı çalışır ve sonucu gönderip biter (modelservice.js başlatır, vazgeçilince durdurur).
// Girdi: { op, ...veri }. Çıktı: { ok, result } veya { ok:false, error, unexpected }.
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const stl = require('./stl');
const { simplify } = require('./meshsimplify');

// Kullanıcıya gösterilecek, beklenen hatalar (bozuk dosya vb.)
const readModel = async (buf, ext) => {
  try { return await stl.parseModelAsync(buf, ext); } catch (e) { throw Object.assign(new Error(e.message), { expected: true, code: e.code }); }
};
// Köşeler paylaşımlı belleğe konur: ana süreç ve sonraki işler kopyalamadan kullanır
const share = (pos) => {
  const s = new Float32Array(new SharedArrayBuffer(pos.byteLength));
  s.set(pos);
  return s;
};
// STEP'in üçgenlere çevrilmiş hali "<dosya>.mesh" olarak saklanır; silinirse yeniden üretilir
const isStep = (f) => /\.(step|stp)$/i.test(f);
const readMeshCache = (p) => {
  try {
    const b = fs.readFileSync(p + '.mesh');
    if (b.length < 36 || b.length % 36) return null;
    const pos = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    return { triangles: pos.length / 9, pos };
  } catch (_) { return null; }
};
const writeMeshCache = (p, { pos }) => {
  // Önbellek yazılamazsa (disk dolu, dosya kilitli) model yine açılır; yalnızca sonraki açılış yavaş olur
  try { fs.writeFileSync(p + '.mesh', Buffer.from(pos.buffer, pos.byteOffset, pos.byteLength)); } catch (_) { fs.rmSync(p + '.mesh', { force: true }); }
};
// Tam model (paylaşımlı bellek) + pencere önizlemesi + ürün formundaki küçük resim
const views = (pos, previewMax, thumbMax) => {
  const preview = simplify(pos, previewMax);
  return { pos: share(pos), preview, thumb: simplify(preview, thumbMax) };
};

// Tabla tabla tahmin (3MF projesi): her tabla kendi başına ölçülür. support: projede destek kapalıysa destek gramı sayılmaz
const plateAnalyses = (mesh, params) => (mesh.plateRanges || []).map((r) => {
  const a = mesh.plateRanges.length > 1 ? analyzeMesh({ pos: mesh.pos.subarray(r.from * 9, r.to * 9), closed: true }, params) : null;
  return { index: r.index, name: r.name, objects: r.objects, copies: r.copies, thumbnail: r.png ? 'data:image/png;base64,' + r.png.toString('base64') : null, analysis: a };
});
const paramsOf = (mesh, params) => (mesh.settings ? { ...params, ...mesh.settings, own_settings: true } : params);

const ops = {
  // Dosyayı okur, hesaplar ve içerik özetiyle "modeller" klasörüne kopyalar
  async import({ src, ext, modelsDir, params, previewMax, thumbMax }) {
    const buf = fs.readFileSync(src);
    const mesh = await readModel(buf, ext);
    const own = paramsOf(mesh, params); // 3MF projesinin kendi katman, duvar ve dolgu ayarı varsayılandan doğrudur
    const analysis = analyzeMesh(mesh, own);
    const plateInfo = plateAnalyses(mesh, own).map((p) => ({ ...p, analysis: p.analysis || analysis }));
    const file = crypto.createHash('sha256').update(buf).digest('hex') + ext;
    const dst = path.join(modelsDir, file);
    if (!fs.existsSync(dst)) {
      // Yarım kalan kopya asıl adla görünmesin: önce geçici ada yazılır
      const tmp = `${dst}.${process.pid}-${Date.now()}.tmp`;
      try { fs.writeFileSync(tmp, buf); fs.renameSync(tmp, dst); } finally { fs.rmSync(tmp, { force: true }); }
    }
    if (isStep(file)) writeMeshCache(dst, mesh);
    return { file, analysis, plates: mesh.plates || 1, plate_list: plateInfo, settings: mesh.settings || null, ...views(mesh.pos, previewMax, thumbMax) };
  },
  // Kayıtlı dosyayı belleğe alır
  async load({ path: p, previewMax, thumbMax }) {
    let mesh = isStep(p) ? readMeshCache(p) : null;
    if (!mesh) {
      mesh = await readModel(fs.readFileSync(p), p);
      if (isStep(p)) writeMeshCache(p, mesh);
    }
    return { plates: mesh.plates || 1, settings: mesh.settings || null, ...views(mesh.pos, previewMax, thumbMax) };
  },
  analyze: ({ pos, closed, params }) => analyzeMesh({ pos, closed }, params),
  risk: ({ pos, params, orientations }) => require('./printrisk').analyzeRisk({ pos }, params, orientations),
  // Renklendirme: gövde etiketleri ve 3MF'teki filament/boyama bilgisi (dosyadan renkleriyle okunur)
  async colors({ path: p, pos, rotate, limit }) {
    const mesh = /\.3mf$/i.test(p) ? await readModel(fs.readFileSync(p), p) : { pos };
    const n = mesh.pos.length / 9;
    if (n > limit) throw Object.assign(new Error(`Model renklendirme için çok büyük (${Math.round(n).toLocaleString('tr-TR')} üçgen; en fazla 1,5 milyon). Parçaları ayrı dosyalar olarak ekleyin veya renk gramlarını elle girin.`), { expected: true });
    const cd = stl.colorData(mesh);
    const rotated = stl.rotate(mesh.pos, rotate);
    return { pos: rotated.buffer instanceof SharedArrayBuffer ? Float32Array.from(rotated) : rotated, ...cd };
  },
  // Dilimleyiciye verilecek proje: ayarlarında düzeltme gerekiyorsa (slicer.js → fixedProject) kopyası yazılır
  slicePrepare({ path: p, out }) {
    const buf = fs.readFileSync(p);
    const { readZip, projectSettings, zipReplace } = require('./threemf');
    const cfg = projectSettings(readZip(buf));
    if (!cfg) return { project: false };
    const fixed = require('./slicer').fixedProject(cfg);
    if (!fixed) return { project: true, path: p };
    fs.writeFileSync(out, zipReplace(buf, 'Metadata/project_settings.config', Buffer.from(JSON.stringify(fixed), 'utf8')));
    return { project: true, path: out };
  },
  sliceStl({ pos, rotate, out }) {
    const p = stl.rotate(pos, rotate || 'none');
    const n = p.length / 9;
    const b = Buffer.alloc(84 + n * 50); // normaller sıfır: dilimleyici köşelerden kendisi hesaplar
    b.writeUInt32LE(n, 80);
    for (let t = 0; t < n; t++) for (let k = 0; k < 9; k++) b.writeFloatLE(p[t * 9 + k], 84 + t * 50 + 12 + k * 4);
    fs.writeFileSync(out, b);
    return true;
  },
  // Dilimlenmiş dosya (G-code / .gcode.3mf): süre, gram, önizleme resmi
  sliced({ path: p, name, support }) {
    const size = fs.statSync(p).size;
    let buf;
    const fd = fs.openSync(p, 'r');
    try {
      const head = Buffer.alloc(Math.min(4, size));
      fs.readSync(fd, head, 0, head.length, 0);
      const zip = head.length === 4 && head.readUInt32LE(0) === 0x04034b50;
      // Düz G-code'da bilgiler baştaki ve sondaki yorumlardadır; dev dosyanın tamamı okunmaz
      if (zip || size <= 6e6) buf = fs.readFileSync(p);
      else {
        const a = Buffer.alloc(3e6); const b = Buffer.alloc(3e6);
        fs.readSync(fd, a, 0, a.length, 0); fs.readSync(fd, b, 0, b.length, size - b.length);
        buf = Buffer.concat([a, Buffer.from('\n'), b]);
      }
    } finally { fs.closeSync(fd); }
    let res;
    try { res = require('./gcode').parseSliced(buf, name, { support }); } catch (e) { throw Object.assign(e, { expected: true }); }
    return { ...res, plates: res.plates.map((x) => ({ ...x, thumbnail: x.thumbnail ? 'data:image/png;base64,' + x.thumbnail.toString('base64') : null })) };
  },
};
function analyzeMesh(mesh, params) {
  try { return stl.analyze(mesh, params); } catch (e) { throw Object.assign(e, { expected: true }); }
}

(async () => {
  try {
    const result = await ops[workerData.op](workerData);
    parentPort.postMessage({ ok: true, result });
  } catch (e) {
    parentPort.postMessage({ ok: false, error: e && e.message ? e.message : String(e), code: e && e.code, stack: e && e.stack, expected: !!(e && e.expected) });
  }
})();
