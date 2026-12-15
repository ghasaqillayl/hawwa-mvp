// Unit tests for the HAWWA business rules (node --test).
const test = require('node:test'), assert = require('node:assert/strict');
const D = require('../shared/hawwa-domain.js'), SEED = require('../data/seed.json'), check = require('./rules/run-rules.js');
const TODAY = '2026-12-13';
function memStore(w) { const evts = []; return { w, evts, get: k => w[k] || [], save: (k, l, e) => { w[k] = l; evts.push(e); } }; }
function fresh() { const w = D.build(SEED, TODAY); const s = memStore(w); return { w, s, C: D.Commands(s, { today: TODAY, user: { name: 'Test' }, now: () => TODAY + 'T09:00:00Z' }) }; }
const noIssues = (w) => { const r = check(w, D, TODAY); assert.deepEqual(r.issues, {}, JSON.stringify(r.issues).slice(0, 600)); };

test('pricing follows the Services Management rule', () => {
  const sub = { bases: ['day', 'd15', 'd30'] }, o = { price: 290, ph: { 6: 230, 8: 290, 12: 390 }, d15: 5, d30: 10 };
  assert.equal(D.amountFor(o, sub, 8, 'day'), 290);
  assert.equal(D.amountFor(o, sub, 8, 'd15'), Math.round(290 * 15 * 0.95));
  assert.equal(D.amountFor(o, sub, 12, 'd30'), Math.round(390 * 30 * 0.90));
  assert.deepEqual(D.priceLine(o, sub, 8, 15), { basis: 'd15', qty: 1, unit: 4133, sessions: 15 });
  assert.deepEqual(D.priceLine(o, sub, 8, 12), { basis: 'day', qty: 12, unit: 290, sessions: 12 });
  const meals = { bases: ['plan14', 'plan30', 'day'] }, m = { price: 240, d15: 5, d30: 10 };
  assert.equal(D.priceLine(m, meals, null, 14).unit, Math.round(240 * 14 * 0.95));   // not one day's price
  const pack = { bases: ['pk6'] }, pk = { price: 1450 };
  assert.deepEqual(D.priceLine(pk, pack, null, 6), { basis: 'pk6', qty: 1, unit: 1450, sessions: 6 });
});
test('fees: 12% commission (15% Pay Later), 3% fee, promo funded by HAWWA', () => {
  const a = D.split(10000, 'split', 0); assert.equal(a.commission, 1200); assert.equal(a.mgmt, 300); assert.equal(a.clientPays, 10300); assert.equal(a.earns, 1500);
  const b = D.split(10000, 'later', 0); assert.equal(b.commission, 1500); assert.equal(b.payout, 8500);
  const c = D.split(10000, 'full', 1000); assert.equal(c.net, 9000); assert.equal(c.mgmt, 270); assert.equal(c.clientPays, 9270); assert.equal(c.payout, 8800); assert.equal(c.earns, 1200 + 270 - 1000);
});
test('demo dataset passes every rule on any date', () => { for (const d of ['2026-08-20', TODAY, '2027-06-30']) { const w = D.build(SEED, d); const r = check(w, D, d); assert.deepEqual(r.issues, {}); } });
test('base dataset is empty of people and money', () => { const b = D.buildBase(SEED); for (const k of ['leads', 'plans', 'sessions', 'payments', 'vendors', 'staff']) assert.equal(b[k].length, 0); assert.ok(b.cats.length === 8 && b.subs.length > 40); });

