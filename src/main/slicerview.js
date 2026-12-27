'use strict';
// Ürün dosyasını Bambu Studio'nun penceresinde açar ve orada kaydedilen projeyi fark eder (0.30.0).
// Programın sakladığı dosya hiç verilmez: kendi adıyla bir kopyası açılır. Bambu Studio 3MF projeyi yerinde kaydeder, STL'den
// başlanan projeyi de kopyanın yanına önerir; bu yüzden klasörde yeni veya değişmiş her .3mf "kaydedilmiş iş" sayılır.
// Sürekli izleme yoktur: arayüz, program penceresi öne gelince changes() ile sorar. Ürüne alınıp alınmayacağına kullanıcı karar verir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { UserError } = require('./services');
const { findExe } = require('./slicer');
const { safeName } = require('./stlstore');
const { readZip, plateList } = require('./threemf');

const KEEP_MS = 30 * 24 * 3600 * 1000;
const HEAVY_STL = 50e6; // bayt; STL'de üçgen başına 50 bayt, yani 1 milyon üçgen. Bambu Studio böyle modelde gigabaytlarca bellek kullanabiliyor
const MAX_FILES = 60;
const isProject = (name) => /\.3mf$/i.test(name) && !/\.gcode\.3mf$/i.test(name);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const sig = (p) => { const s = fs.statSync(p); return { size: s.size, mtime: Math.round(s.mtimeMs) }; };
const sameSig = (a, b) => !!a && !!b && a.size === b.size && a.mtime === b.mtime;
const hashOf = (p) => new Promise((ok, fail) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(p).on('error', fail).on('data', (c) => h.update(c)).on('end', () => ok(h.digest('hex')));
});
// Projedeki dolu tablalar: sıra no ve ad
const platesOf = (p) => plateList(readZip(fs.readFileSync(p))).filter((x) => x.objects).map((x) => ({ index: x.index, name: x.name || x.title || null }));
/**
 * Eski ve yeni projenin tablaları bire bir aynı yerde mi? Adı değişmiş tabla aynı sayılır; eklenen, silinen veya yeri değişen
 * tabla varsa null döner: hangi fiyat ve filamentin hangi tablaya ait olduğuna kullanıcı karar verir.
 * @returns {{ index: number, was: string|null, name: string|null }[]|null}
 */
function samePlates(old, now) {
  const by = new Map(now.map((x) => [x.index, x.name]));
  const moved = (o) => !by.has(o.index) || (by.get(o.index) !== o.name && !!o.name && now.some((x) => x.name === o.name));
  return old.length && old.length === now.length && !old.some(moved) ? old.map((o) => ({ index: o.index, was: o.name, name: by.get(o.index) })) : null;
}
// Ayrı bir program olarak başlar; Katman kapanınca kapanmaz
const launch = (exe, files) => new Promise((ok, fail) => {
  const p = spawn(exe, files, { cwd: path.dirname(exe), detached: true, stdio: 'ignore' });
  p.once('error', fail);
  p.once('spawn', () => { p.unref(); ok(); });
});

/**
 * @param {{ dir: string, locate: (file: string) => { path: string }, exe?: () => string|null, run?: Function, log?: Function, now?: () => number, wait?: number }} o
 *   dir: kopyaların klasörü · locate: saklanan dosyayı bulur ve doğrular
 */
