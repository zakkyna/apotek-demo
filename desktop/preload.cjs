// Jembatan aman antara tampilan dan aplikasi desktop. Hanya fungsi di bawah yang bisa dipanggil tampilan.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('apotekDesktop', {
  isDesktop: true,
  version: process.versions.electron,
  listPrinters: () => ipcRenderer.invoke('apotek:listPrinters'),
  printHtml: (html, opts) => ipcRenderer.invoke('apotek:printHtml', String(html), opts || {}),
  saveBackup: () => ipcRenderer.invoke('apotek:saveBackup'),
  openDataFolder: () => ipcRenderer.invoke('apotek:openDataFolder'),
  getAllowLan: () => ipcRenderer.invoke('apotek:getAllowLan'),
  setAllowLan: (v) => ipcRenderer.invoke('apotek:setAllowLan', !!v),
});
