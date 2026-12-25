'use strict';
const $ = id => document.getElementById(id);
const storageKey = 'ritm.habits.v1';
const pad = n => String(n).padStart(2, '0');
const dateKey = (d = new Date()) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const dayNumber = key => Date.parse(key + 'T00:00:00Z') / 86400000;
const due = (habit, key) => key >= habit.start && (!habit.end || key <= habit.end)
  && (dayNumber(key) - dayNumber(habit.start)) % habit.interval === 0;
const status = (habit, key, today) => habit.days[key]?.done ? 'done'
  : due(habit, key) && key < today ? 'missed' : '';

if (typeof module !== 'undefined') module.exports = { due, status, dateKey };
if (typeof document !== 'undefined') {
let habits = JSON.parse(localStorage.getItem(storageKey) || '[]');
let selected = habits[0]?.id;
let today = dateKey();
let month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let editing;
const form = $('form');
const editor = $('editor');
const openDialog = dialog => dialog.showModal ? dialog.showModal() : dialog.setAttribute('open', '');
const closeDialog = dialog => dialog.close ? dialog.close() : dialog.removeAttribute('open');
const closeEditor = () => closeDialog(editor);
const settings = $('settings');
const welcome = $('welcome');
const themeKey = 'ritm.theme';
const welcomeKey = 'ritm.welcome-seen';
const icons = {
  check: ['Цель', 'M5 12l4 4L19 6'],
  run: ['Спорт', 'M14 4h.01 M13 7l-4 5 4 3-2 5 M13 7l3 4h4 M9 12l-3 5H3 M13 7H8l-3 3'],
  book: ['Чтение', 'M12 6c-3-2-6-2-9-1v13c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1v13'],
  water: ['Вода', 'M12 3c-3 4-6 7-6 11a6 6 0 0 0 12 0c0-4-3-7-6-11z M9 15a3 3 0 0 0 3 3'],
  moon: ['Сон', 'M20 15a8 8 0 0 1-11-11 8 8 0 1 0 11 11z'],
  leaf: ['Здоровье', 'M5 19c0-9 5-13 14-14 0 9-4 14-11 13 M5 19l9-8'],
  focus: ['Учёба и работа', 'M3 8V4h4 M17 4h4v4 M21 16v4h-4 M7 20H3v-4 M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z'],
  music: ['Музыка', 'M9 17V6l10-2v11 M9 17c0 3-6 4-6 1s6-4 6-1z M19 15c0 3-6 4-6 1s6-4 6-1z'],
};
let chosenIcon = 'check';
const fields = form.elements;
const native = window.AndroidReminders;
const desktop = window.desktopReminders;
const release = document.documentElement.dataset.release;
const versionView = $('versionView');
const versionArchive = $('versionArchive');
const releases = [
  [release, 'Проверка обновлений на GitHub'],
  ['1.9', 'Настройки уведомлений и полноэкранный будильник'],
  ['1.8', 'Рабочие режимы прошлых выпусков'],
  ['1.7', 'Меню в трее Windows и новое ядро'],
  ['1.6', 'Аккаунты, устройства и синхронизация'],
  ['1.5', 'Обновлённое ядро и архив выпусков'],
  ['1.4', 'Экран версии и произвольный цвет фона'],
  ['1.3', 'Режим будильника и акцентные цвета'],
  ['1.2', 'Обновлённое меню настроек'],
  ['1.1', 'Темы, значки привычек и знакомство'],
  ['1.0', 'Первый выпуск трекера'],
];
let viewedRelease = release;
let installedRelease = release;
const releaseLevel = () => Number(viewedRelease.split('.')[1]);

function applyRelease() {
  const level = releaseLevel();
  document.documentElement.dataset.compat = String(level);
  $('theme').closest('fieldset').hidden = level < 1;
  $('help').hidden = level < 1;
  $('iconChoices').hidden = level < 1;
  $('colors').closest('fieldset').hidden = level < 3;
  $('backgroundColor').closest('fieldset').hidden = level < 4;
  $('alarmOptions').hidden = level < 3;
  $('alarmAccess').hidden = level < 3 || !native?.alarmAccess;
  $('testAlarm').hidden = level < 6 || !desktop?.testAlarm;
  $('accountLink').hidden = $('securityLink').hidden = level < 6;
  $('versionCore').hidden = level < 4;
  const theme = localStorage.getItem(themeKey);
  applyTheme(level === 0 ? 'light' : theme === 'light' || theme === 'dark' ? theme : 'system');
  const color = localStorage.getItem('ritm.color');
  applyColor(level >= 3 && Object.prototype.hasOwnProperty.call(colors, color) ? color : 'green');
  desktop?.setTrayVersion?.(level);
  render();
  syncReminders();
}
const backgroundColor = $('backgroundColor');

function applyBackground(color) {
  const styles = document.body.style;
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) {
    styles.removeProperty('--custom-bg');
    styles.removeProperty('--background-ink');
    backgroundColor.value = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
    return;
  }
  const channels = color.slice(1).match(/../g).map(hex => parseInt(hex, 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const lightness = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  styles.setProperty('--custom-bg', color);
  styles.setProperty('--background-ink', lightness > 0.179 ? '#000000' : '#ffffff');
  backgroundColor.value = color;
}

backgroundColor.oninput = () => applyBackground(backgroundColor.value);
backgroundColor.onchange = () => { localStorage.setItem('ritm.background', backgroundColor.value); syncReminders(); };
$('resetBackground').onclick = () => {
  localStorage.removeItem('ritm.background');
  applyBackground(null);
  syncReminders();
};

async function readInstalledVersion() {
  if (native?.installedVersion) return native.installedVersion();
  if (desktop?.installedVersion) return desktop.installedVersion();
  return release;
}

function versionParts(value) {
  const match = /^v?(\d{1,8})\.(\d{1,8})(?:\.(\d{1,8}))?$/.exec(value);
  if (!match) throw new Error('Invalid release version');
  return [Number(match[1]), Number(match[2]), Number(match[3] || 0)];
}

function isNewer(candidate, installed) {
  const current = versionParts(installed);
  const next = versionParts(candidate);
  const firstDifference = next.findIndex((component, index) => component !== current[index]);
  return firstDifference !== -1 && next[firstDifference] > current[firstDifference];
}

const releaseApi = 'https://api.github.com/repos/Repi-pepi/Ritm/releases/latest';
const downloadUpdate = $('downloadUpdate');
const checkVersion = $('checkVersion');
let offeredTag;
let checkId = 0;

async function refreshVersion(check) {
  const status = $('versionStatus');
  const requestId = check ? ++checkId : checkId;
  if (check) {
    $('chooseVersion').hidden = false;
    downloadUpdate.hidden = true;
    offeredTag = undefined;
    checkVersion.disabled = true;
    status.textContent = 'Проверяем обновления на GitHub…';
  }
  try {
    installedRelease = await readInstalledVersion();
    $('settingsVersion').textContent = installedRelease + ' ›';
    if (viewedRelease === release) $('installedVersion').textContent = installedRelease;
    if (!check) return;
    const latest = native?.cloudRequest ? await cloud.latestRelease()
      : desktop?.latestRelease ? await desktop.latestRelease()
      : await fetch(releaseApi, { signal: AbortSignal.timeout(12000) }).then(response => {
        if (!response.ok) throw new Error('GitHub request failed');
        return response.json();
      });
    if (requestId !== checkId) return;
    const tag = latest.tag_name;
    const platformFile = native ? 'Ritm.apk' : 'Ritm-Windows.zip';
    const mode = viewedRelease === release ? '' : 'Открыт режим ' + viewedRelease + '. ';
    if (!isNewer(tag, installedRelease)) {
      status.textContent = mode + 'Обновлений на GitHub нет. Установлена версия ' + installedRelease + '.';
    } else if (latest.assets?.some(asset => asset.name === platformFile && asset.state === 'uploaded')) {
      offeredTag = tag;
      downloadUpdate.hidden = false;
      status.textContent = mode + 'Доступна версия ' + tag.replace(/^v/, '') + '.';
    } else {
      status.textContent = mode + 'Версия ' + tag.replace(/^v/, '') + ' вышла, файл для этого устройства ещё не опубликован.';
    }
  } catch {
    if (check && requestId === checkId) status.textContent = 'Не удалось проверить обновления на GitHub. Попробуйте ещё раз.';
  } finally {
    if (check && requestId === checkId) checkVersion.disabled = false;
  }
}

downloadUpdate.onclick = async () => {
  if (!offeredTag) return;
  try {
    if (native) {
      if (!native.openUpdate(offeredTag)) throw new Error('Could not open browser');
    } else if (desktop) {
      if (!await desktop.openUpdate(offeredTag)) throw new Error('Could not open browser');
    } else {
      window.open('https://github.com/Repi-pepi/Ritm/releases/download/' + offeredTag + '/Ritm-Windows.zip', '_blank', 'noopener');
    }
  } catch {
    $('versionStatus').textContent = 'Не удалось открыть скачивание. Попробуйте ещё раз.';
  }
};

$('installedVersion').textContent = release;
$('settingsVersion').textContent = release + ' ›';
$('versionLink').onclick = () => {
  closeDialog(settings);
  $('versionStatus').textContent = '';
  downloadUpdate.hidden = true;
  openDialog(versionView);
  if (viewedRelease === release) refreshVersion(false);
};
$('closeVersion').onclick = () => { closeDialog(versionView); openDialog(settings); };
versionView.addEventListener('cancel', event => { event.preventDefault(); $('closeVersion').click(); });
checkVersion.onclick = () => refreshVersion(true);
$('chooseVersion').onclick = () => {
  const list = $('releaseList');
  list.replaceChildren();
  for (const [version, description] of releases) {
    const option = button(version + ' · ' + (version === release ? 'Текущая версия' : description), () => {
      viewedRelease = version;
      $('versionTitle').textContent = version === release ? 'Версия' : 'Версия из архива';
      $('installedVersion').textContent = version === release ? installedRelease : version + ' · ' + description;
      applyRelease();
      closeArchive();
      refreshVersion(true);
    });
    option.type = 'button';
    option.setAttribute('aria-pressed', String(version === viewedRelease));
    list.append(option);
  }
  closeDialog(versionView);
  openDialog(versionArchive);
};
function closeArchive() { closeDialog(versionArchive); openDialog(versionView); }
$('closeArchive').onclick = closeArchive;
versionArchive.addEventListener('cancel', event => { event.preventDefault(); closeArchive(); });

const reminder = $('reminder');
function showAlarm(titles) {
  for (const title of titles) $('reminderTitles').append(node('li', title));
  if (!reminder.open) openDialog(reminder);
}
window.showHabitAlarm = title => showAlarm([title]);
if (desktop?.testAlarm) {
  $('testAlarm').hidden = false;
  $('testAlarm').onclick = () => { closeDialog(settings); desktop.testAlarm(); };
}
$('closeReminder').onclick = () => { closeDialog(reminder); $('reminderTitles').replaceChildren(); };
reminder.addEventListener('close', () => $('reminderTitles').replaceChildren());
const monthFormat = new Intl.DateTimeFormat('ru', { month: 'long', year: 'numeric' });
const humanDate = key => new Date(key + 'T12:00:00').toLocaleDateString('ru');

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value !== undefined) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function button(name, action) {
  const control = node('button', name, 'ghost');
  control.onclick = action;
  return control;
}

function drawIcon(path) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.7', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value);
  const line = document.createElementNS(namespace, 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

function habitIcon(key) {
  const badge = node('span', undefined, 'habit-icon');
  badge.append(drawIcon((icons[key] || icons.check)[1]));
  return badge;
}

function selectIcon(key) {
  chosenIcon = key;
  for (const option of $('iconChoices').querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option.dataset.icon === key));
  }
}

