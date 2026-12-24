'use strict';
// Gram ve süreyi bilgisayarda kurulu Bambu Studio'ya hesaplatır (0.23.0): program dosyayı arka planda, pencere açmadan dilimletir
// ve dilimleyicinin kendi sonucunu okur. Dilimleyici kurulu değilse veya dosyayı kabul etmezse çağıran tahmine döner.
// Kullanıcının dosyası ve dilimleyici ayarları yalnız okunur; bütün çıktı geçici klasöre yazılır ve iş bitince silinir.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');

const TIMEOUT_MS = 5 * 60 * 1000;
const NAME = 'Bambu Studio';

/** Kurulu Bambu Studio'nun yolu; yoksa null. */
function findExe(env = process.env, exists = fs.existsSync) {
  const roots = [env.ProgramFiles, env.ProgramW6432, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  return roots.map((r) => path.join(r, NAME, 'bambu-studio.exe')).find((p) => exists(p)) || null;
}

// ------------------------------------------------------------------ yazıcı / filament profilleri
// Profil klasörleri: Bambu Studio'nun kendi profilleri, sonra diğer dilimleyicilerin (Anycubic Slicer Next, OrcaSlicer) indirdikleri
function profileRoots(exe, env = process.env) {
  const bases = [exe && path.join(path.dirname(exe), 'resources', 'profiles'), ...['AnycubicSlicerNext', 'OrcaSlicer', 'BambuStudio'].map((n) => env.APPDATA && path.join(env.APPDATA, n, 'system'))].filter(Boolean);
  const out = [];
  for (const base of bases) {
    let dirs = [];
    try { dirs = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory()); } catch (_) { continue; } // bu dilimleyici kurulu değil
    for (const d of dirs) out.push(path.join(base, d.name));
  }
  return out;
}
function jsonFiles(dir, out = new Map()) {
  let list = [];
  try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const e of list) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) jsonFiles(p, out); else if (/\.json$/i.test(e.name)) out.set(e.name.replace(/\.json$/i, ''), p);
  }
  return out;
}
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9.]/g, '');
const first = (v) => (Array.isArray(v) ? v[0] : v) || null;

/**
 * Yazıcı ve malzeme için dilimleyici ayarları (makine, baskı, filament); bilinmeyen yazıcıda null.
 * @param {string[]} roots  üretici klasörleri (içinde machine / process / filament)
 */
function findProfiles(roots, { brand, model, nozzle_mm, material }) {
  const nozzle = String(Number(nozzle_mm) > 0 ? Number(nozzle_mm) : 0.4);
  const want = norm(`${brand || ''} ${model || ''} ${nozzle} nozzle`);
  if (!norm(model)) return null;
  for (const root of roots) {
    const machines = jsonFiles(path.join(root, 'machine'));
    const machineName = [...machines.keys()].find((n) => norm(n) === want);
    if (!machineName) continue;
    const idx = { machine: machines, process: jsonFiles(path.join(root, 'process')), filament: jsonFiles(path.join(root, 'filament')) };
    // Ortak filament kitaplığı (OrcaSlicer) yandaki klasördedir
    const shared = jsonFiles(path.join(path.dirname(root), 'OrcaFilamentLibrary', 'filament'));
    const resolve = (kind, name, depth = 0) => {
      const p = idx[kind].get(name) || (kind === 'filament' && shared.get(name));
      if (!p || depth > 12) throw new Error(`profil bulunamadı: ${name}`);
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      let out = j.inherits ? resolve(kind, j.inherits, depth + 1) : {};
      for (const i of [].concat(j.include || [])) if (idx[kind].has(i)) out = { ...out, ...resolve(kind, i, depth + 1) };
      return { ...out, ...j };
    };
    try {
      const machine = resolve('machine', machineName);
      const process = resolve('process', first(machine.default_print_profile));
      const defName = first(machine.default_filament_profile);
      const filament = resolve('filament', pickFilament([...idx.filament.keys()], defName, material));
      return { machine: cleanConfig(machine), process: cleanConfig(process), filament: cleanConfig(filament) };
    } catch (_) { continue; } // eksik profil: başka dilimleyicinin klasöründe tamı olabilir
  }
  return null;
}
// Aynı yazıcının filamentlerinden malzemesi tutan: önce "Generic", sonra "Basic", yoksa yazıcının varsayılanı
function pickFilament(names, defName, material) {
  const m = String(material || 'PLA').toUpperCase().replace('+', '').trim();
  const tail = String(defName || '').split('@')[1];
  if (!tail) return defName;
  const re = new RegExp(`(^|\\s)${m.replace(/[^A-Z0-9-]/g, '')}(\\s|$)`, 'i');
  const same = names.filter((n) => { const [a, b] = n.split('@'); return b && (b === tail || b.startsWith(`${tail} 0.4`)) && re.test(a); });
  if (same.includes(defName)) return defName;
  const by = (r) => same.filter((n) => r.test(n)).sort((a, b) => a.length - b.length)[0];
  return by(/^Generic /) || by(/Basic/) || by(/./) || defName;
}

