'use strict';
const express = require('express'), crypto = require('crypto'), rateLimit = require('express-rate-limit');
const cfg = require('./config'), db = require('./db'), access = require('./access'), auth = require('./auth'), events = require('./events');
const { TxStore } = require('./store');
const D = require('../shared/hawwa-domain.js');
const { ALL } = require('./bootstrap');

const today = () => cfg.fixedDate || D.todayIn(cfg.timeZone);
function httpError(status, msg, extra) { const e = new Error(msg); e.status = status; Object.assign(e, extra || {}); return e; }
const by = (l, k) => new Map(l.map((x) => [D.keyOf(k || '', x), x]));

/* ── settings: fees live in the database and drive the shared rules ── */
const FEE_KEYS = ['commission', 'payLaterExtra', 'mgmtFee', 'advance', 'deposit', 'payLaterSettleDays'];
async function loadSettings() {
  const r = await db.query("SELECT value FROM settings WHERE key='fees'");
  if (r.rows[0]) FEE_KEYS.forEach((k) => { if (typeof r.rows[0].value[k] === 'number') D.FEES[k] = r.rows[0].value[k]; });
  return { fees: Object.assign({}, D.FEES) };
}

/* ── run one domain command inside a serialized transaction ── */
async function runCommand(name, args, user, ip) {
  await loadSettings();   /* fees can change on any instance; always price with the stored ones */
  const out = await db.writeTx(async (c) => {
    const st = new TxStore(c, user, ip); await st.preload(ALL);
    const C = D.Commands(st, { today: today(), user, now: () => new Date().toISOString() });
    if (typeof C[name] !== 'function' || name === 'commitPlan' || name === 'newLead' || name === 'newConsult') throw httpError(404, 'Unknown command');
    const L = (user && user.links) || {};
    /* row-level checks for portal users */
    if (user && user.role === 'Vendor' && name === 'sessionStatus') {
      const s = st.get('sessions').find((x) => x.id === args.id);
      if (!s || s.vendorId !== L.vendorId) throw httpError(403, 'Not your session');
      if (args.status !== 'delivered') throw httpError(403, 'Vendors can only mark sessions delivered');
    }
    if (user && user.role === 'Client') {
      if (name === 'clientChange') { const p = st.get('plans').find((x) => x.id === args.planId); if (!p || p.leadId !== L.leadId) throw httpError(403, 'Not your plan'); }
    }
    const result = C[name](args || {});
    const changes = await st.flush('cmd:' + name);
    return { result, changes };
  });
  if (Object.keys(out.changes).length) events.publish(db.pool, { by: user ? user.name : 'public', what: name, collections: Object.keys(out.changes) });
  return out;
}