function applyTheme(mode) {
  for (const option of $('theme').querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option.dataset.mode === mode));
  }
  if (mode === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.dataset.theme = mode;
  applyBackground(releaseLevel() >= 4 ? localStorage.getItem('ritm.background') : null);
}

function showNotice(message) {
  $('notice').textContent = message;
  $('notice').hidden = false;
}

const notificationDefaults = { habit: true, mark: false, alarm: true, time: '21:00' };
const notificationPrefs = { ...notificationDefaults, ...JSON.parse(localStorage.getItem('ritm.notifications') || '{}') };
const notificationsView = $('notificationsView');
const notificationFields = { habit: $('habitNotifications'), mark: $('markNotifications'), alarm: $('alarmNotifications') };
for (const [key, field] of Object.entries(notificationFields)) {
  field.checked = notificationPrefs[key];
  field.onchange = () => {
    notificationPrefs[key] = field.checked;
    $('markTimeRow').hidden = !notificationPrefs.mark;
    saveNotifications();
  };
}
$('markTimeRow').hidden = !notificationPrefs.mark;
$('markTime').value = notificationPrefs.time;
$('markTime').onchange = event => {
  if (!event.target.value) { event.target.value = notificationPrefs.time; return; }
  notificationPrefs.time = event.target.value;
  saveNotifications();
};
$('closeNotifications').onclick = () => { closeDialog(notificationsView); openDialog(settings); };
if (native?.exactAlarmAccess) {
  $('exactAlarmAccess').hidden = false;
  $('exactAlarmAccess').onclick = () => native.exactAlarmAccess();
}

