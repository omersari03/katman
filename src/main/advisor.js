'use strict';
// Baskı Danışmanı (0.16.0): risk ölçümleri + yazıcı + filament + hedef/kullanım → ayar önerisi,
// gerekçe, güven ve kural kodu. Kurallar ve tablolar advisor-rules.json'dadır (kaynak: docs/BILGI-BANKASI.md).
// Danışman yalnız öneri üretir; hiçbir şeyi kaydetmez veya dilimleyiciye uygulamaz.
// Çatışmada öncelik: güvenlik uyarıları → geometri → dayanım (kullanım) → hedef profili.
const RULES = require('./advisor-rules.json');

const GOALS = Object.keys(RULES.goals);
const USAGES = Object.keys(RULES.usages);
const T = RULES.thresholds;

const fmt = (v, d = 2) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return String(v ?? '—');
  return String(Math.round(v * 10 ** d) / 10 ** d).replace('.', ',');
};
const mm2 = (v) => v.toFixed(2).replace('.', ',');
const range = (r, unit = '') => (r[0] === r[1] ? `${fmt(r[0])}${unit}` : `${fmt(r[0])}–${fmt(r[1])}${unit}`);
const up = (s) => String(s || '').toLocaleUpperCase('tr-TR').replace(/İ/g, 'I');

// ------------------------------------------------------------------ girdileri yorumla
function materialInfo(f) {
  const raw = up(f.material);
  const all = `${raw} ${up(f.name)} ${up(f.feature)}`;
  let fam = null;
  if (/PETG/.test(raw)) fam = 'PETG';
  else if (/PLA/.test(raw)) fam = 'PLA';
  else if (/ASA/.test(raw)) fam = 'ASA';
  else if (/ABS/.test(raw)) fam = 'ABS';
  else if (/TPU|TPE/.test(raw)) fam = 'TPU';
  const hard = /(^|[^A-Z])(PC|PA\d*|NAYLON|NYLON|CF|GF|KARBON)([^A-Z]|$)/.test(all);
  const hyper = /HYPER|HIGH ?SPEED|(^|[^A-Z])HS([^A-Z]|$)/.test(all);
  return { fam, raw: f.material || '', hard, hyper, plus: /\+/.test(all) };
}
function brandInfo(printer) {
  const b = String(printer.brand || '').toLowerCase();
  for (const [k, v] of Object.entries(RULES.printer_brands)) if (b && (b.includes(k.toLowerCase()) || k.toLowerCase().includes(b))) return { name: k, ...v };
  return { name: printer.brand || '', ...RULES.default_printer_brand };
}
// Çok renk birimi: Yazıcılarım'daki alan doluysa o, boşsa yazıcı markasından tahmin.
function unitInfo(printer, pb) {
  const u = String(printer.multi_unit || '').trim();
  if (u === 'Yok') return { unit: 'yok', none: true, unit_max_dry_c: null, unit_tpu: 'yok', unit_note: '', from: 'kart' };
  if (u) return { unit: u, none: false, ...(RULES.units[u] || RULES.units['Diğer']), from: 'kart' };
  return { unit: pb.unit, none: false, unit_max_dry_c: pb.unit_max_dry_c, unit_tpu: pb.unit_tpu, unit_note: pb.unit_note, from: 'tahmin' };
}
// Yazıcı + malzeme için test edilmiş sarkma açısı (dikeyden, °); JSON metin veya nesne
function testedAngle(printer, fam) {
  let t = printer.overhang_tests;
  if (typeof t === 'string') { try { t = JSON.parse(t); } catch (_) { t = null; } }
  const v = t && fam ? Number(t[fam]) : NaN;
  return Number.isFinite(v) && v > 0 && v < 90 ? v : null;
}
function brandRow(f, mat) {
  const fb = String(f.brand || '').toLowerCase();
  const text = `${f.name || ''} ${f.feature || ''} ${f.material || ''}`.toLowerCase();
  const rows = RULES.brand_table.filter((r) => mat.fam && r.material === mat.fam && fb && (fb.includes(r.brand.toLowerCase()) || r.brand.toLowerCase().includes(fb)));
  // Seri eşleşmesi (ör. "hyper") genel satırdan önce gelir; seri istenip eşleşmeyen satır alınmaz.
  return rows.find((r) => r.series && text.includes(r.series)) || rows.find((r) => !r.series) || null;
}

