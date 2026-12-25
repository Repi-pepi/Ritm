const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktopReminders', {
  sync: json => ipcRenderer.send('ritm:reminders', json),
  installedVersion: () => ipcRenderer.invoke('ritm:version'),
  latestRelease: () => ipcRenderer.invoke('ritm:latest-release'),
  openUpdate: tag => ipcRenderer.invoke('ritm:open-update', tag),
  setTrayVersion: level => ipcRenderer.send('ritm:tray-version', level),
  testAlarm: () => ipcRenderer.send('ritm:test-alarm'),
  openGoogle: url => ipcRenderer.invoke('ritm:google', url)
});