test('booking → lead + consultation + referral; diary blocks double booking', () => {
  const { w, C } = fresh(); const aff = w.affiliates[0];
  const r = C.book({ name: 'Zainab Test', phone: '+97455000111', email: 'z@test.qa', date: '2026-12-20', time: '10:00', staff: 'ST-A', src: 'affiliate', ref: aff.code, mins: 45 });
  const l = w.leads.find(x => x.id === r.lead.id); assert.equal(l.status, 1); assert.equal(l.node, aff.node);
  assert.ok(w.consults.find(c => c.id === r.consult.id && c.status === 'Scheduled'));
  assert.ok(w.referrals.find(x => x.lead === l.id && x.aff === aff.id));
  assert.throws(() => C.book({ name: 'Other', phone: '+97455000999', date: '2026-12-20', time: '10:30', staff: 'ST-A' }), /taken/);
  assert.throws(() => C.book({ name: 'Past', phone: '1', date: '2026-01-01', time: '10:00' }), /past/);
  // same mother again → matched, not duplicated
  C.book({ name: 'Zainab Test', phone: '+97455000111', date: '2026-12-22', time: '11:00', staff: 'ST-A' });
  assert.equal(w.leads.filter(x => x.phone === '+97455000111').length, 1);
  noIssues(w);
});
test('care plan: priced on the server, promo applied, attended consult recorded, rules hold', () => {
  const { w, C } = fresh();
  const r = C.book({ name: 'Plan Mother', phone: '+97455000222', date: '2026-12-16', time: '09:00', staff: 'ST-A' });
  const off = w.offers.find(o => o.sub === 'ct_lo_day' && o.status === 'Live');
  const p = C.carePlan({ leadId: r.lead.id, mode: 'split', code: 'HAWWA10', lines: [{ offerId: off.id, hours: 8, sessions: 15, staffId: null }] });
  const expected = D.amountFor(off, w.subs.find(s => s.id === off.sub), 8, 'd15');
  assert.equal(p.subtotal, expected); assert.equal(p.discount, Math.round(expected * 0.1)); assert.equal(p.state, 'prebooked');
  assert.ok(w.consults.some(c => c.lead === r.lead.id && c.status === 'Attended'));
  assert.ok(w.sessions.filter(s => s.planId === p.id).every(s => s.status === 'held'));
  assert.equal(w.leads.find(x => x.id === r.lead.id).status, 4);
  assert.throws(() => C.carePlan({ leadId: r.lead.id, mode: 'full', code: 'GIFT1000', lines: [{ offerId: off.id, sessions: 5 }] }), /not valid/);
  assert.throws(() => C.carePlan({ leadId: r.lead.id, mode: 'full', lines: [{ offerId: 'OF-NOPE', sessions: 5 }] }), /not available/);
  noIssues(w);
});
test('gift voucher redeems only after payment, and only its balance', () => {
  const { w, C } = fresh();
  const g = C.gift({ amount: 1000, to: { name: 'Gift Mother', mobile: '+97455000333' }, from: [{ name: 'Reem' }] });
  const lead = w.leads.find(l => l.sourceRef === g.code);
  const off = w.offers.find(o => o.sub === 'ms_full');
  assert.throws(() => C.carePlan({ leadId: lead.id, mode: 'full', code: g.code, lines: [{ offerId: off.id, sessions: 3 }] }), /not valid/);
  C.markVoucherPaid({ code: g.code, ref: 'PAY-1' });
  const p = C.carePlan({ leadId: lead.id, mode: 'full', code: g.code, lines: [{ offerId: off.id, sessions: 3 }] });
  const v = w.vouchers.find(x => x.code === g.code);
  assert.equal(p.gift, Math.min(1000, Math.round(p.net + Math.round(p.mgmt)))); assert.equal(v.balance, 1000 - p.gift);
  noIssues(w);
});
test('payments, session lifecycle, birth confirmation, vendor settlement', () => {
  const { w, C } = fresh();
  const r = C.book({ name: 'Cycle Mother', phone: '+97455000444', date: '2026-12-14', time: '12:00', staff: 'ST-A' });
  const off = w.offers.find(o => o.sub === 'ms_full');
  const p = C.carePlan({ leadId: r.lead.id, mode: 'draft', lines: [{ offerId: off.id, sessions: 3 }] });
  assert.equal(p.state, 'awaiting');
  assert.ok(w.vendorPays.filter(v => v.planId === p.id && v.kind === 'advance').every(v => v.status !== 'Paid'));
  const dep = w.payments.find(x => x.planId === p.id && x.kind === 'T1-a'); C.recordPayment({ id: dep.id });
  assert.equal(w.plans.find(x => x.id === p.id).state, 'prebooked');
  assert.ok(w.vendorPays.filter(v => v.planId === p.id && v.kind === 'advance').every(v => v.status === 'Paid'));
  C.confirmBirth({ leadId: r.lead.id, birth: '2026-12-12' });
  const ss = w.sessions.filter(s => s.planId === p.id); assert.ok(ss.every(s => s.status === 'scheduled' && s.date > TODAY));
  assert.throws(() => C.sessionStatus({ id: ss[0].id, status: 'delivered' }), /future/);
  assert.throws(() => C.sessionStatus({ id: ss[0].id, status: 'verified' }), /cannot become/);
  const res = C.settleLine({ lineId: ss[0].lineId }); assert.equal(res.paid.length, 0);   // balance not due before verification
  noIssues(w);
});
test('cancel: no delivered sessions, open money cancelled', () => {
  const { w, C } = fresh();
  const p = w.plans.find(x => x.state === 'prebooked');
  C.cancelPlan({ id: p.id, reason: 'test' });
  const q = w.plans.find(x => x.id === p.id); assert.equal(q.state, 'cancelled');
  assert.equal(w.sessions.filter(s => s.planId === p.id).length, 0);
  assert.ok(w.payments.filter(x => x.planId === p.id).every(x => x.status === 'Paid' || x.status === 'Cancelled'));
  const active = w.plans.find(x => x.state === 'active');
  assert.throws(() => C.cancelPlan({ id: active.id }), /already delivered/);
});
test('vendor filing → approval creates a vendor with Live offers', () => {
  const { w, C } = fresh();
  const f = C.fileVendor({ family: 'Lactation Support', submission: { company: { name: 'Milk Moments Qatar', email: 'a@mm.qa' } } });
  const r = C.decideFiling({ id: f.id, approve: true });
  assert.ok(w.vendors.find(v => v.id === r.vendor && v.name === 'Milk Moments Qatar'));
  assert.ok(r.offers.length > 0 && r.offers.every(id => w.offers.find(o => o.id === id && o.status === 'Live' && o.vendor === r.vendor)));
  assert.throws(() => C.decideFiling({ id: f.id, approve: true }), /already decided/);
  noIssues(w);
});

