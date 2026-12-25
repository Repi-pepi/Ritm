const { app, BrowserWindow, dialog, ipcMain, Menu, screen, Tray, nativeImage, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { due, dateKey } = require('./app.js');

app.setName('Ritm');
app.setAppUserModelId('app.ritm.habits');
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  let window;
  let tray;
  let trayMenu;
  let trayVersion = 9;
  let alarmWindow;
  let quitting = false;
  let habits = [];
  let sent = {};
  let alarmQueue = Promise.resolve();

  function show() {
    trayMenu?.hide();
    window.show();
    window.focus();
  }

  function showTrayMenu() {
    if (trayMenu.isVisible()) { trayMenu.hide(); return; }
    const anchor = screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint(anchor).workArea;
    const [width, height] = trayMenu.getSize();
    const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
    const above = anchor.y - area.y >= height + 8;
    trayMenu.setPosition(
      clamp(anchor.x - width + 24, area.x, area.x + area.width - width),
      clamp(above ? anchor.y - height - 8 : anchor.y + 8, area.y, area.y + area.height - height)
    );
    trayMenu.show();
    trayMenu.focus();
  }

  function showAlarm(entries) {
    alarmQueue = alarmQueue.then(async () => {
      if (trayVersion >= 9) {
        for (const entry of entries) {
          if (quitting) return;
          await new Promise(resolve => {
            const popup = new BrowserWindow({
              show: false, fullscreen: true, frame: false, alwaysOnTop: true, backgroundColor: '#bcf778',
              webPreferences: { preload: path.join(__dirname, 'alarm-preload.cjs'), sandbox: true,
                autoplayPolicy: 'no-user-gesture-required' }
            });
            alarmWindow = popup;
            popup.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
            popup.webContents.on('will-navigate', event => event.preventDefault());
            popup.once('closed', () => { alarmWindow = undefined; resolve(); });
            popup.loadFile('alarm.html', { query: { title: entry.title, time: entry.time, color: entry.color || '' } })
              .then(() => { if (!popup.isDestroyed()) { popup.show(); popup.focus(); } })
              .catch(error => { console.error(error); if (!popup.isDestroyed()) popup.close(); });
          });
        }
        return;
      }
      if (window.isMinimized()) window.restore();
      window.setAlwaysOnTop(true);
      show();
      window.moveTop();
      shell.beep();
      try {
        await dialog.showMessageBox(window, {
          type: 'info', title: 'Ритм · Будильник', message: 'Время для привычки',
          detail: entries.map(entry => entry.title).join('\n'), buttons: ['Понятно'], noLink: true
        });
      } finally {
        if (!window.isDestroyed()) window.setAlwaysOnTop(false);
      }
    }).catch(error => console.error(error));
  }

  function testAlarm() {
    showAlarm([{ title: 'Проверка будильника', time: new Date().toTimeString().slice(0, 5) }]);
  }

  function checkReminders() {
    const now = new Date();
    const today = dateKey(now);
    const clock = now.toTimeString().slice(0, 5);
    const pending = habits.filter(habit => habit.time && habit.time <= clock
      && due(habit, today) && !habit.days[today]?.done
      && sent[habit.id] !== today + ':' + habit.time + ':' + Boolean(habit.alarm)
      && (habit.alarm || sent[habit.id] !== today));
    if (!pending.length) return;
    for (const habit of pending) sent[habit.id] = today + ':' + habit.time + ':' + Boolean(habit.alarm);
    try { fs.writeFileSync(path.join(app.getPath('userData'), 'sent.json'), JSON.stringify(sent)); }
    catch (error) { console.error(error); }
    const alarms = pending.filter(habit => habit.alarm);
    if (alarms.length) showAlarm(alarms);
    for (const [kind, title] of [['habit', 'Время для привычки'], ['mark', 'Пора отметить привычку']]) {
      const notifications = pending.filter(habit => !habit.alarm && (habit.kind || 'habit') === kind);
      if (notifications.length) tray.displayBalloon({ title, content: notifications.map(habit => habit.title).join(', ') });
    }
  }

  app.on('second-instance', () => { if (window) show(); });
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
    try { sent = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'sent.json'), 'utf8')); }
    catch (error) { if (error.code !== 'ENOENT') console.error(error); }
    window = new BrowserWindow({
      width: 1030, height: 790, minWidth: 350, minHeight: 450, icon, autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), sandbox: true }
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.on('close', event => {
      if (!quitting) { event.preventDefault(); window.hide(); }
    });
    tray = new Tray(icon.resize({ width: 24, height: 24 }));
    tray.setToolTip('Ритм');
    const classicMenu = Menu.buildFromTemplate([
      { label: 'Открыть Ритм', click: show },
      { label: 'Выйти', click: () => app.quit() }
    ]);
    trayMenu = new BrowserWindow({
      width: 266, height: 202, show: false, frame: false, transparent: true,
      skipTaskbar: true, alwaysOnTop: true, resizable: false, movable: false,
      webPreferences: { preload: path.join(__dirname, 'tray-preload.cjs'), sandbox: true }
    });
    trayMenu.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    trayMenu.webContents.on('will-navigate', event => event.preventDefault());
    trayMenu.webContents.on('before-input-event', (event, input) => {
      if (input.key === 'Escape') { event.preventDefault(); trayMenu.hide(); }
    });
    trayMenu.on('blur', () => trayMenu.hide());
    trayMenu.loadFile('tray.html').then(() => tray.on('right-click', () => {
      if (trayVersion < 7) tray.popUpContextMenu(classicMenu);
      else showTrayMenu();
    })).catch(console.error);
    tray.on('click', show);
    tray.on('balloon-click', show);
    ipcMain.handle('ritm:version', () => app.getVersion());
    ipcMain.handle('ritm:latest-release', async event => {
      if (event.sender !== window.webContents) throw new Error('Invalid sender');
      const response = await fetch('https://api.github.com/repos/Repi-pepi/Ritm/releases/latest', {
        signal: AbortSignal.timeout(12000)
      });
      if (!response.ok) throw new Error('GitHub request failed');
      return response.json();
    });
    ipcMain.handle('ritm:open-update', async (event, tag) => {
      if (event.sender !== window.webContents || typeof tag !== 'string'
        || !/^v?\d{1,8}\.\d{1,8}(?:\.\d{1,8})?$/.test(tag)) return false;
      await shell.openExternal('https://github.com/Repi-pepi/Ritm/releases/download/' + tag + '/Ritm-Windows.zip');
      return true;
    });
    ipcMain.on('ritm:tray-version', (event, level) => {
      if (event.sender !== window.webContents || !Number.isInteger(level) || level < 0 || level > 9) return;
      trayMenu.hide();
      trayVersion = level;
    });
    ipcMain.on('ritm:tray-action', (event, action) => {
      if (event.sender !== trayMenu.webContents) return;
      trayMenu.hide();
      if (action === 'open') show();
      if (action === 'alarm') testAlarm();
      if (action === 'quit') app.quit();
    });
    ipcMain.on('ritm:test-alarm', event => { if (event.sender === window.webContents) testAlarm(); });
    ipcMain.on('ritm:alarm-dismiss', event => { if (event.sender === alarmWindow?.webContents) alarmWindow.close(); });
    ipcMain.handle('ritm:google', (event, value) => {
      if (event.sender !== window.webContents) return false;
      const url = new URL(value);
      if (url.origin !== 'https://accounts.google.com' || url.pathname !== '/o/oauth2/v2/auth') return false;
      return shell.openExternal(url.href).then(() => true);
    });
    ipcMain.on('ritm:reminders', (event, json) => {
      if (event.sender !== window.webContents || typeof json !== 'string') return;
      try {
        const parsed = JSON.parse(json);
        if (Array.isArray(parsed)) habits = parsed;
      } catch { return; }
      checkReminders();
    });
    window.loadFile('index.html');
    setInterval(checkReminders, 15000).unref();
  });
}
