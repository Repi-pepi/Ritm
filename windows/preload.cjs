const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopReminders', {
  sync: json => ipcRenderer.send('ritm:reminders', json),
  installedVersion: () => ipcRenderer.invoke('ritm:version'),
  setTrayVersion: level => ipcRenderer.send('ritm:tray-version', level),
  testAlarm: () => ipcRenderer.send('ritm:test-alarm'),
  openGoogle: url => ipcRenderer.invoke('ritm:google', url)
});
