/* API integration tests — run against a throwaway PostgreSQL database:
     TEST_DATABASE_URL=postgres://user:pass@host:5432/hawwa_test npm test
   The database is wiped and reseeded with the sample dataset. Never point this at production. */
'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const URL_ = process.env.TEST_DATABASE_URL;
if (!URL_) { test('API tests (skipped: set TEST_DATABASE_URL)', { skip: true }, () => {}); return; }
if (/prod/i.test(URL_)) throw new Error('refusing to run tests against a database whose URL mentions prod');
process.env.DATABASE_URL = URL_; process.env.NODE_ENV = 'test'; process.env.HAWWA_DATE = '2026-08-20'; process.env.DATASET = 'demo';
process.env.SESSION_SECRET = 'test-secret-test-secret-test-secret-123'; process.env.PAYMENT_WEBHOOK_SECRET = 'whsec_test';
process.env.PUBLIC_DIR = process.env.PUBLIC_DIR || require('path').join(__dirname, '../public'); process.env.LOGIN_RATE_LIMIT = '1000'; process.env.PUBLIC_RATE_LIMIT = '1000';
const crypto = require('crypto');
const D = require('../shared/hawwa-domain.js'), SEED = require('../data/seed.json');
const db = require('../src/db'), auth = require('../src/auth'), { TxStore } = require('../src/store');
const migrate = require('../scripts/migrate'), { create } = require('../src/app'), { loadSettings } = require('../src/api');
let base, server;
const PW = 'Str0ng-Passw0rd!';
const jar = {};
async function call(who, method, path, body, headers) {
  const h = Object.assign({ 'content-type': 'application/json' }, headers || {}); if (jar[who]) h.cookie = jar[who];
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body)), redirect: 'manual' });
  const sc = r.headers.get('set-cookie'); if (sc && who) jar[who] = sc.split(';')[0];
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
  return { status: r.status, json: j, text: t, headers: r.headers };
}
const login = (who, email) => call(who, 'POST', '/api/auth/login', { email, password: PW });

test.before(async () => {
  await migrate();
  const w = D.build(SEED, '2026-08-20');
  await db.writeTx(async (c) => { await c.query('DELETE FROM records'); await c.query('DELETE FROM users'); await c.query('DELETE FROM settings');
    const st = new TxStore(c, { name: 'seed' }); await st.preload(Object.keys(w)); Object.keys(w).forEach((k) => st.save(k, w[k])); await st.flush('seed'); });
  const add = async (email, role, links) => db.query('INSERT INTO users (email,name,role,password_hash,links) VALUES ($1,$2,$3,$4,$5)', [email, email.split('@')[0], role, await auth.hash(PW), JSON.stringify(links || {})]);
  await add('admin@t.qa', 'Super Admin'); await add('sales@t.qa', 'Sales & CRM'); await add('fin@t.qa', 'Finance'); await add('ops@t.qa', 'Operations');
  await add('ven@t.qa', 'Vendor', { vendorId: 'VN-01' }); await add('mom@t.qa', 'Client', { leadId: 'LD-134' });
  await loadSettings();
  server = create().listen(0); base = 'http://127.0.0.1:' + server.address().port;
  for (const [w, e] of [['admin', 'admin@t.qa'], ['sales', 'sales@t.qa'], ['fin', 'fin@t.qa'], ['ops', 'ops@t.qa'], ['ven', 'ven@t.qa'], ['mom', 'mom@t.qa']]) assert.equal((await login(w, e)).status, 200, e);
});
test.after(async () => { server && server.close(); await db.pool.end(); });

test('health and sign-in', async () => {
  assert.equal((await call(null, 'GET', '/healthz')).status, 200);
  assert.equal((await call('x', 'POST', '/api/auth/login', { email: 'admin@t.qa', password: 'wrong-password' })).status, 401);
  const me = await call('admin', 'GET', '/api/me'); assert.equal(me.json.user.role, 'Super Admin');
  assert.equal((await call(null, 'GET', '/api/me')).status, 401);
});

test('pages are guarded and carry only the user\'s records', async () => {
  const r = await call(null, 'GET', '/HAWWA_Finance.html'); assert.equal(r.status, 302); assert.match(r.headers.get('location'), /login/);
  const v = await call('ven', 'GET', '/HAWWA_Finance.html'); assert.equal(v.status, 302); assert.match(v.headers.get('location'), /Vendor_Portal/);
  const page = await call('ven', 'GET', '/HAWWA_Vendor_Portal.html'); assert.equal(page.status, 200);
  const boot = JSON.parse(page.text.match(/window\.__HAWWA__=(.*?);<\/script>/)[1]);
  assert.deepEqual(boot.data.vendors.map((x) => x.id), ['VN-01']); assert.equal(boot.data.payments.length, 0);
  assert.ok(boot.data.sessions.every((s) => s.vendorId === 'VN-01'));
  assert.equal(page.headers.get('cache-control'), 'no-store');
  const pub = await call(null, 'GET', '/HAWWA_Consultation_Booking.html'); const pb = JSON.parse(pub.text.match(/window\.__HAWWA__=(.*?);<\/script>/)[1]);
  assert.equal(pb.data.leads.length, 0); assert.ok(pb.data.consults.every((c) => !c.lead && !c.mother));
});

