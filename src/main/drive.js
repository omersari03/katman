'use strict';
// Ürün dosyalarının okunur adlarla yedeği (0.27.0): <seçilen klasör>/<Kategori>/<Ürün adı>/<özgün dosya adı>.
// Klasör genellikle Google Drive'ındır; buluta göndermeyi Google'ın kendi programı yapar, burada hesap veya parola yoktur.
// Tek yönlüdür ve hiçbir dosyayı silmez: değişen dosyanın öncekisi ürünün "Eski sürümler" klasörüne taşınır,
// silinen ürünün klasörü yerinde kalır. Kullanıcının oraya kendi koyduğu dosyalara dokunulmaz.
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');

const OLD = 'Eski sürümler';
const NONE = 'Kategorisiz';
const TEMP = /^~katman-[\w-]+\.tmp$/;
const RETRY_MS = 5 * 60 * 1000;
const RECHECK_MS = 6 * 60 * 60 * 1000; // kayıt değişmese de klasör bu arayla denetlenir (elle silinen dosya yerine konur)
const low = (s) => s.toLocaleLowerCase('tr');

/** Windows'ta ve Drive'da geçerli klasör / dosya adı. */
function cleanName(v, ext = '') {
  let s = String(v || '').normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/\s+/g, ' ').trim();
  if (ext && s.toLowerCase().endsWith(ext)) s = s.slice(0, -ext.length);
  s = s.slice(0, 80).replace(/[. ]+$/, '');
  if (!s) s = 'Adsız';
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = '_' + s;
  return s + ext;
}

const json = (s) => { try { return s ? JSON.parse(s) : null; } catch (_) { return null; } };
/** Ürünün saklanan dosyaları: modeller, dilimlenmiş dosyalar ve ürün görseli; aynı dosya bir kez. */
function filesOf(p) {
  const parts = json(p.stl_parts); const sliced = json(p.sliced);
  const models = Array.isArray(parts) && parts.length ? parts : p.stl_file ? [{ file: p.stl_file, name: p.stl_name }] : [];
  const all = [...models, ...((sliced && Array.isArray(sliced.files) && sliced.files) || [])].filter((f) => f && /^[a-f0-9]{64}\.(stl|3mf|step|stp|gcode|gco|g)$/.test(f.file || ''));
  const out = all.map((f) => ({ file: f.file, name: cleanName(f.name || 'model', path.extname(f.file)) }));
  if (/^[\w-]+\.(png|jpe?g|webp)$/i.test(p.image || '')) out.push({ file: p.image, name: 'Ürün görseli' + path.extname(p.image).toLowerCase(), image: true });
  return [...new Map(out.map((f) => [f.file, f])).values()];
}

/** Hangi ürün hangi klasöre: aynı kategoride aynı adlı ikinci ürünün yanına ürün kodu yazılır. */
function planOf(products) {
  const used = new Set();
  return [...products].sort((a, b) => a.id - b.id).map((p) => ({ p, files: filesOf(p) })).filter((x) => x.files.length).map(({ p, files }) => {
    const cat = cleanName(p.category || NONE); const name = cleanName(p.name);
    let folder = path.join(cat, name);
    if (used.has(low(folder))) folder = path.join(cat, cleanName(`${name.slice(0, 60)} (${p.code || p.id})`));
    used.add(low(folder));
    return { id: p.id, folder, files };
  });
}

const MY_DRIVE = ["Drive'ım", 'My Drive'];
/** Google Drive diskinin kendisi (G:\) yazmaya kapalıdır; seçildiyse içindeki "Drive'ım" klasörü kullanılır. */
function inDrive(dir, exists = fs.existsSync) {
  if (!dir || path.win32.parse(dir).root !== dir) return dir;
  const n = MY_DRIVE.find((x) => exists(dir + x));
  return n ? dir + n : dir;
}

/** Bu bilgisayardaki Google Drive klasörü; program kurulu değilse null. */
function findDrive(home, exists = fs.existsSync) {
  const names = MY_DRIVE;
  for (const l of 'GHIJKLMNOPQRSTUVWXYZDEF') for (const n of names) if (exists(`${l}:\\${n}`)) return `${l}:\\${n}`;
  for (const n of [...names, 'Google Drive']) if (exists(path.join(home, n))) return path.join(home, n);
  return null;
}

/**
 * @param {object} o
 * @param {() => string|null} o.dir        yedek klasörü; seçilmediyse null
 * @param {() => string} o.stateFile       nereye ne kopyalandığı; veri klasöründe durur (ürün numaraları o veriye aittir)
 * @param {() => object[]} o.products      { id, code, name, category, stl_file, stl_name, stl_parts, sliced, image }
 * @param {() => string[]} o.models        model dosyalarının aranacağı klasörler
 * @param {() => string} o.images
 */