// ------------------------------------------------------------------ ayar temizliği
// post_process: dosyada gelen komut dosyası hiçbir zaman çalıştırılmaz. Diğerleri: Anycubic Slicer Next / Orca projelerinde olup
// Bambu Studio'nun "geçersiz değer" diye reddettiği, gram ve süreyi etkilemeyen ayarlar.
function cleanConfig(cfg) {
  const out = { ...cfg };
  delete out.inherits; delete out.include;
  const pp = out.post_process;
  if (pp !== undefined && [].concat(pp).some((x) => String(x).trim())) out.post_process = [];
  for (const k of ['skeleton_infill_line_width', 'skin_infill_line_width']) if (String(out[k] ?? '').includes('%')) delete out[k];
  const cut = out.retraction_distances_when_cut;
  if (cut !== undefined && [].concat(cut).some((x) => !(Number(x) >= 10 && Number(x) <= 18))) out.retraction_distances_when_cut = [].concat(cut).map((x) => String(Math.min(18, Math.max(10, Number(x) || 18))));
  return out;
}
const sameConfig = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k]));
/** 3MF'in içindeki proje ayarı: değişmesi gerekiyorsa yeni hâli, gerekmiyorsa null */
function fixedProject(cfg) {
  const c = cleanConfig({ ...cfg });
  if (cfg.inherits !== undefined) c.inherits = cfg.inherits;
  return sameConfig(c, cfg) ? null : c;
}

// ------------------------------------------------------------------ çalıştırma
const reason = (r) => {
  const code = r && r.return_code;
  if (code === -18) return 'dosyadaki yazıcı ayarlarını Bambu Studio kabul etmedi';
  if (code === -50) return 'tablalardan biri boş veya model tablaya sığmıyor';
  if (code === -51 || code === -52) return 'model tablanın dışına taşıyor';
  return r && r.error_string ? `Bambu Studio: ${String(r.error_string).slice(0, 200)}` : 'Bambu Studio beklenmedik şekilde kapandı';
};

/**
 * @param {{ exe?: () => string|null, work: (op: string, data: object, job?: string) => Promise<any>, log: Function, roots?: () => string[], timeout?: number }} o
 *   work: model-worker.js işlerini çalıştırır (büyük dosya ana süreçte okunmaz)
 *   cache: { get(anahtar), set(anahtar, sonuç) } — aynı dosya aynı ayarlar ve aynı dilimleyiciyle yeniden dilimlenmez
 */
