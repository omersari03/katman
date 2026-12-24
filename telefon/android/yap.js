'use strict';
// Android uygulamasını (APK) üretir. Gradle gerekmez; yalnız JDK ve Android SDK araçları kullanılır.
//   node telefon/android/yap.js --cikti dist/telefon/Katman.apk --imza ozel/telefon-imza.p12 [--ad "Uygulama adı"] [--logo logo.png] [--hata-ayikla]
// JAVA_HOME ve ANDROID_HOME ortam değişkenleri JDK 17 ile SDK'yı (platforms/android-35, build-tools/35.0.0) göstermelidir.
// İmza dosyası yoksa bir kez oluşturulur. Kaybolursa yeni sürüm eskisinin üstüne kurulamaz: yedeğini saklayın, depoya koymayın.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const need = (v, m) => { if (!v) { console.error(m); process.exit(1); } return v; };
const JAVA = need(process.env.JAVA_HOME, 'JAVA_HOME tanımlı değil (JDK 17).');
const SDK = need(process.env.ANDROID_HOME, 'ANDROID_HOME tanımlı değil.');
const exe = process.platform === 'win32' ? '.exe' : '';
const TOOLS = path.join(SDK, 'build-tools/35.0.0');
const JAR = path.join(SDK, 'platforms/android-35/android.jar');
const java = (n) => path.join(JAVA, 'bin', n + exe);
const run = (cmd, args, o = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], ...o }).toString();

const debug = process.argv.includes('--hata-ayikla');
const label = arg('ad', 'Katman');
const logo = path.resolve(arg('logo', path.join(ROOT, 'assets/icon.png')));
const out = path.resolve(arg('cikti', path.join(ROOT, 'dist/telefon/Katman.apk')));
const ks = path.resolve(arg('imza', path.join(ROOT, 'ozel/telefon-imza.p12')));
const { version } = require(path.join(ROOT, 'package.json'));
const code = version.split('.').reduce((a, x) => a * 1000 + Number(x), 0);

// Android araçları Türkçe harfli yollarda takılabilir: kısa geçici klasörde çalışılır
const T = fs.mkdtempSync(path.join(os.tmpdir(), 'katman-apk-'));
const t = (...p) => path.join(T, ...p);
try {
  for (const d of ['res/values', 'res/drawable', 'gen', 'classes', 'assets', 'dex']) fs.mkdirSync(t(d), { recursive: true });
  fs.cpSync(path.join(__dirname, 'res'), t('res'), { recursive: true });
  fs.cpSync(path.join(__dirname, 'java'), t('java'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'AndroidManifest.xml'), t('AndroidManifest.xml'));
  fs.copyFileSync(logo, t('res/drawable/logo.png'));
  const xml = label.replace(/[&<>"'\\]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '\\"', "'": "\\'", '\\': '\\\\' }[c]));
  fs.writeFileSync(t('res/values/ad.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources><string name="app_name">${xml}</string></resources>\n`);
  // Bağlantı sayfası uygulamanın içinde de bulunur; programın ekranları bilgisayardan gelir
  const { buildUi, doorFiles } = require(path.join(ROOT, 'src/main/phoneui'));
  const ui = buildUi({ icon: logo, logo });
  for (const [n, d] of doorFiles()) fs.writeFileSync(t('assets', n), String(d).replace(/<title>Katman<\/title>/, `<title>${xml}</title>`));
  for (const n of ['nacl.js', 'link.js']) fs.writeFileSync(t('assets', n), ui.files.get(n));
  fs.copyFileSync(logo, t('assets/icon.png'));

  run(path.join(TOOLS, 'aapt2' + exe), ['compile', '--dir', t('res'), '-o', t('res.zip')]);
  run(path.join(TOOLS, 'aapt2' + exe), ['link', '-o', t('a.apk'), '-I', JAR, '--manifest', t('AndroidManifest.xml'), '--java', t('gen'), '-A', t('assets'),
    '--min-sdk-version', '29', '--target-sdk-version', '35', '--version-code', String(code), '--version-name', version, ...(debug ? ['--debug-mode'] : []), t('res.zip')]);
  const src = fs.readdirSync(t('java'), { recursive: true }).filter((f) => f.endsWith('.java')).map((f) => t('java', f));
  run(java('javac'), ['-encoding', 'UTF-8', '--release', '11', '-Xlint:-options', '-nowarn', '-classpath', JAR, '-d', t('classes'), ...src]);
  const cls = fs.readdirSync(t('classes'), { recursive: true }).filter((f) => f.endsWith('.class')).map((f) => t('classes', f));
  run(java('java'), ['-cp', path.join(TOOLS, 'lib/d8.jar'), 'com.android.tools.r8.D8', debug ? '--debug' : '--release', '--lib', JAR, '--min-api', '29', '--output', t('dex'), ...cls]);
  run(java('jar'), ['uf', t('a.apk'), '-C', t('dex'), 'classes.dex']);
  run(path.join(TOOLS, 'zipalign' + exe), ['-f', '-p', '4', t('a.apk'), t('b.apk')]);

  const passFile = ks.replace(/\.p12$/, '') + '.json';
  if (!fs.existsSync(ks)) {
    const pass = crypto.randomBytes(24).toString('base64url');
    fs.mkdirSync(path.dirname(ks), { recursive: true });
    fs.writeFileSync(passFile, JSON.stringify({ parola: pass }, null, 1), { mode: 0o600 });
    run(java('keytool'), ['-genkeypair', '-keystore', t('imza.p12'), '-storetype', 'PKCS12', '-storepass:env', 'KATMAN_IMZA', '-alias', 'katman', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '12000', '-dname', 'CN=Katman'], { env: { ...process.env, KATMAN_IMZA: pass } });
    fs.copyFileSync(t('imza.p12'), ks);
    console.log('Yeni imza dosyası oluşturuldu:', path.relative(ROOT, ks));
  }
  const pass = JSON.parse(fs.readFileSync(passFile, 'utf8')).parola;
  fs.copyFileSync(ks, t('ks.p12'));
  run(java('java'), ['-jar', path.join(TOOLS, 'lib/apksigner.jar'), 'sign', '--ks', t('ks.p12'), '--ks-pass', 'env:KATMAN_IMZA', '--ks-key-alias', 'katman', '--min-sdk-version', '29', '--out', t('c.apk'), t('b.apk')], { env: { ...process.env, KATMAN_IMZA: pass } });
  run(java('java'), ['-jar', path.join(TOOLS, 'lib/apksigner.jar'), 'verify', '--min-sdk-version', '29', t('c.apk')]);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.copyFileSync(t('c.apk'), out);
  console.log(`${label} ${version} (${code}) → ${path.relative(process.cwd(), out)} · ${Math.round(fs.statSync(out).size / 1024)} KB`);
} finally { fs.rmSync(T, { recursive: true, force: true }); }
