'use strict';
// Yalnızca geliştirme: ekranları sırayla açıp görüntü alır (LUME_SHOTS=klasör).
const fs = require('fs');
const path = require('path');

const STEPS = [
  ['01-panel', "location.hash='#/panel'"],
  ['02-yeni-siparis', "location.hash='#/yeni-siparis'"],
  ['03-siparisler', "location.hash='#/siparisler'"],
  ['04-siparis-detay', "L.openOrder(1)"],
  ['05-kanban', "document.querySelectorAll('.modal-back').forEach(m=>m.remove()); location.hash='#/siparisler/kanban'"],
  ['06-urunler', "location.hash='#/urunler'"],
  ['07-urun-form', 'L.editProduct(1)'],
  ['08-stok', "document.querySelectorAll('.modal-back').forEach(m=>m.remove()); location.hash='#/stok'"],
  ['09-finans', "location.hash='#/finans'"],
  ['10-raporlar', "location.hash='#/raporlar'"],
  ['11-ayarlar', "location.hash='#/ayarlar/maliyet'"],
  ['12-musteriler', "location.hash='#/musteriler'"],
  ['13-koyu-panel', "document.documentElement.dataset.theme='dark'; location.hash='#/panel'"],
  ['14-koyu-sepet', "location.hash='#/yeni-siparis'"],
  // Arayüzden uçtan uca sipariş: ürün kartına tıkla, alıcı adını yaz, kapora gir, oluştur
  ['15-ui-sepet', `document.documentElement.dataset.theme='light';
    document.querySelector('.prod-card[data-p="3"]').click();
    document.querySelector('.prod-card[data-p="3"]').click();
    const set=(sel,v,ev='input')=>{const e=document.querySelector(sel); e.value=v; e.dispatchEvent(new Event(ev));};
    set('[name=first_name]','Arayüz'); set('[name=last_name]','Testi'); set('[name=phone]','0533 765 43 21'); set('[name=city]','Eskişehir');
    set('#payAmount','200','change');`],
  ['16-ui-siparis-olustu', "document.querySelector('#submitOrder').click()"],
];

module.exports = async (win, dir) => {
  fs.mkdirSync(dir, { recursive: true });
  win.setSize(1440, 900);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await wait(1500);
  const errors = [];
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 2) errors.push(message); });
  const steps = process.env.LUME_SHOTS_STEPS ? JSON.parse(fs.readFileSync(process.env.LUME_SHOTS_STEPS, 'utf8')) : STEPS;
  for (const [name, js, ms] of steps) {
    try { await win.webContents.executeJavaScript(js); } catch (e) { errors.push(name + ': ' + e.message); }
    await wait(ms || 1300);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
  }
  // PDF ve yedekleme denemesi
  const { BrowserWindow } = require('electron');
  const toPdf = async (html, file, opts = {}) => {
    const tmp = path.join(dir, file + '.html');
    fs.writeFileSync(tmp, html, 'utf8');
    const w = new BrowserWindow({ show: false });
    await w.loadFile(tmp);
    fs.writeFileSync(path.join(dir, file), await w.webContents.printToPDF({ printBackground: true, ...opts }));
    w.destroy();
  };
  try {
    const summary = await win.webContents.executeJavaScript('(async()=>L.print.orderSummary(await L.call("orders.get",1)))()');
    await toPdf(summary, 'siparis-ozeti.pdf', { pageSize: 'A4' });
    const label = await win.webContents.executeJavaScript('(async()=>L.print.shippingLabel(await L.call("orders.get",3)))()');
    await toPdf(label, 'kargo-etiketi.pdf', { preferCSSPageSize: true });
    const { buildReportHtml } = require('./exporter');
    const t = await win.webContents.executeJavaScript('(async()=>(await window.lume.api("reports.table",{type:"siparisler",from:"2026-01-01",to:"2026-12-31"})).data)()');
    await toPdf(buildReportHtml(t, { business: 'Katman', from: '2026-01-01', to: '2026-12-31', created: '2026-12-08 12:00:00', logoPath: path.join(__dirname, '../../assets/logo.png') }), 'rapor.pdf', { pageSize: 'A4', landscape: true });
    const bk = await win.webContents.executeJavaScript('window.lume.sys("sys.backupNow")');
    errors.push('YEDEK: ' + JSON.stringify(bk));
  } catch (e) { errors.push('PDF/yedek: ' + e.stack); }
  fs.writeFileSync(path.join(dir, 'console-errors.txt'), errors.join('\n'));
  require('electron').app.quit();
};
