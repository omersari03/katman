'use strict';
// 3B model işleri (okuma, analiz, baskı riskleri, renk verisi): ana süreçte yalnızca sıra ve önbellek tutulur,
// hesap model-worker.js iş parçacığındadır. Böylece milyonlarca üçgenli dosyalarda program yanıt vermeye devam eder.
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const stl = require('./stl');
const { UserError } = require('./services');
const { createSlicer } = require('./slicer');

// Paketlenmiş programda iş parçacığı dosyaları app.asar dışına açılır (package.json → build.asarUnpack).
const WORKER = path.join(__dirname, 'model-worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const FILE_RE = /^[a-f0-9]{64}\.(stl|3mf|step|stp)$/;
const PREVIEW_MAX = 500000;           // analiz penceresindeki önizleme (üçgen)
const THUMB_MAX = 60000;              // ürün formundaki küçük resim
const COLOR_MAX_TRIANGLES = 1500000;
const MAX_FILE_MB = 400;
const CACHE_BYTES = 256 * 1024 * 1024; // bellekte tutulan modellerin toplam sınırı (en az bir model kalır)
const THUMB_FILES = 300;              // diskte tutulan küçük resim modeli sayısı
const SLICE_FILES = 400;              // diskte tutulan dilimleme sonucu sayısı
const READ_BYTES = 16 * 1024 * 1024;  // aynı anda okunan dosyaların toplam sınırı; büyük dosya tek başına okunur

/**
 * @param {{ modelsDir: () => string, thumbsDir: () => string, slicesDir?: () => string, log: Function }} o
 */
function createModelService({ modelsDir, thumbsDir, slicesDir = null, log, slicer: slicerOptions = {} }) {
  const running = new Map(); // iş adı -> Set(durdurma)
  const models = new Map();  // dosya -> Promise<{ pos, preview, closed }> (son kullanılan sonda)
  const risks = new Map();   // dosya + ayarlar -> sonuç

  const cancelled = new Set(); // durdurulan işler (henüz başlamamış adımları da başlamasın)
  const gaveUp = () => Object.assign(new UserError('İşlemden vazgeçildi.'), { cancelled: true });

  // job: arayüzün verdiği iş adı; cancel(job) o işi durdurur.
  const run = (op, data, job = null) => new Promise((resolve, reject) => {
    if (job && cancelled.has(job)) { reject(gaveUp()); return; }
    const w = new Worker(WORKER, { workerData: { op, ...data } });
    let done = false;
    const stop = () => finish(reject, gaveUp());
    const finish = (fn, v) => {
      if (done) return;
      done = true;
      if (job && running.has(job)) { running.get(job).delete(stop); if (!running.get(job).size) running.delete(job); }
      w.terminate().catch(() => {});
      fn(v);
    };
    if (job) { if (!running.has(job)) running.set(job, new Set()); running.get(job).add(stop); }
    w.once('message', (r) => {
      if (r.ok) return finish(resolve, r.result);
      if (r.expected) return finish(reject, Object.assign(new UserError(r.error), r.code ? { code: r.code } : {}));
      finish(reject, Object.assign(new Error(r.error), { stack: r.stack }));
    });
    w.once('error', (e) => finish(reject, e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new UserError('Model bu bilgisayarın belleği için çok büyük. Dilimleyicide sadeleştirip yeniden deneyin.') : e));
    w.once('exit', (code) => finish(reject, new Error(`Model işlemi beklenmedik şekilde bitti (kod ${code}).`)));
  });
  // ---- dilimleme sonuçları (program klasöründe): aynı dosya aynı ayarlarla yeniden eklenince Bambu Studio beklenmez
  const slicePath = (key) => path.join(slicesDir(), `${key}.json`);
  const slices = slicesDir && {
    get(key) { try { return JSON.parse(fs.readFileSync(slicePath(key), 'utf8')); } catch (_) { return null; } }, // yok veya bozuk: yeniden hesaplanır
    set(key, r) {
      try {
        fs.mkdirSync(slicesDir(), { recursive: true });
        fs.writeFileSync(slicePath(key), JSON.stringify(r));
        trim(slicesDir(), '.json', SLICE_FILES);
      } catch (e) { log('dilimleme sonucu saklanamadı', e.message); }
    },
  };
  // Klasörde en yeni "max" dosya kalır
  const trim = (dir, ext, max) => {
    const all = fs.readdirSync(dir).filter((n) => n.endsWith(ext));
    if (all.length <= max) return;
    all.map((n) => ({ n, t: fs.statSync(path.join(dir, n)).mtimeMs })).sort((a, b) => a.t - b.t).slice(0, all.length - max).forEach(({ n }) => fs.rmSync(path.join(dir, n), { force: true }));
  };
  const slicer = createSlicer({ work: run, log, cache: slices, ...slicerOptions });
  const cancel = (job) => { cancelled.add(job); slicer.cancel(job); for (const stop of [...(running.get(job) || [])]) stop(); };

  // ---- bellek önbelleği
  const remember = (file, promise) => {
    models.delete(file);
    models.set(file, promise);
    promise.then(async () => {
      let total = 0;
      for (const [f, p] of [...models].reverse()) {
        const m = await p.catch(() => null);
        total += m ? m.pos.byteLength : 0;
        if (total > CACHE_BYTES && f !== file && models.get(f) === p) models.delete(f);
      }
    }, () => { if (models.get(file) === promise) models.delete(file); });
    return promise;
  };
  const storedPath = (file) => {
    if (!FILE_RE.test(String(file || ''))) throw new UserError('Geçersiz model dosyası.');
    const p = path.join(modelsDir(), file);
    if (!fs.existsSync(p)) throw new UserError('Ürünün model dosyası (STL/3MF/STEP) veri klasöründe bulunamadı. Dosyayı yeniden yükleyin.');
    return p;
  };
  const load = (file) => {
    const p = storedPath(file);
    return remember(file, models.get(file) || run('load', { path: p, previewMax: PREVIEW_MAX, thumbMax: THUMB_MAX }).then((m) => { saveThumb(file, m.thumb); return m; }));
  };

  // ---- küçük resim modelleri (program klasöründe; yedeğe ve bulut klasörüne girmez, silinirse yeniden üretilir)
  const thumbPath = (file) => path.join(thumbsDir(), file + '.onizleme');
  const saveThumb = (file, thumb) => {
    try {
      fs.mkdirSync(thumbsDir(), { recursive: true });
      fs.writeFileSync(thumbPath(file), Buffer.from(thumb.buffer, thumb.byteOffset, thumb.byteLength));
      trim(thumbsDir(), '.onizleme', THUMB_FILES);
    } catch (e) { log('küçük resim modeli yazılamadı', file, e); }
  };
  const readThumb = (file) => {
    try {
      const b = fs.readFileSync(thumbPath(file));
      if (b.length < 36 || b.length % 36) return null;
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    } catch (_) { return null; }
  };

  // Aynı anda birkaç dosya okunabilir; toplam boyut sınırı aşılmaz, sınırdan büyük dosya tek başına okunur
  let reading = 0; const line = [];
  const nextRead = () => { while (line.length && (!reading || reading + line[0].size <= READ_BYTES)) { const x = line.shift(); reading += x.size; x.go(); } };
  const inTurn = async (size, fn) => {
    await new Promise((go) => { line.push({ size, go }); nextRead(); });
    try { return await fn(); } finally { reading -= size; nextRead(); }
  };

  // light: döndürürken çizilen hafif kopya
  const meshes = (m, rotate) => ({ mesh: stl.rotate(m.preview, rotate), light: stl.rotate(m.thumb, rotate) });

  return {
    cancel,
    stopAll: () => slicer.stopAll(),
    // Bir dosyayı ekler: okur, "modeller" klasörüne kopyalar, analiz eder. small: yalnız küçük resmin modeli döner (çok dosya eklenirken)
    async importFile(src, params, job, { small = false } = {}) {
      const base = typeof src === 'string' ? path.basename(src) : 'dosya';
      const ext = typeof src === 'string' ? path.extname(src).toLowerCase() : '';
      if (!stl.MODEL_EXTS.includes(ext)) throw new UserError(`${base}: yalnızca .stl, .3mf, .step veya .stp dosyası yüklenebilir.`);
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new UserError(`${base}: dosya bulunamadı.`);
      if (fs.statSync(src).size > MAX_FILE_MB * 1024 * 1024) throw new UserError(`${base}: model dosyası ${MAX_FILE_MB} MB'tan büyük olamaz.`);
      let r;
      try { r = await inTurn(fs.statSync(src).size, () => run('import', { src, ext, modelsDir: modelsDir(), params, previewMax: PREVIEW_MAX, thumbMax: THUMB_MAX }, job)); } catch (e) {
        if (e instanceof UserError && !e.cancelled) throw Object.assign(new UserError(`${base}: ${e.message}`), e.code ? { code: e.code } : {});
        throw e;
      }
      remember(r.file, Promise.resolve({ pos: r.pos, preview: r.preview, thumb: r.thumb, plates: r.plates, settings: r.settings, closed: r.analysis.watertight }));
      saveThumb(r.file, r.thumb);
      return { file: r.file, name: base, analysis: r.analysis, plates: r.plates, plate_list: r.plate_list, project: !!r.settings, ...(small ? { mesh: stl.rotate(r.thumb, params.rotate) } : meshes(r, params.rotate)) };
    },
    async analyze(file, params, job) {
      const m = await load(file);
      const analysis = await run('analyze', { pos: m.pos, closed: m.closed, params: m.settings ? { ...params, ...m.settings, own_settings: true } : params }, job);
      m.closed = analysis.watertight;
      return { file, analysis, plates: m.plates, project: !!m.settings, ...meshes(m, params.rotate) };
    },
    // Aynı model ve ayarlarla yapılan ölçüm bellekten döner (ör. yön değiştirip geri gelince)
    async risk(file, params, job) {
      const keyOf = (o) => file + JSON.stringify(o);
      const key = keyOf(params), other = keyOf({ ...params, rotate: '*' });
      if (risks.has(key)) return risks.get(key);
      const m = await load(file);
      // Altı yönün karşılaştırması seçili yöne bağlı değildir; yön değişince yeniden ölçülmez
      const r = await run('risk', { pos: m.pos, params, orientations: risks.has(other) ? risks.get(other).orientations : null }, job);
      risks.set(key, r); risks.set(other, r);
      while (risks.size > 60) risks.delete(risks.keys().next().value);
      return r;
    },
    async colors(file, rotate, job) {
      const p = storedPath(file);
      const pos = /\.3mf$/i.test(file) ? null : (await load(file)).pos;
      return run('colors', { path: p, pos, rotate, limit: COLOR_MAX_TRIANGLES }, job);
    },
    // Ürün formundaki küçük resim: modelin tamamı okunmadan, diskteki küçük kopyadan
    async thumb(file, rotate) {
      storedPath(file);
      return stl.rotate(readThumb(file) || (await load(file)).thumb, rotate);
    },
    sliced: (p, name) => run('sliced', { path: p, name }),
    // Dilimleyicinin kendi gram ve süresi (slicer.js). Proje: dosyanın kendi ayarları; model: yazıcının profili.
    slicer: () => ({ name: slicer.name, available: slicer.available() }),
    sliceProject: (file, o) => slicer.project(storedPath(file), { ...o, id: file }),
    async sliceModel(file, o) { storedPath(file); return slicer.mesh(async () => (await load(file)).pos, { ...o, id: file }); },
  };
}

module.exports = { createModelService, PREVIEW_MAX, THUMB_MAX };
