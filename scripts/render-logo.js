'use strict';
// assets/logo.svg dosyasından PNG logoları üretir (Electron ile, ek paket gerekmez).
// Kullanım: npx electron scripts/render-logo.js
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const svg = fs.readFileSync(path.join(root, 'assets/logo.svg'), 'utf8');
const outputs = ['assets/logo.png', 'assets/icon.png', 'build/icon.png'];

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, useContentSize: true, webPreferences: { offscreen: true } });
  const html = `<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 500));
  const img = (await win.webContents.capturePage({ x: 0, y: 0, width: 512, height: 512 })).resize({ width: 512, height: 512 });
  for (const o of outputs) fs.writeFileSync(path.join(root, o), img.toPNG());
  console.log('Logo üretildi:', outputs.join(', '));
  app.quit();
});