/* ── direct edits from an owner module's own screens ── */
async function runSync(body, user, ip) {
  const req = (body && body.changes) || {};
  const cols = Object.keys(req);
  if (!cols.length) return { changes: {} };
  for (const k of cols) {
    if (access.COMMAND_ONLY.has(k)) throw httpError(403, k + ' change only through their actions (payments, payouts, vouchers, filings, action items)');
    if (!(access.WRITE[k] || []).includes(user.role)) throw httpError(403, 'Your role cannot change ' + k);
  }
  const out = await db.writeTx(async (c) => {
    const st = new TxStore(c, user, ip); await st.preload([...new Set(cols.concat(['plans', 'sessions', 'staff']))]);
    const conflicts = [];
    for (const k of cols) {
      const list = st.get(k).slice(), m = by(list, k), ups = req[k].upserts || [], dels = req[k].deletes || [];
      for (const raw of ups) {
        if (!raw || raw.id == null || String(raw.id).length > 80) throw httpError(400, 'Every record needs an id');
        const id = D.keyOf(k, raw), cur = m.get(id); let rec = Object.assign({}, raw); delete rec._v;
        if (!cur && (k === 'plans' || k === 'sessions')) throw httpError(403, 'New ' + k + ' are created through the Care Plan, not edited in');
        if (user.role === 'Vendor') {   /* a vendor edits only its own sessions and the staff on its own plan lines */
          const V = (user.links || {}).vendorId;
          if (k === 'sessions' && (!cur || cur.vendorId !== V)) throw httpError(403, 'Not your session');
          if (k === 'plans') {   /* the vendor sees only its own lines: merge its staff choices into the full plan */
            if (!cur) throw httpError(403, 'Not your plan');
            const mine = new Map((rec.lines || []).map((l) => [l.id, l]));
            rec = Object.assign({}, cur, { lines: cur.lines.map((ln) => { const x = mine.get(ln.id); if (!x || ln.vendor !== V) return ln;
              return Object.assign({}, ln, { staffId: x.staffId === undefined ? ln.staffId : x.staffId, assign: x.assign === undefined ? ln.assign : x.assign }); }) });
          }
        }
        if (cur && raw._v == null) { conflicts.push({ collection: k, id, yours: 'new', current: st.version(k, id) }); continue; }   /* a "new" record whose id someone else just used */
        if (cur && raw._v != null && +raw._v !== st.version(k, id)) { conflicts.push({ collection: k, id, yours: raw._v, current: st.version(k, id) }); continue; }
        if (cur && access.EDITABLE[k]) checkEditable(k, cur, rec, st);
        if (cur) list[list.indexOf(cur)] = rec; else list.push(rec);
        m.set(id, rec);
      }
      for (const id of dels) {
        if (['plans', 'sessions', 'vendors', 'offers', 'staff'].includes(k)) throw httpError(403, k + ' are never deleted — cancel or deactivate instead');
        if (k === 'leads' && st.get('plans').some((p) => p.leadId === id)) throw httpError(403, 'This mother has a care plan and cannot be deleted');
        const i = list.findIndex((x) => D.keyOf(k, x) === String(id)); if (i > -1) list.splice(i, 1);
      }
      st.save(k, list);
    }
    if (conflicts.length) throw httpError(409, 'Someone else changed these records — refresh to see the latest', { conflicts });
    const changes = await st.flush('sync');
    return { changes };
  });
  events.publish(db.pool, { by: user.name, what: 'edit', collections: Object.keys(out.changes) });
  return out;
}
function checkEditable(k, cur, rec, st) {
  const allowed = new Set(access.EDITABLE[k]);
  const keys = new Set(Object.keys(cur).concat(Object.keys(rec)));
  for (const f of keys) if (!allowed.has(f) && JSON.stringify(cur[f]) !== JSON.stringify(rec[f])) throw httpError(403, 'Field "' + f + '" on ' + k + ' is changed only through its action');
  if (k === 'sessions') {
    if (rec.date !== cur.date && (cur.status === 'verified' || cur.status === 'delivered')) throw httpError(403, 'A delivered session cannot be moved');
    const plan = st.get('plans').find((p) => p.id === cur.planId);
    if (rec.date !== cur.date && (!D.isDate(rec.date) || (plan && rec.date < plan.booked))) throw httpError(400, 'A session cannot be dated before its plan was booked');
    if (rec.staffId !== cur.staffId && rec.staffId && !st.get('staff').some((s) => s.id === rec.staffId && s.vendor === cur.vendorId)) throw httpError(400, 'That person does not work for this vendor');
  }
  if (k === 'plans') {
    if (!Array.isArray(rec.lines) || rec.lines.length !== cur.lines.length) throw httpError(403, 'Plan lines are changed only through the Care Plan');
    rec.lines.forEach((ln, i) => {
      const old = cur.lines[i];
      for (const f of new Set(Object.keys(old).concat(Object.keys(ln)))) if (!access.PLAN_LINE_EDITABLE.includes(f) && JSON.stringify(old[f]) !== JSON.stringify(ln[f])) throw httpError(403, 'Plan line field "' + f + '" is changed only through its action');
      if (ln.staffId && ln.staffId !== old.staffId) {
        if (!st.get('staff').some((s) => s.id === ln.staffId && s.vendor === old.vendor && s.sub === old.sub)) throw httpError(400, 'That person is not qualified for this service at this vendor');
        const clash = st.get('plans').some((p) => !p.cancelled && p.lines.some((x) => x.id !== old.id && x.staffId === ln.staffId && x.lockFrom && !(old.lockTo < x.lockFrom || old.lockFrom > x.lockTo)));
        if (clash) throw httpError(409, ln.staffId + ' is already reserved on an overlapping plan line');
      }
    });
  }
}

