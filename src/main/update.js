'use strict';
// İndirilenler'deki kurulum dosyasının sürümü. GitHub dosya adındaki boşlukları noktaya çevirir, tarayıcı ikinci indirmeye "(1)" ekler.
const plain = (s) => String(s).normalize('NFC').toLocaleLowerCase('tr-TR').replace(/[\s.]+/g, ' ').trim();

/** @returns {string|null} dosya bu programın kurulumuysa sürümü ("0.28.0") */
function setupVersion(file, product) {
  const m = /^(.*)[ .]Setup[ .](\d+\.\d+\.\d+)(?: ?\(\d+\))?\.exe$/i.exec(String(file).normalize('NFC'));
  return m && plain(m[1]) === plain(product) ? m[2] : null;
}

module.exports = { setupVersion };
