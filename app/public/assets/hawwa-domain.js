/* hawwa-domain.js — HAWWA business rules in one place.
   Runs unchanged in the browser (demo / local mode) and on the server (production),
   so every price, fee, payment, payout, schedule and status is computed by the same code.

   Store contract  : store.get(collection) → array of records
                     store.save(collection, fullArray, eventName)   (server diffs and writes only changed rows)
   Context contract: ctx.today 'YYYY-MM-DD', ctx.user {id, role, name}, ctx.now() ISO timestamp */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.HawwaDomain = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ═════════════ helpers ═════════════ */
  function seeded(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h += 0x6D2B79F5; var t = h; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function dP(s) { var p = String(s).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function iso(d) { return d.toISOString().slice(0, 10); }
  function addD(s, n) { var d = dP(s); d.setUTCDate(d.getUTCDate() + n); return iso(d); }
  function diff(a, b) { return Math.round((dP(b) - dP(a)) / 864e5); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function by(list, k) { var m = {}; (list || []).forEach(function (x) { m[x[k || 'id']] = x; }); return m; }
  function groupBy(list, k) { var m = {}; (list || []).forEach(function (x) { (m[x[k]] = m[x[k]] || []).push(x); }); return m; }
  function money(n) { return Math.round(n * 100) / 100; }
  /* storage key of a record: staff rows are one per person × service, so a person's id repeats across rows */
  function keyOf(k, r) { return k === 'staff' ? r.id + '|' + r.sub : String(r.id); }
  function isDate(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(dP(s)); }
  function todayIn(tz) {   /* calendar date in a time zone, e.g. Asia/Qatar */
    try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Qatar', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch (e) { return new Date().toISOString().slice(0, 10); }
  }
  /* move every YYYY-MM-DD string in a structure by n days (keeps the demo story current on any date) */
  function shiftDates(o, n) {
    if (!n) return o;
    if (Array.isArray(o)) return o.map(function (x) { return shiftDates(x, n); });
    if (o && typeof o === 'object') { var r = {}; Object.keys(o).forEach(function (k) { r[k] = shiftDates(o[k], n); }); return r; }
    if (isDate(o)) return addD(o, n);
    if (typeof o === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(o)) return addD(o.slice(0, 10), n) + o.slice(10);
    return o;
  }

  /* ═════════════ pricing & fees (Services Management is the owner of these rules) ═════════════ */
  var FEES = { commission: 12, payLaterExtra: 3, mgmtFee: 3, advance: 20, deposit: 30, payLaterSettleDays: 7 };
  var SETTLE_DAYS = 10;
  var BASES = { day: { mult: 1, unit: 'day' }, d15: { mult: 15, unit: '15-day package' }, d30: { mult: 30, unit: '30-day package' }, wkd: { mult: 1, unit: 'weekend day' },
    wk4: { mult: 8, unit: '4-weekend package' }, ses: { mult: 1, unit: 'session' }, pk5: { mult: 5, unit: '5-session package' }, pk6: { mult: 6, unit: '6-session pack' },
    visit: { mult: 1, unit: 'visit' }, plan14: { mult: 14, unit: '14-day plan' }, plan30: { mult: 30, unit: '30-day plan' } };
  var DEFDISC = { d15: 5, wk4: 5, plan14: 5, d30: 10, plan30: 10, pk5: 0, pk6: 0 };
  var EVERY = { caregiving: 1, household: 3, meals: 1, massage: 2, lactation: 4, movement: 3, emotional: 7, relaxation: 3 };
  var LAGS = { caregiving: [0, 0, 3], household: [0, 3, 7], meals: [0, 0, 3], massage: [7, 14, 21], lactation: [3, 7], movement: [42, 42, 56], emotional: [14, 21], relaxation: [14, 21] };

  function isPack(b) { return !!BASES[b] && BASES[b].mult > 1; }
  function unitBasis(sub) { return ((sub && sub.bases) || []).filter(function (b) { return BASES[b] && BASES[b].mult === 1; })[0] || null; }
  function packBases(sub) { return ((sub && sub.bases) || []).filter(function (b) { return BASES[b] && BASES[b].mult > 1; }); }
  function baseRate(o, h) { return o.ph && h != null && o.ph[h] != null ? o.ph[h] : o.price; }
  function discOf(o, b) { return b === 'd15' || b === 'plan14' || b === 'wk4' ? (o.d15 || DEFDISC[b] || 0) : (o.d30 || DEFDISC[b] || 0); }
  function amountFor(o, sub, h, basis) {
    var B = BASES[basis]; if (!B) return 0; var base = baseRate(o, h);
    if (B.mult === 1) return base;
    if (unitBasis(sub)) return Math.round(base * B.mult * (1 - discOf(o, basis) / 100));
    return base;   /* fixed pack: the pack price is quoted directly */
  }
  /* N sessions/days on an offer: a package when N is exactly a package size, otherwise unit by unit */
  function priceLine(o, sub, h, n) {
    var pk = packBases(sub).filter(function (b) { return BASES[b].mult === n; })[0], ub = unitBasis(sub);
    if (pk) return { basis: pk, qty: 1, unit: amountFor(o, sub, h, pk), sessions: n };
    if (ub) return { basis: ub, qty: n, unit: amountFor(o, sub, h, ub), sessions: n };
    var only = packBases(sub)[0], m = BASES[only].mult, k = Math.max(1, Math.round(n / m));
    return { basis: only, qty: k, unit: amountFor(o, sub, h, only), sessions: k * m };
  }
  function commissionPct(mode) { return FEES.commission + (mode === 'later' ? FEES.payLaterExtra : 0); }
  /* the plan's money: vendors are paid on the full package; a promo discount is funded by HAWWA */
  function split(subtotal, mode, discount) {
    discount = Math.max(0, Math.min(discount || 0, subtotal));
    var pct = commissionPct(mode), net = subtotal - discount;
    var commission = subtotal * pct / 100, mgmt = net * FEES.mgmtFee / 100;
    return { commissionPct: pct, discount: discount, net: net, commission: money(commission), mgmt: money(mgmt), payout: money(subtotal - commission),
      clientPays: money(net + mgmt), earns: money(commission + mgmt - discount) };
  }
  function vendorCost(line, mode) { return line.total - Math.round(line.total * commissionPct(mode) / 100); }
  /* vendor settlement: 20% advance when the plan is confirmed, 80% balance 10 days after the line's last session is verified */
  function vendorPaysFor(p, lineSessions, today) {
    if (p.cancelled) return [];
    var out = [];
    p.lines.forEach(function (x) {
      var cost = vendorCost(x, p.mode), adv = Math.round(cost * FEES.advance / 100), bal = cost - adv;
      var confirmed = p.state !== 'awaiting' && !p.draft;
      var ss = lineSessions(x.id), allVer = ss.length && ss.every(function (s) { return s.status === 'verified'; });
      var last = ss.reduce(function (m, s) { return s.date > m ? s.date : m; }, ''), balDue = last ? addD(last, SETTLE_DAYS) : '';
      var balPaid = !!(allVer && balDue && balDue <= today);
      out.push({ id: x.id + '-ADV', lineId: x.id, planId: p.id, vendor: x.vendor, kind: 'advance', amount: adv, due: p.booked, paid: confirmed ? p.booked : '', status: confirmed ? 'Paid' : 'Not due' });
      out.push({ id: x.id + '-BAL', lineId: x.id, planId: p.id, vendor: x.vendor, kind: 'balance', amount: bal, due: balDue, paid: balPaid ? balDue : '', status: balPaid ? 'Paid' : (allVer ? 'Due' : 'Not due') });
    });
    return out;
  }
  function sessionsForBasis(basis, r, cat) {
    if (basis === 'day') return cat === 'meals' ? 14 + Math.floor(r() * 16) : 10 + Math.floor(r() * 21);
    if (basis === 'plan14') return 14; if (basis === 'plan30') return 30;
    if (basis === 'pk5') return 5; if (basis === 'pk6') return 6;
    if (basis === 'wkd') return 4 + Math.floor(r() * 5);
    if (basis === 'visit') return 4 + Math.floor(r() * 7);
    return 3 + Math.floor(r() * 6);
  }
  var FAMILY_CAT = { 'Massage & Body Works': 'massage', 'Caregiving': 'caregiving', 'Postpartum Meals': 'meals', 'Lactation Support': 'lactation', 'Household Assistance': 'household',
    'Movement & Exercise': 'movement', 'Emotional Wellbeing': 'emotional', 'Relaxation & Breathwork': 'relaxation' };

  /* ═════════════ the demo dataset (optional — production starts from the base seed) ═════════════ */
  var DEMO_BASE_DATE = '2026-08-20';   /* the date the demo story was written for */
  function build(SEED, TODAY) {
    TODAY = TODAY || DEMO_BASE_DATE;
    var shift = diff(DEMO_BASE_DATE, TODAY);
    var S = shiftDates(clone(SEED.supply), shift), C = shiftDates(clone(SEED.crm), shift), r = seeded('hawwa-world-v1');
    var pick = function (a) { return a[Math.floor(r() * a.length)]; };
    var offersBySub = groupBy(S.offers.filter(function (o) { return o.status === 'Live'; }), 'sub');
    var staffKey = {}; S.staff.forEach(function (s) { (staffKey[s.vendor + '|' + s.sub] = staffKey[s.vendor + '|' + s.sub] || []).push(s); });
    var AREAS = (S.vendors[0] && S.vendors[0].areas) || ['Doha — West Bay'];
    var SALES = C.staff.filter(function (s) { return s.kind === 'Sales'; }).map(function (s) { return s.name; });
    var FIRST = ['Aisha', 'Noor', 'Maryam', 'Fatima', 'Sara', 'Hind', 'Dana', 'Reem', 'Latifa', 'Mona', 'Shaikha', 'Amal', 'Huda', 'Buthaina', 'Rania', 'Jawaher', 'Salma', 'Wadha', 'Ghalia', 'Alya', 'Layla', 'Noura', 'Maha', 'Nada', 'Yasmin', 'Muna', 'Hessa', 'Lulwa', 'Asma', 'Dalal', 'Najla', 'Ruqaya', 'Haya', 'Moza', 'Sheikha', 'Lina', 'Hanan', 'Farah'];
    var LAST = ['Al-Kuwari', 'Al-Thani', 'Hassan', 'Al-Marri', 'Ibrahim', 'Al-Sulaiti', 'Al-Naimi', 'Khalifa', 'Al-Ansari', 'Darwish', 'Al-Emadi', 'Rahman', 'Al-Mannai', 'Saleh', 'Fakhro', 'Al-Attiyah', 'Nasser', 'Al-Dosari', 'Yousef', 'Al-Mohannadi', 'Al-Rashidi', 'Al-Sada', 'Al-Kaabi', 'Boushehri', 'Al-Hajri', 'Al-Khulaifi', 'Al-Baker', 'Al-Jaber'];
    var NODEW = ['CM-1', 'CM-1', 'CM-3', 'CM-3', 'CM-6', 'CM-6', 'CM-5', 'CM-9', 'SS-12', 'SS-12', 'SS-11', 'CM-2', 'CM-7', 'CM-8', 'SS-8', 'CM-4'];
    var names = {}; C.leads.forEach(function (l) { names[l.name] = 1; });
    function newName() { for (var i = 0; i < 200; i++) { var n = pick(FIRST) + ' ' + pick(LAST); if (!names[n]) { names[n] = 1; return n; } } return 'Mother ' + Math.floor(r() * 1e4); }
    function phone() { return '+974 ' + pick(['5', '6', '3', '7']) + String(100 + Math.floor(r() * 899)) + ' ' + String(1000 + Math.floor(r() * 8999)); }
    function email(n) { return n.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/\s+/g, '.') + '@example.qa'; }
    var leadSeq = 100;
    var leads = C.leads.map(function (l) {
      var x = clone(l); x.email = x.email || email(x.name); x.area = x.region && x.region !== '—' ? x.region : pick(AREAS);
      var prof = C.customers[x.id]; if (prof && prof.birth) { x.due = prof.birth.due || x.due; x.birth = prof.birth.confirmed || ''; }
      if (!x.birth && x.due && diff(x.due, TODAY) > 2 && x.status === 4) x.birth = addD(x.due, Math.floor(r() * 7) - 3);
      return x;
    });
    var leadByName = by(leads, 'name');
    function ensureLead(name, o) {
      if (leadByName[name]) return leadByName[name];
      var l = Object.assign({ id: 'LD-' + (++leadSeq), name: name, node: pick(NODEW), phone: phone(), email: email(name), status: 1, owner: pick(SALES),
        created: addD(TODAY, -Math.floor(r() * 60)), value: 0, due: addD(TODAY, 20 + Math.floor(r() * 80)), note: '', area: pick(AREAS) }, o || {});
      l.region = l.area; leads.push(l); leadByName[name] = l; names[name] = 1; return l;
    }
    C.consults.forEach(function (c) {
      if (c.lead && leads.some(function (l) { return l.id === c.lead; })) return;
      var l = ensureLead(c.mother, { status: c.status === 'Attended' ? 2 : 1, created: addD(c.date, -4), due: addD(c.date, 30 + Math.floor(r() * 60)) });
      c.lead = l.id;
    });
    C.referrals.forEach(function (rf) {
      var aff = C.affiliates.filter(function (a) { return a.id === rf.aff; })[0] || {};
      if (rf.lead && leads.some(function (l) { return l.id === rf.lead; })) return;
      var won = rf.won || addD(TODAY, -20);
      var l = ensureLead(rf.name, { status: 4, node: aff.node || 'SS-11', created: addD(won, -12), due: addD(won, 10 + Math.floor(r() * 30)), sourceRef: rf.aff });
      rf.lead = l.id; delete rf.name;
    });
    var START = addD(TODAY, -200), span = diff(START, TODAY);
    for (var i = 0; i < 110; i++) {
      var created = addD(START, Math.floor(Math.pow(r(), 0.5) * span));
      var age = diff(created, TODAY), st;
      if (age > 35) st = r() < 0.74 ? 4 : (r() < 0.55 ? 6 : 5);
      else if (age > 14) st = pick([4, 4, 4, 3, 2, 5]);
      else st = pick([0, 0, 1, 1, 2, 3, 4]);
      var due = addD(created, 18 + Math.floor(r() * 75));
      var l = ensureLead(newName(), { status: st, created: created, due: due, owner: pick(SALES), node: pick(NODEW) });
      if (st === 4 && diff(due, TODAY) > 0) l.birth = addD(due, Math.floor(r() * 9) - 4);
      if (l.birth && diff(l.birth, TODAY) < 0) l.birth = '';
    }
    leads.forEach(function (l) { if (l.birth && diff(l.birth, TODAY) < 0) l.birth = ''; });
    var consults = C.consults.map(clone), cn = 100;
    leads.forEach(function (l) {
      if (l.status < 1 || consults.some(function (c) { return c.lead === l.id; })) return;
      var d = addD(l.created, 2 + Math.floor(r() * 5)), sched = diff(d, TODAY) < 0;
      consults.push({ id: 'CN-' + (++cn), lead: l.id, mother: l.name, date: d, time: pick(['09:30', '10:00', '11:00', '14:30', '16:00']),
        type: pick(['Initial consultation · virtual', 'Initial consultation · at home', 'Initial consultation · office']), staff: 'ST-A',
        status: sched ? 'Scheduled' : 'Attended', outcome: sched ? '' : (l.status === 4 ? 'Booked — 30% deposit taken' : l.status === 6 ? 'Declined — timing' : l.status >= 2 ? 'Services selected' : 'Attended — awaiting the mother\'s decision'),
        next: '', mins: 45 });
    });
    var leadById = by(leads);
    consults.forEach(function (c) {
      var l = leadById[c.lead]; if (!l) return; c.mother = l.name;
      if (c.date < l.created) l.created = addD(c.date, -1);
      if (c.status === 'Scheduled' && c.date < TODAY) { c.status = 'Attended'; c.outcome = c.outcome || (l.status === 4 ? 'Booked — 30% deposit taken' : l.status === 6 ? 'Declined — timing' : l.status >= 2 ? 'Services selected' : 'Attended — awaiting the mother\'s decision'); }
    });
    var CATW = ['caregiving', 'caregiving', 'caregiving', 'caregiving', 'household', 'household', 'meals', 'meals', 'massage', 'massage', 'lactation', 'lactation', 'emotional', 'movement', 'relaxation'];
    var subsByCat = groupBy(S.subs.filter(function (s) { return offersBySub[s.id] && unitBasis(s) !== 'wkd'; }), 'cat');
    var plans = [], sessions = [], payments = [], pn = 0, ln = 0, sn = 0, inv = 0, load = {}, busy = {};
    leads.filter(function (l) { return l.status === 4; }).sort(function (a, b) { return a.created < b.created ? -1 : 1; }).forEach(function (l) {
      var prof = C.customers[l.id];
      var att = consults.filter(function (c) { return c.lead === l.id && c.status === 'Attended' && c.date <= TODAY; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0];
      if (!att) { att = { id: 'CN-' + (++cn), lead: l.id, mother: l.name, date: addD(l.created, 1 + Math.floor(r() * 3)), time: '10:00', type: 'Initial consultation · at home', staff: 'ST-A', status: 'Attended', outcome: 'Booked — 30% deposit taken', next: '', mins: 45 };
        if (att.date > TODAY) att.date = TODAY; consults.push(att); }
      var rfw = C.referrals.filter(function (x) { return x.lead === l.id && x.won; })[0];
      var booked = rfw && rfw.won >= att.date ? rfw.won : addD(att.date, 1 + Math.floor(r() * 4)); if (booked > TODAY) booked = TODAY;
      var mode = prof && /PayLater/i.test(prof.pay) ? 'later' : prof && /full/i.test(prof.pay) ? 'full' : prof ? 'split' : pick(['full', 'split', 'split', 'later']);
      var nL = 1 + (r() < 0.5 ? 1 : 0) + (r() < 0.22 ? 1 : 0), used = {}, lines = [];
      for (var k = 0; k < nL; k++) {
        var cat = k === 0 && r() < 0.6 ? 'caregiving' : pick(CATW);
        var pool = (subsByCat[cat] || []).filter(function (s) { return !used[s.id]; }); if (!pool.length) continue;
        var sub = pick(pool); used[sub.id] = 1;
        var offer = pick(offersBySub[sub.id]);
        var hours = offer.ph ? (offer.ph[8] != null ? 8 : +Object.keys(offer.ph)[0]) : null;
        var ub = unitBasis(sub), pbs = packBases(sub), nS;
        if (pbs.length && (!ub || r() < 0.5)) nS = BASES[pick(pbs)].mult; else nS = sessionsForBasis(ub, r, cat);
        var pl = priceLine(offer, sub, hours, nS); nS = pl.sessions;
        lines.push({ id: 'HW-' + (3001 + ln++), sub: sub.id, cat: cat, offerId: offer.id, vendor: offer.vendor, basis: pl.basis, hours: hours,
          sessions: nS, qty: pl.qty, unit: pl.unit, total: pl.unit * pl.qty, every: EVERY[cat] || 2, lag: pick(LAGS[cat] || [0]), assign: 'vendor', staffId: null });
      }
      if (!lines.length) return;
      var subtotal = lines.reduce(function (a, x) { return a + x.total; }, 0), q = split(subtotal, mode, 0);
      var cancelled = r() < 0.05;
      var p = { id: 'CP-' + (2001 + pn++), leadId: l.id, booked: booked, mode: mode, pref: pick(['vendor', 'staff', 'staff', 'best']),
        lines: lines, subtotal: subtotal, discount: 0, net: subtotal, clientPays: q.clientPays, commission: q.commission, mgmt: q.mgmt, payout: q.payout, earns: q.earns,
        due: l.due, birth: l.birth || '', cancelled: cancelled };
      var first = null, last = null;
      lines.forEach(function (x) {
        var base = p.birth ? addD(p.birth, x.lag) : addD(p.due, x.lag);
        if (base <= p.booked) base = addD(p.booked, 1);
        var d = base;
        x.start = p.birth ? base : ''; x.lockFrom = base; x.lockTo = addD(base, (x.sessions - 1) * x.every);
        if (!cancelled) {
          var team = (staffKey[x.vendor + '|' + x.sub] || []).slice().sort(function (a, b) { return (load[a.id] || 0) - (load[b.id] || 0) || b.rating - a.rating; });
          var free = team.filter(function (s) { return !(busy[s.id] || []).some(function (w) { return !(x.lockTo < w[0] || x.lockFrom > w[1]); }); })[0];
          if (free) { x.staffId = free.id; x.assign = 'staff'; load[free.id] = (load[free.id] || 0) + 1; (busy[free.id] = busy[free.id] || []).push([x.lockFrom, x.lockTo]); }
        }
        if (cancelled) return;
        for (var n = 1; n <= x.sessions; n++) {
          var age = diff(d, TODAY), status;
          if (!p.birth) status = 'held'; else if (age > 7) status = 'verified'; else if (age > 0) status = r() < 0.7 ? 'verified' : 'delivered'; else status = 'scheduled';
          sessions.push({ id: 'S-' + (++sn), planId: p.id, lineId: x.id, n: n, date: d, cat: x.cat, sub: x.sub, vendorId: x.vendor, clientId: l.id, staffId: x.staffId, hours: x.hours, status: status });
          if (!first || d < first) first = d; if (!last || d > last) last = d;
          d = addD(d, x.every);
        }
      });
      p.starts = first || p.due; p.ends = last || p.starts;
      p.status = cancelled ? 'Cancelled' : !p.birth ? 'Upcoming' : (diff(p.ends, TODAY) > 0 ? 'Completed' : 'Active');
      var paidUp = r() < 0.78;
      p.state = cancelled ? 'cancelled' : p.status === 'Upcoming' ? (paidUp ? 'prebooked' : 'awaiting') : p.status === 'Completed' ? 'completed' : 'active';
      var T = [], dep = Math.round(subtotal * FEES.deposit / 100);
      if (mode === 'full') T.push(['T1', 'Package — paid in full', subtotal, booked, 'Card']);
      if (mode === 'split') { T.push(['T1-a', 'Deposit — 30% at booking', dep, booked, 'Card']); T.push(['T1-b', 'Balance — 70% on birth confirmation', subtotal - dep, p.birth ? (p.birth < booked ? booked : p.birth) : p.due, 'Bank transfer']); }
      if (mode === 'later') T.push(['T1', 'Package — Pay Later provider settlement', subtotal, addD(booked, FEES.payLaterSettleDays), 'PayLater']);
      T.push(['T2', 'Management fee — 3%', q.mgmt, booked, 'Card']);
      T.forEach(function (t) {
        var paid = '';
        if (!cancelled && p.state !== 'awaiting') { if (t[0] === 'T1-b') paid = p.birth ? (p.birth < booked ? booked : p.birth) : ''; else if (diff(t[3], TODAY) >= 0) paid = t[3]; }
        payments.push({ id: 'INV-' + (++inv + 100), planId: p.id, leadId: l.id, kind: t[0], label: t[1], amount: Math.round(t[2]), due: t[3], paid: paid,
          method: t[4], status: cancelled ? 'Cancelled' : paid ? 'Paid' : (diff(t[3], TODAY) > 0 ? 'Overdue' : 'Due') });
      });
      l.value = Math.round(q.clientPays); l.carePlanId = p.id;
      plans.push(p);
    });
    var sByLine = groupBy(sessions, 'lineId'), vendorPays = [];
    plans.forEach(function (p) { vendorPays = vendorPays.concat(vendorPaysFor(p, function (id) { return sByLine[id] || []; }, TODAY)); });
    C.referrals.forEach(function (rf) { var p = plans.filter(function (x) { return x.leadId === rf.lead; })[0]; if (p) { rf.value = Math.round(p.clientPays); if (rf.won) rf.won = p.booked; } });
    var cnt = {}, sc = {}; plans.forEach(function (p) { p.lines.forEach(function (x) { cnt[x.offerId] = (cnt[x.offerId] || 0) + 1; sc[x.sub] = (sc[x.sub] || 0) + 1; }); });
    S.offers.forEach(function (o) { o.bookings = cnt[o.id] || 0; });
    S.subs.forEach(function (s) { s.bookings = sc[s.id] || 0; });
    S.vendors.forEach(function (v) { v.clients = plans.filter(function (p) { return p.lines.some(function (x) { return x.vendor === v.id; }); }).length; });
    var vByName = by(S.vendors, 'name'), VMAP = { 'Little Nest Nannies': 'VN-05', 'Bayt Al Umm Home Care': 'VN-04', 'Dieture': 'VN-23' };
    function vname(n) { if (vByName[n]) return n; var v = S.vendors.filter(function (x) { return x.id === VMAP[n]; })[0]; return v ? v.name : S.vendors[0].name; }
    C.tickets.forEach(function (t) { t.vendor = vname(t.vendor); var l = leadById[t.lead]; if (l) t.mother = l.name; });
    C.feedback.forEach(function (f) { if (f.vendor) f.vendor = vname(f.vendor); var l = leadById[f.lead]; if (l) f.mother = l.name; });
    C.affiliates.forEach(function (a) { a.code = a.code || ('HAWWA-' + a.name.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() + '-' + a.id.replace('AF-', '') + 'R'); });
    var promos = [{ id: 'HAWWA10', kind: 'pct', v: 10, l: '10% welcome discount', active: true }, { id: 'MOTHER15', kind: 'pct', v: 15, l: '15% referral discount', active: true },
      { id: 'FIRST100', kind: 'flat', v: 100, l: 'QAR 100 off your first plan', active: true }];
    return { cats: S.cats, subs: S.subs, vendors: S.vendors, offers: S.offers, staff: S.staff, leads: leads, consults: consults,
      partners: C.partners, affiliates: C.affiliates, referrals: C.referrals, payouts: C.payouts, tickets: C.tickets, feedback: C.feedback,
      nodes: C.nodes, crmStaff: C.staff, afftiers: C.afftiers, influencers: C.influencers, profiles: [{ id: 'all', data: C.customers }],
      plans: plans, sessions: sessions, payments: payments, vendorPays: vendorPays, promos: promos,
      actionItems: [], vouchers: [], filings: [] };
  }
  /* production starting point: the service taxonomy and lead-source tree only — no people, no money */
  function buildBase(SEED) {
    var S = clone(SEED.supply), C = clone(SEED.crm);
    return { cats: S.cats, subs: S.subs.map(function (s) { s.bookings = 0; return s; }), vendors: [], offers: [], staff: [],
      leads: [], consults: [], partners: [], affiliates: [], referrals: [], payouts: [], tickets: [], feedback: [],
      nodes: C.nodes, crmStaff: [], afftiers: C.afftiers, influencers: [], profiles: [{ id: 'all', data: {} }],
      plans: [], sessions: [], payments: [], vendorPays: [], promos: [], actionItems: [], vouchers: [], filings: [] };
  }
  var COLLECTIONS = ['cats', 'subs', 'vendors', 'offers', 'staff', 'leads', 'consults', 'partners', 'affiliates', 'referrals', 'payouts', 'tickets', 'feedback',
    'nodes', 'crmStaff', 'afftiers', 'influencers', 'profiles', 'plans', 'sessions', 'payments', 'vendorPays', 'promos', 'actionItems', 'vouchers', 'filings'];

  /* ═════════════ commands — the only way records are created or money changes ═════════════ */
  function ValidationError(msg) { var e = new Error(msg); e.status = 400; e.code = 'invalid'; return e; }
  function req(v, name, max) { if (v == null || String(v).trim() === '') throw ValidationError(name + ' is required'); var s = String(v).trim(); if (s.length > (max || 200)) throw ValidationError(name + ' is too long'); return s; }
  function opt(v, max) { if (v == null) return ''; var s = String(v).trim(); return s.length > (max || 500) ? s.slice(0, max || 500) : s; }

  function Commands(store, ctx) {
    var T = ctx.today, now = ctx.now || function () { return new Date().toISOString(); };
    var who = (ctx.user && (ctx.user.name || ctx.user.role)) || 'system';
    function get(k) { return store.get(k) || []; }
    function find(k, id) { return get(k).filter(function (x) { return x.id === id; })[0] || null; }
    function save(k, list, evt) { store.save(k, list, evt || (k + ':changed')); }
    function upsert(k, rec, evt) {
      var list = get(k).slice(), i = -1;
      for (var j = 0; j < list.length; j++) if (list[j].id === rec.id) { i = j; break; }
      if (i > -1) list[i] = Object.assign({}, list[i], rec); else list.push(rec);
      save(k, list, evt); return i > -1 ? list[i] : rec;
    }
    function nextNum(key, prefix, floor) {
      return get(key).reduce(function (m, x) { var s = String(x.id); if (s.indexOf(prefix) !== 0) return m; var n = parseInt(s.slice(prefix.length).replace(/\D/g, ''), 10); return isNaN(n) ? m : Math.max(m, n); }, floor || 0) + 1;
    }
    function nextId(key, prefix, floor) { return prefix + nextNum(key, prefix, floor); }

    var C = {};
    C.raise = function (o) {
      var rec = Object.assign({ id: 'AI-' + nextNum('actionItems', 'AI-', 1000), severity: 'info', status: 'open', raisedBy: who, raisedAt: now(), dueDate: T }, o);
      if (['info', 'warn', 'alert'].indexOf(rec.severity) < 0) rec.severity = 'info';
      upsert('actionItems', rec, 'action:raised'); return rec;
    };
    C.resolve = function (o) {
      var a = find('actionItems', o.id); if (!a) throw ValidationError('action not found');
      return upsert('actionItems', { id: a.id, status: 'resolved', resolvedAt: now(), resolvedBy: who, note: opt(o.note, 300) }, 'action:resolved');
    };
    C.newLead = function (o) {
      var l = Object.assign({ name: '', node: 'SS-12', phone: '—', email: '', status: 0, owner: '', created: T, value: 0, due: '', note: '', area: '', region: '' }, o, { id: nextId('leads', 'LD-', 100) });
      l.region = l.region || l.area || '—';
      save('leads', get('leads').concat([l]), 'lead:created'); return l;
    };
    C.newConsult = function (o) {
      var c = Object.assign({ status: 'Scheduled', outcome: '', next: '', staff: 'ST-A', mins: 45 }, o);
      c.id = c.id && !find('consults', c.id) ? c.id : nextId('consults', 'CN-', 100);
      save('consults', get('consults').concat([c]), 'consult:booked'); return c;
    };

    /* public booking page → lead (new or matched) + consultation + affiliate referral + follow-up */
    C.book = function (o) {
      var name = req(o.name, 'Name', 120), date = req(o.date, 'Date', 10), time = req(o.time, 'Time', 5);
      if (!isDate(date)) throw ValidationError('Date is invalid');
      if (date < T) throw ValidationError('Date is in the past');
      if (!/^\d{2}:\d{2}$/.test(time)) throw ValidationError('Time is invalid');
      var phone = opt(o.phone, 40), email = opt(o.email, 160).toLowerCase();
      if (!phone && !email) throw ValidationError('Phone or email is required');
      if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw ValidationError('Email is invalid');
      var staff = opt(o.staff, 20) || 'ST-A', mins = Math.min(180, Math.max(15, +o.mins || 45));
      /* the consultant's diary: no double booking */
      var start = (+time.slice(0, 2)) * 60 + (+time.slice(3)), end = start + mins;
      var clash = get('consults').some(function (c) { if (c.date !== date || c.staff !== staff || /Cancel|No-show/i.test(c.status || '')) return false;
        var s = (+String(c.time).slice(0, 2)) * 60 + (+String(c.time).slice(3, 5)), e = s + (c.mins || 45); return start < e && s < end; });
      if (clash) { var e = new Error('That time was just taken — please choose another slot'); e.status = 409; e.code = 'slot_taken'; throw e; }
      var src = String(o.src || '').toLowerCase(), ref = opt(o.ref, 60), aff = null, node = 'SS-12';
      if (src === 'affiliate' || src === 'partner') { aff = get('affiliates').filter(function (a) { return a.code === ref || a.id === ref; })[0] || null; node = aff ? aff.node : 'SS-11'; }
      else if (src === 'gift') node = 'CM-9';
      var l = get('leads').filter(function (x) { return (email && x.email === email) || (phone && x.phone === phone); })[0];
      if (!l) l = C.newLead({ name: name, phone: phone, email: email, node: node, sourceRef: aff ? aff.code : ref, status: 1, owner: '', due: isDate(o.due) ? o.due : '', birth: isDate(o.dob) && o.dob <= T ? o.dob : '', area: opt(o.area, 80), note: opt(o.notes, 500) || 'Booked online.' });
      else l = upsert('leads', { id: l.id, status: l.status === 6 || l.status === 0 ? 1 : l.status });
      var c = C.newConsult({ id: opt(o.refNo, 30), lead: l.id, mother: l.name, date: date, time: time, type: opt(o.type, 80) || 'Consultation', staff: staff, mins: mins });
      if (aff && !get('referrals').some(function (r) { return r.lead === l.id; })) save('referrals', get('referrals').concat([{ id: nextId('referrals', 'RF-', 0), aff: aff.id, lead: l.id, value: 0, won: '', verified: 0, paid: null }]), 'referral:created');
      C.raise({ type: 'Consultation booked — ' + l.name + ' on ' + date + ' ' + time, refEntity: 'leads', refId: l.id, severity: 'info', dueDate: date, link: 'HAWWA_CRM.html' });
      return { lead: { id: l.id, name: l.name }, consult: { id: c.id, date: c.date, time: c.time } };
    };

    /* push gift → registered voucher (the only codes that redeem) + a lead for the mother who receives it */
    C.gift = function (o) {
      var amount = Math.round(+o.amount); if (!(amount >= 100 && amount <= 50000)) throw ValidationError('Gift amount must be between 100 and 50,000');
      var to = o.to || {}, name = req(to.name, 'Recipient name', 120);
      var code = opt(o.code, 40).toUpperCase(); if (!/^HAWWA-PUSH-[A-Z0-9-]{4,24}$/.test(code)) code = 'HAWWA-PUSH-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      while (find('vouchers', code)) code = 'HAWWA-PUSH-' + Math.random().toString(36).slice(2, 8).toUpperCase();
      var v = { id: code, code: code, amount: amount, balance: amount, mode: opt(o.mode, 40), category: opt(o.category, 60), to: { name: name, mobile: opt(to.mobile, 40), email: opt(to.email, 160) },
        from: (Array.isArray(o.from) ? o.from : []).slice(0, 10).map(function (f) { return { name: opt(f && f.name, 80) }; }), message: opt(o.message, 1000), delivery: opt(o.delivery, 40), issued: T,
        paid: false, status: 'Awaiting payment' };
      save('vouchers', get('vouchers').concat([v]), 'gift:issued');
      var l = C.newLead({ name: name, phone: v.to.mobile, email: v.to.email.toLowerCase(), node: 'CM-9', sourceRef: code, status: 0, note: 'Push gift ' + code + ' — QAR ' + amount });
      C.raise({ type: 'Call gift recipient ' + name + ' to book her consultation', refEntity: 'leads', refId: l.id, severity: 'warn', dueDate: T, link: 'HAWWA_CRM.html' });
      return { code: code, lead: l.id };
    };
    /* a gift voucher only redeems once its purchase is paid (gateway webhook or Finance) */
    C.markVoucherPaid = function (o) {
      var v = find('vouchers', o.code); if (!v) throw ValidationError('voucher not found');
      return upsert('vouchers', { id: v.id, paid: true, status: 'Active', paidAt: now(), paymentRef: opt(o.ref, 80) }, 'gift:paid');
    };

    /* vendor registration form → filing awaiting evaluation */
    C.fileVendor = function (o) {
      var sub = o.submission || {}, c = sub.company || {}, fam = req(o.family, 'Service family', 60);
      if (!FAMILY_CAT[fam]) throw ValidationError('Unknown service family');
      var name = req(c.name, 'Company name', 160);
      var f = { id: 'FD-' + nextNum('filings', 'FD-', 1000), vendorName: name, family: fam, contact: opt(c.contact, 120), email: opt(c.email, 160), mobile: opt(c.mobile, 40),
        offers: (sub.servicesPriced || sub.offers || []).length || (sub.serviceBlocks || []).length, status: 'submitted', submittedAt: now(), submission: sub };
      save('filings', get('filings').concat([f]), 'catalogue:filed');
      C.raise({ type: 'Evaluate vendor filing — ' + name + ' · ' + fam, refEntity: 'filings', refId: f.id, severity: 'info', dueDate: T, link: 'HAWWA_Services_Management.html?dock=open' });
      return { id: f.id };
    };
    C.decideFiling = function (o) {
      var f = find('filings', o.id); if (!f) throw ValidationError('filing not found');
      if (f.status !== 'submitted') throw ValidationError('filing already decided');
      var ok = !!o.approve, out = { id: f.id, status: ok ? 'published' : 'rejected', vendor: null, offers: [] };
      upsert('filings', { id: f.id, status: out.status, decidedAt: now(), decidedBy: who, note: opt(o.note, 500) }, ok ? 'catalogue:published' : 'catalogue:rejected');
      if (ok) {
        var cat = FAMILY_CAT[f.family], vs = get('vendors'), v = vs.filter(function (x) { return x.name.toLowerCase() === String(f.vendorName).toLowerCase(); })[0];
        if (!v) {
          var tmpl = vs.filter(function (x) { return get('offers').some(function (of) { return of.vendor === x.id && of.cat === cat; }); })[0] || vs[0] || {};
          var n = nextNum('vendors', 'VN-', 0);
          v = Object.assign(clone(tmpl), { id: 'VN-' + (n < 10 ? '0' : '') + n, name: f.vendorName, rating: 4.5, clients: 0, desc: f.family + ' · newly approved', since: T, status: 'Approved',
            submitted: String(f.submittedAt || T).slice(0, 10), review: 'approved', docs: [], photos: 0, contact: f.contact, email: f.email, mobile: f.mobile, commissionPct: FEES.commission });
          save('vendors', vs.concat([v]), 'vendor:approved');
        }
        var offs = get('offers'), on = nextNum('offers', 'OF-', 0), add = [];
        get('subs').filter(function (s) { return s.cat === cat; }).forEach(function (s) {
          if (offs.some(function (of) { return of.vendor === v.id && of.sub === s.id; })) return;
          var peer = offs.filter(function (of) { return of.sub === s.id; })[0]; if (!peer) return;
          add.push(Object.assign(clone(peer), { id: 'OF-' + String(on++).padStart(3, '0'), vendor: v.id, bookings: 0, fill: 0, status: 'Live' }));
        });
        if (add.length) save('offers', offs.concat(add), 'catalogue:published');
        out.vendor = v.id; out.offers = add.map(function (x) { return x.id; });
      }
      get('actionItems').filter(function (x) { return x.refId === f.id && x.status === 'open'; }).forEach(function (x) { C.resolve({ id: x.id, note: ok ? 'approved' : 'rejected' }); });
      return out;
    };

    /* Care Plan confirm: the server prices every line from the catalogue — the browser's numbers are never trusted */
    C.carePlan = function (o) {
      var l = find('leads', o.leadId); if (!l) throw ValidationError('Mother not found');
      var mode = ['draft', 'full', 'split', 'later'].indexOf(o.mode) > -1 ? o.mode : null; if (!mode) throw ValidationError('Payment way is required');
      if (!Array.isArray(o.lines) || !o.lines.length || o.lines.length > 12) throw ValidationError('Choose between 1 and 12 services');
      var offers = by(get('offers')), subs = by(get('subs')), staffRows = groupBy(get('staff'), 'id'), vendors = by(get('vendors'));
      var lines = o.lines.map(function (x) {
        var off = offers[x.offerId]; if (!off || off.status !== 'Live') throw ValidationError('Service ' + x.offerId + ' is not available');
        if (vendors[off.vendor] && /suspend|reject/i.test(vendors[off.vendor].status || '')) throw ValidationError('Vendor is not active');
        var sub = subs[off.sub], n = Math.round(+x.sessions); if (!(n >= 1 && n <= 120)) throw ValidationError('Sessions must be 1–120');
        var hours = off.ph ? (off.ph[x.hours] != null ? +x.hours : +Object.keys(off.ph)[0]) : null;
        var pl = priceLine(off, sub, hours, n);
        var st = x.staffId && (staffRows[x.staffId] || []).some(function (r) { return r.vendor === off.vendor && r.sub === off.sub; }) ? x.staffId : null;
        return { sub: off.sub, cat: off.cat, offerId: off.id, vendor: off.vendor, basis: pl.basis, hours: hours, sessions: pl.sessions, qty: pl.qty, unit: pl.unit, total: pl.unit * pl.qty, staffId: st };
      });
      var subtotal = lines.reduce(function (a, x) { return a + x.total; }, 0), discount = 0, promo = null, voucher = null, code = opt(o.code, 40).toUpperCase();
      if (code) {
        promo = get('promos').filter(function (p) { return p.id === code && p.active !== false; })[0];
        if (promo) discount = promo.kind === 'pct' ? Math.round(subtotal * promo.v / 100) : Math.min(promo.v, subtotal);
        else { voucher = find('vouchers', code); if (!voucher || !voucher.paid || !(voucher.balance > 0)) throw ValidationError('That code is not valid'); }
      }
      var net = subtotal - discount, fee = Math.round(net * FEES.mgmtFee / 100), gross = net + fee;
      var gift = voucher ? Math.min(voucher.balance, gross) : 0;
      var p = C.commitPlan({ leadId: l.id, mode: mode, lines: lines, code: code || null, discount: discount, gift: gift });
      if (voucher && gift) upsert('vouchers', { id: voucher.id, balance: voucher.balance - gift, redeemedPlanId: p.id, status: voucher.balance - gift > 0 ? 'Active' : 'Redeemed' }, 'gift:redeemed');
      C.raise({ type: (p.state === 'awaiting' ? 'Follow up plan awaiting payment — ' : 'Allocate staff for ') + l.name + ' (' + p.id + ')', refEntity: 'plans', refId: p.id, severity: p.state === 'awaiting' ? 'info' : 'warn', dueDate: T, link: 'HAWWA_Master_Calendar.html' });
      return p;
    };

    /* lines → sessions (held until birth) → client transactions → vendor payouts → derived counters */
    C.commitPlan = function (o) {
      var l = find('leads', o.leadId); if (!l) throw ValidationError('Mother not found');
      var cs = get('consults').filter(function (c) { return c.lead === l.id; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      if (!cs.some(function (c) { return c.status === 'Attended' && c.date <= T; })) {
        var sc = cs.filter(function (c) { return c.status === 'Scheduled'; })[0], oc = o.mode === 'draft' ? 'Care plan drafted' : 'Care plan confirmed';
        if (sc) upsert('consults', { id: sc.id, status: 'Attended', date: sc.date > T ? T : sc.date, outcome: oc }, 'consult:outcome');
        else C.newConsult({ lead: l.id, mother: l.name, date: T, time: '10:00', type: 'Care plan consultation', status: 'Attended', outcome: oc });
      }
      var pid = 'CP-' + nextNum('plans', 'CP-', 2000);
      var lnBase = get('plans').reduce(function (m, p) { return p.lines.reduce(function (mm, x) { return Math.max(mm, +String(x.id).replace('HW-', '') || 0); }, m); }, 3000);
      var birth = l.birth || '', due = l.due || addD(T, 30);
      var busy = {}; get('plans').forEach(function (pp) { if (pp.cancelled) return; pp.lines.forEach(function (x) { if (x.staffId && x.lockFrom) (busy[x.staffId] = busy[x.staffId] || []).push([x.lockFrom, x.lockTo]); }); });
      var clashes = [], staff = get('staff');
      var lines = o.lines.map(function (x, i) {
        var cat = x.cat, lag = LAGS[cat] ? LAGS[cat][0] : 0, every = EVERY[cat] || 2;
        var base = birth ? addD(birth, lag) : addD(due, lag); if (base <= T) base = addD(T, 1);
        var lf = base, lt = addD(base, (x.sessions - 1) * every);
        var isFree = function (id) { return !(busy[id] || []).some(function (w) { return !(lt < w[0] || lf > w[1]); }); };
        var staffId = x.staffId, id = 'HW-' + (lnBase + i + 1);
        if (staffId && !isFree(staffId)) {
          var alt = staff.filter(function (s) { return s.vendor === x.vendor && s.sub === x.sub && s.id !== staffId && isFree(s.id); })[0];
          clashes.push({ line: id, wanted: staffId, given: alt ? alt.id : null }); staffId = alt ? alt.id : null;
        }
        if (staffId) (busy[staffId] = busy[staffId] || []).push([lf, lt]);
        return Object.assign({}, x, { id: id, every: every, lag: lag, staffId: staffId, assign: staffId ? 'staff' : 'vendor', start: birth ? base : '', lockFrom: lf, lockTo: lt });
      });
      var subtotal = lines.reduce(function (a, x) { return a + x.total; }, 0), mode = o.mode === 'draft' ? 'split' : o.mode;
      var q = split(subtotal, mode, o.discount || 0);
      var paidNow = o.mode === 'full' || o.mode === 'split';
      var state = o.mode === 'draft' ? 'awaiting' : !birth ? 'prebooked' : 'active';
      var p = { id: pid, leadId: l.id, booked: T, mode: mode, pref: 'staff', lines: lines, subtotal: subtotal, discount: q.discount, net: q.net, clientPays: q.clientPays,
        commission: q.commission, mgmt: q.mgmt, payout: q.payout, earns: q.earns, due: due, birth: birth, cancelled: false, draft: o.mode === 'draft', state: state,
        status: birth ? 'Active' : 'Upcoming', code: o.code || null, gift: o.gift || 0, createdBy: who, createdAt: now() };
      var sn = nextNum('sessions', 'S-', 0), ss = [], first = null, last = null;
      lines.forEach(function (x) { var d = x.lockFrom;
        for (var n = 1; n <= x.sessions; n++) { ss.push({ id: 'S-' + (sn++), planId: pid, lineId: x.id, n: n, date: d, cat: x.cat, sub: x.sub, vendorId: x.vendor, clientId: l.id, staffId: x.staffId, hours: x.hours, status: birth ? 'scheduled' : 'held' });
          if (!first || d < first) first = d; if (!last || d > last) last = d; d = addD(d, x.every); } });
      p.starts = first; p.ends = last;
      /* client transactions: T1 package (net of promo), T2 fee — a gift voucher pays the package first, then the fee */
      var net = q.net, fee = Math.round(q.mgmt), gift = Math.min(o.gift || 0, net + fee), g1 = Math.min(gift, net), g2 = gift - g1;
      var dep = Math.round(net * FEES.deposit / 100), Tx = [];
      if (mode === 'full') Tx.push(['T1', 'Package — paid in full', net - g1, T, 'Card', paidNow]);
      if (mode === 'split') { Tx.push(['T1-a', 'Deposit — 30% at booking', Math.max(0, dep - g1), T, 'Card', paidNow]); Tx.push(['T1-b', 'Balance — 70% on birth confirmation', net - dep - Math.max(0, g1 - dep), birth && birth > T ? birth : (birth ? T : due), 'Bank transfer', false]); }
      if (mode === 'later') Tx.push(['T1', 'Package — Pay Later provider settlement', net - g1, addD(T, FEES.payLaterSettleDays), 'PayLater', false]);
      if (gift) Tx.push(['GIFT', 'Push gift voucher ' + o.code, gift, T, 'Voucher', true]);
      Tx.push(['T2', 'Management fee — 3%', fee - g2, T, 'Card', o.mode !== 'draft']);
      var inv = nextNum('payments', 'INV-', 100);
      var pays = Tx.filter(function (t) { return t[2] > 0 || t[0] === 'T2' || t[0].indexOf('T1') === 0; }).map(function (t) {
        var paid = t[5] && t[2] >= 0; return { id: 'INV-' + (inv++), planId: pid, leadId: l.id, kind: t[0], label: t[1], amount: Math.round(t[2]), due: t[3], paid: paid ? T : '', method: t[4], status: paid ? 'Paid' : 'Due' }; });
      save('plans', get('plans').concat([p]), 'careplan:saved');
      save('sessions', get('sessions').concat(ss), 'calendar:changed');
      save('payments', get('payments').concat(pays), 'payment:posted');
      var sbl = groupBy(ss, 'lineId');
      save('vendorPays', get('vendorPays').concat(vendorPaysFor(p, function (id) { return sbl[id] || []; }, T)), 'payable:raised');
      upsert('leads', { id: l.id, status: o.mode === 'draft' ? 3 : 4, value: Math.round(q.clientPays), carePlanId: pid }, 'lead:changed');
      var rch = false, refs = get('referrals').map(function (r) { if (r.lead !== l.id) return r; rch = true; return Object.assign({}, r, { value: Math.round(q.clientPays), won: o.mode === 'draft' ? (r.won || '') : T }); });
      if (rch) save('referrals', refs, 'referral:changed');
      var oc2 = {}, sc2 = {}; lines.forEach(function (x) { oc2[x.offerId] = (oc2[x.offerId] || 0) + 1; sc2[x.sub] = (sc2[x.sub] || 0) + 1; });
      save('offers', get('offers').map(function (of) { return oc2[of.id] ? Object.assign({}, of, { bookings: (of.bookings || 0) + oc2[of.id] }) : of; }), 'catalogue:changed');
      save('subs', get('subs').map(function (su) { return sc2[su.id] ? Object.assign({}, su, { bookings: (su.bookings || 0) + sc2[su.id] }) : su; }), 'catalogue:changed');
      var vset = {}; lines.forEach(function (x) { vset[x.vendor] = 1; });
      var allPlans = get('plans');
      save('vendors', get('vendors').map(function (v) { return vset[v.id] ? Object.assign({}, v, { clients: allPlans.filter(function (pp) { return pp.lines.some(function (x) { return x.vendor === v.id; }); }).length }) : v; }), 'vendor:changed');
      clashes.forEach(function (c) { C.raise({ type: 'Staff clash on ' + c.line + ' — ' + c.wanted + ' is already booked; ' + (c.given ? 'assigned ' + c.given + ' instead' : 'vendor must allocate someone'), refEntity: 'plans', refId: pid, severity: c.given ? 'warn' : 'alert', dueDate: T, link: 'HAWWA_Master_Calendar.html' }); });
      p.clashes = clashes;
      return p;
    };

    /* Finance — client money in */
    C.recordPayment = function (o) {
      var pay = find('payments', o.id); if (!pay) throw ValidationError('payment not found');
      if (pay.status === 'Paid') return pay;
      if (pay.status === 'Cancelled') throw ValidationError('payment is cancelled');
      pay = upsert('payments', { id: pay.id, status: 'Paid', paid: T, ref: opt(o.ref, 80), recordedBy: who }, 'payment:posted');
      var p = find('plans', pay.planId); if (!p) return pay;
      var t1 = get('payments').filter(function (x) { return x.planId === p.id && (x.kind.indexOf('T1') === 0 || x.kind === 'GIFT'); });
      if (p.state === 'awaiting' && t1.some(function (x) { return x.status === 'Paid'; })) {
        var next = p.birth ? 'active' : 'prebooked';
        upsert('plans', { id: p.id, state: next, draft: false }, next === 'active' ? 'careplan:activated' : 'careplan:changed');
        save('vendorPays', get('vendorPays').map(function (v) { return v.planId === p.id && v.kind === 'advance' && v.status !== 'Paid' ? Object.assign({}, v, { status: 'Paid', paid: T }) : v; }), 'payable:paid');
        upsert('leads', { id: p.leadId, status: 4 });
        get('referrals').filter(function (r) { return r.lead === p.leadId && !r.won; }).forEach(function (r) { upsert('referrals', { id: r.id, won: T }); });
      }
      p = find('plans', pay.planId);
      if (p.status === 'Completed' && p.state !== 'completed' && get('payments').filter(function (x) { return x.planId === p.id; }).every(function (x) { return x.status === 'Paid' || x.status === 'Cancelled'; }))
        upsert('plans', { id: p.id, state: 'completed' }, 'careplan:completed');
      return pay;
    };
    C.collectPlan = function (o) {
      var open = get('payments').filter(function (x) { return x.planId === o.planId && (x.status === 'Due' || x.status === 'Overdue'); });
      open.forEach(function (x) { C.recordPayment({ id: x.id, ref: o.ref }); });
      return { collected: open.map(function (x) { return x.id; }) };
    };
    /* Finance — vendor money out: balance only after every session on the line is verified */
    C.settleLine = function (o) {
      var ss = get('sessions').filter(function (s) { return s.lineId === o.lineId; }), allVer = ss.length && ss.every(function (s) { return s.status === 'verified'; });
      var paid = [];
      save('vendorPays', get('vendorPays').map(function (v) {
        if (v.lineId !== o.lineId || v.status === 'Paid') return v;
        if (v.kind === 'balance' && (!allVer || !v.due || v.due > T)) return v;   /* 80% only once every session is verified and its 10 days have passed */
        var pl = find('plans', v.planId); if (v.kind === 'advance' && pl && (pl.state === 'awaiting' || pl.cancelled)) return v;
        paid.push({ kind: v.kind, amount: v.amount }); return Object.assign({}, v, { status: 'Paid', paid: T, paidBy: who });
      }), 'payable:paid');
      return { paid: paid };
    };
    /* Master Calendar / Operations — session lifecycle */
    C.sessionStatus = function (o) {
      var s = find('sessions', o.id); if (!s) throw ValidationError('session not found');
      var to = o.status, from = s.status;
      var allowed = { held: ['scheduled'], scheduled: ['delivered', 'moved'], delivered: ['verified', 'scheduled'], moved: ['scheduled'], verified: [] };
      if ((allowed[from] || []).indexOf(to) < 0) throw ValidationError('A ' + from + ' session cannot become ' + to);
      if ((to === 'delivered' || to === 'verified') && s.date > T) throw ValidationError('A future session cannot be marked ' + to);
      var patch = { id: s.id, status: to, date: isDate(o.date) ? o.date : s.date, updatedBy: who };
      if (o.log && typeof o.log === 'object' && !Array.isArray(o.log)) {   /* the vendor's session log (notes, times, observations) */
        var js = JSON.stringify(o.log); if (js.length > 20000) throw ValidationError('Session log is too long');
        patch.log = JSON.parse(js);
      }
      var rec = upsert('sessions', patch, 'session:' + to);
      if (to === 'delivered') C.raise({ type: 'Verify delivered session ' + s.id, refEntity: 'sessions', refId: s.id, severity: 'warn', dueDate: T, link: 'HAWWA_Operations_Portal.html' });
      if (to === 'verified') {
        get('actionItems').filter(function (x) { return x.refId === s.id && x.status === 'open'; }).forEach(function (x) { C.resolve({ id: x.id, note: 'verified' }); });
        /* the line's balance falls due SETTLE_DAYS after its last session once all are verified */
        var ls = get('sessions').filter(function (x) { return x.lineId === s.lineId; });
        if (ls.every(function (x) { return x.status === 'verified'; })) {
          var last = ls.reduce(function (m, x) { return x.date > m ? x.date : m; }, '');
          save('vendorPays', get('vendorPays').map(function (v) { return v.lineId === s.lineId && v.kind === 'balance' && v.status !== 'Paid' ? Object.assign({}, v, { status: 'Due', due: addD(last, SETTLE_DAYS) }) : v; }), 'payable:due');
        }
      }
      return rec;
    };
    /* birth confirmed → held sessions move to birth + lag and become scheduled; split balance falls due */
    C.confirmBirth = function (o) {
      var l = find('leads', o.leadId); if (!l) throw ValidationError('Mother not found');
      var b = o.birth; if (!isDate(b) || b > T) throw ValidationError('Birth date is invalid');
      upsert('leads', { id: l.id, birth: b }, 'birth:confirmed');
      get('plans').filter(function (p) { return p.leadId === l.id && !p.cancelled && !p.birth; }).forEach(function (p) {
        var held = get('sessions').filter(function (s) { return s.planId === p.id && s.status === 'held'; });
        var lines = p.lines.map(function (x) { var base = addD(b, x.lag); if (base <= T) base = addD(T, 1); return Object.assign({}, x, { start: base, lockFrom: base, lockTo: addD(base, (x.sessions - 1) * x.every) }); });
        var lm = by(lines);
        save('sessions', get('sessions').map(function (s) { if (s.planId !== p.id || s.status !== 'held') return s; var x = lm[s.lineId]; return Object.assign({}, s, { date: addD(x.lockFrom, (s.n - 1) * x.every), status: 'scheduled' }); }), 'calendar:changed');
        var dates = held.map(function (s) { return addD(lm[s.lineId].lockFrom, (s.n - 1) * lm[s.lineId].every); }).sort();
        upsert('plans', { id: p.id, birth: b, lines: lines, status: 'Active', state: p.state === 'prebooked' ? 'active' : p.state, starts: dates[0] || p.starts, ends: dates[dates.length - 1] || p.ends }, 'careplan:activated');
        save('payments', get('payments').map(function (x) { return x.planId === p.id && x.kind === 'T1-b' && x.status !== 'Paid' ? Object.assign({}, x, { due: b < p.booked ? p.booked : b }) : x; }), 'payment:due');
      });
      return { leadId: l.id, birth: b };
    };
    /* daily: a plan whose last session has passed is Completed (state 'completed' once all its money is in); overdue client payments are marked */
    C.rollover = function () {
      var changed = { plans: 0, payments: 0 }, pays = groupBy(get('payments'), 'planId'), sess = groupBy(get('sessions'), 'planId');
      get('plans').forEach(function (p) {
        if (p.cancelled || !p.birth) return;
        var last = (sess[p.id] || []).reduce(function (m, x) { return x.date > m ? x.date : m; }, '');
        if (!last || last >= T) return;
        var allPaid = (pays[p.id] || []).every(function (x) { return x.status === 'Paid' || x.status === 'Cancelled'; });
        var st = allPaid ? 'completed' : p.state;
        if (p.status !== 'Completed' || p.state !== st) { upsert('plans', { id: p.id, status: 'Completed', state: st }, 'careplan:completed'); changed.plans++; }
      });
      var over = get('payments').filter(function (x) { return x.status === 'Due' && x.due && x.due < T; });
      if (over.length) { var om = {}; over.forEach(function (x) { om[x.id] = 1; }); save('payments', get('payments').map(function (x) { return om[x.id] ? Object.assign({}, x, { status: 'Overdue' }) : x; }), 'payment:overdue'); changed.payments = over.length; }
      return changed;
    };
    C.clientChange = function (o) {
      var p = find('plans', o.planId); if (!p) throw ValidationError('plan not found');
      var l = find('leads', p.leadId), txt = req(o.text, 'Request', 1000);
      return C.raise({ type: 'Client change request — ' + (l ? l.name : p.id) + ': ' + txt, refEntity: 'plans', refId: p.id, severity: 'warn', dueDate: T, link: 'HAWWA_CRM.html' });
    };
    C.cancelPlan = function (o) {
      var p = find('plans', o.id); if (!p) throw ValidationError('plan not found');
      if (p.cancelled) return p;
      if (get('sessions').some(function (s) { return s.planId === p.id && (s.status === 'delivered' || s.status === 'verified'); })) throw ValidationError('Sessions were already delivered — use a change request instead');
      save('sessions', get('sessions').filter(function (s) { return s.planId !== p.id; }), 'calendar:changed');
      save('payments', get('payments').map(function (x) { return x.planId === p.id && x.status !== 'Paid' ? Object.assign({}, x, { status: 'Cancelled' }) : x; }), 'payment:cancelled');
      save('vendorPays', get('vendorPays').map(function (v) { return v.planId === p.id && v.status !== 'Paid' ? Object.assign({}, v, { status: 'Cancelled' }) : v; }), 'payable:cancelled');
      return upsert('plans', { id: p.id, cancelled: true, state: 'cancelled', status: 'Cancelled', cancelledAt: now(), cancelledBy: who, reason: opt(o.reason, 500) }, 'careplan:cancelled');
    };
    return C;
  }

  return {
    VERSION: '2.0.0', DEMO_BASE_DATE: DEMO_BASE_DATE, COLLECTIONS: COLLECTIONS, FAMILY_CAT: FAMILY_CAT,
    seeded: seeded, addD: addD, diff: diff, clone: clone, by: by, groupBy: groupBy, isDate: isDate, keyOf: keyOf, todayIn: todayIn, shiftDates: shiftDates,
    FEES: FEES, SETTLE_DAYS: SETTLE_DAYS, BASES: BASES, DEFDISC: DEFDISC, EVERY: EVERY, LAGS: LAGS,
    isPack: isPack, unitBasis: unitBasis, packBases: packBases, baseRate: baseRate, discOf: discOf, amountFor: amountFor, priceLine: priceLine,
    commissionPct: commissionPct, split: split, vendorCost: vendorCost, vendorPaysFor: vendorPaysFor, sessionsForBasis: sessionsForBasis,
    build: build, buildBase: buildBase, Commands: Commands
  };
});
