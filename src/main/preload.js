'use strict';
// Arayüzle ana süreç arasındaki tek köprü. Arayüz dosya sistemine veya Node'a doğrudan erişemez.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('lume', {
  api: (method, args) => ipcRenderer.invoke('api', { method, args }),
  sys: (channel, args) => {
    if (!/^sys\.[a-zA-Z]+$/.test(channel)) throw new Error('Geçersiz kanal');
    return ipcRenderer.invoke(channel, args);
  },
  // Sürükle-bırak ile gelen dosyanın yolu (yalnızca kullanıcının bıraktığı dosya)
  pathForFile: (file) => webUtils.getPathForFile(file),
  onDataReloaded: (fn) => ipcRenderer.on('data-reloaded', () => fn()),
  onDataChanged: (fn) => ipcRenderer.on('data-changed', () => fn()), // kayıt telefondan yapıldı
  onCalcTake: (fn) => ipcRenderer.on('calc-take', (_e, o) => fn(o)), // telefonda kaydedilen ürünün kalan hesabı
  onDriveChanged: (fn) => ipcRenderer.on('drive-changed', (_e, s) => fn(s)),
  onPhoneChanged: (fn) => ipcRenderer.on('phone-changed', () => fn()),
});