// Kalibrasyon yazıcıya özeldir (0.17.0). Durum: bu | baska | yazici_secilmedi | belirsiz (yazıcı/nozul girilmemiş) | yok
function calibState(f, printer) {
  if (!f.calibrated) return 'yok';
  if (!f.calib_printer_id || !(Number(f.calib_nozzle_c) > 0)) return 'belirsiz';
  if (!printer.id) return 'yazici_secilmedi';
  return Number(f.calib_printer_id) === Number(printer.id) ? 'bu' : 'baska';
}
const CAL_WHY = 'Filament kartı (kalibre)';
const filled = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));

// Sıcaklık kaynağı (F1): bu yazıcıdaki kalibrasyon → karttaki etiket → marka/seri tablosu → malzeme genel aralığı. Güven üç kademe.
function tempSource(kind, f, mat, brow, cal) {
  if (cal && filled(f[`calib_${kind}_c`])) { const v = Number(f[`calib_${kind}_c`]); return { r: [v, v], conf: 'Yüksek', why: CAL_WHY, code: 'F1', cal: true }; }
  const lo = f[`${kind}_min_c`], hi = f[`${kind}_max_c`];
  if (Number(lo) > 0 || Number(hi) > 0) {
    const r = [Number(lo) > 0 ? Number(lo) : Number(hi), Number(hi) > 0 ? Number(hi) : Number(lo)].sort((a, b) => a - b);
    return { r, conf: 'Orta', why: 'filament kartındaki makara etiketi değeri (kalibre edilmemiş)', code: 'F1' };
  }
  if (brow && brow[kind]) return { r: brow[kind], conf: 'Orta', why: `marka/seri tablosu: ${brow.src}`, code: 'F1' };
  const m = mat.fam && RULES.materials[mat.fam];
  if (m && m[kind]) return { r: m[kind], conf: 'Düşük', why: `malzeme genel aralığı (${mat.fam} ${range(m[kind], ' °C')}); kartta ve marka tablosunda değer yok`, code: 'F1' };
  return null;
}
function pickTemp(src, pos, max, label) {
  const [lo, hi] = src.r;
  let v = Math.round((lo + (hi - lo) * pos) / 5) * 5;
  v = Math.min(hi, Math.max(lo, v));
  const notes = [];
  let over = false;
  if (Number(max) > 0 && v > max) { v = Number(max); notes.push(`yazıcının en yüksek ${label} sıcaklığı ${fmt(max, 0)} °C ile sınırlandı`); }
  if (Number(max) > 0 && lo > max) over = true;
  return { v, notes, over };
}

// ------------------------------------------------------------------ bildirime dayalı kural değerlendirme
function test(p, facts) {
  if (p.any) return p.any.some((q) => test(q, facts));
  const v = facts[p.fact];
  if ('eq' in p) return v === p.eq;
  if ('ne' in p) return v !== p.ne;
  if (v === null || v === undefined) return false;
  if ('in' in p) return p.in.includes(v);
  if ('contains' in p) return String(v).toLowerCase().includes(String(p.contains).toLowerCase());
  if ('gt' in p) return v > p.gt;
  if ('lt' in p) return v < p.lt;
  if ('gte' in p) return v >= p.gte;
  if ('lte' in p) return v <= p.lte;
  if ('lt_fact' in p) return facts[p.lt_fact] != null && v < facts[p.lt_fact];
  if ('gte_fact' in p) return facts[p.gte_fact] != null && v >= facts[p.gte_fact];
  return false;
}
const fill = (s, facts) => s.replace(/\{(\w+)\}/g, (_, k) => (typeof facts[k] === 'number' ? fmt(facts[k]) : String(facts[k] ?? '—')));
// Uyarı sırası: güvenlik → geometri → dayanım → diğer
const ORDER = (code) => (/^(M1|M7|A1|A2|F1|SINIR)/.test(code) ? 0 : /^G/.test(code) ? 1 : /^D/.test(code) ? 2 : 3);

