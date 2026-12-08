'use strict';
// STEP (.step / .stp) okuyucu. STEP bir CAD (katı model, B-rep) biçimidir; üçgenlere çevirmek için
// OpenCascade'in WebAssembly derlemesi kullanılır (occt-import-js, LGPL-2.1, değiştirilmeden).
// Okuma ayrı bir iş parçacığında yapılır (step-worker.js): büyük dosyalarda (onlarca MB) program donmaz.
// Sonuç STL okuyucusuyla aynı biçimdedir: { triangles, pos: Float32Array (mm) }.
// Dosyadaki bütün gövdeler (montajdaki parçalar, yerleşimleriyle) tek model olarak okunur.
const path = require('path');
const { Worker } = require('worker_threads');

// Paketlenmiş programda bu dosyalar app.asar dışına açılır (package.json → build.asarUnpack).
const unpacked = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
const WORKER = unpacked(path.join(__dirname, 'step-worker.js'));
const OCCT = unpacked(require.resolve('occt-import-js'));

// Üçgenleme hassasiyeti: modelin büyüklüğüne göre (sınır kutusunun binde biri) + 0,3 rad açı.
const PARAMS = { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.3 };
const MAX_TRIANGLES = 20e6;

function parseStep(buf) {
  if (!buf || buf.length < 20) return Promise.reject(new Error('Dosya STEP değil veya boş.'));
  const head = Buffer.from(buf.subarray(0, 200)).toString('latin1');
  if (!/ISO-10303-21/i.test(head)) return Promise.reject(new Error('Dosya STEP değil (ISO-10303-21 başlığı yok) veya bozuk.'));
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { workerData: { buf: new Uint8Array(buf), occtPath: OCCT, params: PARAMS, maxTriangles: MAX_TRIANGLES } });
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; w.terminate().catch(() => {}); fn(v); };
    w.once('message', (r) => {
      if (!r.ok) return finish(reject, new Error(r.error));
      if (!r.triangles) return finish(reject, new Error('STEP dosyasında katı model bulunamadı. Dosya yalnızca başka dosyalara bağlı bir montaj olabilir; parçaların kendi STEP dosyalarını ekleyin.'));
      finish(resolve, { triangles: r.triangles, pos: r.pos });
    });
    w.once('error', (e) => finish(reject, new Error('STEP dosyası okunamadı: ' + (e && e.message ? e.message : e))));
    w.once('exit', (code) => finish(reject, new Error(`STEP dosyası okunamadı (işlem beklenmedik şekilde bitti, kod ${code}). Dosya çok büyük olabilir.`)));
  });
}

module.exports = { parseStep };
