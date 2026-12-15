/* ═════════════ PROJECTIONS — one shared record, shown in each module's own shape ═════════════ */
(function (g) {
  'use strict';
  var HW = g.HW, H = g.Hawwa;
  var T = HW.TODAY, addD = HW.addD, diff = HW.diff, by = HW.by, clone = HW.clone;
  var memo = {};
  function W(k) { return HW.get(k); }
  function idx(k) { return memo['i:' + k] || (memo['i:' + k] = by(W(k))); }
  function lead(id) { return idx('leads')[id] || null; }
  function vendor(id) { return idx('vendors')[id] || null; }
  function sub(id) { return idx('subs')[id] || null; }
  function staff(id) { return idx('staff')[id] || null; }
  function catName(k) { var c = W('cats').filter(function (x) { return x.id === k; })[0]; return c ? c.name : k; }
  function linesAll() { if (memo.lines) return memo.lines; var out = []; W('plans').forEach(function (p) { p.lines.forEach(function (l) { out.push(Object.assign({ plan: p }, l)); }); }); return (memo.lines = out); }
  function sessOfLine(id) { if (!memo.sbl) memo.sbl = HW.groupBy(W('sessions'), 'lineId'); return memo.sbl[id] || []; }
  function sessOfPlan(id) { if (!memo.sbp) memo.sbp = HW.groupBy(W('sessions'), 'planId'); return memo.sbp[id] || []; }
  function payOfPlan(id) { if (!memo.pbp) memo.pbp = HW.groupBy(W('payments'), 'planId'); return memo.pbp[id] || []; }
  function vendorCats(vid) { var s = {}; W('offers').forEach(function (o) { if (o.vendor === vid) s[o.cat] = 1; }); return Object.keys(s); }
  function nodeName(id) { var n = W('nodes').filter(function (x) { return x.id === id; })[0]; return n ? n.name : (id || '—'); }
  function nodePath(id) { var out = [], m = by(W('nodes')), n = m[id]; while (n) { out.unshift(n.name); n = m[n.parent]; } return out.join(' › ') || id; }
  function done(s) { return s.status === 'verified' || s.status === 'delivered'; }
  function monthOf(d) { return String(d).slice(0, 7); }
  var WIN = { caregiving: '08:00–20:00', household: '09:00–15:00', meals: '06:00–07:00', massage: '10:00–11:00', lactation: '14:00–15:00', movement: '17:00–18:00', emotional: '16:00–17:00', relaxation: '18:00–19:00' };
  function winOf(s) { if (/night/i.test(s.name)) return '20:00–08:00'; if (/live-in/i.test(s.name)) return '00:00–23:59'; return WIN[s.cat] || '10:00–11:00'; }
  var HUE = ['#6E75FF', '#C4657E', '#8FB56B', '#E4A6B7', '#7FB0EE', '#C08A2E', '#9A96DE', '#E4C579'];
  var CATHUE = { caregiving: '#6E75FF', massage: '#E4A6B7', lactation: '#7FB0EE', meals: '#8FB56B', household: '#E4C579', movement: '#9A96DE', emotional: '#B9B7EC', relaxation: '#C3C6FF' };

  /* ── module name → projection(seed) ── */
  var P = {};

  /* CRM — owner of mothers; its arrays ARE the shared records */
  P['crm.LEADS'] = function () { return W('leads').map(function (l) { return Object.assign({}, l, { value: l.value || 0 }); }); };
  P['crm.CONSULTS'] = function () { return clone(W('consults')); };
  P['crm.REFERRALS'] = function () { return clone(W('referrals')); };
  P['crm.TICKETS'] = function () { return clone(W('tickets')); };
  P['crm.FEEDBACK'] = function () { return clone(W('feedback')); };
  P['crm.PARTNERS'] = function () { return clone(W('partners')); };
  P['crm.AFFILIATES'] = function () { return clone(W('affiliates')); };
  P['crm.PAYOUTS'] = function () { return clone(W('payouts')); };
  P['crm.VENDORS'] = function () { return W('vendors').map(function (v) { return v.name; }); };
  P['crm.CUSTOMERS'] = function (seed) {
    var out = {}, pr0 = W('profiles'), prof = Array.isArray(pr0) ? ((pr0[0] || {}).data || {}) : (pr0 || {});
    W('plans').forEach(function (p) {
      var l = lead(p.leadId); if (!l) return;
      var base = prof[l.id] ? clone(prof[l.id]) : {};
      var ss = sessOfPlan(p.id), dn = ss.filter(done).length, pays = payOfPlan(p.id);
      var t1 = pays.filter(function (x) { return x.kind.indexOf('T1') === 0; });
      var allPaid = t1.length && t1.every(function (x) { return x.status === 'Paid'; });
      var stage = p.state === 'cancelled' ? 5 : p.state === 'completed' ? 9 : (dn > 0 ? 8 : p.state === 'active' ? 7 : p.state === 'prebooked' ? 6 : 5);
      var cons = W('consults').filter(function (c) { return c.lead === l.id; });
      var c0 = cons[0] ? cons[0].date : addD(l.created, 3), firstS = ss.filter(done)[0];
      var ts = [l.created, addD(l.created, 1), c0, c0, c0, p.booked, stage >= 6 ? p.booked : '', stage >= 7 ? (p.birth || '') : '', stage >= 8 && firstS ? firstS.date : '', stage >= 9 ? p.ends : '', ''];
      var pay = { full: 'Paid in full', split: 'Split 30/70', later: 'PayLater' }[p.mode];
      out[l.id] = Object.assign({ segs: [], comm: 'WhatsApp', nationality: '—', language: 'English', notes: [], feedback: [], complaints: [], healthWhy: [], nextAction: '' }, base, {
        stage: stage, pay: pay, balance: allPaid ? 'Paid' : (pays.some(function (x) { return x.status === 'Overdue'; }) ? 'Overdue' : 'Due'),
        health: base.health || (p.state === 'cancelled' ? 30 : allPaid ? 86 : 64), ts: ts,
        segs: base.segs && base.segs.length ? base.segs : [p.state === 'active' ? 'Active' : p.state === 'completed' ? 'Rebooking Eligible' : 'New'],
        services: p.lines.map(function (x) { return (sub(x.sub) || {}).name + ' — ' + x.sessions + ' sessions'; }),
        email: l.email, area: l.area || l.region, rm: l.owner,
        birth: { due: p.due, confirmed: p.birth || '', type: (base.birth && base.birth.type) || '', note: (base.birth && base.birth.note) || '' },
        carePlan: { id: p.id, status: p.state === 'cancelled' ? 'Cancelled' : p.state === 'awaiting' ? 'Awaiting payment' : 'Confirmed', draft: p.booked, confirmed: p.state === 'awaiting' ? '' : p.booked,
          items: p.lines.map(function (x) { var v = vendor(x.vendor) || {}; return { s: (sub(x.sub) || {}).name, sessions: x.sessions, done: sessOfLine(x.id).filter(done).length, vendor: v.name + ' (' + v.id + ')' }; }) },
        payments: pays.map(function (x) { return { id: x.id, label: x.label, amount: x.amount, due: x.due, paid: x.paid, method: x.method, status: x.status }; }),
        consults: cons.map(function (c) { return { date: c.date, type: c.type, with: c.staff === 'ST-A' ? 'Dr. Aisha Rahman' : c.staff, outcome: c.outcome || c.status }; }),
        complaints: W('tickets').filter(function (t) { return t.lead === l.id; }).map(function (t) { return { id: t.id, date: t.opened, category: t.category, status: t.status }; })
      });
    });
    return out;
  };

  /* Services Management — owner of supply; consumer of plans */
  ['VENDORS', 'OFFERS', 'STAFF', 'SUBS', 'CATS'].forEach(function (k) { P['svc.' + k] = function () { return clone(W(k.toLowerCase())); }; });
  P['svc.PLANS'] = function () {
    return W('plans').map(function (p) {
      var l = lead(p.leadId) || {};
      return { id: p.id, leadId: p.leadId, client: l.name, area: l.area || l.region, booked: p.booked, starts: p.starts, status: p.status, mode: p.mode,
        lines: p.lines.map(function (x) { return { id: x.id, sub: x.sub, cat: x.cat, vendor: x.vendor, qty: x.qty, unit: x.unit, total: x.total, sessions: x.sessions, staffId: x.staffId }; }),
        subtotal: p.subtotal, clientPays: p.clientPays, commission: p.commission, mgmt: p.mgmt, payout: p.payout, earns: p.earns };
    });
  };
  HW.svcPlanState = function (PLANS) {   /* replaces Services' random state with the plan's real state */
    var m = by(W('plans'));
    PLANS.forEach(function (sp) {
      var p = m[sp.id]; if (!p) return;
      var pays = payOfPlan(p.id), dep = pays.filter(function (x) { return x.kind === 'T1-a' || x.kind === 'T1'; })[0];
      sp.state = p.state; sp.depositPaid = !!(dep && dep.status === 'Paid');
      sp.daysToStart = diff(T, p.starts);
      sp.requestedOn = p.state === 'awaiting' ? p.booked : null; sp.activatedOn = p.state === 'active' || p.state === 'completed' ? (p.birth || p.starts) : null;
      sp.deposit = Math.round(p.subtotal * 0.3); sp.balance = Math.round(p.clientPays - sp.deposit);
      sp.dueWeek = !p.birth && diff(T, p.due) >= 0 && diff(T, p.due) <= 7;
    });
  };

  /* Care Plan — catalogue vendors & staff are the shared vendors & staff */
  var CPMAP = {
    caregiving: { day: 'ct_lo_day', night: 'ct_lo_night', traditional: 'cg_trad', livein: 'ct_li_full', mat_day: 'cg_nurse_day', mat_night: 'cg_nurse_night', newborn_nurse: 'cg_nurse_day', csection: 'cg_nurse_day', midwife: 'cg_nurse_day', li_nurse: 'ct_li_full', nanny_training: 'ct_lo_day', caretaker_training: 'ct_lo_day' },
    household: { clean: 'hh_clean_v', cook: 'hh_cook', cooksupport: 'hh_cooksupport', nanny: 'hh_nanny', li_clean: 'hh_livein', li_cook: 'hh_livein', li_nanny: 'hh_livein', hk_training: 'hh_cook', cook_training: 'hh_cook' },
    meals: { fullday: 'ml_fullday', lunchdin: 'ml_lunchdin', single: 'ml_lunchdin', soups: 'ml_soups', snacks: 'ml_soups', alacarte: 'ml_family', hw_fullday: 'ml_hawwa', hw_lunchdin: 'ml_hawwa', hw_soups: 'ml_hawwa', hw_lact: 'ml_hawwa', hw_ante: 'ml_hawwa' },
    lactation: { initial: 'lc_single', followup: 'lc_single', pumping: 'lc_single', work: 'lc_single', weaning: 'lc_single', education: 'lc_class', cl_assess: 'lc_clinical', tongue: 'lc_clinical', mastitis: 'lc_clinical', weight: 'lc_clinical', nicu: 'lc_clinical' },
    massage: { general: 'ms_full', swedish: 'ms_full', thai: 'ms_back', ayurvedic: 'ms_abdo', traditional: 'ms_abdo', compress: 'ms_abdo', binding: 'ms_binding', moroccan: 'ms_hammam', turkish: 'ms_hammam', steam: 'ms_hammam', infant: 'ms_full' },
    movement: { assess: 'mv_1to1', pilates_mat: 'mv_1to1', pilates_ref: 'mv_1to1', yoga: 'mv_class', strength: 'mv_class', mobility: 'mv_1to1', mumbaby: 'mv_class', walk: 'mv_class', physio_assess: 'mv_clinical', pelvic: 'mv_clinical', diastasis: 'mv_clinical', scar: 'mv_clinical', running: 'mv_clinical', pgp: 'mv_clinical' },
    wellbeing: { assess: 'ew_initial', followup: 'ew_follow', standalone: 'ew_follow', class: 'ew_group', couples: 'ew_follow', work: 'ew_follow', cl_assess: 'ew_clinical', cbt: 'ew_clinical', trauma: 'ew_clinical', anxiety: 'ew_clinical', grief: 'ew_clinical' },
    relaxation: { assess: 'rx_breath', breath: 'rx_breath', bodyscan: 'rx_body', visual: 'rx_body', sleep: 'rx_sleep', restore: 'rx_body', cl_breath: 'rx_breath', cl_pelvic: 'rx_body', mbct: 'rx_sleep', cl_anx: 'rx_breath' }
  };
  var CPCAT = { wellbeing: 'emotional' };
  HW.cpCat = function (k) { return CPCAT[k] || k; };
  HW.cpSub = function (cpCat, sel, fallbackFormat) {
    var m = CPMAP[cpCat] || {}, s = m[sel && sel.svc];
    if (cpCat === 'household' && s === 'hh_clean_v' && sel && sel.format === 'client') s = 'hh_clean_c';
    if (!s) { var first = W('subs').filter(function (x) { return x.cat === HW.cpCat(cpCat); })[0]; s = first && first.id; }
    return s;
  };
  HW.cpCatalogue = function (CATS_ALL) {
    Object.keys(CATS_ALL).forEach(function (k) {
      var C = CATS_ALL[k], cat = HW.cpCat(k), tmpl = C.vendors || []; if (!tmpl.length) return;
      var vs = W('vendors').filter(function (v) { return vendorCats(v.id).indexOf(cat) > -1 && /approved|live/i.test(v.status || 'Approved'); });
      if (!vs.length) return;
      var prices = function (vid) { var o = W('offers').filter(function (x) { return x.vendor === vid && x.cat === cat; }); return o.length ? o.reduce(function (a, x) { return a + x.price; }, 0) / o.length : 0; };
      var avg = vs.reduce(function (a, v) { return a + prices(v.id); }, 0) / vs.length || 1;
      C.vendors = vs.map(function (v, i) {
        var t = clone(tmpl[i % tmpl.length]);
        return Object.assign(t, { id: v.id, name: v.name, ini: v.name.split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase(),
          rating: Math.round(v.rating * 10) / 10, reviews: v.clients || t.reviews, placements: v.clients || t.placements, areas: v.areas || t.areas,
          since: +(String(v.since || '2020').slice(0, 4)), cr: v.cr || t.cr, payLater: !!v.payLater, px: Math.round((t.px || 1) * (prices(v.id) / avg) * 100) / 100 || t.px });
      });
    });
  };
  HW.cpStaff = function (CAT, STAFF, VENDORS) {   /* swap generated people for the vendor's real staff */
    var cat = HW.cpCat(CAT.id), byV = {};
    W('staff').forEach(function (s) { if (s.cat === cat) { var k = s.vendor; (byV[k] = byV[k] || {}); byV[k][s.name] = s; } });
    var used = {};
    STAFF.forEach(function (s) {
      var pool = byV[s.v] ? Object.keys(byV[s.v]).map(function (n) { return byV[s.v][n]; }) : [];
      used[s.v] = used[s.v] || 0; var c = pool[used[s.v]++ % (pool.length || 1)];
      if (!c) return;
      s.id = c.id; s.n = (CAT.clinPrefix && /^\S+\.\s/.test(s.n) ? s.n.split(' ')[0] + ' ' : '') + c.name; s.nat = c.nat; s.langs = c.langs.slice();
      s.yrs = c.years; s.rating = Math.round(c.rating * 10) / 10; s.ver = c.verified ? 'Verified' : 'Pending';
    });
  };
  P['cp.CTX'] = function (seed) {
    var q = new URLSearchParams(location.search), id = q.get('lead');
    var l = id ? lead(id) : W('leads').filter(function (x) { return x.status === 2 || x.status === 3; })[0];
    if (!l) return seed;
    var parts = String(l.name).split(/\s+/), c = W('consults').filter(function (x) { return x.lead === l.id; }).slice(-1)[0] || {};
    return Object.assign({}, seed, { consultant: HW.USER ? HW.USER.name : seed.consultant, ref: c.id || seed.ref, cdate: c.date || seed.cdate, ctime: c.time || seed.ctime, kind: (c.type || seed.kind).split(' · ')[0],
      first: parts[0], last: parts.slice(1).join(' '), email: l.email || '', phone: l.phone || '', due: l.birth ? '' : (l.due || ''), dob: l.birth || '',
      status: l.birth ? 'Baby has arrived' : 'Currently pregnant', area: l.area || l.region || seed.area, addr: seed.addr,
      lead: { id: l.id, source: nodePath(l.node), owner: l.owner, captured: l.created, status: ['New Lead', 'Consultation', 'Service Selection', 'Care Plan Draft', 'Won', 'Follow-Up', 'Lost'][l.status] || 'Consultation' } });
  };

  /* Master Calendar — owner of sessions */
  P['cal.CATS'] = function (seed) { var have = {}; seed.forEach(function (c) { have[c.k] = 1; }); W('cats').forEach(function (c) { if (!have[c.id]) seed.push({ k: c.id, l: c.name, c: CATHUE[c.id] || '#C3C6FF' }); }); return seed; };
  P['cal.SERVICES'] = function () { return W('subs').map(function (s) { return { id: s.id, cat: s.cat, n: s.name, win: winOf(s), every: HW.EVERY[s.cat] || 2 }; }); };
  P['cal.VENDORS'] = function () { return W('vendors').map(function (v) { return { id: v.id, n: v.name, cats: vendorCats(v.id) }; }); };
  HW.calFill = function (CLIENTS, PLANS, SESSIONS, CASES, STAFF) {
    if (HW.SERVER && !W('plans').length) return;
    var live = W('plans').filter(function (p) { return !p.cancelled; });
    var seen = {};
    var st = W('staff').filter(function (s) { var k = s.vendor + '|' + s.name; if (seen[k]) { seen[k].cats.indexOf(s.cat) < 0 && seen[k].cats.push(s.cat); return false; } seen[k] = { cats: [s.cat] }; s._k = k; return true; })
      .map(function (s) { return { id: s.id, v: s.vendor, n: s.name, nat: s.nat, langs: s.langs, cats: seen[s._k].cats, yrs: s.years, rating: Math.round(s.rating * 10) / 10, cap: 1 }; });
    var cl = live.map(function (p) { var l = lead(p.leadId) || {}; return { id: l.id, n: l.name, area: (l.area || l.region || '').replace(/^Doha — /, ''), due: p.due, birth: p.birth || '', stage: !p.birth ? 'expecting' : (p.state === 'completed' ? 'done' : 'active'), lang: 'English', joined: l.created }; });
    var cs = live.map(function (p) { return { id: p.id, clientId: p.leadId, pref: p.pref, approvedDue: p.due, booked: p.booked, lines: p.lines.map(function (x) { return x.id; }) }; });
    var pl = [], ss = [];
    live.forEach(function (p) {
      p.lines.forEach(function (x) {
        var my = sessOfLine(x.id);
        pl.push({ id: x.id, caseId: p.id, clientId: p.leadId, vendorId: x.vendor, svcId: x.sub, cat: x.cat, sessions: x.sessions, lag: x.lag, booked: p.booked, due: p.due, birth: p.birth || '',
          activation: x.start || '', start: x.start || '', proj: my.filter(function (s) { return s.status === 'held'; }).map(function (s) { return s.date; }), approvedDue: p.due,
          assign: x.assign, staffId: x.staffId, lockFrom: x.lockFrom, lockTo: x.lockTo, advance: addD(p.booked, 1) });
        my.forEach(function (s) { if (s.status === 'held') return; ss.push({ id: s.id, planId: x.id, n: s.n, date: s.date, cat: s.cat, svcId: s.sub, vendorId: s.vendorId, clientId: s.clientId, staffId: s.staffId, status: done(s) ? 'done' : 'scheduled' }); });
      });
    });
    [[CLIENTS, cl], [PLANS, pl], [SESSIONS, ss], [CASES, cs], [STAFF, st]].forEach(function (a) { a[0].length = 0; Array.prototype.push.apply(a[0], a[1]); });
  };

  /* Finance — reads plans, lines & payments */
  P['fin.CATS'] = function (seed) { return W('cats').map(function (c, i) { var s = seed.filter(function (x) { return x.name.toLowerCase().indexOf(c.name.split(' ')[0].toLowerCase()) > -1; })[0]; return { id: 'CT-' + (i + 1), key: c.id, name: c.name.replace(/ assistance| support/i, ''), color: s ? s.color : (CATHUE[c.id] || '#9A96DE') }; }); };
  function finCat(k) { var i = W('cats').map(function (c) { return c.id; }).indexOf(k); return 'CT-' + (i + 1); }
  P['fin.VENDORS'] = function () { return W('vendors').map(function (v) { var c = vendorCats(v.id)[0]; return { id: v.id, name: v.name, cat: finCat(c), margin: (v.commissionPct || 12) / 100, settle: '20/80 on delivery', salesElig: !!v.affiliateOptIn || v.payLater === false }; }); };
  P['fin.BOOKINGS'] = function () {
    return linesAll().map(function (x) {
      var p = x.plan, l = lead(p.leadId) || {}, ss = sessOfLine(x.id), dn = ss.filter(done).length, pays = payOfPlan(p.id);
      var t1 = pays.filter(function (y) { return y.kind.indexOf('T1') === 0; }), paid = t1.filter(function (y) { return y.status === 'Paid'; }).reduce(function (a, y) { return a + y.amount; }, 0);
      var allPaid = pays.filter(function (y) { return y.status === 'Paid'; }).reduce(function (a, y) { return a + y.amount; }, 0);
      var pct = p.clientPays ? Math.min(1, Math.round(allPaid / p.clientPays * 1000) / 1000) : 0;   /* share of package + fee collected */
      var vp = (memo.vpl || (memo.vpl = HW.groupBy(W('vendorPays'), 'lineId')))[x.id] || [];
      var vAdv = vp.some(function (y) { return y.kind === 'advance' && y.status === 'Paid'; }), vBal = vp.some(function (y) { return y.kind === 'balance' && y.status === 'Paid'; });
      var status = p.cancelled ? 'Cancelled' : !dn ? 'Confirmed' : dn < ss.length ? 'In-service' : pct >= 0.999 ? 'Completed' : 'Delivered';
      return { id: 'BK-' + x.id.replace('HW-', ''), lineId: x.id, planId: p.id, leadId: p.leadId, date: p.booked, client: l.name, cat: finCat(x.cat), vendor: x.vendor,
        svc: (sub(x.sub) || {}).name, base: x.total, plan: { full: 'FULL', split: 'P3070', later: 'PAYLATER' }[p.mode], status: status,
        collectedPct: pct, advPaid: vAdv, balPaid: vBal,
        gateway: p.mode === 'later' ? 'paylater' : (t1.some(function (y) { return /transfer/i.test(y.method); }) ? 'transfer' : 'card'), vendorGen: false, other: 0 };
    });
  };

  /* Client portal — one mother's view of her plan */
  function clientPlan() {
    var L = HW.USER && HW.USER.links || {}, q = new URLSearchParams(location.search), id = HW.SERVER && HW.USER && HW.USER.role === 'Client' ? L.leadId : (q.get('mother') || sessionStorage.getItem('hawwa.client'));
    var ps = W('plans').filter(function (p) { return !p.cancelled; });
    return (id && (ps.filter(function (p) { return p.leadId === id || p.id === id; })[0])) ||
      ps.filter(function (p) { return p.state === 'active' && p.lines.length > 1; })[0] || ps[0];
  }
  HW.clientPlan = clientPlan;
  P['cli.ME'] = function (seed) {
    var p = clientPlan(); if (!p) return seed; var l = lead(p.leadId) || {};
    var wk = p.birth ? Math.max(0, Math.floor(diff(p.birth, T) / 7)) : 0;
    return Object.assign({}, seed, { name: l.name, first: String(l.name).split(' ')[0], area: (l.area || '').replace('Doha — ', '') + ', Doha', due: p.due, birth: p.birth || '',
      week: wk, phase: !p.birth ? 'Preparing for birth' : wk < 3 ? 'Early Recovery' : wk < 7 ? 'Rebuilding' : 'Thriving', ref: p.id });
  };
  P['cli.PLAN'] = function (seed) { var p = clientPlan(); return p ? Object.assign({}, seed, { id: p.id, started: p.starts }) : seed; };
  P['cli.LINES'] = function () {
    var p = clientPlan(); if (!p) return [];
    return p.lines.map(function (x) { var s = sub(x.sub) || {}, v = vendor(x.vendor) || {};
      return { id: x.id, cat: x.cat, svc: s.name, vendor: v.name, staff: x.staffId, assign: x.assign, elig: x.lag ? x.lag + ' days after the birth' : 'From the birth',
        every: x.every, total: x.sessions, rate: HW.isPack(x.basis) ? Math.round(x.total / x.sessions) : x.unit, unit: { day: 'day', d15: 'day', d30: 'day', plan14: 'day', plan30: 'day', visit: 'visit', wkd: 'weekend day' }[x.basis] || 'session', scope: (s.scope || []).slice(0, 3) }; });
  };
  P['cli.TEAM'] = function () {
    var p = clientPlan(); if (!p) return []; var seen = {};
    return p.lines.filter(function (x) { if (!x.staffId || seen[x.staffId]) return false; seen[x.staffId] = 1; return true; }).map(function (x, i) {
      var s = staff(x.staffId) || {}, v = vendor(x.vendor) || {};
      return { id: x.staffId, n: s.name, role: (sub(x.sub) || {}).name, v: v.name, nat: s.nat, langs: s.langs || [], yrs: s.years, rating: Math.round((s.rating || 4.5) * 10) / 10,
        visits: sessOfLine(x.id).filter(done).length, hue: HUE[i % HUE.length] };
    });
  };
  P['cli.SESS'] = function () {
    var p = clientPlan(); if (!p) return []; var r = HW.seeded('cli' + p.id);
    var NOTES = ['Settled well and fed twice.', 'Mother rested for four hours.', 'Good latch, supply steady.', 'Delivered hot and on time.', 'Full session completed, no pain reported.'];
    return sessOfPlan(p.id).filter(function (s) { return s.status !== 'held'; }).map(function (s) {
      var age = diff(s.date, T), who = staff(s.staffId) || {}, st;
      if (HW.LIVE) {   /* production: what really happened — no sample notes or ratings */
        st = s.status === 'delivered' || s.status === 'verified' ? 'done' : s.status === 'moved' ? 'missed' : age === 0 ? 'today' : 'scheduled';
        return { id: s.id, lineId: s.lineId, cat: s.cat, n: s.n, date: s.date, time: winOf(sub(s.sub) || { cat: s.cat, name: '' }).split('–')[0], staff: s.staffId, status: st,
          log: s.log ? { by: who.name || 'Care team', text: String(s.log.note || s.log.text || ''), minutes: s.log.minutes || 0, flags: s.log.flags || [] } : null, rating: s.rating || null };
      }
      st = age === 0 ? 'today' : age > 0 ? (s.status === 'moved' ? 'missed' : 'done') : 'scheduled';
      return { id: s.id, lineId: s.lineId, cat: s.cat, n: s.n, date: s.date, time: winOf(sub(s.sub) || { cat: s.cat, name: '' }).split('–')[0], staff: s.staffId, status: st,
        log: st === 'done' ? { by: who.name || 'Care team', text: NOTES[Math.floor(r() * NOTES.length)], minutes: 60 + Math.floor(r() * 4) * 30, flags: [] } : null, rating: st === 'done' ? 4 + (r() < 0.6 ? 1 : 0) : null };
    }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  };
  P['cli.OFFERS'] = function (seed) {
    var p = clientPlan(), inPlan = {}; (p ? p.lines : []).forEach(function (x) { inPlan[x.cat] = 1; });
    return W('cats').map(function (c) { var o = W('offers').filter(function (x) { return x.cat === c.id && x.status === 'Live'; })[0]; if (!o) return null; var s = sub(o.sub) || {};
      return { cat: c.id, n: s.name, d: s.why || '', mins: o.hours ? (o.hours.indexOf(8) > -1 ? 8 : o.hours[0]) + ' hrs' : '60 min', when: 'This week', price: o.price, inPlan: !!inPlan[c.id] }; }).filter(Boolean);
  };

  /* Affiliate & Partner portals — projections of CRM affiliates, referrals and payouts */
  var ASTAGE = ['Code shared', 'Consultation booked', 'Consultation attended', 'Package booked', 'Service delivered', 'Commission paid'];
  function refStage(rf) {
    var l = lead(rf.lead); if (!l) return 0; if (rf.paid) return 5;
    var p = W('plans').filter(function (x) { return x.leadId === l.id; })[0];
    if (p && sessOfPlan(p.id).some(done)) return 4; if (p) return 3;
    var c = W('consults').filter(function (x) { return x.lead === l.id; })[0];
    return c ? (c.status === 'Attended' ? 2 : 1) : 0;
  }
  function affRefs(a) {
    var out = W('referrals').filter(function (x) { return x.aff === a.id; }).slice();
    W('leads').forEach(function (l) { if ((l.sourceRef === a.code || l.sourceRef === a.id) && !out.some(function (x) { return x.lead === l.id; })) out.push({ id: 'RF-' + l.id, aff: a.id, lead: l.id, value: l.value || 0, won: '', verified: 0, paid: null }); });
    return out;
  }
  HW.affRefs = affRefs; HW.refStage = refStage;
  function currentAff() { var L = HW.USER && HW.USER.links || {}; var q = HW.SERVER && HW.USER && /Affiliate|Partner/.test(HW.USER.role) ? L.affiliateId : new URLSearchParams(location.search).get('aff'); var a = W('affiliates'); return (q && a.filter(function (x) { return x.id === q; })[0]) || a.filter(function (x) { return x.type === 'Client'; })[0] || a[0]; }
  HW.currentAff = currentAff;
  P['aff.ME'] = function (seed) {
    var a = currentAff(); if (!a) return seed; var t = W('afftiers').filter(function (x) { return x.id === a.tier; })[0] || {};
    return Object.assign({}, seed, { name: a.name, code: a.code, since: a.since, tier: t.n || seed.tier, rate: t.rate != null ? t.rate : seed.rate, payoutAccount: a.iban, affId: a.id });
  };
  P['aff.REFERRALS'] = function () {
    var a = currentAff(); if (!a) return [];
    return affRefs(a).map(function (rf) { var l = lead(rf.lead) || {}, p = W('plans').filter(function (x) { return x.leadId === l.id; })[0];
      var po = W('payouts').filter(function (x) { return x.id === rf.paid; })[0];
      return { id: rf.id, mother: l.name, applied: l.created, stage: refStage(rf), value: p ? Math.round(p.clientPays) : (rf.value || 0), paidOn: po ? po.paid : '', ref: rf.paid || '',
        pkg: p ? p.lines.map(function (x) { return (sub(x.sub) || {}).name; }).join(' + ') : '—' }; });
  };
  P['par.PARTNERS'] = function (seed) {
    if (HW.SERVER && !W('affiliates').length) return seed;
    var out = {}, months = HW.monthsBack(6);
    W('affiliates').forEach(function (a) {
      var key = Object.keys(seed).filter(function (k) { return seed[k].name === a.name; })[0] || a.name.split(/\s+/).map(function (w) { return w[0]; }).join('').slice(0, 2).toUpperCase();
      var base = seed[key] ? clone(seed[key]) : { cat: a.type, contact: a.contact, pay: { kind: 'Commission', amount: 5, unit: '%', per: 'sale', billing: a.terms, tier: 'Standard' }, tgtLeads: 24, tgtRev: 160000 };
      var refs = affRefs(a).map(function (rf) { var l = lead(rf.lead) || {}, p = W('plans').filter(function (x) { return x.leadId === l.id; })[0];
        return { name: l.name, date: l.created, value: p ? Math.round(p.clientPays) : (rf.value || 0), stage: refStage(rf), verified: rf.verified || (p && p.state !== 'awaiting' ? 1 : 0), paid: rf.paid || '' }; });
      base.trend = { leads: months.map(function (m) { return refs.filter(function (r) { return monthOf(r.date) === m; }).length; }),
        revenue: months.map(function (m) { return refs.filter(function (r) { return monthOf(r.date) === m && r.stage >= 3; }).reduce(function (s, r) { return s + r.value; }, 0); }) };
      out[key] = Object.assign(base, { name: a.name, status: a.status, since: a.since, iban: a.iban, affId: a.id, code: a.code, referrals: refs,
        payouts: W('payouts').filter(function (x) { return x.aff === a.id; }).map(function (x) { return { id: x.id, period: x.period, amount: x.amount, status: x.status, paid: x.paid, ref: x.ref }; }) });
    });
    return out;
  };

  /* Executive dashboard — every figure computed from the shared records */
  var EXM = HW.monthsBack(7);
  P['exec.SER'] = function () {
    var plans = W('plans').filter(function (p) { return !p.cancelled; }), ss = W('sessions'), ls = W('leads');
    return { revenue: EXM.map(function (m) { return Math.round(plans.filter(function (p) { return monthOf(p.booked) === m; }).reduce(function (a, p) { return a + p.clientPays; }, 0) / 1000); }),
      plans: EXM.map(function (m) { return plans.filter(function (p) { return monthOf(p.booked) === m; }).length; }),
      sessions: EXM.map(function (m) { return ss.filter(function (s) { return monthOf(s.date) === m && done(s); }).length; }),
      leads: EXM.map(function (m) { return ls.filter(function (l) { return monthOf(l.created) === m; }).length; }) };
  };
  function srcBucket(l) {
    var p = nodePath(l.node); if (/^HAWWA-PUSH/.test(l.sourceRef || '')) return 'Push Gift';
    if (/Referral|Clinic|Customer/i.test(p)) return 'Referral (Affiliate)'; if (/Hospital|Strategic/i.test(p)) return 'Hospital (Partner)';
    if (/Website|Direct/i.test(p)) return 'Website'; if (/Marketing|Social|Influencer|Media/i.test(p)) return 'Social'; return 'Direct';
  }
  P['exec.LEADS'] = function (seed) {
    var ls = W('leads'), n = ls.length || 1, cnt = {}; ls.forEach(function (l) { var b = srcBucket(l); cnt[b] = (cnt[b] || 0) + 1; });
    return seed.map(function (row) { return [row[0], Math.round((cnt[row[0]] || 0) * 100 / n), row[2]]; });
  };
  P['exec.CATS'] = function () { var ss = W('sessions').filter(done); return W('cats').map(function (c) { return [c.name, ss.filter(function (s) { return s.cat === c.id; }).length]; }).sort(function (a, b) { return b[1] - a[1]; }); };
  P['exec.VENDORS'] = function () {
    var ss = W('sessions').filter(done), cnt = {}; ss.forEach(function (s) { cnt[s.vendorId] = (cnt[s.vendorId] || 0) + 1; });
    return W('vendors').map(function (v) { return { n: v.name, t: vendorCats(v.id).map(catName).join(' · '), s: cnt[v.id] || 0, r: Math.round(v.rating * 10) / 10 }; })
      .sort(function (a, b) { return b.s - a.s; }).slice(0, 5);
  };
  P['exec.PIPE'] = function (seed) {
    var ls = W('leads'), pl = W('plans');
    var v = [ls.length, ls.filter(function (l) { return l.status >= 1 && l.status !== 6; }).length, W('consults').filter(function (c) { return c.status === 'Attended'; }).length, pl.length, pl.filter(function (p) { return p.state === 'active'; }).length];
    return seed.map(function (row, i) { return [row[0], v[i], row[2]]; });
  };
  P['exec.FIN'] = function (seed) {
    var pl = W('plans').filter(function (p) { return !p.cancelled; }), tot = pl.reduce(function (a, p) { return a + p.clientPays; }, 0) || 1;
    var vp = pl.reduce(function (a, p) { return a + p.payout; }, 0), mg = pl.reduce(function (a, p) { return a + p.earns; }, 0);
    var a = Math.round(vp * 100 / tot), b = Math.round(mg * 100 / tot); return [[seed[0][0], a], [seed[1][0], b], [seed[2][0], Math.max(0, Math.round((100 - a - b) * 0.55))], [seed[3][0], Math.max(0, 100 - a - b - Math.round((100 - a - b) * 0.55))]];
  };
  P['exec.STATUS'] = function () {
    var ss = W('sessions').filter(function (s) { return s.status !== 'held'; }), n = ss.length || 1, c = function (k) { return Math.round(ss.filter(function (s) { return s.status === k; }).length * 100 / n); };
    return [['Verified', c('verified')], ['Delivered', c('delivered')], ['Scheduled', c('scheduled')], ['Moved', c('moved')], ['Cancelled', 0]];
  };

  /* Operations & Vendor portal — the network built from the shared vendors */
  var OPSBLOCK = { ct_lo_day: 'b1', ct_lo_night: 'b2', ct_lo_wkend: 'b1', ct_li_full: 'b3', cg_trad: 'b5', cg_nurse_day: 'b4', cg_nurse_night: 'b4',
    hh_clean_cook_v: 'h1', hh_clean_cook_c: 'h1', hh_livein: 'h1', hh_clean_v: 'h1', hh_clean_c: 'h1', hh_deep: 'h1', hh_cook: 'h2', hh_cooksupport: 'h2', hh_nanny: 'h3',
    ml_fullday: 'f1', ml_lunchdin: 'f3', ml_soups: 'f2', ml_family: 'f3', ml_hawwa: 'f1', lc_pkg: 'l2', lc_single: 'l2', lc_clinical: 'l1', lc_class: 'l3',
    ms_pack: 'm1', ms_full: 'm3', ms_abdo: 'm1', ms_back: 'm3', ms_binding: 'm2', ms_hammam: 'm4', mv_1to1: 'v1', mv_pack: 'v2', mv_class: 'v3', mv_clinical: 'v1' };
  HW.OPSBLOCK = OPSBLOCK;
  var OPSCATS = ['caregiving', 'massage', 'lactation', 'meals', 'household', 'movement'];
  P['ops.VENDOR_DEFS'] = function (seed) {
    if (HW.SERVER && !W('vendors').length) return seed;
    return W('vendors').map(function (v, i) {
      var t = seed[i % seed.length], cats = {};
      vendorCats(v.id).forEach(function (c) { if (OPSCATS.indexOf(c) > -1) cats[c] = v.since && v.since > HW.addD(HW.TODAY, -214) ? v.since : HW.addD(HW.TODAY, -214); });
      if (!Object.keys(cats).length) return null;
      return Object.assign(clone(t), { id: v.id, seed: 20260100 + i * 7, name: v.name, legal: v.name + ' W.L.L.', cr: v.cr || t.cr, since: v.since || t.since, vid: 'HW-VND-' + v.id.replace('VN-', '01'),
        status: /approved/i.test(v.status || '') ? 'approved' : 'onboarding', heads: W('staff').filter(function (s) { return s.vendor === v.id; }).length || t.heads,
        rating: Math.round(v.rating * 10) / 10, cats: cats, areas: v.areas || t.areas, note: v.desc || t.note });
    }).filter(Boolean);
  };
  HW.opsFill = function (def) {
    if (HW.SERVER && !W('vendors').length) return;
    var R = g.REG, vid = def.id, rnd = HW.seeded('ops' + vid);
    var offs = (typeof g.offers === 'function') ? g.offers() : [];
    var tmplStaff = (R.staff || []).slice(), canon = {}, list = [];
    W('staff').forEach(function (s) { if (s.vendor !== vid || OPSCATS.indexOf(s.cat) < 0) return; var k = s.name; if (!canon[k]) { canon[k] = { s: s, blocks: {} }; list.push(canon[k]); } if (OPSBLOCK[s.sub]) canon[k].blocks[OPSBLOCK[s.sub]] = 1; });
    R.staff = list.map(function (c, i) { var t = clone(tmplStaff[i % (tmplStaff.length || 1)] || {}), s = c.s;
      var blocks = Object.keys(c.blocks).filter(function (b) { return R.serviceBlocks.some(function (x) { return x.id === b; }); });
      return Object.assign(t, { id: s.id, cat: s.cat, name: s.name, nat: s.nat, exp: s.years, langs: s.langs, rating: Math.round(s.rating), blocks: blocks.length ? blocks : (t.blocks || []), vid: vid }); });
    var CL = g.CLIENTS, PL = g.PLANS, SE = g.SESSIONS; CL.length = 0; PL.length = 0; SE.length = 0;
    var cmap = {};
    linesAll().forEach(function (x) {
      if (x.vendor !== vid) return; var bid = OPSBLOCK[x.sub]; if (!bid) return;
      var blk = R.serviceBlocks.filter(function (b) { return b.id === bid; })[0]; if (!blk) return;
      var cand = offs.filter(function (o) { return o.row && o.row.blockId === bid; }); if (!cand.length) return;
      var o = cand.filter(function (y) { return y.mode === 'home'; })[0] || cand[0];
      if (x.hours) { var near = cand.slice().sort(function (a, b) { return Math.abs((a.row.hours || 0) - x.hours) - Math.abs((b.row.hours || 0) - x.hours); })[0]; if (near) o = near; }
      var p = x.plan, l = lead(p.leadId) || {};
      if (!cmap[l.id]) { cmap[l.id] = { id: l.id, name: l.name, area: l.area || l.region, source: nodeName(l.node), joined: l.created, phone: l.phone, due: p.due, birth: p.birth || '', planIds: [], referred: !!l.sourceRef, refOn: l.sourceRef ? l.created : '', vid: vid }; CL.push(cmap[l.id]); }
      cmap[l.id].planIds.push(x.id);
      var my = sessOfLine(x.id), perS = HW.isPack(x.basis) ? Math.round(x.total / x.sessions) : x.unit;
      var op = { id: x.id, clientId: l.id, offerId: o.id, rowId: o.rowId, blockId: bid, cat: x.cat, created: p.booked, instant: false, sessions: x.sessions, hours: o.row.hours,
        unit: perS, disc: 0, packageId: null, paylater: p.mode === 'later', staffId: x.staffId, backupId: null, due: p.birth ? '' : p.due, birth: p.birth || '',
        activation: x.start || '', start: x.start || '', answers: {}, cancelled: !!p.cancelled, rating: null, review: null, proj: null, gross: x.total, vid: vid };
      PL.push(op);
      if (!x.start && !p.cancelled && typeof g.projectedDates === 'function') { try { g.projectedDates(op); } catch (e) {} }
      my.forEach(function (s, k) { if (s.status === 'held') return;
        SE.push({ id: s.id, planId: x.id, cat: s.cat, n: s.n, date: s.date, hours: o.row.hours, shift: (blk.shifts && blk.shifts.length) ? blk.shifts[k % blk.shifts.length] : '', staffId: s.staffId,
          status: s.status === 'held' ? 'scheduled' : s.status, note: HW.LIVE ? ((s.log && s.log.note) || '') : (done(s) ? 'Full session completed.' : ''), clinical: '', vid: vid, log: s.log || undefined }); });
    });
    /* a filed log for everything delivered — same fields the portal writes */
    var LOGCH = g.LOG_CHANGE || ['No change proposed'];
    SE.forEach(function (x) {
      if (x.status !== 'delivered' && x.status !== 'verified') return;
      if (HW.LIVE) return;   /* production: only the log the vendor actually filed */
      var bw = (typeof g.bookedWindow === 'function') ? g.bookedWindow(x) : { in: '08:00', out: '12:00' };
      var fields = {}; (typeof g.logFields === 'function' ? g.logFields(x.cat) : []).forEach(function (fd) {
        fields[fd.l] = fd.t === 'number' ? String(1 + Math.floor(rnd() * 5)) : fd.t === 'yesno' ? 'Yes' : fd.t === 'choice' ? (fd.opts || [''])[0] : fd.t === 'time' ? bw.in : 'Everything on the plan covered.'; });
      x.log = { submitted: x.date, submittedAt: bw.out, verifiedOn: x.status === 'verified' ? addD(x.date, 1) : '', verifiedAt: x.status === 'verified' ? '10:15' : '', timeIn: bw.in, timeOut: bw.out,
        attend: 'delivered', staffId: x.staffId, why: '', note: x.note || 'Everything on the plan covered.', priv: '', clinical: '', change: LOGCH[0], changeWhy: '',
        escLevel: 'none', escKind: '', escWhat: '', escDid: '', escTold: false, files: 0, ack: true, fields: fields };
    });
  };
  HW.vendorPortalDef = function () { var v = W('vendors')[0] || { id: 'VN-00', name: 'No vendor yet' }; return { id: v.id, name: v.name }; };

  /* production start: a module's own sample content is replaced by nothing (real records come from the database) */
  P['live.empty'] = function (seed) { return HW.LIVE ? (Array.isArray(seed) ? [] : {}) : seed; };
  P['fin.EMPLOYEES'] = function (seed) { return HW.LIVE ? clone(W('employees')) : seed; };
  P['fin.EXPENSES'] = function (seed) { return HW.LIVE ? clone(W('expenses')) : seed; };

  /* ═════ entry points used by the patched module code ═════ */
  HW.p = function (name, seed) {
    try { var f = P[name]; if (!f) return seed; var out = f(seed); return out == null ? seed : out; }
    catch (e) { console.error('[HW] projection ' + name, e); return seed; }
  };
  HW.fill = function (arr, name) { var v = HW.p(name, arr.slice()); if (v !== arr) { arr.length = 0; Array.prototype.push.apply(arr, v); } return arr; };
  HW.lead = lead; HW.vendor = vendor; HW.sub = sub; HW.staffOf = staff; HW.nodePath = nodePath; HW.sessOfPlan = sessOfPlan; HW.payOfPlan = payOfPlan; HW.done = done;
  HW.invalidate = function () { memo = {}; };
  H.on('store:external', function () { memo = {}; });
})(window);

/* Vendor portal: this login is one shared vendor — its registration shows only what it really offers */
(function (g) {
  var HW = g.HW;
  HW.vpPrep = function () {
    var R = g.REG, L = HW.USER && HW.USER.links || {}, q = HW.SERVER && HW.USER && HW.USER.role === 'Vendor' ? L.vendorId : new URLSearchParams(location.search).get('vendor');
    var v = (q && HW.find('vendors', q)) || HW.get('vendors')[0]; if (!v || !R) return;
    HW._vpVendor = v;
    var cats = {}; HW.get('offers').forEach(function (o) { if (o.vendor === v.id) cats[o.cat] = 1; });
    var keepBlocks = R.serviceBlocks.filter(function (b) { return cats[b.cat]; });
    if (keepBlocks.length) {
      R.serviceBlocks = keepBlocks; var keep = {}; keepBlocks.forEach(function (b) { keep[b.id] = 1; });
      var lives = function (oid) { return keep[String(oid).split('::')[0]]; };
      R.packages = (R.packages || []).filter(function (p) { return lives(p.offerId); });
      R.bundles = (R.bundles || []).filter(function (b) { return (b.items || []).every(function (it) { return lives(it.offerId); }); });
      Object.keys(R.prices || {}).forEach(function (k) { if (!lives(k)) delete R.prices[k]; });
      var act = {}; Object.keys(R.catActivated || {}).forEach(function (k) { if (cats[k]) act[k] = R.catActivated[k]; }); R.catActivated = act;
      if (g.CATEGORIES) g.CATEGORIES.forEach(function (c) { c.status = cats[c.key] ? 'active' : 'inactive'; });
    }
    var c = R.company; c.name = v.name; c.legal = v.name + ' W.L.L.'; c.crNumber = v.cr || c.crNumber; c.areas = v.areas || c.areas; c.vendorId = v.id;
  };
  HW.vendorPortalDef = function () { var v = HW._vpVendor || HW.get('vendors')[0] || { id: 'VN-00', name: 'No vendor yet' }; return { id: v.id, name: v.name }; };
})(window);

/* CRM campaign performance [leads, consults, bookings, revenue, spend] per node per month — from the shared records */
(function (g) {
  var HW = g.HW, MON = HW.monthsBack(7);
  function perf(seed, filter) {
    var out = {}, leads = HW.get('leads'), byLead = HW.by(leads);
    function cell(node, m) { out[node] = out[node] || MON.map(function () { return [0, 0, 0, 0, 0]; }); return out[node][m]; }
    leads.forEach(function (l) { if (!filter(l.node)) return; var m = MON.indexOf(String(l.created).slice(0, 7)); if (m > -1) cell(l.node, m)[0]++; });
    HW.get('consults').forEach(function (c) { var l = byLead[c.lead]; if (!l || !filter(l.node)) return; var m = MON.indexOf(String(c.date).slice(0, 7)); if (m > -1) cell(l.node, m)[1]++; });
    HW.get('plans').forEach(function (p) { if (p.cancelled) return; var l = byLead[p.leadId]; if (!l || !filter(l.node)) return; var m = MON.indexOf(String(p.booked).slice(0, 7)); if (m < 0) return; var c = cell(l.node, m); c[2]++; c[3] += Math.round(p.clientPays); });
    Object.keys(seed).forEach(function (k) { if (!filter(k)) return; seed[k].forEach(function (row, m) { cell(k, m)[4] = row[4]; }); });  /* spend is the CRM's own figure */
    return out;
  }
  var P = HW._P || {};
  HW.perf = perf;
  var orig = HW.p;
  HW.p = function (name, seed) {
    if (name === 'crm.PERF') return perf(seed, function (n) { return /^CM-/.test(n || ''); });
    if (name === 'crm.PERF_SS') return perf(seed, function (n) { return !/^CM-/.test(n || ''); });
    return orig(name, seed);
  };
})(window);

/* one mother is one record, even when several vendors serve her */
(function (g) {
  g.HW.dedupeClients = function (list) {
    var m = {}, out = [];
    list.forEach(function (c) { if (!m[c.id]) { m[c.id] = Object.assign({}, c, { planIds: (c.planIds || []).slice() }); out.push(m[c.id]); }
      else (c.planIds || []).forEach(function (p) { if (m[c.id].planIds.indexOf(p) < 0) m[c.id].planIds.push(p); }); });
    return out;
  };
})(window);

/* revenue of a catalogue offer = what the shared plan lines on it are worth */
(function (g) {
  var HW = g.HW, cache = null;
  HW.offerRev = function (o) {
    if (!cache) { cache = {}; HW.get('plans').forEach(function (p) { if (p.cancelled) return; p.lines.forEach(function (x) { cache[x.offerId] = (cache[x.offerId] || 0) + x.total; }); }); }
    return cache[o.id] || 0;
  };
  var inv = HW.invalidate; HW.invalidate = function () { cache = null; inv && inv(); };
})(window);

/* Executive dashboard headline figures, computed from the shared records */
(function (g) {
  var HW = g.HW, H = g.Hawwa, cache = null;
  HW.ek = function () {
    if (cache) return cache;
    var pl = HW.get('plans'), live = pl.filter(function (p) { return !p.cancelled; }), ls = HW.get('leads'), pays = HW.get('payments'), ss = HW.get('sessions');
    var active = live.filter(function (p) { return p.state === 'active'; });
    var open = live.filter(function (p) { return p.state !== 'completed'; });
    var over = pays.filter(function (x) { return x.status === 'Overdue'; }), recv = over.reduce(function (a, x) { return a + x.amount; }, 0);
    var avg = live.length ? live.reduce(function (a, p) { return a + p.clientPays; }, 0) / live.length : 0;
    var started = active.filter(function (p) { return String(p.starts).slice(0, 7) === HW.TODAY.slice(0, 7); }).length;
    var ver = ss.filter(function (s) { return s.status === 'verified'; }).length, del = ss.filter(function (s) { return s.status === 'delivered'; }).length;
    var tot = live.reduce(function (a, p) { return a + p.clientPays; }, 0) || 1, earn = live.reduce(function (a, p) { return a + p.earns; }, 0);
    var byLead = HW.by(ls), refRev = live.filter(function (p) { var l = byLead[p.leadId]; return l && /Referral|Customer|Clinic/i.test(HW.nodePath(l.node)); }).reduce(function (a, p) { return a + p.clientPays; }, 0);
    var d30 = HW.addD(HW.TODAY, -30), d60 = HW.addD(HW.TODAY, -60);
    var isRef = function (l) { return /Referral|Customer|Clinic/i.test(HW.nodePath(l.node)); };
    var r1 = ls.filter(function (l) { return isRef(l) && l.created > d30; }).length, r0 = ls.filter(function (l) { return isRef(l) && l.created > d60 && l.created <= d30; }).length;
    var vActive = {}; ss.forEach(function (s) { if (s.status !== 'held' && s.date > d30) vActive[s.vendorId] = 1; });
    var fmt = function (n) { return Math.round(n).toLocaleString('en-US'); };
    cache = { live: active.length, liveD: started + ' started this month', open: open.length, openD: live.filter(function (p) { return p.state === 'prebooked'; }).length + ' pre-booked for a birth',
      vendors: Object.keys(vActive).length, onb: H.get('filings').filter(function (f) { return f.status === 'submitted'; }).length,
      conv: (ls.length ? pl.length * 100 / ls.length : 0).toFixed(1), avgK: (avg / 1000).toFixed(1), avgD: live.length + ' plans',
      recv: fmt(recv), recvN: new Set(over.map(function (x) { return x.leadId; })).size, recvD: over.length + ' overdue transactions',
      acts: H.openActions().length, refTrend: (r0 ? (r1 >= r0 ? 'up ' : 'down ') + Math.abs(Math.round((r1 - r0) * 100 / r0)) + '%' : r1 + ' new'),
      revD: (function () { var a = HW.p('exec.SER', {}).revenue || [0, 0]; var n = a.length; return a[n - 2] ? ((a[n - 1] >= a[n - 2] ? '+' : '') + Math.round((a[n - 1] - a[n - 2]) * 100 / a[n - 2]) + '% vs last month') : ''; })(),
      sessD: (function () { var a = HW.p('exec.SER', {}).sessions || [0, 0]; var n = a.length; return a[n - 2] ? ((a[n - 1] >= a[n - 2] ? '+' : '') + Math.round((a[n - 1] - a[n - 2]) * 100 / a[n - 2]) + '% vs last month') : ''; })(),
      topSrc: (function () { var c = {}; ls.forEach(function (l) { var p = HW.nodePath(l.node).split(' › ')[0] || 'Direct'; c[p] = (c[p] || 0) + 1; }); return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; })[0] || 'Referral'; })(),
      verRate: (ver + del ? Math.round(ver * 100 / (ver + del)) : 0) + '%', margin: Math.round(earn * 100 / tot) + '%', refShare: Math.round(refRev * 100 / tot) + '%' };
    return cache;
  };
  var inv = HW.invalidate; HW.invalidate = function () { cache = null; inv && inv(); };
})(window);