function createSlicer({ exe = findExe, work, log, roots = null, timeout = TIMEOUT_MS, cache = null }) {
  const keyOf = (...what) => {
    let st = {};
    try { st = fs.statSync(exe()); } catch (_) { /* dilimleyici yoksa zaten çalıştırılamaz */ }
    return crypto.createHash('sha256').update(JSON.stringify([1, st.size, st.mtimeMs, ...what])).digest('hex');
  };
  const cached = async (key, fn, keep = () => true) => {
    const old = cache && key ? cache.get(key) : null;
    if (old) return old;
    const r = await fn();
    if (cache && key && keep(r)) cache.set(key, r);
    return r;
  };
  let tail = Promise.resolve(); // aynı anda tek dilimleme: işlemci ve bellek boğulmasın
  const live = new Map(); // iş adı -> Set(durdurma)
  const stopped = new Set();
  const gaveUp = () => Object.assign(new Error('İşlemden vazgeçildi.'), { cancelled: true });

  const spawnOnce = (args, dir, job) => new Promise((resolve, reject) => {
    if (job && stopped.has(job)) { reject(gaveUp()); return; }
    const c = spawn(exe(), args, { cwd: dir, windowsHide: true, stdio: 'ignore' });
    // Program ve kullanıcının açık işleri yavaşlamasın
    try { os.setPriority(c.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* süreç hemen bittiyse önemsiz */ }
    let why = null;
    const kill = (e) => { why = e; c.kill(); };
    const stop = () => kill(gaveUp());
    const timer = setTimeout(() => kill(new Error(`Bambu Studio ${Math.round(timeout / 60000)} dakikada bitiremedi`)), timeout);
    if (job) { if (!live.has(job)) live.set(job, new Set()); live.get(job).add(stop); }
    const end = () => { clearTimeout(timer); if (job && live.has(job)) { live.get(job).delete(stop); if (!live.get(job).size) live.delete(job); } };
    c.once('error', (e) => { end(); reject(new Error(`Bambu Studio başlatılamadı (${e.code || e.message})`)); });
    c.once('close', () => {
      end();
      if (why) { reject(why); return; }
      let r = null;
      try { r = JSON.parse(fs.readFileSync(path.join(dir, 'result.json'), 'utf8')); } catch (_) { r = null; }
      if (r && r.return_code === 0 && fs.existsSync(path.join(dir, 'out.gcode.3mf'))) resolve(r); else reject(Object.assign(new Error(reason(r)), { code: r && r.return_code }));
    });
  });
  // Program dilimleme sürerken kapanırsa geçici klasörü kalır; bir sonraki ilk dilimlemede 6 saatten eski olanlar silinir
  let swept = false;
  const sweep = () => {
    if (swept) return;
    swept = true;
    try {
      for (const n of fs.readdirSync(os.tmpdir()).filter((x) => /^katman-dilim-\w{6}$/.test(x))) {
        const d = path.join(os.tmpdir(), n);
        if (Date.now() - fs.statSync(d).mtimeMs > 6 * 3600e3) fs.rmSync(d, { recursive: true, force: true });
      }
    } catch (e) { log('eski geçici dilimleme klasörleri silinemedi', e.message); }
  };
  const inTemp = async (fn) => {
    sweep();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-dilim-'));
    try { return await fn(dir); } finally {
      try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch (e) { log('geçici dilimleme klasörü silinemedi', dir, e.message); }
    }
  };
  const queued = (fn) => { const p = tail.then(fn); tail = p.catch(() => {}); return p; };
  const args = (dir, plate, src, extra = []) => [...extra, '--slice', String(plate), '--debug', '0', '--outputdir', dir, '--export-3mf', 'out.gcode.3mf', src];

  return {
    name: NAME,
    available: () => !!exe(),
    cancel(job) { stopped.add(job); for (const s of [...(live.get(job) || [])]) s(); },
    /** Program kapanırken süren dilimleme arkada kalmasın */
    stopAll() { for (const set of [...live.values()]) for (const s of [...set]) s(); },
    /** Dilimleyici projesi (3MF, kendi ayarlarıyla): tabla tabla sonuç. plates: üzerinde nesne olan tabla numaraları */
    project: (src, { name, plates = [], job = null, id = null } = {}) => cached(id && keyOf('proje', id), () => queued(() => inTemp(async (dir) => {
      const ready = await work('slicePrepare', { path: src, out: path.join(dir, 'in.3mf') }, job);
      if (!ready.project) throw new Error('dosyada dilimleme ayarı yok');
      const read = (d) => work('sliced', { path: path.join(d, 'out.gcode.3mf'), name }, job);
      try {
        await spawnOnce(args(dir, 0, ready.path), dir, job);
        return await read(dir);
      } catch (e) {
        if (e.cancelled || plates.length < 2 || e.code === undefined || e.code === null || e.code === -18) throw e;
        // Tablalardan biri sorunluysa diğerleri tek tek dilimlenir; sonuç alınamayanlar "unsliced" kalır
        const got = [];
        for (const n of plates) {
          const d = path.join(dir, `t${n}`);
          fs.mkdirSync(d);
          try { await spawnOnce(args(d, n, ready.path), d, job); got.push(await read(d)); } catch (x) { if (x.cancelled) throw x; log('tabla dilimlenemedi', name, n, x.message); }
        }
        if (!got.length) throw e;
        const list = got.flatMap((r) => r.plates);
        return { ...got[0], plates: list, unsliced: plates.filter((n) => !list.some((p) => p.index === n)) };
      }
    })), (r) => !(r.unsliced || []).length),
    /** Tek model (STL / STEP / ayarsız 3MF): yazıcının profiliyle. params: stl.params; support: destek açılsın mı */
    async mesh(load, { params, printer, support = false, name = 'model', job = null, id = null }) {
      const prof = findProfiles(roots ? roots() : profileRoots(exe()), { ...printer, material: params.material });
      if (!prof) throw new Error(`"${[printer.brand, printer.model].filter(Boolean).join(' ') || 'seçilen yazıcı'}" için dilimleme profili bulunamadı`);
      Object.assign(prof.process, { layer_height: String(params.layer_mm), wall_loops: String(params.walls), sparse_infill_density: `${params.infill_pct}%`, enable_support: support ? '1' : '0' });
      if (params.top_bottom_layers !== 4) Object.assign(prof.process, { top_shell_layers: String(Math.round(params.top_bottom_layers)), bottom_shell_layers: String(Math.round(params.top_bottom_layers)) });
      return cached(id && keyOf('model', id, params.rotate || 'none', prof), () => queued(() => inTemp((dir) => meshIn(dir, prof, load, { params, support, name, job }))));
    },
  };
  async function meshIn(dir, prof, load, { params, support, name, job }) {
    const pos = typeof load === 'function' ? await load() : load;
    for (const [k, v] of Object.entries(prof)) fs.writeFileSync(path.join(dir, `${k}.json`), JSON.stringify({ ...v, from: 'system' }));
    await work('sliceStl', { pos, rotate: params.rotate, out: path.join(dir, 'model.stl') }, job);
    const f = (n) => path.join(dir, `${n}.json`);
    await spawnOnce(args(dir, 0, path.join(dir, 'model.stl'), ['--arrange', '1', '--orient', '0', '--load-settings', `${f('machine')};${f('process')}`, '--load-filaments', f('filament')]), dir, job);
    const r = await work('sliced', { path: path.join(dir, 'out.gcode.3mf'), name, support }, job);
    const p = r.plates[0];
    if (!p || r.plates.length !== 1) throw new Error('model tek tablaya sığmıyor');
    return { grams: p.total_g, support_g: p.support_g || 0, minutes: p.minutes, printer: prof.machine.printer_model || prof.machine.name, filament: prof.filament.name, thumbnail: p.thumbnail || null };
  }
}

module.exports = { createSlicer, findExe, findProfiles, pickFilament, cleanConfig, fixedProject, profileRoots };