// Atölye kaydı (0.18.0): kanıtlı tarif + aynı filament ve yazıcıda tekrar eden sorunlar → öneri. Tarifi değiştirmez.
// w: workshop.record() sonucu; sıcaklık değişimi, o sorunun görüldüğü son baskının tarifinden (yoksa danışman önerisinden) hesaplanır.
function workshopAdvice(w, { recipe, printer, mat, thr }) {
  const W = RULES.workshop, S = W.steps;
  const proven = w && w.proven ? { ...w.proven, title: `Kanıtlı tarif (${w.proven.count} sorunsuz baskı)`, confidence: 'Yüksek', source: W.source } : null;
  const tips = [];
  const change = (from, d, max) => {
    const sign = `${d > 0 ? '+' : '−'}${Math.abs(d)} °C`;
    if (!filled(from)) return sign;
    const to = Number(from) + d;
    if (max > 0 && to > max) return Number(from) >= max ? `yazıcının sınırında (${fmt(Number(max))} °C), artırılamaz` : `en çok ${fmt(Number(max))} °C (yazıcının sınırı; şu an ${fmt(Number(from))} °C)`;
    return `${sign} (${fmt(Number(from))} → ${fmt(to)} °C)`;
  };
  const used = new Set();
  for (const d of (w && w.defects) || []) {
    const r = W.reasons.find((x) => x.key === d.reason);
    if (!r || !r.then || d.count < W.min_count) continue;
    const noz = d.nozzle_c ?? recipe.nozzle_c, bed = d.bed_c ?? recipe.bed_c;
    const low = Math.max(5, thr - S.support_deg);
    const facts = { brim_mm: S.brim_mm, bed_change: change(bed, S.bed_c, printer.max_bed_c), nozzle_down: change(noz, -S.nozzle_c), nozzle_up: change(noz, S.nozzle_c, printer.max_nozzle_c),
      support_deg: thr, support_new: low, support_bed: 90 - thr, support_new_bed: 90 - low };
    const acts = r.then.map((a) => (a === 'support' ? (recipe.support === 'yok' ? 'support_on' : 'support_lower') : a))
      .filter((a) => a !== 'open_lid' || (printer.enclosure === 'Kapalı' && mat.fam !== 'ABS' && mat.fam !== 'ASA')); // ABS/ASA kapalı kasa ister (M1)
    acts.forEach((a) => used.add(a));
    const text = acts.map((a) => fill(W.actions[a], facts)).join(', ');
    tips.push({ key: r.key, label: r.label, text: text[0].toLocaleUpperCase('tr-TR') + text.slice(1), reason: `neden: son ${W.window_days} günde ${d.count} kez ${r.phrase}`, count: d.count, confidence: 'Orta', source: W.source });
  }
  return { proven, tips, conflict: used.has('nozzle_up') && used.has('nozzle_down') ? W.conflict : null };
}

