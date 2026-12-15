/* Sign-in with email + password (bcrypt), session in an httpOnly cookie (signed JWT).
   token_version lets an admin sign a user out everywhere; inactive users are refused on every request. */
'use strict';
const bcrypt = require('bcryptjs'), jwt = require('jsonwebtoken');
const cfg = require('./config'), db = require('./db'), access = require('./access');
const COOKIE = 'hawwa_sid';
const cache = new Map();   // uid → {user, at}
async function loadUser(id) {
  const hit = cache.get(id); if (hit && Date.now() - hit.at < 15000) return hit.user;
  const r = await db.query('SELECT id, email, name, role, links, active, token_version FROM users WHERE id=$1', [id]);
  const u = r.rows[0] || null; cache.set(id, { user: u, at: Date.now() }); return u;
}
function forget(id) { cache.delete(id); }
function issue(res, u) {
  const token = jwt.sign({ uid: u.id, tv: u.token_version }, cfg.sessionSecret, { expiresIn: cfg.sessionHours + 'h' });
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: cfg.isProd, maxAge: cfg.sessionHours * 3600e3, path: '/' });
}
async function current(req) {
  const t = req.cookies && req.cookies[COOKIE]; if (!t) return null;
  try {
    const p = jwt.verify(t, cfg.sessionSecret); const u = await loadUser(p.uid);
    if (!u || !u.active || u.token_version !== p.tv || !access.ROLES[u.role]) return null;
    return { id: u.id, email: u.email, name: u.name, role: u.role, links: u.links || {} };
  } catch (e) { return null; }
}
async function attach(req, res, next) { try { req.user = await current(req); next(); } catch (e) { next(e); } }
function requireUser(req, res, next) { if (!req.user) return res.status(401).json({ error: 'Please sign in' }); next(); }
async function login(email, password) {
  const r = await db.query('SELECT * FROM users WHERE lower(email)=lower($1)', [String(email || '').trim()]);
  const u = r.rows[0];
  const ok = u && u.active && await bcrypt.compare(String(password || ''), u.password_hash);
  if (!ok) { await bcrypt.compare('timing-equaliser', '$2a$10$abcdefghijklmnopqrstuuJ3vSg1M2iWQ7z9b0m8P3t7r2jF1wY6e'); return null; }
  await db.query('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  return u;
}
function hash(pw) {
  if (!pw || String(pw).length < 10) { const e = new Error('Password must be at least 10 characters'); e.status = 400; throw e; }
  return bcrypt.hash(String(pw), 12);
}
module.exports = { COOKIE, attach, requireUser, login, issue, hash, forget, current };