function router() {
  const r = express.Router();
  /* cross-site request guard: every state-changing call must be JSON from this site (browsers cannot send that cross-site without CORS, which is off) */
  r.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.path.indexOf('/webhooks/') === 0 || req.path === '/auth/logout') return next();
    if (!/^application\/json/i.test(req.get('content-type') || '')) return res.status(415).json({ error: 'Send JSON' });
    const origin = req.get('origin');
    if (origin && origin.replace(/^https?:\/\//, '') !== req.get('host')) return res.status(403).json({ error: 'Cross-site request refused' });
    next();
  });
  const json = express.json({ limit: '2mb' });
  r.use((req, res, next) => (req.path.indexOf('/webhooks/') === 0 ? next() : json(req, res, next)));
  const loginLimit = rateLimit({ windowMs: 15 * 60e3, max: cfg.loginRateLimit, standardHeaders: true, legacyHeaders: false });
  const publicLimit = rateLimit({ windowMs: 15 * 60e3, max: cfg.publicRateLimit, standardHeaders: true, legacyHeaders: false });
  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const ip = (req) => req.ip;

  r.post('/auth/login', loginLimit, wrap(async (req, res) => {
    const u = await auth.login(req.body.email, req.body.password);
    if (!u) { await db.query("INSERT INTO audit_log (action, user_name, ip) VALUES ('login-failed', $1, $2)", [String(req.body.email || '').slice(0, 160), ip(req)]); return res.status(401).json({ error: 'Email or password is not right' }); }
    auth.issue(res, u); await db.query("INSERT INTO audit_log (action, user_id, user_name, ip) VALUES ('login', $1, $2, $3)", [u.id, u.name, ip(req)]);
    res.json({ ok: true, home: access.ROLES[u.role].home });
  }));
  r.post('/auth/logout', (req, res) => { res.clearCookie(auth.COOKIE, { path: '/' }); res.json({ ok: true }); });
  r.get('/me', auth.requireUser, (req, res) => res.json({ user: req.user, home: access.ROLES[req.user.role].home, today: today() }));

  r.post('/cmd/:name', auth.requireUser, wrap(async (req, res) => {
    const name = req.params.name, allowed = access.COMMANDS[name];
    if (!allowed || !allowed.includes(req.user.role)) throw httpError(403, 'Your role cannot do this');
    const out = await runCommand(name, req.body, req.user, ip(req));
    res.json(access.ROLES[req.user.role].portal ? { ok: true, result: out.result } : { ok: true, result: out.result, changes: out.changes });
  }));
  r.post('/public/:name', publicLimit, wrap(async (req, res) => {
    if (!access.PUBLIC_COMMANDS.has(req.params.name)) throw httpError(404, 'Unknown');
    const out = await runCommand(req.params.name, req.body, null, ip(req));
    res.json({ ok: true, result: out.result });
  }));
  r.post('/sync', auth.requireUser, wrap(async (req, res) => res.json(Object.assign({ ok: true }, await runSync(req.body, req.user, ip(req))))));

  r.get('/config', auth.requireUser, wrap(async (req, res) => res.json(await loadSettings())));
  r.put('/config', auth.requireUser, wrap(async (req, res) => {
    if (req.user.role !== 'Super Admin') throw httpError(403, 'Only a Super Admin changes fees');
    const f = Object.assign({}, D.FEES); FEE_KEYS.forEach((k) => { const v = req.body.fees && req.body.fees[k]; if (v != null) { if (typeof v !== 'number' || v < 0 || v > 100) throw httpError(400, k + ' must be 0–100'); f[k] = v; } });
    await db.query("INSERT INTO settings (key, value, updated_by) VALUES ('fees', $1, $2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now(), updated_by=EXCLUDED.updated_by", [JSON.stringify(f), req.user.name]);
    await db.query("INSERT INTO audit_log (action, user_id, user_name, collection, after) VALUES ('config', $1, $2, 'settings', $3)", [req.user.id, req.user.name, JSON.stringify(f)]);
    await loadSettings(); events.publish(db.pool, { by: req.user.name, what: 'config', collections: ['config'] });
    res.json({ ok: true, fees: D.FEES });
  }));

  /* users — Super Admin only */
  const admin = (req, res, next) => (req.user && req.user.role === 'Super Admin' ? next() : res.status(403).json({ error: 'Super Admin only' }));
  r.get('/users', auth.requireUser, admin, wrap(async (req, res) => res.json((await db.query('SELECT id,email,name,role,links,active,created_at,last_login_at FROM users ORDER BY id')).rows)));
  r.post('/users', auth.requireUser, admin, wrap(async (req, res) => {
    const b = req.body || {}; if (!access.ROLES[b.role]) throw httpError(400, 'Unknown role'); if (!/^[^@\s]+@[^@\s]+$/.test(b.email || '')) throw httpError(400, 'Email is invalid');
    const h = await auth.hash(b.password);
    const q = await db.query('INSERT INTO users (email,name,role,password_hash,links) VALUES ($1,$2,$3,$4,$5) RETURNING id', [b.email.trim(), String(b.name || b.email).slice(0, 120), b.role, h, JSON.stringify(b.links || {})]).catch((e) => { if (e.code === '23505') throw httpError(409, 'That email already has an account'); throw e; });
    await db.query("INSERT INTO audit_log (action,user_id,user_name,collection,record_id,after) VALUES ('user:create',$1,$2,'users',$3,$4)", [req.user.id, req.user.name, String(q.rows[0].id), JSON.stringify({ email: b.email, role: b.role, links: b.links || {} })]);
    res.json({ ok: true, id: q.rows[0].id });
  }));
  r.patch('/users/:id', auth.requireUser, admin, wrap(async (req, res) => {
    const b = req.body || {}, id = +req.params.id, sets = [], vals = [];
    if (b.role !== undefined) { if (!access.ROLES[b.role]) throw httpError(400, 'Unknown role'); vals.push(b.role); sets.push('role=$' + vals.length); }
    if (b.name !== undefined) { vals.push(String(b.name).slice(0, 120)); sets.push('name=$' + vals.length); }
    if (b.links !== undefined) { vals.push(JSON.stringify(b.links || {})); sets.push('links=$' + vals.length); }
    if (b.active !== undefined) { vals.push(!!b.active); sets.push('active=$' + vals.length); }
    if (b.password) { vals.push(await auth.hash(b.password)); sets.push('password_hash=$' + vals.length); }
    if (b.password || b.active === false || b.role !== undefined) sets.push('token_version=token_version+1');
    if (!sets.length) throw httpError(400, 'Nothing to change');
    if (id === req.user.id && (b.active === false || (b.role && b.role !== 'Super Admin'))) throw httpError(400, 'You cannot remove your own admin access');
    vals.push(id); await db.query('UPDATE users SET ' + sets.join(',') + ' WHERE id=$' + vals.length, vals); auth.forget(id);
    await db.query("INSERT INTO audit_log (action,user_id,user_name,collection,record_id,after) VALUES ('user:update',$1,$2,'users',$3,$4)", [req.user.id, req.user.name, String(id), JSON.stringify(Object.assign({}, b, { password: b.password ? '***' : undefined }))]);
    res.json({ ok: true });
  }));
  r.get('/audit', auth.requireUser, admin, wrap(async (req, res) => {
    const q = req.query, vals = [], where = [];
    if (q.collection) { vals.push(q.collection); where.push('collection=$' + vals.length); }
    if (q.id) { vals.push(q.id); where.push('record_id=$' + vals.length); }
    const rows = (await db.query('SELECT id,at,user_name,action,collection,record_id,before,after,ip FROM audit_log' + (where.length ? ' WHERE ' + where.join(' AND ') : '') + ' ORDER BY id DESC LIMIT 200', vals)).rows;
    res.json(rows);
  }));

  /* payment gateway / Pay Later provider callback — HMAC-SHA256 of the raw body with PAYMENT_WEBHOOK_SECRET */
  r.post('/webhooks/payments', express.raw({ type: '*/*', limit: '256kb' }), wrap(async (req, res) => {
    if (!cfg.paymentWebhookSecret) throw httpError(503, 'Payment webhook is not configured');
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const sig = String(req.get('X-HAWWA-Signature') || ''), exp = crypto.createHmac('sha256', cfg.paymentWebhookSecret).update(raw).digest('hex');
    if (sig.length !== exp.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(exp))) throw httpError(401, 'Bad signature');
    const ev = JSON.parse(raw.toString('utf8'));
    const sys = { id: null, name: 'payment-gateway', role: 'system' };
    if (ev.type === 'payment.succeeded' && ev.paymentId) await runCommand('recordPayment', { id: ev.paymentId, ref: ev.reference }, sys, ip(req));
    else if (ev.type === 'voucher.paid' && ev.voucherCode) await runCommand('markVoucherPaid', { code: ev.voucherCode, ref: ev.reference }, sys, ip(req));
    else throw httpError(400, 'Unknown event');
    res.json({ ok: true });
  }));

  /* live change notices go to staff only — portal users never learn who changed what */
  r.get('/events', auth.requireUser, (req, res) => (access.ROLES[req.user.role].portal ? res.status(204).end() : events.add(req, res)));

  r.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error('[api]', err);
    res.status(status).json(Object.assign({ error: status >= 500 ? 'Something went wrong — please try again' : err.message }, err.conflicts ? { conflicts: err.conflicts } : {}, err.code ? { code: err.code } : {}));
  });
  return r;
}
module.exports = { router, runCommand, runSync, loadSettings, today };