// ------------------------------------------------------------------ ana giriş
function advise(input) {
  const { risk = {}, dims = {}, printer = {}, filament = {}, multicolor = false } = input || {};
  const goal = GOALS.includes(input.goal) ? input.goal : 'dengeli';
  const usage = USAGES.includes(input.usage) ? input.usage : 'standart';
  const G = RULES.goals[goal], U = RULES.usages[usage];
  const mat = materialInfo(filament);
  const M = mat.fam ? RULES.materials[mat.fam] : null;
  const pb = brandInfo(printer);
  const ui = unitInfo(printer, pb);
  const brow = brandRow(filament, mat);
  const nozzle = Number(printer.nozzle_mm) > 0 ? Number(printer.nozzle_mm) : 0.4;
  const line = Number(input.line_mm) > 0 ? Number(input.line_mm) : 0.42;
  const maxDim = Math.max(Number(dims.width_mm) || 0, Number(dims.depth_mm) || 0, Number(dims.height_mm) || Number(risk.height_mm) || 0);
  const calState = calibState(filament, printer);
  const cal = calState === 'bu';
  // Ürün tarifine kopyalanacak sayısal değerler (0.17.0). Aralıkta duvar ve dolgunun üst değeri, fanın ortası alınır.
  const recipe = {};
  const settings = [];
  const warnings = [];
  const add = (key, label, text, reason, confidence, codes, extra) => settings.push({ key, label, text, reason, confidence, codes: [].concat(codes).filter(Boolean).join(' · '), ...extra });

  // --- Katman (hedef → geometri G9/G10; nozula göre sınır)
  let layer = G.layer, lCode = [`Hedef: ${G.label}`], lWhy = `${G.label} hedef profili ${mm2(G.layer)} mm`, lConf = 'Orta';
  const fineDetail = risk.min_detail_mm != null && risk.min_detail_mm < T.detail_fine_mm;
  const simple = (risk.overhang_groups || 0) <= 3 && !fineDetail;
  if (fineDetail) {
    layer = 0.12; lCode = ['G9']; lConf = 'Orta';
    lWhy = `en küçük dikey detay ${fmt(risk.min_detail_mm)} mm (< 1 mm): ince katman Z detayını korur`;
  } else if (maxDim >= T.big_body_mm && simple && goal !== 'kalite' && layer < 0.24) {
    layer = 0.24; lCode = ['G10']; lConf = 'Yüksek';
    lWhy = `büyük ve basit gövde (${fmt(maxDim, 0)} mm, ${risk.overhang_groups || 0} sarkma bölgesi, ince dikey detay yok): kalın katman süreyi kısaltır`;
  }
  const lMin = Math.round(nozzle * T.layer_min_x_nozzle * 100) / 100, lMax = Math.round(nozzle * T.layer_max_x_nozzle * 100) / 100;
  if (layer > lMax || layer < lMin) { layer = Math.min(lMax, Math.max(lMin, layer)); lWhy += `; ${fmt(nozzle)} mm nozul için ${fmt(lMin)}–${fmt(lMax)} mm aralığına sınırlandı`; }
  recipe.layer_mm = Math.round(layer * 100) / 100;
  add('layer', 'Katman yüksekliği', `${mm2(layer)} mm`, lWhy, lConf, lCode);

  // --- Duvar (kullanım D1–D5 → hedefle birleşir; duvar önce)
  let walls = U.walls.slice();
  const wCodes = [U.code];
  if (goal === 'dayanim') { walls = [Math.max(walls[0], G.walls[0]), Math.max(walls[1], G.walls[1])]; wCodes.push('Hedef: Dayanım'); }
  if (goal === 'kalite') { walls = [Math.max(walls[0], 3), Math.max(walls[1], 3)]; wCodes.push('Hedef: Kalite'); }
  let wWhy = `${U.label} kullanım (${U.code}): ${range(U.walls)} duvar; dayanımda önce duvar artırılır`;
  if (risk.min_wall_mm != null && ['fonksiyonel', 'yuk'].includes(usage) && risk.min_wall_mm < T.load_wall_mm) { wWhy += `; en ince duvar ${fmt(risk.min_wall_mm)} mm (G8)`; wCodes.push('G8'); }
  recipe.walls = walls[1];
  add('walls', 'Duvar sayısı', range(walls), wWhy, 'Orta', wCodes);

  // --- Üst/alt (D7: ≈ 0,8–1,0 mm kabuk)
  const tb = Math.ceil(T.shell_mm / layer - 1e-9);
  recipe.top_layers = tb; recipe.bottom_layers = tb;
  add('top_bottom', 'Üst / alt katman', `Üst ${tb} · Alt ${tb}`, `${mm2(layer)} mm katmanda ${tb} katman ≈ ${fmt(tb * layer)} mm kabuk (hedef 0,8–1,0 mm)`, 'Yüksek', 'D7');

  // --- Dolgu
  let infill = U.infill.slice(), pattern = U.pattern;
  const iCodes = [U.code];
  if (goal === 'dayanim') { infill = [Math.max(infill[0], G.infill[0]), Math.max(infill[1], G.infill[1])]; pattern = G.pattern; iCodes.push('Hedef: Dayanım'); }
  recipe.infill_pct = infill[1]; recipe.infill_pattern = pattern.split(' veya ')[0];
  add('infill', 'Dolgu', `%${range(infill)} · ${pattern}`, `${U.label} kullanım (${U.code})${goal === 'dayanim' ? ' + Dayanım hedefi' : ''}; %50 üzeri yalnız sıkıştırma direnci gereken parçada anlamlı`, 'Orta', iCodes);

  // --- Destek (G14 → test açısı veya G2/G1 eşiği → G15 sınırdaki sarkma → G3/G4 türü → hedef)
  const tested = testedAngle(printer, mat.fam);
  const thr = tested ?? (M ? M.overhang_deg : 45);
  const thrCode = tested ? 'Test' : M ? M.overhang_code : 'G1';
  // Sarkma açı dağılımı (0.16.3): altında ≤ 2 katman mesafede model yüzeyi olan kısım (eklem) her malzemede,
  // iki yanı ≤ 30 mm içinde gövdeye dayalı kısa köprü yalnız PLA/PLA+'da (G6/G4) sarkma sayılmaz.
  const isPla = mat.fam === 'PLA';
  const raw = Array.isArray(risk.overhang_hist_cm2) ? risk.overhang_hist_cm2 : null;
  const nearH = Array.isArray(risk.overhang_near_cm2) ? risk.overhang_near_cm2 : null;
  const brH = isPla && Array.isArray(risk.overhang_bridged_cm2) ? risk.overhang_bridged_cm2 : null;
  const hist = raw ? raw.map((v, i) => Math.max(0, v - (nearH ? nearH[i] : 0) - (brH ? brH[i] : 0))) : null;
  const bridgedArea = brH ? brH.reduce((a, v, i) => (i * 5 >= 45 ? a + v : a), 0) : 0;
  const sumFrom = (deg) => (hist ? hist.reduce((s, v, i) => (i * 5 >= deg ? s + v : s), 0) : null);
  // Adalar (0.16.3): eklem boşlukları hiç sayılmaz; küçük adalar yalnız PLA/PLA+'da destek istemez (G14b)
  const smallIsl = risk.small_islands || 0;
  const islands = (risk.islands || 0) + (isPla ? 0 : smallIsl);
  // Büyük düz alt yüzey (G4): PLA/PLA+'da kısa köprüyle taşınan kısım büyük düz yüzey sayılmaz
  const flat = isPla && risk.largest_flat_open_cm2 != null ? risk.largest_flat_open_cm2 : risk.largest_flat_overhang_cm2 || 0;
  const beyond = sumFrom(thr);
  const over70 = sumFrom(T.g15_max_deg);
  const needed = islands > 0 || (beyond !== null ? beyond >= T.support_min_cm2 : (risk.overhang_groups || 0) > 0);
  let sText, sWhy, sConf, sCodes, sExtra;
  const thrWhy = tested
    ? `${mat.fam} için eşik ${thr}° (dikeyden): sarkma testinizle belirlendi`
    : `${mat.fam || 'bilinmeyen malzeme'} için eşik ${thr}° (dikeyden, ${thrCode}${thrCode === 'G2' && mat.fam === 'PLA' ? '; Filamix PLA+ vazo kanıtı' : ''})`;
  // Destekli seçeneğin türü (G4 → G3 → hedef)
  let type = 'Normal', tCode = null;
  if (flat >= T.flat_large_cm2) { type = 'Normal (grid)'; tCode = 'G4'; }
  else if ((risk.overhang_groups || 0) >= T.tree_min_groups) { type = 'Ağaç (organic)'; tCode = 'G3'; }
  else if (G.support === 'agac') { type = 'Ağaç (organic)'; tCode = `Hedef: ${G.label}`; }
  // G15: test açısı yoksa, yalnız PLA/PLA+; eşiği aşan sarkmanın tamamı eşik–70° arasında, 70° üstü < 1 cm², ada ve büyük düz yüzey yok
  // G15 yalnız kuraldaki malzemelerde (PLA/PLA+; kanıt yalnız Filamix PLA+)
  const g15Mats = (RULES.rules.find((r) => r.code === 'G15') || {}).materials || [];
  const borderline = needed && !tested && hist && g15Mats.includes(mat.fam) && islands === 0 && thr < T.g15_max_deg
    && over70 < T.g15_over_max_cm2 && flat < T.flat_large_cm2;
  if (!needed) {
    sText = 'Yok'; sConf = tested ? 'Yüksek' : thrCode === 'G1' ? 'Yüksek' : 'Orta'; sCodes = [thrCode];
    sWhy = `${thrWhy}; eşiği aşan sarkma ${beyond !== null ? fmt(beyond) + ' cm²' : 'yok'} (< ${fmt(T.support_min_cm2)} cm²), yüzen ada yok`;
  } else if (borderline) {
    sText = 'Desteksiz denenebilir'; sConf = 'Orta'; sCodes = ['G15', thrCode];
    sWhy = `${thrWhy}; eşiği aşan sarkma ${fmt(beyond)} cm², tamamı ${thr}–${T.g15_max_deg}° arasında (${T.g15_max_deg}° üstü ${fmt(over70)} cm² < ${fmt(T.g15_over_max_cm2)} cm²), yüzen ada ve büyük düz alt yüzey yok. Kanıt: Filamix PLA+ vazo 45–70° arası ≈ 72 cm² desteksiz basıldı (tek kanıt)`;
    sExtra = { alt: `Destekli: ${type} · eşik ${thr}°`, alt_reason: `Sarkan kenarlar sarkar veya pürüzlü çıkarsa${tCode ? ` (${tCode})` : ''}` };
  } else {
    sText = `${type} · eşik ${thr}°`;
    sCodes = [islands > 0 ? 'G14' : null, thrCode, tCode];
    sConf = islands > 0 || tested ? 'Yüksek' : 'Orta';
    const parts = [];
    if (islands > 0) parts.push(`${islands} yüzen ada (açıdan bağımsız destek ister)`);
    if (beyond !== null && beyond >= T.support_min_cm2) parts.push(`eşiği aşan sarkma ${fmt(beyond)} cm²`);
    if (over70 !== null && over70 >= T.g15_over_max_cm2 && !tested) parts.push(`${T.g15_max_deg}° üstü ${fmt(over70)} cm²`);
    if (tCode === 'G4') parts.push(`büyük düz alt yüzey ${fmt(flat)} cm² → normal destek`);
    if (tCode === 'G3') parts.push(`${risk.overhang_groups} dağınık sarkma bölgesi → ağaç destek`);
    sWhy = `${thrWhy}; ${parts.join('; ')}`;
  }
  if (bridgedArea >= T.support_min_cm2) sWhy += `; ${fmt(bridgedArea)} cm² sarkma iki yanı gövdeye dayalı kısa köprü (≤ ${T.pla_bridge_mm} mm) sayıldı (G6/G4)`;
  const nearArea = nearH ? nearH.reduce((a, v) => a + v, 0) : 0;
  if (nearArea >= T.support_min_cm2) sWhy += `; ${fmt(nearArea)} cm² alt yüzey altındaki modele 2 katmandan yakın (eklem/dar boşluk), sarkma sayılmadı (G14a)`;
  recipe.support = !needed || borderline ? 'yok' : type.startsWith('Ağaç') ? 'agac' : 'normal';
  recipe.support_deg = recipe.support === 'yok' ? null : thr;
  if (borderline) recipe.note = `Danışman: desteksiz denenebilir; sorun çıkarsa ${type} destek, eşik ${90 - thr}° (tabladan).`;
  add('support', 'Destek', sText, sWhy, sConf, sCodes, sExtra);
  // Köprü ayarı (G6, PLA/PLA+, iki ucu dayalı ≤ 30 mm)
  // G6 destek uyarısı yalnız en uzun köprü sınırın içindeyse kalkar; köprü ayarı satırı kısa köprü alanı varsa da çıkar
  const bridgeShortPla = isPla && risk.bridge_mm > 5 && risk.bridge_mm <= T.pla_bridge_mm;
  if (bridgeShortPla || (isPla && bridgedArea >= T.support_min_cm2 && !(risk.bridge_mm > T.pla_bridge_mm))) add('bridge', 'Köprü', 'Köprü ayarı · fan %100', `${risk.bridge_mm > 5 ? `iki ucu dayalı ${fmt(risk.bridge_mm)} mm köprü` : `${fmt(bridgedArea)} cm² kısa köprü`} (PLA/PLA+ için ≤ ${T.pla_bridge_mm} mm): destek yerine köprü ayarı (köprü hızı ve akışı, köprüde fan %100). Kanıt: Filamix PLA+ ≈ 27 mm köprü desteksiz basıldı`, 'Orta', 'G6');
  // Y5: dilimleyiciye yazılacak eşik (Orca ailesi ve PrusaSlicer tabladan ölçer)
  const fromBed = pb.family === 'orca' || pb.family === 'prusa';
  add('support_slicer', 'Destek eşiği (dilimleyiciye)', fromBed ? `${90 - thr}° (${pb.slicer}, tabladan)` : `${thr}° (dikeyden)`,
    fromBed ? `Katman açıyı dikeyden ölçer (${thr}°); ${pb.slicer} tabladan ölçer: 90° − ${thr}° = ${90 - thr}°` : 'Dilimleyici açıyı dikeyden ölçer', 'Yüksek', 'Y5');

  // --- Brim (G11 → M1)
  const ratio = risk.aspect_ratio;
  const smallBase = risk.base_mm2 != null && risk.base_mm2 < T.brim_base_mm2;
  const tall = ratio == null ? risk.base_mm2 != null && risk.base_mm2 <= 0 : ratio > T.brim_ratio;
  recipe.brim_mm = smallBase || tall || mat.fam === 'ABS' || mat.fam === 'ASA' ? T.brim_mm : 0;
  if (smallBase || tall) {
    add('brim', 'Brim', `${T.brim_mm} mm`, `taban ${fmt(risk.base_mm2, 0)} mm²${ratio != null ? `, yükseklik/kısa kenar ${fmt(ratio)}` : ''} (eşik 100 mm² / 3): devrilme veya kalkma riski; eşikler başlangıç varsayımıdır`, 'Düşük', 'G11');
  } else if (mat.fam === 'ABS' || mat.fam === 'ASA') {
    add('brim', 'Brim', `${T.brim_mm} mm`, `${mat.fam} çeker: köşelerin kalkmaması için brim`, 'Yüksek', 'M1');
  } else {
    add('brim', 'Brim', 'Yok', `taban ${fmt(risk.base_mm2, 0)} mm²${ratio != null ? `, yükseklik/kısa kenar ${fmt(ratio)}` : ''}: devrilme eşiklerinin (100 mm² / 3) içinde`, 'Düşük', 'G11');
  }

  // --- Sıcaklıklar (F1 + üç kademeli güven; yazıcı sınırı aşılmaz)
  let bedC = null, hasNozzle = false;
  for (const [kind, label, max, pos] of [['nozzle', 'Nozul sıcaklığı', printer.max_nozzle_c, G.nozzle_pos], ['bed', 'Tabla sıcaklığı', printer.max_bed_c, 0.5]]) {
    const src = tempSource(kind, filament, mat, brow, cal);
    if (!src) {
      add(kind, label, '—', `${mat.fam === 'TPU' ? 'TPU için genel aralık yok' : 'malzeme tanınmadı'}: makara etiketindeki değeri filament kartına girin`, 'Düşük', 'F1');
      continue;
    }
    const p = pickTemp(src, pos, max, kind === 'nozzle' ? 'nozul' : 'tabla');
    if (kind === 'nozzle') hasNozzle = true; else bedC = p.v;
    recipe[`${kind}_c`] = p.v;
    const posWhy = kind === 'nozzle' && pos > 0.5 && !src.cal ? ` (${G.label}: aralığın üst yarısı)` : '';
    add(kind, label, `${fmt(p.v, 0)} °C`, `${src.why}: ${range(src.r, ' °C')}${posWhy}${p.notes.length ? '; ' + p.notes.join('; ') : ''}`, src.conf, src.code);
    if (p.over) warnings.push({ code: 'SINIR', level: 'bad', text: `${label}: ${mat.raw || 'bu malzeme'} en az ${fmt(src.r[0], 0)} °C ister, yazıcının sınırı ${fmt(max, 0)} °C. Bu yazıcı bu malzemeyi basamayabilir.`, confidence: 'Yüksek', source: 'Yazıcı kartı' });
  }

  // --- Fan (kalibrasyon → F2 → marka → malzeme)
  if (cal && filled(filament.calib_fan_pct)) add('fan', 'Fan', `%${fmt(Number(filament.calib_fan_pct))}`, CAL_WHY, 'Yüksek', 'F1');
  else if (mat.hyper && mat.fam === 'PLA') add('fan', 'Fan', '%100', 'yüksek hız (Hyper) serisi: üretici değeri %100 (Filamix, Creality)', 'Orta', 'F2');
  else if (brow && brow.fan_pct) add('fan', 'Fan', `%${range(brow.fan_pct)}`, `marka/seri tablosu: ${brow.src}`, 'Orta', 'F1');
  else if (M && M.fan_pct) add('fan', 'Fan', `%${range(M.fan_pct)}`, `${mat.fam} başlangıç değeri (${M.fan_src})${mat.fam === 'ABS' || mat.fam === 'ASA' ? '; düşük fan çekmeyi azaltır' : ''}`, 'Orta', mat.fam === 'ABS' || mat.fam === 'ASA' ? 'M1' : 'F1');
  else if (M) add('fan', 'Fan', `Üretici profili (${M.fan})`, `${mat.fam} için sayısal kaynak yok; yazıcı üreticisinin profilindeki değer kullanılır (Y1)`, 'Düşük', 'Y1');

  const fanNums = (settings.find((s) => s.key === 'fan' && s.text.startsWith('%')) || { text: '' }).text.match(/\d+(?:,\d+)?/g);
  if (fanNums) { const n = fanNums.map((x) => Number(x.replace(',', '.'))); recipe.fan_pct = n.length > 1 ? Math.round((n[0] + n[1]) / 10) * 5 : n[0]; }

  // --- Akış kalibrasyonu (yalnız bu yazıcıda kalibre edildiyse ve girildiyse)
  if (cal) {
    for (const [k, label, unit] of [['flow_ratio', 'Akış oranı', ''], ['pressure_advance', 'Basınç ilerlemesi (PA)', ''], ['max_flow_mm3s', 'En çok akış', ' mm³/s']]) {
      if (filled(filament[k])) add(k, label, `${fmt(Number(filament[k]), 4)}${unit}`, CAL_WHY, 'Yüksek', 'F1');
    }
  }

  // --- Kurutma
  const dry = Number(filament.dry_c) > 0
    ? { c: [Number(filament.dry_c), Number(filament.dry_c)], h: Number(filament.dry_h) > 0 ? [Number(filament.dry_h), Number(filament.dry_h)] : null, why: 'filament kartındaki değer', conf: 'Orta' }
    : brow && brow.dry_c ? { c: brow.dry_c, h: brow.dry_h, why: `marka/seri tablosu: ${brow.src}`, conf: 'Orta' }
      : M ? { c: M.dry_c, h: M.dry_h, why: `${mat.fam} genel kurutma aralığı`, conf: 'Düşük' } : null;
  if (dry) {
    const when = M && M.hygroscopic ? 'Baskı öncesi' : 'Nem belirtisinde (çıtırtı, ipçiklenme)';
    let why = `${dry.why}${M && !M.hygroscopic ? '; PLA az nem çeker, belirti görülürse kurutun (M5)' : '; nem çeken malzeme'}`;
    if (multicolor && ui.unit_max_dry_c) why += `; ${ui.unit} en çok ${ui.unit_max_dry_c} °C${dry.c[0] > ui.unit_max_dry_c ? ' — yetmez, ayrı kurutucu (A1)' : ' — birimde kurutulabilir'}`;
    add('dry', 'Kurutma', `${when}: ${range(dry.c, ' °C')}${dry.h ? `, ${range(dry.h, ' sa')}` : ''}`, why, dry.conf, M && !M.hygroscopic ? 'M5' : 'F1');
  }

  // --- Bildirime dayalı uyarılar (advisor-rules.json)
  const facts = {
    material: mat.fam || up(mat.raw), material_raw: mat.raw, hard_material: mat.hard,
    enclosure: printer.enclosure || null, enclosure_text: printer.enclosure ? String(printer.enclosure).toLocaleLowerCase('tr-TR') : 'bilinmiyor',
    multicolor: !!multicolor, unit: ui.unit, unit_none: !!ui.none, unit_tpu: ui.unit_tpu, unit_note: ui.unit_note, unit_max_dry_c: ui.unit_max_dry_c,
    unit_dry_short: !!(M && ui.unit_max_dry_c && M.dry_c[0] > ui.unit_max_dry_c), dry_need: M ? range(M.dry_c, ' °C') : '—',
    usage, goal, calib_state: calState, calib_printer: filament.calib_printer_name || 'kayıtlı başka yazıcı', hygroscopic: !!(M && M.hygroscopic), has_nozzle_temp: hasNozzle,
    printer_model: `${printer.brand || ''} ${printer.model || ''} ${printer.name || ''}`, bed_c: bedC,
    nozzle_mm: nozzle, two_lines_mm: Math.round(2 * line * 100) / 100, max_dim_mm: Math.round(maxDim),
    bridge_mm: risk.bridge_mm ?? null, min_wall_mm: risk.min_wall_mm ?? null, islands, overhang_groups: risk.overhang_groups ?? null,
    bridge_short_pla: bridgeShortPla, small_islands: isPla ? smallIsl : 0, joint_gaps: risk.joint_gaps || 0, joint_gap_mm: fmt(2 * ((risk.params && Number(risk.params.layer_mm)) || 0.2)),
  };
  for (const r of RULES.rules) {
    if (r.kind !== 'warning' || !r.when.every((p) => test(p, facts))) continue;
    warnings.push({ code: r.code, level: r.level, text: fill(r.text, facts), confidence: r.confidence, source: r.source });
  }
  warnings.sort((a, b) => ORDER(a.code) - ORDER(b.code));

  const meta = {
    printer: [printer.name, printer.brand && printer.model ? `${printer.brand} ${printer.model}` : null].filter(Boolean).join(' — '),
    filament: [filament.name, filament.brand, filament.material].filter(Boolean).join(' · '),
    goal: G.label, usage: U.label, multicolor: !!multicolor, slicer: pb.slicer, unit: ui.none ? 'birim yok' : ui.unit, unit_from: ui.from, threshold_deg: thr, tested: !!tested,
  };
  const workshop = workshopAdvice(input.workshop, { recipe, printer, mat, thr });
  return { settings, warnings, meta, recipe, workshop, text: toText({ settings, warnings, meta, workshop }) };
}

