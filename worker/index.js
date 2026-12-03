/**
 * Trazo · servidor en Cloudflare Workers.
 * Sirve la app (carpeta public) y una API pequeña de cuentas y proyectos sobre una base D1 (binding DB).
 *
 *   POST /api/register  { email, password, name }  → { token, user }
 *   POST /api/login     { email, password }        → { token, user }
 *   POST /api/logout
 *   GET  /api/me · PUT /api/me { name, password, current } · DELETE /api/me (borra cuenta y proyectos)
 *   POST /api/sync      { since, projects:[{id,name,updated,deleted,data}] } → { now, projects:[...] }
 *
 * Contraseñas: PBKDF2-SHA256 con sal propia. Sesiones: hash del token (60 días).
 */
const ORIGINS = ['https://trazo.elbunkerservers.com'];
const DAY = 86400000;
const SESSION_DAYS = 60;
const MAX_PROJECT_BYTES = 1500000;
const MAX_PROJECTS = 200;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT, pass_hash TEXT NOT NULL, salt TEXT NOT NULL,
     created_at INTEGER NOT NULL, last_login INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)',
  `CREATE TABLE IF NOT EXISTS projects (id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL,
     updated INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, srv INTEGER NOT NULL, PRIMARY KEY (user_id, id))`,
  'CREATE INDEX IF NOT EXISTS idx_projects_srv ON projects(user_id, srv)',
];
let ready = false;
async function ensureSchema(db) {
  if (ready) return;
  await db.batch(SCHEMA.map((q) => db.prepare(q)));
  ready = true;
}

const enc = new TextEncoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
async function hashPassword(password, saltHex) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g).map((h) => parseInt(h, 16)));
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256));
}
const sameText = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};
const emailOk = (e) => typeof e === 'string' && e.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name || '', createdAt: u.created_at });

function cors(req) {
  const o = req.headers.get('Origin') || '';
  const allow = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) || /\.workers\.dev$/.test(o) || /\.github\.io$/.test(o) ? o : ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}
const json = (req, data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors(req) },
});
const fail = (req, status, error) => json(req, { error }, status);
async function body(req) { try { return await req.json(); } catch { return {}; } }

async function newSession(db, userId) {
  const token = randHex(32);
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256(token), userId, now, now + SESSION_DAYS * DAY),
  ]);
  return token;
}
async function auth(req, db) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
  if (!m) return null;
  const th = await sha256(m[1]);
  return db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?').bind(th, Date.now()).first();
}

// freno simple contra adivinar contraseñas: máx. 8 intentos fallidos por correo cada 10 min (en memoria del worker)
const tries = new Map();
function throttled(key) {
  const now = Date.now();
  const t = (tries.get(key) || []).filter((x) => now - x < 600000);
  tries.set(key, t);
  return t.length >= 8;
}
const noteFail = (key) => tries.set(key, [...(tries.get(key) || []), Date.now()]);

