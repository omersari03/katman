'use strict';
// Atölye kaydı (0.18.0): bitmiş ve fire olmuş baskıların sonuçlarından ürün geçmişi, filament özeti ve danışman verisi.
// Her satır bir baskı denemesidir: status='bitti' (result: sorunsuz | kusurlu | NULL=kayıtsız) veya status='fire' (result: fire).
// Aynı tabladaki işler tek fiziksel baskıdır (ortak plate_id); neden sayarken bir kez sayılır.
const recipe = require('./recipe');
const { workshop: W } = require('./advisor-rules.json');

const REASON = Object.fromEntries(W.reasons.map((r) => [r.key, r]));
const RESULTS = { sorunsuz: 'Sorunsuz', kusurlu: 'Kusurlu ama kullanılabilir', fire: 'Fire' };
const reasonLabel = (k) => (k ? (REASON[k] ? REASON[k].label : k) : null);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

function createWorkshop(db, { parseJson, today, addDays }) {
  const EVENT = 'COALESCE(plate_id, id)';

  function productHistory({ product_id }) {
    const rows = db.all(`SELECT j.id, j.status, j.printer_id, j.filament_id, j.kind, j.qty, j.title, j.finished_at, j.actual_grams, j.actual_minutes, j.recipe_snapshot, j.result, j.defect_reason, j.result_note, j.result_photo, j.plates,
        pr.name AS printer_name, f.name AS filament_name, o.order_no
      FROM print_jobs j JOIN printers pr ON pr.id=j.printer_id LEFT JOIN filaments f ON f.id=j.filament_id
        LEFT JOIN order_items oi ON oi.id=j.order_item_id LEFT JOIN orders o ON o.id=oi.order_id
      WHERE j.product_id=? AND j.status IN ('bitti','fire') ORDER BY j.finished_at DESC, j.id DESC`, [product_id])
      .map(({ recipe_snapshot, plates, ...r }) => {
        const snap = parseJson(recipe_snapshot || 'null', null);
        const plan = parseJson(plates || 'null', null);
        // Çok tablalı işte her tabla ayrı bir baskıdır; fire oranı baskı sayısına göre doğru çıksın (0.21.0)
        const prints = plan ? plan.list.flatMap((x) => x.log.map((l) => l.r)) : [r.result];
        return { ...r, prints, plate_count: plan ? plan.list.length : 0, recipe_summary: snap ? recipe.summary(snap) || 'Ayar girilmemiş' : null, result_label: RESULTS[r.result] || null, reason_label: reasonLabel(r.defect_reason) };
      });
    // Oranlar yalnız sonucu kayıtlı baskılardan (0.18.0 öncesi işlerde sonuç yok; katılırsa fire olduğundan düşük görünür)
    const rec = rows.filter((r) => r.result);
    const prints = rec.flatMap((r) => r.prints.filter(Boolean));
    const n = (k) => prints.filter((x) => x === k).length;
    const g = (list) => list.reduce((a, r) => a + (r.actual_grams || 0), 0);
    return { rows, stats: { total: rows.reduce((a, r) => a + r.prints.length, 0), recorded: prints.length, ok: n('sorunsuz'), defective: n('kusurlu'), fire: n('fire'),
      ok_pct: pct(n('sorunsuz'), prints.length), fire_pct: pct(n('fire'), prints.length), fire_grams_pct: pct(g(rec.filter((r) => r.result === 'fire')), g(rec)) } };
  }

  function filamentStats({ filament_id }) {
    const c = (result) => db.value(`SELECT COUNT(DISTINCT ${EVENT}) FROM print_jobs WHERE filament_id=? AND result=?`, [filament_id, result]) || 0;
    const top = db.get(`SELECT defect_reason AS reason, COUNT(DISTINCT ${EVENT}) AS n FROM print_jobs WHERE filament_id=? AND result='fire'
      GROUP BY defect_reason ORDER BY n DESC, MAX(finished_at) DESC LIMIT 1`, [filament_id]);
    return { ok: c('sorunsuz'), defective: c('kusurlu'), fire: c('fire'), top_reason: top ? reasonLabel(top.reason) : null, top_count: top ? top.n : 0 };
  }

  // Danışman verisi. proven: ürünün bu yazıcı + filamentle en çok sorunsuz basıldığı tarif (eşitlikte en yeni).
  // defects: aynı yazıcı + filamentte son W.window_days günde görülen nedenler (fire ve kusurlu baskılar).
  function record({ product_id, printer_id, filament_id } = {}) {
    if (!printer_id || !filament_id) return { proven: null, defects: [] };
    const sig = (r) => JSON.stringify(recipe.SETTING_KEYS.map((k) => r[k] ?? null));
    const groups = new Map();
    const jobs = product_id ? db.all(`SELECT result, finished_at, recipe_snapshot FROM print_jobs WHERE product_id=? AND printer_id=? AND filament_id=? AND result IS NOT NULL
      AND recipe_snapshot IS NOT NULL ORDER BY finished_at DESC, id DESC`, [product_id, printer_id, filament_id]) : [];
    for (const j of jobs) {
      const r = parseJson(j.recipe_snapshot, null);
      if (!r || recipe.SETTING_KEYS.every((k) => r[k] === null || r[k] === undefined)) continue;
      const k = sig(r);
      if (!groups.has(k)) groups.set(k, { recipe: r, count: 0, fire: 0, defective: 0, last: null });
      const x = groups.get(k);
      if (j.result === 'sorunsuz') { x.count += 1; x.last = x.last || j.finished_at; } else x[j.result === 'fire' ? 'fire' : 'defective'] += 1;
    }
    const best = [...groups.values()].filter((x) => x.count >= W.proven_min).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))[0] || null;
    const defects = db.all(`SELECT defect_reason AS reason, COUNT(DISTINCT ${EVENT}) AS count FROM print_jobs
      WHERE filament_id=? AND printer_id=? AND result IN ('fire','kusurlu') AND defect_reason IS NOT NULL AND finished_at>=? GROUP BY defect_reason ORDER BY count DESC`,
    [filament_id, printer_id, addDays(today(), -W.window_days)]).map((d) => {
      const last = db.value(`SELECT recipe_snapshot FROM print_jobs WHERE filament_id=? AND printer_id=? AND defect_reason=? AND recipe_snapshot IS NOT NULL ORDER BY finished_at DESC, id DESC LIMIT 1`, [filament_id, printer_id, d.reason]);
      const r = parseJson(last || 'null', null) || {};
      return { ...d, nozzle_c: r.nozzle_c ?? null, bed_c: r.bed_c ?? null };
    });
    if (!best) return { proven: null, defects };
    const printer = db.get('SELECT * FROM printers WHERE id=?', [printer_id]);
    const fil = db.get('SELECT * FROM filaments WHERE id=?', [filament_id]);
    // Tarif başka yazıcı/filament adıyla yazılmış olsa da kanıt, baskının gerçekten yapıldığı ikiliye aittir
    const rec = { ...best.recipe, printer_id: printer.id, printer_name: printer.name, filament_id: fil.id, filament_name: recipe.filamentName(fil) };
    return { proven: { recipe: rec, summary: recipe.summary(rec), lines: recipe.lines(rec, printer), count: best.count, fire: best.fire, defective: best.defective, last: best.last }, defects };
  }
  // Tarifin sonucu (0.20.0): elle girilmez; ürünün bu yazıcı + filamentle son sonucu kayıtlı baskısından gelir.
  // Kayıtlı baskı yoksa null (çağıran, eski sürümlerde elle girilmiş sonucu gösterir). Kusurlu ve fire "Sorunlu" sayılır.
  function recipeOutcome({ product_id, printer_id = null, filament_id = null } = {}) {
    if (!product_id) return null;
    const j = db.get(`SELECT result, finished_at FROM print_jobs WHERE product_id=? AND result IS NOT NULL AND (? IS NULL OR printer_id=?) AND (? IS NULL OR filament_id=?)
      ORDER BY finished_at DESC, id DESC LIMIT 1`, [product_id, printer_id, printer_id, filament_id, filament_id]);
    return j ? { result: j.result === 'sorunsuz' ? 'sorunsuz' : 'sorunlu', date: String(j.finished_at).slice(0, 10) } : null;
  }
  return { productHistory, filamentStats, record, recipeOutcome };
}

module.exports = { createWorkshop, REASON, RESULTS, reasonLabel };