test('booking: lead + consultation, no double booking, validation', async () => {
  const ok = await call(null, 'POST', '/api/public/book', { name: 'T Mother', phone: '+97455000001', date: '2026-08-28', time: '10:00', staff: 'ST-C' });
  assert.equal(ok.status, 200); assert.ok(ok.json.result.lead.id);
  const clash = await call(null, 'POST', '/api/public/book', { name: 'Other', phone: '+97455000002', date: '2026-08-28', time: '10:30', staff: 'ST-C' });
  assert.equal(clash.status, 409); assert.equal(clash.json.code, 'slot_taken');
  assert.equal((await call(null, 'POST', '/api/public/book', { name: 'X', phone: '1', date: '2020-01-01', time: '10:00' })).status, 400);
  assert.equal((await call(null, 'POST', '/api/public/recordPayment', {})).status, 404);
});

test('care plan is priced by the server; money moves only through actions', async () => {
  const lead = (await db.query("SELECT id FROM records WHERE collection='leads' AND data->>'phone'='+97455000001'")).rows[0].id;
  const off = (await db.query("SELECT data FROM records WHERE collection='offers' AND data->>'status'='Live' AND data->>'cat'='massage' LIMIT 1")).rows[0].data;
  const p = await call('sales', 'POST', '/api/cmd/carePlan', { leadId: lead, mode: 'split', code: 'HAWWA10', lines: [{ offerId: off.id, sessions: 5, total: 1 }] });
  assert.equal(p.status, 200, p.text); assert.ok(p.json.result.subtotal > 1); assert.ok(p.json.result.discount > 0);
  assert.equal((await call('sales', 'POST', '/api/cmd/carePlan', { leadId: lead, mode: 'full', code: 'GIFT1000', lines: [{ offerId: off.id, sessions: 5 }] })).status, 400);
  const pays = (await db.query("SELECT id, data FROM records WHERE collection='payments' AND data->>'planId'=$1", [p.json.result.id])).rows;
  assert.equal((await call('sales', 'POST', '/api/sync', { changes: { payments: { upserts: [Object.assign({}, pays[0].data, { status: 'Paid' })] } } })).status, 403);
  assert.equal((await call('sales', 'POST', '/api/cmd/recordPayment', { id: pays[0].id })).status, 403);
  const dep = pays.find((x) => x.data.kind === 'T1-a');
  assert.equal((await call('fin', 'POST', '/api/cmd/recordPayment', { id: dep.id })).status, 200);
  const adv = (await db.query("SELECT data FROM records WHERE collection='vendorPays' AND data->>'planId'=$1 AND data->>'kind'='advance'", [p.json.result.id])).rows;
  assert.ok(adv.every((x) => x.data.status === 'Paid'));
});

test('direct edits: protected fields, versions and conflicts', async () => {
  const r = (await db.query("SELECT data, version FROM records WHERE collection='leads' AND id='LD-110'")).rows[0];
  const ok = await call('sales', 'POST', '/api/sync', { changes: { leads: { upserts: [Object.assign({}, r.data, { note: 'edited', _v: r.version })] } } });
  assert.equal(ok.status, 200, ok.text);
  const stale = await call('sales', 'POST', '/api/sync', { changes: { leads: { upserts: [Object.assign({}, r.data, { note: 'stale', _v: r.version })] } } });
  assert.equal(stale.status, 409);
  const dup = await call('sales', 'POST', '/api/sync', { changes: { leads: { upserts: [Object.assign({}, r.data, { note: 'pretend new' })] } } });
  assert.equal(dup.status, 409, 'a "new" record may not reuse an existing id');
  const plan = (await db.query("SELECT data, version FROM records WHERE collection='plans' LIMIT 1")).rows[0];
  assert.equal((await call('ops', 'POST', '/api/sync', { changes: { plans: { upserts: [Object.assign({}, plan.data, { subtotal: 1, _v: plan.version })] } } })).status, 403);
  assert.equal((await call('sales', 'POST', '/api/sync', { changes: { vendors: { upserts: [{ id: 'VN-01', name: 'x' }] } } })).status, 403);
  assert.equal((await call('ops', 'POST', '/api/sync', { changes: { plans: { deletes: [plan.data.id] } } })).status, 403);
});