function createSlicerView({ dir, locate, exe = findExe, run = launch, log = () => {}, now = Date.now, wait = 400 }) {
  // Kayıt: { id (klasör adı), name, product_id, opened, files: [ürünün bildiği sürümler], seen: { dosya adı: { size, mtime, hash } } }
  const book = path.join(dir, 'acilanlar.json');
  const known = new Map(); // bulunan ama henüz karar verilmemiş kayıtlar; aynı dosya her seferinde yeniden okunmasın
  let list = null;
  const entries = () => {
    if (list) return list;
    list = [];
    if (fs.existsSync(book)) {
      try { list = JSON.parse(fs.readFileSync(book, 'utf8')).filter((e) => e && /^[\w-]+$/.test(e.id) && Array.isArray(e.files) && e.seen); } catch (e) { log('Bambu Studio kayıtları okunamadı', e.message); }
    }
    return list;
  };
  const store = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(book + '.tmp', JSON.stringify(entries()), 'utf8');
    fs.renameSync(book + '.tmp', book);
  };
  const folder = (e) => path.join(dir, e.id);
  const untouched = (e) => { try { return sameSig(sig(path.join(folder(e), e.name)), e.seen[e.name]); } catch (_) { return false; } };

  // Eski kopyalar silinir; yalnız programın koyduğu ve değişmemiş dosya. Kullanıcının kaydettiği iş klasörde kalır.
  function clean() {
    list = entries().filter((e) => {
      if (now() - e.opened < KEEP_MS || !fs.existsSync(folder(e))) return fs.existsSync(folder(e));
      if (!untouched(e) || !e.files.some((f) => f.startsWith(e.seen[e.name].hash))) return true;
      try { fs.unlinkSync(path.join(folder(e), e.name)); fs.rmdirSync(folder(e)); return false; } catch (_) { return fs.existsSync(folder(e)); } // açık veya içinde başka dosya var
    });
  }

  async function copyFor({ file, name }, productId) {
    const old = entries().find((e) => e.files[e.files.length - 1] === file && e.product_id === productId && path.extname(e.name) === path.extname(file) && untouched(e));
    if (old) { old.opened = now(); return path.join(folder(old), old.name); }
    const src = locate(file).path;
    const e = { id: crypto.randomUUID().slice(0, 13), name: safeName(name, path.extname(file)), product_id: productId, opened: now(), files: [file], seen: {} };
    fs.mkdirSync(folder(e), { recursive: true });
    const to = path.join(folder(e), e.name);
    await fs.promises.copyFile(src, to);
    e.seen[e.name] = { ...sig(to), hash: file.slice(0, 64) };
    entries().push(e);
    return to;
  }

  /** Dosyaları tek Bambu Studio penceresinde açar. files: [{ file: '<sha256>.uzantı', name }] */
  async function open({ files, product_id: productId = null }) {
    if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new UserError(`Bir seferde 1 ile ${MAX_FILES} arasında dosya açılabilir.`);
    const app = exe();
    if (!app) throw new UserError('Bu bilgisayarda Bambu Studio bulunamadı. Kurduktan sonra programı yeniden açıp deneyin.');
    clean();
    const paths = []; let heavy = 0;
    for (const f of files) paths.push(await copyFor({ file: String((f && f.file) || ''), name: f && f.name }, Number.isInteger(productId) ? productId : null));
    for (const p of paths) if (/\.stl$/i.test(p)) heavy = Math.max(heavy, fs.statSync(p).size);
    store();
    try { await run(app, paths); } catch (e) { log('Bambu Studio açılamadı', e.message); throw new UserError('Bambu Studio açılamadı: ' + e.message); }
    return { count: paths.length, heavy_mb: heavy >= HEAVY_STL ? Math.round(heavy / 1e6) : null };
  }

  const keep = (e, name, { size, mtime, hash }) => { e.seen[name] = { size, mtime, hash }; known.delete(`${e.id}|${name}`); store(); };
  // Kaydetme sürerken okunmasın: boyut ve saat iki bakışta aynı olmalı
  async function settled(p) {
    for (let i = 0, a = sig(p); i < 10; i++) { await sleep(wait); const b = sig(p); if (sameSig(a, b) && b.size) return b; a = b; }
    return null;
  }
  // Üründeki sürümle karşılaştırma. Dilimleyici bilgisi olmayan 3MF tek tabla sayılır (Bambu Studio kaydedince projeye döner)
  function plates(e, p) {
    try {
      const old = platesOf(locate(e.files[e.files.length - 1]).path);
      return samePlates(old.length ? old : [{ index: 1, name: null }], platesOf(p));
    } catch (err) { log('Tablalar karşılaştırılamadı', e.name, err.message); return null; }
  }
  async function look() {
    const out = [];
    for (const e of [...entries()]) {
      let names = [];
      try { names = fs.readdirSync(folder(e)).filter(isProject); } catch (_) { continue; } // klasör silinmiş
      for (const name of names) {
        const p = path.join(folder(e), name);
        const key = `${e.id}|${name}`;
        try {
          let s = sig(p);
          if (sameSig(s, e.seen[name])) continue;
          let k = known.get(key);
          if (!k || !sameSig(s, k)) {
            s = await settled(p);
            if (!s) continue; // hâlâ yazılıyor; pencere yine öne gelince bakılır
            known.set(key, k = { ...s, hash: await hashOf(p), plates: name === e.name && isProject(e.files[0]) ? plates(e, p) : null });
          }
          if (e.seen[name] && e.seen[name].hash === k.hash) { keep(e, name, k); continue; } // değişmeden kaydedilmiş
          out.push({ id: e.id, name, hash: k.hash, path: p, product_id: e.product_id, files: e.files, own: name === e.name && isProject(e.files[0]), plates: k.plates });
        } catch (err) { log('Bambu Studio dosyasına bakılamadı', name, err.message); }
      }
    }
    return out;
  }
  let busy = null;
  /**
   * Bambu Studio'da kaydedilmiş, henüz karar verilmemiş projeler. own: açılan projenin kendisi (değilse yanına kaydedilmiş yeni proje).
   * plates: own ise tablaların eski ve yeni adı; tablalar eklenmiş, silinmiş veya yer değiştirmişse null
   */
  const changes = () => busy || (busy = look().finally(() => { busy = null; }));

  /** Karar: accept ise sürüm artık ürünündür. İki durumda da bu kayıt bir daha sorulmaz; sonraki kaydetme yeniden sorulur. */
  function settle({ id, name, hash, accept }) {
    const e = entries().find((x) => x.id === id);
    if (!e || !/^[a-f0-9]{64}$/.test(hash)) return false;
    if (accept) e.files = [...e.files.filter((f) => f !== `${hash}.3mf`), `${hash}.3mf`];
    const k = known.get(`${id}|${name}`);
    if (k && k.hash === hash) keep(e, name, k); else store(); // bu arada yeniden kaydedildiyse yenisi ayrıca sorulur
    return true;
  }
  return { open, changes, settle };
}

module.exports = { createSlicerView, samePlates };