test('vendor balance waits for its 10 days after the last verified session', () => {
  const { w, C } = fresh();
  const p = w.plans.find((x) => !x.cancelled && x.birth && x.state === 'active' && w.sessions.some((s) => s.planId === x.id && s.date > TODAY));
  const ln = p.lines[0], ss = w.sessions.filter((s) => s.lineId === ln.id);
  // pretend every session already happened yesterday-ish and was verified
  w.sessions = w.sessions.map((s) => (s.lineId === ln.id ? Object.assign({}, s, { status: 'verified', date: D.addD(TODAY, -2) }) : s));
  w.vendorPays = w.vendorPays.map((v) => (v.lineId === ln.id && v.kind === 'balance' ? Object.assign({}, v, { status: 'Due', due: D.addD(TODAY, 8) }) : v));
  assert.deepEqual(C.settleLine({ lineId: ln.id }).paid.filter((x) => x.kind === 'balance'), [], 'balance must not be paid before its due date');
  w.vendorPays = w.vendorPays.map((v) => (v.lineId === ln.id && v.kind === 'balance' ? Object.assign({}, v, { due: TODAY }) : v));
  assert.equal(C.settleLine({ lineId: ln.id }).paid.filter((x) => x.kind === 'balance').length, 1);
  assert.ok(ss.length);
});

test('daily rollover completes finished plans and marks late payments overdue', () => {
  const { w, s } = fresh();
  const later = D.addD(TODAY, 400);
  const C2 = D.Commands(s, { today: later, user: { name: 'rollover' } });
  const r = C2.rollover();
  assert.ok(r.plans > 0, 'some plans complete a year later');
  const open = w.plans.filter((p) => !p.cancelled && p.birth && p.status !== 'Completed');
  assert.equal(open.filter((p) => w.sessions.filter((x) => x.planId === p.id).every((x) => x.date < later)).length, 0);
  assert.equal(w.payments.filter((x) => x.status === 'Due' && x.due < later).length, 0);
  assert.deepEqual(C2.rollover(), { plans: 0, payments: 0 }, 'running it twice changes nothing');
});

test('a vendor session log is kept with the delivered session', () => {
  const { w, C } = fresh();
  const sx = w.sessions.find((x) => x.status === 'scheduled' && x.date <= TODAY);
  C.sessionStatus({ id: sx.id, status: 'delivered', log: { note: 'Good latch', timeIn: '09:00', timeOut: '10:00' } });
  assert.equal(w.sessions.find((x) => x.id === sx.id).log.note, 'Good latch');
  assert.throws(() => C.sessionStatus({ id: w.sessions.find((x) => x.status === 'scheduled' && x.date <= TODAY && x.id !== sx.id).id, status: 'delivered', log: { note: 'x'.repeat(30000) } }), /too long/);
});
