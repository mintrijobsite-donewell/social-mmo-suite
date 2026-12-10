const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('torisuDesktop', {
  pickFiles: (opts) => ipcRenderer.invoke('dialog:pickFiles', opts),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  getAppInfo: () => ipcRenderer.invoke('app:getInfo'),
  getApiToken: () => ipcRenderer.invoke('app:getApiToken')
});
