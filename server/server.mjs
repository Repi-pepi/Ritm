import { createServer } from 'node:http';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { DatabaseSync } from 'node:sqlite';

const db = new DatabaseSync(process.env.RITM_DB || 'ritm.sqlite');
db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, login TEXT UNIQUE, password TEXT, google TEXT UNIQUE, label TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0, habits TEXT NOT NULL DEFAULT '[]');
 CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, token TEXT UNIQUE, user TEXT NOT NULL, device TEXT NOT NULL, created INTEGER NOT NULL, seen INTEGER NOT NULL, expires INTEGER NOT NULL, revoked INTEGER);
 CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user);`);
const query = sql => db.prepare(sql);
const hash = value => createHash('sha256').update(value).digest('hex');
const secret = () => randomBytes(32).toString('base64url');
const derive = promisify(scrypt);
const dummySalt = secret();
const flows = new Map();
const limits = new Map();
const googleId = process.env.GOOGLE_CLIENT_ID;
const googleSecret = process.env.GOOGLE_CLIENT_SECRET;
const publicUrl = process.env.RITM_PUBLIC_URL;
const redirect = publicUrl ? new URL('/google/callback', publicUrl).href : null;
const fail = (status, message) => Object.assign(new Error(message), { status });
const deviceName = value => String(value || 'Устройство').slice(0, 100);
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);

function session(user, device) {
  const token = secret(), id = randomUUID(), now = Date.now();
  query('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,NULL)').run(id, hash(token), user.id, deviceName(device), now, now, now + 30 * 86400000);
  return { token, account: { id: user.id, label: user.label }, sessionId: id };
}

function authorize(req) {
  const match = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '');
  const row = match && query('SELECT * FROM sessions WHERE token=?').get(hash(match[1]));
  const now = Date.now();
  if (!row || row.revoked || row.expires <= now) throw fail(401, 'Сеанс завершён. Войдите снова.');
  if (now - row.seen > 60000) query('UPDATE sessions SET seen=? WHERE id=?').run(now, row.id);
  return row;
}

async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw fail(415, 'Ожидался JSON.');
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2_000_000) throw fail(413, 'Слишком большой объём данных.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString());
    if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error();
    return value;
  } catch { throw fail(400, 'Некорректный запрос.'); }
}

function limit(req, key, max) {
  const id = req.socket.remoteAddress + ':' + key;
  const now = Date.now();
  const entry = limits.get(id) || { count: 0, until: now + 600000 };
  if (++entry.count > max) throw fail(429, 'Слишком много попыток. Попробуйте позже.');
  limits.set(id, entry);
}

setInterval(() => {
  const now = Date.now();
  for (const [key, row] of limits) if (row.until <= now) limits.delete(key);
  for (const [key, row] of flows) if (row.expires <= now) flows.delete(key);
}, 60000).unref();

function validHabits(habits) {
  return Array.isArray(habits) && habits.length <= 250 && new Set(habits.map(item => item?.id)).size === habits.length
    && habits.every(h => h && typeof h.id === 'string' && /^[\w-]{1,100}$/.test(h.id)
      && typeof h.title === 'string' && h.title.length > 0 && h.title.length <= 100
      && typeof h.description === 'string' && h.description.length <= 1000
      && date(h.start) && (h.end === '' || date(h.end) && h.end >= h.start)
      && Number.isInteger(h.interval) && h.interval >= 1 && h.interval <= 365
      && typeof h.time === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$|^$/.test(h.time)
      && Array.isArray(h.steps) && h.steps.every(step => typeof step === 'string') && h.steps.join('\n').length <= 1000
      && h.days && typeof h.days === 'object' && !Array.isArray(h.days)
      && Object.entries(h.days).every(([day, entry]) => date(day) && entry && typeof entry.done === 'boolean'
        && Array.isArray(entry.steps) && entry.steps.every(step => typeof step === 'string') && entry.steps.join('\n').length <= 1000));
}

function send(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(value));
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'authorization,content-type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204).end(); return; }
  const url = new URL(req.url, 'http://localhost');
  const route = req.method + ' ' + url.pathname;
  try {
    if (route === 'GET /health') return send(res, 200, { ok: true, google: Boolean(googleId && googleSecret && redirect) });
    if (route === 'POST /register' || route === 'POST /login') {
      limit(req, 'password', 25);
      const input = await body(req);
      const login = String(input.login || '').trim().toLowerCase();
      const password = input.password;
      if (!/^[a-z0-9_.-]{3,48}$/.test(login) || typeof password !== 'string' || password.length < 10 || password.length > 128) {
        throw fail(400, 'Логин: от 3 до 48 латинских символов. Пароль: от 10 до 128 символов.');
      }
      let user = query('SELECT * FROM users WHERE login=?').get(login);
      if (route === 'POST /register') {
        if (user) throw fail(409, 'Этот логин уже занят.');
        const salt = secret();
        const key = await derive(password, salt, 64);
        user = { id: randomUUID(), label: login };
        try {
          query('INSERT INTO users(id, login, password, label) VALUES (?,?,?,?)').run(user.id, login, salt + ':' + key.toString('hex'), login);
        } catch (error) {
          if (query('SELECT id FROM users WHERE login=?').get(login)) throw fail(409, 'Этот логин уже занят.');
          throw error;
        }
      } else {
        const [salt, stored] = user?.password?.split(':') || [dummySalt, '0'.repeat(128)];
        const key = await derive(password, salt, 64);
        if (!timingSafeEqual(key, Buffer.from(stored, 'hex')) || !user) throw fail(401, 'Неверный логин или пароль.');
      }
      return send(res, 200, session(user, input.device));
    }
    if (route === 'POST /google/start') {
      limit(req, 'google', 25);
      if (!googleId || !googleSecret || !redirect) throw fail(503, 'Вход через Google на сервере пока не настроен.');
      const input = await body(req);
      const state = secret(), proof = secret(), verifier = secret();
      flows.set(state, { proof: hash(proof), verifier, device: input.device, expires: Date.now() + 300000 });
      const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      auth.search = new URLSearchParams({ client_id: googleId, redirect_uri: redirect, response_type: 'code',
        scope: 'openid email', state, code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'), prompt: 'select_account' });
      return send(res, 200, { url: auth.href, state, proof });
    }
    if (route === 'GET /google/callback') {
      const flow = flows.get(url.searchParams.get('state'));
      if (!flow || flow.expires <= Date.now() || flow.processing) throw fail(400, 'Попытка входа завершилась или устарела.');
      flow.processing = true;
      try {
        if (!url.searchParams.get('code')) throw fail(400, 'Вход отменён.');
        const exchange = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST', signal: AbortSignal.timeout(10000), body: new URLSearchParams({
            client_id: googleId, client_secret: googleSecret, redirect_uri: redirect, grant_type: 'authorization_code',
            code: url.searchParams.get('code'), code_verifier: flow.verifier })
        });
        if (!exchange.ok) throw fail(400, 'Google не подтвердил вход.');
        const token = await exchange.json();
        if (typeof token.access_token !== 'string') throw fail(400, 'Google не подтвердил вход.');
        const info = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
          headers: { Authorization: 'Bearer ' + token.access_token }, signal: AbortSignal.timeout(10000)
        });
        if (!info.ok) throw fail(400, 'Не удалось прочитать профиль Google.');
        const profile = await info.json();
        if (typeof profile.sub !== 'string' || !profile.email_verified || typeof profile.email !== 'string') throw fail(400, 'Google не подтвердил аккаунт.');
        let user = query('SELECT * FROM users WHERE google=?').get(profile.sub);
        flow.newAccount = !user;
        if (!user) {
          user = { id: randomUUID(), label: profile.email };
          query('INSERT INTO users(id,google,label) VALUES (?,?,?)').run(user.id, profile.sub, user.label);
        }
        flow.user = user;
      } catch {
        flow.error = true;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(flow.error ? 'Вход через Google не завершён. Вернитесь в «Ритм».' : 'Вход подтверждён. Вернитесь в «Ритм».');
    }
    if (route === 'POST /google/finish') {
      const input = await body(req), flow = flows.get(input.state);
      if (!flow || flow.expires <= Date.now() || typeof input.proof !== 'string'
          || !timingSafeEqual(Buffer.from(flow.proof), Buffer.from(hash(input.proof)))) throw fail(400, 'Попытка входа устарела.');
      if (flow.error) { flows.delete(input.state); throw fail(400, 'Вход через Google не завершён.'); }
      if (!flow.user) return send(res, 200, { pending: true });
      flows.delete(input.state);
      return send(res, 200, { ...session(flow.user, flow.device), newAccount: flow.newAccount });
    }
    const auth = authorize(req);
    if (route === 'GET /devices') {
      const devices = query('SELECT id,device,created,seen,expires,revoked FROM sessions WHERE user=? ORDER BY seen DESC').all(auth.user);
      return send(res, 200, { devices });
    }
    if (req.method === 'DELETE' && /^\/devices\/[\w-]+$/.test(url.pathname)) {
      query('UPDATE sessions SET revoked=? WHERE id=? AND user=? AND revoked IS NULL').run(Date.now(), url.pathname.slice(9), auth.user);
      return send(res, 200, { ok: true });
    }
    if (route === 'GET /habits' || route === 'POST /habits') {
      if (route === 'POST /habits') {
        const input = await body(req);
        authorize(req);
        if (!Number.isSafeInteger(input.revision) || !validHabits(input.habits)) throw fail(400, 'Некорректные данные привычек.');
        const updated = query('UPDATE users SET revision=revision+1, habits=? WHERE id=? AND revision=?')
          .run(JSON.stringify(input.habits), auth.user, input.revision);
        if (!updated.changes) throw fail(409, 'Данные изменились на другом устройстве.');
      }
      const user = query('SELECT revision,habits FROM users WHERE id=?').get(auth.user);
      return send(res, 200, { revision: user.revision, habits: JSON.parse(user.habits) });
    }
    throw fail(404, 'Запрос не найден.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Ошибка сервера.' });
  }
});
server.listen(Number(process.env.PORT || 8787), process.env.RITM_HOST || '127.0.0.1', () => {
  console.log('Ritm sync server listening on port ' + server.address().port);
});