function saveNotifications() {
  localStorage.setItem('ritm.notifications', JSON.stringify(notificationPrefs));
  syncReminders();
}

function reminderJobs() {
  const level = releaseLevel();
  const prefs = level >= 9 ? notificationPrefs : notificationDefaults;
  const color = (level >= 4 ? localStorage.getItem('ritm.background') : null)
    || colors[document.body.dataset.color]?.[1] || '#bcf778';
  return habits.flatMap(habit => {
    const alarm = level >= 3 && habit.alarm;
    const jobs = [];
    if (habit.time && (alarm ? prefs.alarm : prefs.habit)) {
      jobs.push({ ...habit, alarm, kind: alarm ? 'alarm' : 'habit', color });
    }
    if (prefs.mark) {
      jobs.push({ ...habit, id: habit.id + ':mark', alarm: false, kind: 'mark', time: prefs.time });
    }
    return jobs;
  });
}

function syncReminders() {
  const json = JSON.stringify(reminderJobs());
  if (native) native.sync(json);
  if (desktop) desktop.sync(json);
}

function save() {
  if (cloud?.active()) cloud.changed(habits);
  else localStorage.setItem(storageKey, JSON.stringify(habits));
  syncReminders();
  render();
}

function mark(habit, done) {
  if (!due(habit, today)) return;
  habit.days[today] = { done, steps: done ? [...habit.steps] : [] };
  save();
}

