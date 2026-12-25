const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ritmTray', {
  action: name => ipcRenderer.send('ritm:tray-action', name)
});
