'use strict';

function mergeRitmHabits(base, local, remote) {
  const index = list => new Map(list.map(habit => [habit.id, habit]));
  const known = index(base), edits = index(local), current = index(remote);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const [id, habit] of edits) {
    const before = known.get(id), remoteHabit = current.get(id);
    if (!before) { if (!remoteHabit) current.set(id, habit); continue; }
    if (same(habit, before)) continue;
    const merged = { ...(remoteHabit || habit), days: { ...(remoteHabit || habit).days } };
    for (const key of ['title','description','steps','start','end','interval','time','alarm','icon']) {
      if (!same(habit[key], before[key])) merged[key] = habit[key];
    }
    for (const day of new Set([...Object.keys(before.days), ...Object.keys(habit.days)])) {
      if (same(habit.days[day], before.days[day])) continue;
      if (habit.days[day]) merged.days[day] = habit.days[day];
      else delete merged.days[day];
    }
    current.set(id, merged);
  }
  for (const id of known.keys()) if (!edits.has(id)) current.delete(id);
  return [...current.values()];
}
if (typeof module !== 'undefined') module.exports = { mergeRitmHabits };

if (typeof window !== 'undefined') window.createRitmCloud = function createRitmCloud(app) {
  const $ = id => document.getElementById(id);
  const sessionKey = 'ritm.cloud.session';
  const accountView = $('accountView'), securityView = $('securityView');
  const accountStatus = $('accountStatus'), securityStatus = $('securityStatus');
  const serverInput = $('accountServer'), form = $('accountForm');
  const platform = app.native ? 'Android' : app.desktop ? 'Windows' : 'Браузер';
  const deviceKey = 'ritm.cloud.device';
  let deviceId = localStorage.getItem(deviceKey);
  if (!deviceId) {
    deviceId = Array.from(crypto.getRandomValues(new Uint8Array(3)), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
    localStorage.setItem(deviceKey, deviceId);
  }
  const device = platform + ' · ' + deviceId;
  let session = JSON.parse(localStorage.getItem(sessionKey) || 'null');
  let state;
  let running;
  let signingIn = false;
  const copy = value => JSON.parse(JSON.stringify(value));
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  const snapshotKey = s => 'ritm.cloud.data:' + s.server + ':' + s.account.id;
  const format = value => new Date(value).toLocaleString('ru');
  const serverError = (status, message) => Object.assign(new Error(message), { status });
  serverInput.value = session?.server || localStorage.getItem('ritm.cloud.server') || document.documentElement.dataset.syncServer || '';

  function endpoint() {
    let url;
    try { url = new URL(serverInput.value.trim()); }
    catch { throw new Error('Укажите адрес сервера синхронизации.'); }
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
        url.username || url.password || url.search || url.hash || url.pathname !== '/') {
      throw new Error('Укажите адрес HTTPS-сервера без пути.');
    }
    return url.origin;
  }

  async function request(server, path, method = 'GET', body, token) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const json = body === undefined ? undefined : JSON.stringify(body);
    let response, result;
    if (app.native?.cloudRequest) {
      response = JSON.parse(await new Promise(resolve => {
        const id = String(++nativeRequestId);
        nativeRequests.set(id, resolve);
        app.native.cloudRequest(id, server + path, method, json || '', token || '');
      }));
      try { result = JSON.parse(response.body); } catch { result = {}; }
    } else {
      const abort = new AbortController();
      const timeout = setTimeout(() => abort.abort(), 12000);
      try {
        response = await fetch(server + path, { method, headers, body: json, redirect: 'error', signal: abort.signal });
        result = await response.json();
      } finally { clearTimeout(timeout); }
    }
    if (response.status < 200 || response.status >= 300) {
      throw serverError(response.status, result.error || 'Сервер синхронизации недоступен.');
    }
    return result;
  }

  const nativeRequests = new Map();
  let nativeRequestId = 0;
  window.ritmCloudResult = (id, result) => {
    const resolve = nativeRequests.get(id);
    nativeRequests.delete(id);
    if (resolve) resolve(result);
  };

  function updateAccount() {
    $('accountSignedOut').hidden = Boolean(session);
    $('accountSignedIn').hidden = !session;
    $('accountIdentity').textContent = session ? 'Вы вошли как ' + session.account.label : '';
  }

  function cache() {
    localStorage.setItem(snapshotKey(session), JSON.stringify(state));
  }

  function clearSession(message) {
    if (session) localStorage.removeItem(snapshotKey(session));
    session = null;
    state = null;
    localStorage.removeItem(sessionKey);
    app.replaceHabits(app.standalone());
    updateAccount();
    accountStatus.textContent = message;
    securityStatus.textContent = message;
    $('deviceList').replaceChildren();
  }

  async function connect(server, credentials, importLocal) {
    const remote = await request(server, '/habits', 'GET', undefined, credentials.token);
    session = { ...credentials, server };
    state = { base: remote.habits, local: importLocal ? mergeRitmHabits([], app.standalone(), remote.habits) : remote.habits };
    localStorage.setItem(sessionKey, JSON.stringify(session));
    localStorage.setItem('ritm.cloud.server', server);
    cache();
    app.replaceHabits(copy(state.local));
    updateAccount();
    synchronize();
  }

  async function sync() {
    const active = session;
    for (let attempt = 0; attempt < 4; attempt++) {
      const remote = await request(active.server, '/habits', 'GET', undefined, active.token);
      if (active !== session) return;
      const snapshot = copy(state.local);
      const merged = mergeRitmHabits(state.base, snapshot, remote.habits);
      let result = remote;
      if (!same(merged, remote.habits)) {
        try {
          result = await request(active.server, '/habits', 'POST', { revision: remote.revision, habits: merged }, active.token);
        } catch (error) {
          if (error.status === 409) continue;
          throw error;
        }
      }
      if (active !== session) return;
      const next = mergeRitmHabits(snapshot, state.local, result.habits);
      const changed = !same(next, state.local);
      state = { base: result.habits, local: next };
      cache();
      if (changed) app.replaceHabits(copy(next));
      accountStatus.textContent = 'Синхронизировано · ' + format(Date.now());
      if (same(state.base, state.local)) return;
    }
    accountStatus.textContent = 'Ожидаем следующую синхронизацию.';
  }

  function synchronize() {
    if (!session) return Promise.resolve();
    if (running) return running;
    const active = session;
    running = sync().catch(error => {
      if (session !== active) return;
      if (error.status === 401) clearSession('Сеанс завершён. Войдите снова.');
      else accountStatus.textContent = 'Синхронизация недоступна. Изменения сохранены на устройстве.';
    }).finally(() => { running = undefined; });
    return running;
  }

  async function signIn(work) {
    if (signingIn) return;
    signingIn = true;
    accountStatus.textContent = 'Подключение…';
    for (const control of accountView.querySelectorAll('input, form button, #googleSignIn')) control.disabled = true;
    try { await work(endpoint()); }
    catch (error) { accountStatus.textContent = error.message || 'Не удалось подключиться.'; }
    finally {
      signingIn = false;
      for (const control of accountView.querySelectorAll('input, form button, #googleSignIn')) control.disabled = false;
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    const mode = event.submitter?.value === 'register' ? 'register' : 'login';
    const login = form.elements.login.value, password = form.elements.password.value;
    signIn(async server => {
      const credentials = await request(server, '/' + mode, 'POST', { login, password, device });
      form.reset();
      await connect(server, credentials, mode === 'register');
    });
  };

  $('googleSignIn').onclick = () => signIn(async server => {
    const flow = await request(server, '/google/start', 'POST', { device });
    const target = new URL(flow.url);
    if (target.origin !== 'https://accounts.google.com' || target.pathname !== '/o/oauth2/v2/auth') throw new Error('Некорректный адрес входа Google.');
    if (app.native) {
      if (!app.native.openGoogle(target.href)) throw new Error('Не удалось открыть браузер.');
    } else if (app.desktop) {
      if (!await app.desktop.openGoogle(target.href)) throw new Error('Не удалось открыть браузер.');
    } else {
      window.open(target.href, '_blank', 'noopener,noreferrer');
    }
    accountStatus.textContent = 'Завершите вход в браузере и вернитесь в «Ритм».';
    for (const expires = Date.now() + 300000; Date.now() < expires;) {
      await new Promise(resolve => setTimeout(resolve, 1800));
      const credentials = await request(server, '/google/finish', 'POST', { state: flow.state, proof: flow.proof });
      if (!credentials.pending) { await connect(server, credentials, Boolean(credentials.newAccount)); return; }
    }
    throw new Error('Время входа через Google истекло.');
  });

  async function revoke(id) {
    if (!session) return;
    const active = session;
    if (id === active.sessionId) await synchronize();
    if (active !== session) return;
    try {
      await request(active.server, '/devices/' + encodeURIComponent(id), 'DELETE', undefined, active.token);
      if (active !== session) return;
      if (id === active.sessionId) clearSession('Вы вышли из аккаунта.');
      else await devices();
    } catch (error) {
      if (session !== active) return;
      if (error.status === 401) clearSession('Сеанс завершён. Войдите снова.');
      else accountStatus.textContent = securityStatus.textContent = 'Не удалось завершить сеанс. Проверьте подключение.';
    }
  }

  async function devices() {
    const list = $('deviceList');
    list.replaceChildren();
    if (!session) { securityStatus.textContent = 'Войдите в аккаунт, чтобы увидеть устройства.'; return; }
    const active = session;
    securityStatus.textContent = 'Загрузка…';
    try {
      const result = await request(active.server, '/devices', 'GET', undefined, active.token);
      if (active !== session) return;
      for (const entry of result.devices) {
        const row = document.createElement('div'), label = document.createElement('div');
        const name = document.createElement('p'), meta = document.createElement('small');
        row.className = 'device-row';
        const current = entry.id === session.sessionId;
        const ended = entry.revoked || entry.expires <= Date.now();
        name.textContent = entry.device + (current ? ' · это устройство' : '');
        meta.textContent = (ended ? 'Сеанс завершён · ' : 'Последняя активность · ') + format(entry.seen);
        label.append(name, meta);
        row.append(label);
        if (!ended) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'ghost';
          remove.textContent = 'Завершить сеанс';
          remove.onclick = () => { if (window.confirm('Завершить сеанс на устройстве «' + entry.device + '»?')) revoke(entry.id); };
          row.append(remove);
        }
        list.append(row);
      }
      securityStatus.textContent = result.devices.length ? '' : 'Список пуст.';
    } catch (error) {
      if (active !== session) return;
      if (error.status === 401) clearSession('Сеанс завершён. Войдите снова.');
      else securityStatus.textContent = 'Не удалось получить список устройств.';
    }
  }

  $('accountLink').onclick = () => { app.closeDialog(app.settings); updateAccount(); app.openDialog(accountView); };
  $('securityLink').onclick = () => { app.closeDialog(app.settings); app.openDialog(securityView); devices(); };
  $('closeAccount').onclick = () => { app.closeDialog(accountView); app.openDialog(app.settings); };
  $('closeSecurity').onclick = () => { app.closeDialog(securityView); app.openDialog(app.settings); };
  $('accountSignOut').onclick = () => { if (session) revoke(session.sessionId); };
  $('syncNow').onclick = () => synchronize();
  $('loadDevices').onclick = devices;

  return {
    latestRelease: () => request('https://api.github.com', '/repos/Repi-pepi/Ritm/releases/latest'),
    active: () => Boolean(session && state),
    changed(habits) { state.local = copy(habits); cache(); synchronize(); },
    start() {
      if (session) {
        state = JSON.parse(localStorage.getItem(snapshotKey(session)) || '{"base":[],"local":[]}');
        app.replaceHabits(copy(state.local));
        synchronize();
      }
      setInterval(synchronize, 12000);
      window.addEventListener('focus', synchronize);
    }
  };
};
