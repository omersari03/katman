'use strict';
// Kayıtlı STL dosyasını bulma ve dışarı kopyalama. Dosyalar içerik özetiyle (<sha256>.stl) saklanır;
// önce program "modeller" klasörüne, yoksa yedekteki "modeller-arsivi" klasörlerine bakılır.
// Programdaki dosya yalnızca okunur, asla taşınmaz veya silinmez.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { UserError } = require('./services');

const FILE_RE = /^[a-f0-9]{64}\.(stl|3mf|step|stp)$/;

/** Kullanıcıya önerilecek güvenli dosya adı (orijinal ad korunur, yalnızca Windows'ta geçersiz karakterler değişir). */
function safeName(name, ext = '.stl') {
  let n = path.basename(String(name || '')).replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').trim();
  if (!n || n.toLowerCase() === ext) n = 'model' + ext;
  if (!n.toLowerCase().endsWith(ext)) n += ext;
  return n;
}

const hashOf = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

/**
 * @param {string} file  <sha256>.stl
 * @param {{modelsDir: string, archiveDirs: string[]}} dirs
 * @returns {{path: string, source: 'modeller'|'arsiv'}}
 */
function locateStl(file, { modelsDir, archiveDirs = [] }) {
  if (!FILE_RE.test(String(file || ''))) throw new UserError('Geçersiz STL dosyası kaydı.');
  const want = file.slice(0, 64);
  const candidates = [{ dir: modelsDir, source: 'modeller' }, ...archiveDirs.filter(Boolean).map((dir) => ({ dir, source: 'arsiv' }))];
  let corrupt = false;
  const seen = new Set();
  for (const c of candidates) {
    if (!c.dir) continue;
    const p = path.join(c.dir, file);
    if (seen.has(path.resolve(p))) continue;
    seen.add(path.resolve(p));
    if (!fs.existsSync(p) || !fs.statSync(p).isFile()) continue;
    // İçerik kayıtlı parmak iziyle aynı değilse (bozulmuş/değiştirilmiş) bu kopya kullanılmaz
    if (hashOf(p) !== want) { corrupt = true; continue; }
    return { path: p, source: c.source };
  }
  if (corrupt) throw new UserError('Bu ürünün STL dosyası bulundu ama içeriği bozulmuş veya değiştirilmiş (kayıtlı parmak iziyle eşleşmiyor). Dosya verilmedi; STL dosyasını ürüne yeniden yükleyin.');
  throw new UserError('Bu ürünün STL dosyası ne program klasöründe ("modeller") ne de yedek arşivinde ("modeller-arsivi") bulundu. STL dosyasını ürüne yeniden yükleyin.');
}

/** Bulunan dosyayı hedefe kopyalar. Kaynak dosya olduğu gibi kalır. */
function exportStl(file, dest, dirs) {
  const found = locateStl(file, dirs);
  if (!dest || typeof dest !== 'string') throw new UserError('Kaydedilecek yer seçilmedi.');
  if (path.resolve(dest) === path.resolve(found.path)) throw new UserError('Dosya programın kendi klasörüne, aynı adla kaydedilemez. Başka bir yer seçin.');
  fs.copyFileSync(found.path, dest);
  return { source: found.source, dest };
}

module.exports = { safeName, locateStl, exportStl };