test('vendor: own sessions only, delivered only', async () => {
  const mine = (await db.query("SELECT id FROM records WHERE collection='sessions' AND data->>'vendorId'='VN-01' AND data->>'status'='scheduled' AND data->>'date'<='2026-08-20' LIMIT 1")).rows[0];
  const other = (await db.query("SELECT id FROM records WHERE collection='sessions' AND data->>'vendorId'<>'VN-01' AND data->>'status'='scheduled' LIMIT 1")).rows[0];
  if (mine) assert.equal((await call('ven', 'POST', '/api/cmd/sessionStatus', { id: mine.id, status: 'delivered', log: { note: 'All good' } })).status, 200);
  assert.equal((await call('ven', 'POST', '/api/cmd/sessionStatus', { id: other.id, status: 'delivered' })).status, 403);
  assert.equal((await call('ven', 'POST', '/api/cmd/recordPayment', { id: 'INV-101' })).status, 403);
  assert.equal((await call('ven', 'POST', '/api/sync', { changes: { sessions: { upserts: [{ id: other.id, date: '2026-09-01' }] } } })).status, 403);
});

test('mother: only her plan; change request reaches the team', async () => {
  const plan = (await db.query("SELECT id FROM records WHERE collection='plans' AND data->>'leadId'='LD-134'")).rows[0];
  const other = (await db.query("SELECT id FROM records WHERE collection='plans' AND data->>'leadId'<>'LD-134' LIMIT 1")).rows[0];
  assert.equal((await call('mom', 'POST', '/api/cmd/clientChange', { planId: plan.id, text: 'Please move Tuesday' })).status, 200);
  assert.equal((await call('mom', 'POST', '/api/cmd/clientChange', { planId: other.id, text: 'x' })).status, 403);
  assert.equal((await call('mom', 'GET', '/api/users')).status, 403);
});

test('fees: Super Admin only; payment webhook needs a valid signature', async () => {
  assert.equal((await call('fin', 'PUT', '/api/config', { fees: { commission: 20 } })).status, 403);
  assert.equal((await call('admin', 'PUT', '/api/config', { fees: { commission: 500 } })).status, 400);
  const pay = (await db.query("SELECT id FROM records WHERE collection='payments' AND data->>'status'='Due' LIMIT 1")).rows[0];
  const body = JSON.stringify({ type: 'payment.succeeded', paymentId: pay.id, reference: 'PG-1' });
  assert.equal((await call(null, 'POST', '/api/webhooks/payments', body, { 'X-HAWWA-Signature': 'bad' })).status, 401);
  const sig = crypto.createHmac('sha256', 'whsec_test').update(body).digest('hex');
  assert.equal((await call(null, 'POST', '/api/webhooks/payments', body, { 'X-HAWWA-Signature': sig })).status, 200);
  assert.equal((await db.query("SELECT data->>'status' s FROM records WHERE collection='payments' AND id=$1", [pay.id])).rows[0].s, 'Paid');
});

test('users: admin creates, disables; disabled sign-in is refused; every change is audited', async () => {
  const c = await call('admin', 'POST', '/api/users', { email: 'new@t.qa', name: 'New', role: 'Finance', password: 'short' });
  assert.equal(c.status, 400);
  const ok = await call('admin', 'POST', '/api/users', { email: 'new@t.qa', name: 'New', role: 'Finance', password: PW }); assert.equal(ok.status, 200);
  assert.equal((await login('new', 'new@t.qa')).status, 200);
  assert.equal((await call('admin', 'PATCH', '/api/users/' + ok.json.id, { active: false })).status, 200);
  assert.equal((await call('new', 'GET', '/api/me')).status, 401, 'a disabled account is signed out at once');
  const audit = await call('admin', 'GET', '/api/audit'); assert.ok(audit.json.length > 5);
});

test('the database still passes every business rule', async () => {
  const rows = (await db.query('SELECT collection, data FROM records')).rows, w = {};
  D.COLLECTIONS.forEach((k) => { w[k] = []; }); rows.forEach((r) => { (w[r.collection] = w[r.collection] || []).push(r.data); });
  const check = require('./rules/run-rules.js');
  const r = check(w, D, '2026-08-20'); assert.deepEqual(r.issues, {}, JSON.stringify(r.issues).slice(0, 500));
});

test('cross-site form posts are refused', async () => {
  const r = await fetch(base + '/api/cmd/recordPayment', { method: 'POST', headers: { 'content-type': 'text/plain', cookie: jar.fin }, body: '{"id":"INV-101"}' });
  assert.equal(r.status, 415);
  const o = await call('fin', 'POST', '/api/cmd/recordPayment', { id: 'INV-101' }, { origin: 'https://evil.example' });
  assert.equal(o.status, 403);
});
