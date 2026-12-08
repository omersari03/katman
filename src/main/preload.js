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
});
