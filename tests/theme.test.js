'use strict';
// Tasarım sistemi: tanımsız renk değişkeni kalmasın, ana yazı/zemin çiftleri iki temada da okunur olsun (WCAG AA, 4,5:1).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '../src/renderer');
const css = fs.readFileSync(path.join(ROOT, 'app.css'), 'utf8');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const block = (sel) => {
  const at = css.indexOf(sel + ' {');
  assert.ok(at >= 0, `${sel} bulunamadı`);
  return Object.fromEntries([...css.slice(at, css.indexOf('\n}', at)).matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
};
const light = block(':root');
const dark = { ...light, ...block('[data-theme="dark"]') };
const lum = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  .reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('arayüzde kullanılan bütün renk değişkenleri tanımlı', () => {
  const files = walk(ROOT).filter((f) => /\.(css|js|html)$/.test(f));
  const inline = new Set(['--c']); // bileşene satır içinde verilir
  const missing = files.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/var\((--[\w-]+)/g)]
    .filter((m) => !(m[1] in light) && !inline.has(m[1])).map((m) => `${path.basename(f)}: ${m[1]}`));
  assert.deepStrictEqual(missing, []);
});

test('ana yazı ve zemin çiftleri iki temada da AA kontrastını sağlar', () => {
  const pairs = [['--text', '--bg'], ['--text', '--surface'], ['--muted', '--bg'], ['--muted', '--surface'], ['--muted', '--surface-2'],
    ['--on-accent', '--accent'], ['--accent-ink', '--accent-soft'], ['--accent-ink', '--surface']];
  for (const [name, t] of [['açık', light], ['koyu', dark]]) {
    for (const [fg, bg] of pairs) {
      const c = contrast(t[fg], t[bg]);
      assert.ok(c >= 4.5, `${name} tema ${fg} / ${bg}: ${c.toFixed(2)}`);
    }
  }
});

test('yazı tipi dosyaları ve lisansı programla birlikte gelir', () => {
  const urls = [...css.matchAll(/url\('(fonts\/[^']+)'\)/g)].map((m) => m[1]);
  assert.strictEqual(urls.length, 2);
  for (const u of [...urls, 'fonts/OFL-Nunito.txt']) assert.ok(fs.existsSync(path.join(ROOT, u)), u);
});