async function api(req, env, url) {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) });
  const path = url.pathname.replace(/\/+$/, '');
  const M = req.method;
  if (path === '/api/health') return json(req, { ok: true, baseDeDatos: !!env.DB });
  if (!env.DB) return fail(req, 503, 'El servidor de cuentas aún no está configurado (falta la base de datos).');
  const db = env.DB;
  await ensureSchema(db);

  if (path === '/api/register' && M === 'POST') {
    const b = await body(req);
    const email = clean(b.email, 200).toLowerCase();
    const password = String(b.password ?? '');
    if (!emailOk(email)) return fail(req, 400, 'Escribe un correo válido.');
    if (password.length < 8 || password.length > 200) return fail(req, 400, 'La contraseña debe tener al menos 8 caracteres.');
    if (await db.prepare('SELECT 1 FROM users WHERE email = ?').bind(email).first()) return fail(req, 409, 'Ya existe una cuenta con ese correo.');
    const id = crypto.randomUUID(), salt = randHex(16), now = Date.now();
    await db.prepare('INSERT INTO users (id, email, name, pass_hash, salt, created_at, last_login) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(id, email, clean(b.name, 80), await hashPassword(password, salt), salt, now, now).run();
    const user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
    return json(req, { token: await newSession(db, id), user: publicUser(user) }, 201);
  }
  if (path === '/api/login' && M === 'POST') {
    const b = await body(req);
    const email = clean(b.email, 200).toLowerCase();
    if (throttled(email)) return fail(req, 429, 'Demasiados intentos. Espera unos minutos y vuelve a probar.');
    const u = await db.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
    const ok = u && sameText(await hashPassword(String(b.password ?? ''), u.salt), u.pass_hash);
    if (!ok) { noteFail(email); return fail(req, 401, 'Correo o contraseña incorrectos.'); }
    await db.prepare('UPDATE users SET last_login = ? WHERE id = ?').bind(Date.now(), u.id).run();
    return json(req, { token: await newSession(db, u.id), user: publicUser(u) });
  }

  const me = await auth(req, db);
  if (!me) return fail(req, 401, 'Tu sesión expiró. Entra de nuevo.');

  if (path === '/api/logout' && M === 'POST') {
    const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.get('Authorization') || '');
    await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(m[1])).run();
    return json(req, { ok: true });
  }
  if (path === '/api/me' && M === 'GET') return json(req, { user: publicUser(me) });
  if (path === '/api/me' && M === 'PUT') {
    const b = await body(req);
    if (b.password !== undefined) {
      const pw = String(b.password);
      if (pw.length < 8 || pw.length > 200) return fail(req, 400, 'La contraseña nueva debe tener al menos 8 caracteres.');
      if (!sameText(await hashPassword(String(b.current ?? ''), me.salt), me.pass_hash)) return fail(req, 403, 'La contraseña actual no es correcta.');
      const salt = randHex(16);
      await db.batch([
        db.prepare('UPDATE users SET pass_hash = ?, salt = ? WHERE id = ?').bind(await hashPassword(pw, salt), salt, me.id),
      ]);
    }
    const name = b.name !== undefined ? clean(b.name, 80) : me.name;
    await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(name, me.id).run();
    return json(req, { user: publicUser({ ...me, name }) });
  }
  if (path === '/api/me' && M === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM projects WHERE user_id = ?').bind(me.id),
      db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(me.id),
      db.prepare('DELETE FROM users WHERE id = ?').bind(me.id),
    ]);
    return json(req, { ok: true });
  }

  if (path === '/api/sync' && M === 'POST') {
    const b = await body(req);
    const since = Number(b.since) || 0;
    const incoming = Array.isArray(b.projects) ? b.projects.slice(0, 100) : [];
    const now = Date.now();
    const rejected = [];
    let count = (await db.prepare('SELECT COUNT(*) AS n FROM projects WHERE user_id = ? AND deleted = 0').bind(me.id).first()).n;
    for (const p of incoming) {
      const id = String(p && p.id || '');
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) continue;
      const updated = Number(p.updated) || 0;
      const cur = await db.prepare('SELECT updated, deleted FROM projects WHERE user_id = ? AND id = ?').bind(me.id, id).first();
      if (cur && cur.updated >= updated) continue; // el servidor ya tiene algo igual o más nuevo
      const del = p.deleted ? 1 : 0;
      const data = del ? '{}' : JSON.stringify(p.data ?? {});
      if (data.length > MAX_PROJECT_BYTES) { rejected.push({ id, reason: 'Es demasiado grande para guardarlo en la nube.' }); continue; }
      if (!del && (!cur || cur.deleted) && count >= MAX_PROJECTS) { rejected.push({ id, reason: `Máximo ${MAX_PROJECTS} proyectos en la nube.` }); continue; }
      if (!del && (!cur || cur.deleted)) count++;
      await db.prepare(`INSERT INTO projects (id, user_id, name, data, updated, deleted, srv) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(user_id, id) DO UPDATE SET name = excluded.name, data = excluded.data, updated = excluded.updated, deleted = excluded.deleted, srv = excluded.srv`)
        .bind(id, me.id, clean(p.name, 120) || 'Sin título', data, updated, del, now).run();
    }
    const { results } = await db.prepare('SELECT id, name, data, updated, deleted, srv FROM projects WHERE user_id = ? AND srv > ? ORDER BY srv LIMIT 100').bind(me.id, since).all();
    const more = results.length === 100;
    const last = results.length ? results[results.length - 1].srv : now;
    return json(req, {
      now: more ? last - 1 : Math.max(now, last), more, rejected,
      projects: results.map((r) => ({ id: r.id, name: r.name, updated: r.updated, deleted: !!r.deleted, data: r.deleted ? null : JSON.parse(r.data) })),
    });
  }
  return fail(req, 404, 'Ruta no encontrada.');
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); } catch (e) { return fail(req, 500, 'Error del servidor. Intenta de nuevo en un momento.'); }
    }
    return env.ASSETS.fetch(req);
  },
};
