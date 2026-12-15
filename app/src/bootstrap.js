/* The data a page receives, per user. Staff see the full dataset; portal users see only their own records;
   public pages see only what they need (free consultation slots). */
'use strict';
const D = require('../shared/hawwa-domain.js');
const { loadAll } = require('./store');
const access = require('./access');
const ALL = D.COLLECTIONS.concat(['expenses', 'employees']);
const pickF = (o, f) => { const r = {}; f.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };

async function forUser(db, user, page) {
  if (!user) return forPublic(db, page);
  const role = user.role, L = user.links || {};
  if (!access.ROLES[role].portal) return loadAll(db, ALL);
  const w = await loadAll(db, ALL), out = {}; ALL.forEach((k) => { out[k] = []; });
  out.cats = w.cats; out.subs = w.subs; out.nodes = w.nodes; out.afftiers = w.afftiers;
  if (role === 'Vendor') {
    const V = L.vendorId;
    out.vendors = w.vendors.filter((v) => v.id === V); out.offers = w.offers.filter((o) => o.vendor === V); out.staff = w.staff.filter((s) => s.vendor === V);
    out.plans = w.plans.filter((p) => p.lines.some((x) => x.vendor === V)).map((p) => {
      const lines = p.lines.filter((x) => x.vendor === V), sub = lines.reduce((a, x) => a + x.total, 0);
      return Object.assign(pickF(p, ['id', 'leadId', 'booked', 'mode', 'due', 'birth', 'cancelled', 'state', 'status', 'starts', 'ends', '_v']), { lines, subtotal: sub, payout: lines.reduce((a, x) => a + D.vendorCost(x, p.mode), 0) });
    });
    const mine = new Set(out.plans.map((p) => p.leadId));
    out.leads = w.leads.filter((l) => mine.has(l.id)).map((l) => pickF(l, ['id', 'name', 'area', 'region', 'phone', 'due', 'birth', 'created', 'node', 'sourceRef', '_v']));
    out.sessions = w.sessions.filter((s) => s.vendorId === V); out.vendorPays = w.vendorPays.filter((v) => v.vendor === V);
  } else if (role === 'Client') {
    const M = L.leadId;
    out.leads = w.leads.filter((l) => l.id === M); out.plans = w.plans.filter((p) => p.leadId === M); out.sessions = w.sessions.filter((s) => s.clientId === M);
    out.payments = w.payments.filter((p) => p.leadId === M); out.consults = w.consults.filter((c) => c.lead === M);
    out.tickets = w.tickets.filter((t) => t.lead === M); out.feedback = w.feedback.filter((f) => f.lead === M);
    const vs = new Set(), st = new Set(); out.plans.forEach((p) => p.lines.forEach((x) => { vs.add(x.vendor); if (x.staffId) st.add(x.staffId); }));
    out.vendors = w.vendors.filter((v) => vs.has(v.id)).map((v) => pickF(v, ['id', 'name', 'rating', 'areas', 'desc', 'since']));
    out.staff = w.staff.filter((s) => st.has(s.id)).map((s) => pickF(s, ['id', 'name', 'vendor', 'cat', 'sub', 'nat', 'langs', 'years', 'rating', 'verified']));
    out.offers = w.offers.filter((o) => o.status === 'Live');
  } else if (role === 'Affiliate' || role === 'Partner') {
    const A = L.affiliateId, me = w.affiliates.find((a) => a.id === A);
    out.affiliates = me ? [me] : [];
    out.referrals = w.referrals.filter((r) => r.aff === A);
    const ids = new Set(out.referrals.map((r) => r.lead)); if (me) w.leads.forEach((l) => { if (l.sourceRef === me.code || l.sourceRef === A) ids.add(l.id); });
    out.leads = w.leads.filter((l) => ids.has(l.id)).map((l) => pickF(l, ['id', 'name', 'created', 'status', 'sourceRef', 'value']));
    out.plans = w.plans.filter((p) => ids.has(p.leadId)).map((p) => Object.assign(pickF(p, ['id', 'leadId', 'booked', 'state', 'cancelled', 'clientPays']), { lines: p.lines.map((x) => pickF(x, ['id', 'sub', 'cat'])) }));
    const pids = new Set(out.plans.map((p) => p.id));
    out.sessions = w.sessions.filter((s) => pids.has(s.planId)).map((s) => pickF(s, ['id', 'planId', 'lineId', 'status', 'date']));
    out.consults = w.consults.filter((c) => ids.has(c.lead)).map((c) => pickF(c, ['id', 'lead', 'date', 'status']));
    out.payouts = w.payouts.filter((p) => p.aff === A);
  }
  return out;
}
async function forPublic(db, page) {
  const out = {}; ALL.forEach((k) => { out[k] = []; });
  if (page === 'HAWWA_Consultation_Booking.html') {
    const r = await db.query("SELECT data FROM records WHERE collection='consults' AND data->>'date' >= to_char(now() - interval '1 day','YYYY-MM-DD')");
    out.consults = r.rows.map((x, i) => ({ id: 'slot-' + i, date: x.data.date, time: x.data.time, staff: x.data.staff, mins: x.data.mins, status: x.data.status }));
  }
  return out;
}
module.exports = { forUser, ALL };