/* Consultation booking: taken slots are the CRM's scheduled consultations (one diary) */
(function (g) {
  var HW = g.HW, P0 = HW.p;
  HW.p = function (name, seed) {
    if (name !== 'bk.BOOKED') return P0(name, seed);
    var out = {};
    HW.get('consults').forEach(function (c) {
      if (!c.date || !c.time || /Cancel|No-show/i.test(c.status || '')) return;
      var day = out[c.date] = out[c.date] || {}, list = day[c.staff || 'ST-A'] = day[c.staff || 'ST-A'] || [];
      var p = String(c.time).split(':'), m = (+p[0]) * 60 + (+p[1] || 0), end = m + (c.mins || 45);
      for (; m < end; m += 30) { var t = ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); if (list.indexOf(t) < 0) list.push(t); }
    });
    return out;
  };
})(window);


/* Care Plan sells exactly the vendor's Live Services offers, at the Services price rule */
(function (g) {
  var HW = g.HW;
  HW.cpPrice = function (CAT, PACKAGES, VENDORS) {
    var cpCat = CAT.id, offers = HW.get('offers');
    for (var i = PACKAGES.length - 1; i >= 0; i--) {
      var p = PACKAGES[i], subId = HW.cpSub(cpCat, p.sel), sub = HW.sub(subId);
      var o = sub && offers.filter(function (x) { return x.vendor === p.v && x.sub === subId && x.status === 'Live'; })[0];
      if (!o) { PACKAGES.splice(i, 1); continue; }
      p.offerId = o.id; p.subId = subId;
      var ub = HW.unitBasis(sub), pbs = HW.packBases(sub), rows;
      if (o.ph) {
        var hs = Object.keys(o.ph).map(Number).sort(function (a, b) { return a - b; });
        rows = hs.filter(function (h) { return CAT.durations.indexOf(h) > -1; }).map(function (h) { return [h, o.ph[h]]; });
        if (!rows.length) rows = hs.map(function (h) { return [h, o.ph[h]]; });
      } else {
        var mid = (p.rows[Math.floor(p.rows.length / 2)] || p.rows[0] || [CAT.durations[0]])[0];
        rows = [[mid, ub ? o.price : o.price / HW.BASES[pbs[0]].mult]];
      }
      p.rows = rows;
      var packs = [], seen = {};
      var add = function (n, d) { if (!seen[n]) { seen[n] = 1; packs.push({ n: n, disc: d }); } };
      if (ub) { ({ day: [5, 10], visit: [1, 4, 8], ses: [1, 3], wkd: [4] }[ub] || [1]).forEach(function (n) { add(n, 0); });
        pbs.forEach(function (b) { add(HW.BASES[b].mult, HW.discOf(o, b)); }); }
      else pbs.forEach(function (b) { add(HW.BASES[b].mult, 0); });
      p.packs = packs.sort(function (a, b) { return a.n - b.n; });
    }
    Object.keys(VENDORS).forEach(function (k) { VENDORS[k].transport = 'included'; VENDORS[k].transportNote = 'Included in the rate'; });
    CAT.vendors = CAT.vendors.filter(function (v) { return PACKAGES.some(function (p) { return p.v === v.id; }); });
  };
})(window);