function createMirror({ dir, stateFile, products, models, images, log = () => {}, onStatus = () => {}, delay = 3000 }) {
  let running = null; let again = false; let timer = null; let stopped = false; let force = false;
  const told = new Set(); // aynı engel her dosyada ve her denemede yeniden yazılmaz
  const note = (what, name, e) => { const k = e.code || `${name} ${e.message}`; if (!told.has(k)) { told.add(k); log(what, name, e); } };
  let seen = null; let seenAt = 0; // son eksiksiz bitirilen planın özeti
  const st = { state: 'bos', total: 0, done: 0, last: null, errors: [] };
  const set = (o) => { Object.assign(st, o); onStatus(); };
  const exists = (p) => fsp.stat(p).then(() => true, () => false);
  const isDir = (p) => fsp.stat(p).then((s) => s.isDirectory(), () => false);
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const hashOf = async (p) => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(p)) h.update(c); return h.digest('hex'); };

  const load = () => { const s = json(fs.existsSync(stateFile()) ? fs.readFileSync(stateFile(), 'utf8') : null) || {}; return { folders: s.folders || {}, items: s.items || {} }; };
  const save = (file, s) => { fs.writeFileSync(file + '.tmp', JSON.stringify(s)); fs.renameSync(file + '.tmp', file); };

  // Yarım kalan kopya gerçek adla görünmesin: önce geçici ada yazılır, içeriği doğrulanınca adı verilir
  async function copy(f, dst) {
    const want = f.image ? null : f.file.slice(0, 64);
    let bad = false;
    for (const d of f.image ? [images()] : models()) {
      const src = path.join(d, f.file);
      if (!(await exists(src))) continue;
      const tmp = path.join(path.dirname(dst), `~katman-${crypto.randomUUID()}.tmp`);
      try {
        const h = crypto.createHash('sha256');
        await pipeline(fs.createReadStream(src), async function* (chunks) { for await (const c of chunks) { h.update(c); yield c; } }, fs.createWriteStream(tmp));
        if (want && h.digest('hex') !== want) { bad = true; continue; }
        await fsp.rename(tmp, dst);
        return;
      } finally { await fsp.rm(tmp, { force: true }).catch(() => {}); }
    }
    throw new Error(bad ? 'Programdaki dosya bozulmuş; ürüne yeniden yükleyin.' : 'Dosya programda bulunamadı; ürüne yeniden yükleyin.');
  }
  // Klasörde aynı adda başka dosya varsa: "araba (2).stl"
  async function freeName(folder, name, taken = () => false) {
    const m = /^(.*?)((?:\.gcode)?\.[a-z0-9]+)$/i.exec(name) || [null, name, ''];
    for (let i = 1; ; i++) { const n = i === 1 ? name : `${m[1]} (${i})${m[2]}`; if (!taken(n) && !(await exists(path.join(folder, n)))) return n; }
  }

  async function sync(root) {
    const file = stateFile(); const s = load(); const plan = planOf(products());
    const ids = new Set(plan.map((x) => String(x.id)));
    // Silinen ürünün klasörü yedek olarak kalır; yalnız takibi bırakılır
    for (const id of Object.keys(s.folders)) if (!ids.has(id)) { delete s.folders[id]; for (const k of Object.keys(s.items)) if (k.startsWith(id + '/')) delete s.items[k]; }
    const total = plan.reduce((a, x) => a + x.files.length, 0);
    const errors = []; let done = 0;
    set({ state: 'calisiyor', total, done });
    const under = (rel, folder) => low(rel).startsWith(low(folder) + path.sep);
    const move = async (key, folder, name) => {
      const from = path.join(root, s.items[key]);
      await fsp.mkdir(path.join(root, folder), { recursive: true });
      const n = await freeName(path.join(root, folder), name);
      await fsp.rename(from, path.join(root, folder, n));
      s.items[key] = path.join(folder, n);
    };
    for (const x of plan) {
      if (stopped || dir() !== root || stateFile() !== file) return null;
      const mine = () => Object.keys(s.items).filter((k) => k.startsWith(x.id + '/'));
      const was = s.folders[x.id];
      try {
        // 1) Ürünün adı veya kategorisi değişti: klasörü olduğu gibi taşınır; yeri doluysa dosyaları tek tek geçer
        if (was && was !== x.folder && (await isDir(path.join(root, was)))) {
          const shared = Object.entries(s.items).some(([k, rel]) => !k.startsWith(x.id + '/') && under(rel, was)) || Object.entries(s.folders).some(([id, f]) => id !== String(x.id) && low(f) === low(was));
          if (!shared && (low(was) === low(x.folder) || !(await exists(path.join(root, x.folder))))) {
            await fsp.mkdir(path.dirname(path.join(root, x.folder)), { recursive: true });
            await fsp.rename(path.join(root, was), path.join(root, x.folder));
            for (const k of mine()) if (under(s.items[k], was)) s.items[k] = path.join(x.folder, s.items[k].slice(was.length + 1));
          } else {
            for (const k of mine()) if (await exists(path.join(root, s.items[k]))) await move(k, x.folder, path.basename(s.items[k]));
            await fsp.rmdir(path.join(root, was)).catch(() => {}); // boş değilse durur
          }
          if (path.dirname(was) !== path.dirname(x.folder)) await fsp.rmdir(path.join(root, path.dirname(was))).catch(() => {});
        }
        s.folders[x.id] = x.folder;
        // 2) Üründen çıkarılan veya yenisiyle değiştirilen dosya
        const want = new Set(x.files.map((f) => `${x.id}/${f.file}`));
        for (const k of mine()) if (!want.has(k)) {
          if (await exists(path.join(root, s.items[k]))) { const e = path.extname(s.items[k]); await move(k, path.join(x.folder, OLD), `${path.basename(s.items[k], e)} (${today()})${e}`); }
          delete s.items[k];
        }
      } catch (e) { note('ürün klasörü taşınamadı', x.folder, e); errors.push({ name: x.folder, error: why(e) }); save(file, s); done += x.files.length; set({ done }); continue; }
      // 3) Eksik dosyalar
      const folder = path.join(root, x.folder);
      for (const f of x.files) {
        if (stopped || dir() !== root || stateFile() !== file) return null;
        const key = `${x.id}/${f.file}`;
        try {
          if (!s.items[key] || !(await exists(path.join(root, s.items[key])))) {
            await fsp.mkdir(folder, { recursive: true });
            for (const n of await fsp.readdir(folder)) if (TEMP.test(n)) await fsp.rm(path.join(folder, n), { force: true });
            const there = path.join(folder, f.name);
            // Dosya zaten oradaysa (program yeniden kuruldu, başka bilgisayar kopyaladı) ikinci kez kopyalanmaz
            const same = !f.image && !Object.values(s.items).includes(path.join(x.folder, f.name)) && (await exists(there)) && (await hashOf(there)) === f.file.slice(0, 64);
            const name = same ? f.name : await freeName(folder, f.name);
            if (!same) await copy(f, path.join(folder, name));
            s.items[key] = path.join(x.folder, name);
            save(file, s);
          }
        } catch (e) { note('ürün dosyası yedeklenemedi', path.join(x.folder, f.name), e); errors.push({ name: path.join(x.folder, f.name), error: why(e) }); }
        done += 1; set({ done });
      }
    }
    save(file, s);
    return errors;
  }
  const NO_WRITE = 'Seçilen klasöre dosya yazılamıyor. "Klasörü değiştir" ile başka bir klasör seçin.';
  const why = (e) => ({ ENOSPC: 'Klasörün bulunduğu yerde yer kalmamış.', EPERM: 'Klasöre yazılamadı (izin yok veya dosya açık).', EACCES: 'Klasöre yazılamadı (izin yok veya dosya açık).', EBUSY: 'Dosya başka bir programda açık.', ENOENT: 'Klasöre ulaşılamadı.', EINVAL: NO_WRITE, EROFS: NO_WRITE }[e.code] || (e.code ? `Dosya kopyalanamadı (${e.code}).` : e.message));

  async function run() {
    const root = dir();
    if (!root) { set({ state: 'kapali', total: 0, done: 0, errors: [] }); return; }
    if (!(await isDir(root))) { set({ state: 'yok', errors: [] }); later(RETRY_MS); return; }
    // Sipariş gibi ürünle ilgisi olmayan kayıtlarda klasör yeniden taranmaz
    const mark = JSON.stringify([root, stateFile(), planOf(products())]);
    if (!force && mark === seen && Date.now() - seenAt < RECHECK_MS) return;
    force = false;
    const errors = await sync(root);
    if (!errors) { again = true; return; } // klasör değişti: baştan
    if (errors.length) { seen = null; later(RETRY_MS); } else { told.clear(); seen = mark; seenAt = Date.now(); later(RECHECK_MS); }
    set({ state: errors.length ? 'hata' : 'tamam', errors: errors.slice(0, 20), last: Date.now() });
  }
  function later(ms) { clearTimeout(timer); if (stopped) return; timer = setTimeout(() => { timer = null; now(); }, ms); if (timer.unref) timer.unref(); }
  function now() {
    if (stopped) return Promise.resolve();
    if (running) { again = true; return running; }
    running = run().catch((e) => { log('ürün dosyaları yedeği', e); set({ state: 'hata', errors: [{ name: 'Yedek', error: why(e) }] }); later(RETRY_MS); })
      .finally(() => { running = null; if (again) { again = false; later(delay); } });
    return running;
  }
  return {
    /** Kayıt değişti: kısa süre sonra denetlenir (art arda kayıtlarda bir kez). */
    changed: () => { if (dir()) later(delay); },
    /** Hemen ve baştan denetler. */
    now: () => { force = true; return now(); },
    status: () => ({ ...st, dir: dir() }),
    stop() { stopped = true; clearTimeout(timer); return running || Promise.resolve(); },
  };
}

module.exports = { createMirror, planOf, filesOf, cleanName, findDrive, inDrive };
