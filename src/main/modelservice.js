'use strict';
// 3B model işleri (okuma, analiz, baskı riskleri, renk verisi): ana süreçte yalnızca sıra ve önbellek tutulur,
// hesap model-worker.js iş parçacığındadır. Böylece milyonlarca üçgenli dosyalarda program yanıt vermeye devam eder.
const fs = require('fs');
const path = require('path');
const { Worker } = require('worker_threads');
const stl = require('./stl');
const { UserError } = require('./services');

// Paketlenmiş programda iş parçacığı dosyaları app.asar dışına açılır (package.json → build.asarUnpack).
const WORKER = path.join(__dirname, 'model-worker.js').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const FILE_RE = /^[a-f0-9]{64}\.(stl|3mf|step|stp)$/;
const PREVIEW_MAX = 500000;           // analiz penceresindeki önizleme (üçgen)
const THUMB_MAX = 60000;              // ürün formundaki küçük resim
const COLOR_MAX_TRIANGLES = 1500000;
const MAX_FILE_MB = 400;
const CACHE_BYTES = 256 * 1024 * 1024; // bellekte tutulan modellerin toplam sınırı (en az bir model kalır)
const THUMB_FILES = 300;              // diskte tutulan küçük resim modeli sayısı

/**
 * @param {{ modelsDir: () => string, thumbsDir: () => string, log: Function }} o
 */
function createModelService({ modelsDir, thumbsDir, log }) {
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
      if (r.expected) return finish(reject, new UserError(r.error));
      finish(reject, Object.assign(new Error(r.error), { stack: r.stack }));
    });
    w.once('error', (e) => finish(reject, e && e.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new UserError('Model bu bilgisayarın belleği için çok büyük. Dilimleyicide sadeleştirip yeniden deneyin.') : e));
    w.once('exit', (code) => finish(reject, new Error(`Model işlemi beklenmedik şekilde bitti (kod ${code}).`)));
  });
  const cancel = (job) => { cancelled.add(job); for (const stop of [...(running.get(job) || [])]) stop(); };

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
      const all = fs.readdirSync(thumbsDir()).filter((n) => n.endsWith('.onizleme'));
      if (all.length > THUMB_FILES) {
        all.map((n) => ({ n, t: fs.statSync(path.join(thumbsDir(), n)).mtimeMs })).sort((a, b) => a.t - b.t)
          .slice(0, all.length - THUMB_FILES).forEach(({ n }) => fs.rmSync(path.join(thumbsDir(), n), { force: true }));
      }
    } catch (e) { log('küçük resim modeli yazılamadı', file, e); }
  };
  const readThumb = (file) => {
    try {
      const b = fs.readFileSync(thumbPath(file));
      if (b.length < 36 || b.length % 36) return null;
      return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    } catch (_) { return null; }
  };

  // light: döndürürken çizilen hafif kopya
  const meshes = (m, rotate) => ({ mesh: stl.rotate(m.preview, rotate), light: stl.rotate(m.thumb, rotate) });

  return {
    cancel,
    // Bir dosyayı ekler: okur, "modeller" klasörüne kopyalar, analiz eder
    async importFile(src, params, job) {
      const base = typeof src === 'string' ? path.basename(src) : 'dosya';
      const ext = typeof src === 'string' ? path.extname(src).toLowerCase() : '';
      if (!stl.MODEL_EXTS.includes(ext)) throw new UserError(`${base}: yalnızca .stl, .3mf, .step veya .stp dosyası yüklenebilir.`);
      if (!fs.existsSync(src) || !fs.statSync(src).isFile()) throw new UserError(`${base}: dosya bulunamadı.`);
      if (fs.statSync(src).size > MAX_FILE_MB * 1024 * 1024) throw new UserError(`${base}: model dosyası ${MAX_FILE_MB} MB'tan büyük olamaz.`);
      let r;
      try { r = await run('import', { src, ext, modelsDir: modelsDir(), params, previewMax: PREVIEW_MAX, thumbMax: THUMB_MAX }, job); } catch (e) {
        if (e instanceof UserError && !e.cancelled) throw new UserError(`${base}: ${e.message}`);
        throw e;
      }
      remember(r.file, Promise.resolve({ pos: r.pos, preview: r.preview, thumb: r.thumb, closed: r.analysis.watertight }));
      saveThumb(r.file, r.thumb);
      return { file: r.file, name: base, analysis: r.analysis, ...meshes(r, params.rotate) };
    },
    async analyze(file, params, job) {
      const m = await load(file);
      const analysis = await run('analyze', { pos: m.pos, closed: m.closed, params }, job);
      m.closed = analysis.watertight;
      return { file, analysis, ...meshes(m, params.rotate) };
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
  };
}

module.exports = { createModelService, PREVIEW_MAX, THUMB_MAX };
