const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('ritmAlarm', { dismiss: () => ipcRenderer.send('ritm:alarm-dismiss') });