// Panoya kopyalamak için düz metin
function toText({ settings, warnings, meta, workshop }) {
  const L = [];
  L.push(`Baskı Danışmanı — ${meta.printer || 'yazıcı'} · ${meta.filament || 'filament'}`);
  L.push(`Hedef: ${meta.goal} · Kullanım: ${meta.usage}${meta.multicolor ? ` · Çok renkli (${meta.unit})` : ''}`);
  L.push('');
  if (workshop.proven) L.push(`${workshop.proven.title}: ${workshop.proven.summary} [${workshop.proven.confidence}, ${workshop.proven.source}]`, '');
  if (workshop.tips.length) {
    L.push('Atölye kaydından öneriler:');
    for (const t of workshop.tips) L.push(`- ${t.text} (${t.reason}) [${t.confidence}, ${t.source}]`);
    if (workshop.conflict) L.push(`- ${workshop.conflict}`);
    L.push('');
  }
  for (const s of settings) {
    L.push(`${s.label}: ${s.text}  — ${s.reason} [${s.confidence}${s.codes ? ', ' + s.codes : ''}]`);
    if (s.alt) L.push(`  İkinci seçenek: ${s.alt} — ${s.alt_reason}`);
  }
  if (warnings.length) {
    L.push('', 'Uyarılar:');
    for (const w of warnings) L.push(`- [${w.code}] ${w.text}`);
  }
  L.push('', 'Öneridir; temel profil yazıcı üreticisinin profilidir (Y1). Kaynak: Katman bilgi bankası.');
  return L.join('\n');
}

module.exports = { advise, GOALS, USAGES, RULES, materialInfo };