function openEditor(habit) {
  editing = habit;
  form.reset();
  fields.end.setCustomValidity('');
  fields.title.setCustomValidity('');
  $('formTitle').textContent = habit ? 'Редактировать привычку' : 'Новая привычка';
  fields.start.value = habit?.start || today;
  fields.title.value = habit?.title || '';
  fields.description.value = habit?.description || '';
  fields.steps.value = habit?.steps.join('\n') || '';
  fields.end.value = habit?.end || '';
  fields.interval.value = habit?.interval || 1;
  fields.time.value = habit?.time || '';
  fields.time.setCustomValidity('');
  fields.alarm.checked = Boolean(habit?.alarm);
  selectIcon(habit?.icon || 'check');
  openDialog(editor);
}

function renderCalendar(habit, panel) {
  const heading = node('div', undefined, 'calhead');
  const shift = delta => {
    month = new Date(month.getFullYear(), month.getMonth() + delta, 1);
    render();
  };
  const previous = button('‹', () => shift(-1));
  const next = button('›', () => shift(1));
  previous.setAttribute('aria-label', 'Предыдущий месяц');
  next.setAttribute('aria-label', 'Следующий месяц');
  heading.append(previous, node('strong', monthFormat.format(month)), next);
  const grid = node('div', undefined, 'calendar');
  for (const day of ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']) grid.append(node('small', day));
  for (let i = 0; i < (month.getDay() + 6) % 7; i++) grid.append(node('span'));
  const days = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  for (let n = 1; n <= days; n++) {
    const key = dateKey(new Date(month.getFullYear(), month.getMonth(), n));
    const state = status(habit, key, today);
    const square = node('span', n, ['day', state, key === today ? 'today' : ''].join(' '));
    square.title = humanDate(key) + (state === 'done' ? ' — выполнено' : state === 'missed' ? ' — пропущено' : '');
    grid.append(square);
  }
  const legend = node('div', undefined, 'legend');
  for (const [style, name] of [['done', 'Выполнено'], ['missed', 'Пропущено']]) {
    const label = node('span');
    label.append(node('i', '', 'key ' + style), name);
    legend.append(label);
  }
  panel.append(heading, grid, legend);
}

function render() {
  $('date').textContent = new Date().toLocaleDateString('ru', { weekday: 'long', day: 'numeric', month: 'long' });
  const scheduled = habits.filter(habit => due(habit, today));
  const completed = scheduled.filter(habit => habit.days[today]?.done).length;
  $('count').textContent = completed + ' из ' + scheduled.length + ' выполнено';
  $('progress').max = scheduled.length || 1;
  $('progress').value = completed;
  const list = $('list');
  const panel = $('detail');
  list.replaceChildren();
  panel.replaceChildren();
  if (!habits.length) {
    list.append(node('p', 'Создайте первую привычку, чтобы начать.', 'empty'));
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  for (const habit of habits) {
    const item = node('div', undefined, 'item' + (selected === habit.id ? ' selected' : ''));
    const checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(habit.days[today]?.done);
    checkbox.disabled = !due(habit, today);
    checkbox.setAttribute('aria-label', 'Выполнено сегодня: ' + habit.title);
    checkbox.onchange = () => mark(habit, checkbox.checked);
    const control = node('button', habit.title);
    const subtitle = due(habit, today) ? (checkbox.checked ? 'Выполнено' : 'На сегодня') : 'Сегодня вне графика';
    control.append(node('small', subtitle, 'status'));
    control.onclick = () => { selected = habit.id; render(); };
    item.append(checkbox);
    if (releaseLevel() >= 1) item.append(habitIcon(habit.icon));
    item.append(control);
    list.append(item);
  }
  const habit = habits.find(item => item.id === selected);
  const heading = node('div', undefined, 'tools');
  const title = node('h2', undefined, 'habit-heading');
  if (releaseLevel() >= 1) title.append(habitIcon(habit.icon));
  title.append(node('span', habit.title));
  heading.append(title, button('Изменить', () => openEditor(habit)));
  panel.append(heading);
  if (habit.description) panel.append(node('p', habit.description, 'desc'));
  const frequency = habit.interval === 1 ? 'Ежедневно' : 'Раз в ' + habit.interval + ' дн.';
  panel.append(node('small', frequency + (habit.time ? ' · ' + habit.time : '') + (releaseLevel() >= 3 && habit.alarm ? ' · Будильник' : '') + (habit.end ? ' · до ' + humanDate(habit.end) : '')));
  if (habit.steps.length && due(habit, today)) {
    const checklist = node('div', undefined, 'check');
    const entry = habit.days[today] || { done: false, steps: [] };
    checklist.append(node('strong', 'Чек-лист на сегодня'));
    for (const step of habit.steps) {
      const label = node('label');
      const control = node('input');
      control.type = 'checkbox';
      control.checked = entry.steps.includes(step);
      control.onchange = () => {
        entry.steps = control.checked ? [...entry.steps, step] : entry.steps.filter(value => value !== step);
        entry.done = habit.steps.every(value => entry.steps.includes(value));
        habit.days[today] = entry;
        save();
      };
      label.append(control, step);
      checklist.append(label);
    }
    panel.append(checklist);
  }
  renderCalendar(habit, panel);
}

$('add').onclick = () => openEditor();
$('cancel').onclick = closeEditor;
$('settingsButton').append(drawIcon('M4 7h16 M4 17h16 M8 4v6 M16 14v6'));
$('settingsButton').onclick = () => openDialog(settings);
$('closeSettings').onclick = () => closeDialog(settings);
$('help').onclick = () => { closeDialog(settings); openDialog(welcome); };
$('closeWelcome').onclick = () => closeDialog(welcome);
if (native?.alarmAccess) {
  $('alarmAccess').hidden = false;
  $('alarmAccess').onclick = () => native.alarmAccess();
}
const colors = {
  green: ['Зелёный', '#bcf778'], blue: ['Голубой', '#a9d8ff'],
  violet: ['Сиреневый', '#d9c3ff'], peach: ['Персиковый', '#ffc8a5'],
};
function applyColor(color) {
  document.body.dataset.color = color;
  for (const option of $('colors').querySelectorAll('button')) {
    option.setAttribute('aria-pressed', String(option.dataset.color === color));
  }
}
for (const [color, [label, hex]] of Object.entries(colors)) {
  const option = button(label, () => { localStorage.setItem('ritm.color', color); applyColor(color); syncReminders(); });
  option.dataset.color = color;
  const swatch = node('span', undefined, 'swatch');
  swatch.style.backgroundColor = hex;
  option.prepend(swatch);
  $('colors').append(option);
}
const savedColor = localStorage.getItem('ritm.color');
applyColor(Object.prototype.hasOwnProperty.call(colors, savedColor) ? savedColor : 'green');
for (const [key, [label, path]] of Object.entries(icons)) {
  const option = node('button', undefined, 'habit-icon');
  option.type = 'button';
  option.dataset.icon = key;
  option.title = label;
  option.setAttribute('aria-label', label);
  option.append(drawIcon(path));
  option.onclick = () => selectIcon(key);
  $('iconChoices').append(option);
}
const savedTheme = localStorage.getItem(themeKey);
applyTheme(savedTheme === 'light' || savedTheme === 'dark' ? savedTheme : 'system');
const themeIcons = {
  system: 'M3 4h18v13H3z M9 21h6 M12 17v4',
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3 M5 5l2 2 M17 17l2 2 M19 5l-2 2 M7 17l-2 2',
  dark: icons.moon[1],
};
for (const option of $('theme').querySelectorAll('button')) {
  const mode = option.dataset.mode;
  option.prepend(drawIcon(themeIcons[mode]));
  option.onclick = () => { localStorage.setItem(themeKey, mode); applyTheme(mode); };
}
for (const [id, path] of Object.entries({
  notify: 'M6 17h12l-2-3V9a4 4 0 0 0-8 0v5z M10 20h4',
  help: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4 M12 16h.01',
  alarmAccess: 'M12 6a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M12 9v5l3 2 M4 6l3-3 M20 6l-3-3',
  versionLink: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 10v6 M12 7h.01',
})) $(id).prepend(drawIcon(path));
fields.end.oninput = fields.start.oninput = () => fields.end.setCustomValidity('');
fields.title.oninput = () => fields.title.setCustomValidity('');
fields.time.oninput = fields.alarm.onchange = () => fields.time.setCustomValidity('');
form.onsubmit = event => {
  event.preventDefault();
  if (!fields.title.value.trim()) {
    fields.title.setCustomValidity('Введите название');
    fields.title.reportValidity();
    return;
  }
  if (fields.end.value && fields.end.value < fields.start.value) {
    fields.end.setCustomValidity('Дата окончания должна быть не раньше начала');
    fields.end.reportValidity();
    return;
  }
  if ((releaseLevel() >= 3 ? fields.alarm.checked : editing?.alarm) && !fields.time.value) {
    fields.time.setCustomValidity('Укажите время будильника');
    fields.time.reportValidity();
    return;
  }
  const habit = editing || { id: Date.now().toString(36) + Math.random().toString(36).slice(2), days: {} };
  const steps = [...new Set(fields.steps.value.split('\n').map(s => s.trim()).filter(Boolean))];
  if (habit.days[today]) {
    const entry = habit.days[today];
    entry.steps = steps.filter(step => entry.steps.includes(step));
    if (steps.length) entry.done = steps.every(step => entry.steps.includes(step));
  }
  Object.assign(habit, {
    title: fields.title.value.trim(), description: fields.description.value.trim(), steps,
    icon: releaseLevel() >= 1 ? chosenIcon : habit.icon || 'check',
    start: fields.start.value, end: fields.end.value, interval: Number(fields.interval.value), time: fields.time.value,
    alarm: releaseLevel() >= 3 ? fields.alarm.checked : Boolean(habit.alarm),
  });
  if (!editing) habits.push(habit);
  selected = habit.id;
  month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  closeEditor();
  save();
  if (habit.time && native) native.enable();
};

async function requestNotifications() {
  if (native) return native.enable();
  if (desktop) return showNotice('На Windows напоминания работают, пока «Ритм» запущен, в том числе в области уведомлений.');
  if (!('Notification' in window)) return showNotice('Оставьте страницу открытой, чтобы видеть напоминания внутри трекера.');
  const permission = await Notification.requestPermission();
  showNotice(permission === 'granted' ? 'Уведомления включены. Оставьте страницу открытой.' : 'Разрешите уведомления в настройках браузера или следите за подсказками в трекере.');
}
$('notify').onclick = () => {
  closeDialog(settings);
  if (releaseLevel() >= 9) openDialog(notificationsView);
  else requestNotifications();
};
$('notificationAccess').onclick = () => { closeDialog(notificationsView); requestNotifications(); };

function tick() {
  const now = new Date();
  const key = dateKey(now);
  if (today !== key) { today = key; render(); }
  if (native || desktop) return;
  const clock = pad(now.getHours()) + ':' + pad(now.getMinutes());
  for (const habit of reminderJobs()) {
    const reminder = 'ritm.reminder.' + habit.id;
    if (!habit.time || clock < habit.time || !due(habit, key) || habit.days[key]?.done || localStorage.getItem(reminder) === key) continue;
    localStorage.setItem(reminder, key);
    if (releaseLevel() >= 3 && habit.alarm) { showAlarm([habit.title]); continue; }
    const title = habit.kind === 'mark' ? 'Пора отметить привычку' : 'Время для привычки';
    showNotice(title + ' «' + habit.title + '»');
    if (window.Notification?.permission === 'granted') {
      try { new Notification(title, { body: habit.title }); } catch { /* In-app message is already visible. */ }
    }
  }
}

function startTracker() {
  $('tracker').hidden = false;
  render();
  syncReminders();
  tick();
  if (!localStorage.getItem(welcomeKey)) {
    openDialog(welcome);
    localStorage.setItem(welcomeKey, 'true');
  }
  setInterval(tick, 15000);
  document.addEventListener('visibilitychange', tick);
}

const cloud = window.createRitmCloud?.({
  openDialog, closeDialog, settings, native, desktop,
  standalone: () => JSON.parse(localStorage.getItem(storageKey) || '[]'),
  replaceHabits(next) {
    if (editor.open && editing) editing = next.find(habit => habit.id === editing.id) || editing;
    habits = next;
    if (!habits.some(habit => habit.id === selected)) selected = habits[0]?.id;
    render();
    syncReminders();
  }
});
cloud?.start();
startTracker();
}
