'use strict';
// STEP dosyasını ayrı bir iş parçacığında üçgenlere çevirir (büyük dosyalarda program donmasın diye).
// Girdi: { buf: Uint8Array, occtPath, params }. Çıktı: { ok, triangles, pos } veya { ok:false, error }.
const { parentPort, workerData } = require('worker_threads');

(async () => {
  try {
    const occt = await require(workerData.occtPath)();
    const r = occt.ReadStepFile(workerData.buf, workerData.params);
    if (!r || !r.success) { parentPort.postMessage({ ok: false, error: 'STEP dosyası okunamadı (bozuk veya desteklenmeyen biçim).' }); return; }
    let n = 0;
    for (const m of r.meshes || []) n += Math.floor((m.index && m.index.array ? m.index.array.length : 0) / 3);
    if (n > workerData.maxTriangles) { parentPort.postMessage({ ok: false, error: 'STEP modeli çok büyük (20 milyondan fazla üçgen).' }); return; }
    const pos = new Float32Array(n * 9);
    let o = 0;
    for (const m of r.meshes || []) {
      const P = m.attributes.position.array;
      const I = m.index.array;
      const cnt = Math.floor(I.length / 3) * 3;
      for (let i = 0; i < cnt; i++) { const k = I[i] * 3; pos[o++] = P[k]; pos[o++] = P[k + 1]; pos[o++] = P[k + 2]; }
    }
    parentPort.postMessage({ ok: true, triangles: n, pos }, [pos.buffer]);
  } catch (e) {
    parentPort.postMessage({ ok: false, error: 'STEP dosyası okunamadı: ' + (e && e.message ? e.message : e) });
  }
})();
