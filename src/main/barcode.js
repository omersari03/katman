'use strict';
// Ürün barkodu (0.31.0). Biçim: FİRMA-ÜRÜN-STOKKODU-Vnn-RNK-GGAAYY-XXX, ör. LUME-DALGALIVAZ-00007-V01-SIY-271226-K7Q
// Sınır Trendyol'un barkod alanıdır: en fazla 40 karakter, özel karakter olarak yalnız nokta, tire ve alt çizgi.
// Kod GS1 (EAN-13) numarası değildir. Sondaki rastgele parça, aynı adı ve kodu kullanan başka bir satıcıyla çakışmayı önler.
const crypto = require('crypto');

const MAX = 40;
const RANDOM = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 0/O ve 1/I karışmasın
const MULTI = 'CRK'; // çok renkli
const NO_COLOR = 'STD'; // renk belli değil
const COLORS = ['siyah', 'beyaz', 'gri', 'gümüş', 'altın', 'bronz', 'bakır', 'kırmızı', 'bordo', 'pembe', 'fuşya', 'mor', 'lila', 'lacivert', 'mavi', 'turkuaz', 'yeşil', 'haki', 'sarı', 'turuncu', 'krem', 'bej', 'kahverengi', 'şeffaf', 'ahşap'];

/** Büyük harf ve rakam; Türkçe ve işaretli harfler karşılığına döner (Lumé Şişe → LUMESISE). */
const ascii = (s) => String(s ?? '').toLocaleUpperCase('tr').normalize('NFD').replace(/[^A-Z0-9]/g, '');
const words = (s) => String(s ?? '').split(/[^\p{L}\p{N}]+/u).filter((w) => ascii(w));

/** Firma adının ilk kelimesi (çok kısaysa tamamı), en fazla 6 harf. */
function firmCode(name) {
  const w = words(name).map(ascii);
  return (w.length && w[0].length >= 3 ? w[0] : w.join('')).slice(0, 6) || 'FIRMA';
}
/** Siyah → SIY, Açık Mavi → AMA (ilk kelimenin baş harfi + son kelimenin ilk iki harfi). */
function colorCode(color) {
  const w = words(color).map(ascii);
  if (!w.length) return NO_COLOR;
  if (w.length === 1) return w[0] === 'TURKUAZ' ? 'TRK' : w[0].slice(0, 3).padEnd(3, 'X'); // TUR = turuncu
  return (w[0][0] + w[w.length - 1].slice(0, 2)).padEnd(3, 'X');
}
/** Metinde geçen renk adı ("Kırmızı / Büyük boy" → "kırmızı"); yoksa null. */
function colorIn(text) {
  const w = words(text).map(ascii);
  return COLORS.find((c) => w.includes(ascii(c))) || null;
}
const randomPart = () => Array.from({ length: 3 }, () => RANDOM[crypto.randomInt(RANDOM.length)]).join('');

/** date: YYYY-AA-GG…; no: varyasyon sırası (0 = ürünün kendisi). Ürün adı kalan yere sığdığı kadar yazılır. */
function compose({ firm, name, sku, no, color, date }) {
  const day = /^\d\d(\d\d)-(\d\d)-(\d\d)/.exec(date);
  const rest = [ascii(sku).slice(-10) || '0', `V${String(no).padStart(2, '0')}`, color, day[3] + day[2] + day[1], randomPart()];
  const room = MAX - firm.length - rest.join('-').length - 2;
  return [firm, ascii(name).slice(0, room) || 'X', ...rest].join('-');
}

/** Elle yazılan barkod: boşluklar atılır; geçersizse null. Harf, rakam, nokta, tire, alt çizgi (Trendyol kuralı). */
function clean(v) {
  const s = String(v ?? '').replace(/\s+/g, '');
  return /^[\p{L}\p{N}._-]{1,40}$/u.test(s) ? s : null;
}

// ---- çizgi barkod (Code 128, B kümesi): her sembol 11 birim; sayılar sırayla çizgi/boşluk genişliği
const WIDTHS = ('212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132,'
  + '221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313,'
  + '231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111,'
  + '314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111,'
  + '111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141,'
  + '114131,311141,411131,211412,211214,211232,2331112').split(',');
const START_B = 104;
const STOP = 106;
const QUIET = 10;

/** Sembol sırası: başlangıç, karakterler, denetim, bitiş. Code 128'e yazılamayan karakter varsa null. */
function symbols(text) {
  if (!/^[\x20-\x7e]+$/.test(text)) return null;
  const data = [...text].map((c) => c.charCodeAt(0) - 32);
  return [START_B, ...data, data.reduce((a, v, i) => a + v * (i + 1), START_B) % 103, STOP];
}
function bars(text) {
  const list = symbols(text);
  if (!list) return null;
  let x = QUIET;
  let d = '';
  for (const v of list) [...WIDTHS[v]].forEach((w, i) => { if (i % 2 === 0) d += `M${x} 0h${w}v1h-${w}z`; x += Number(w); });
  return `<svg class="bars" viewBox="0 0 ${x + QUIET} 1" preserveAspectRatio="none" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
}
/** Uzun kod küçük etikette ince çizgili olur; karekod telefonla ve düşük çözünürlüklü etiket yazıcısında da okunur. */
function qr(text) {
  const make = require('qrcode-generator');
  make.stringToBytes = make.stringToBytesFuncs['UTF-8'];
  const q = make(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
}

module.exports = { ascii, firmCode, colorCode, colorIn, compose, clean, symbols, bars, qr, WIDTHS, MAX, MULTI, NO_COLOR };
