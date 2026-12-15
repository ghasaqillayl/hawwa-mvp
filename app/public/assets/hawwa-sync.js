/* hawwa-sync.js — owner modules write their edits back to the one dataset; other pages pick them up.
   Plain edits (a lead's note, a vendor's details, a staff move) are saved as edits.
   Status changes with consequences (a session delivered or verified, a birth confirmed, a plan cancelled)
   run as actions through the shared rules, so payouts, payments and schedules follow on their own. */
(function (g) {
  'use strict';
  var HW = g.HW, H = g.Hawwa; if (!HW || !H) return;
  var meta = document.querySelector('meta[name="hawwa-module"]'), MOD = meta ? meta.content : '';
  function val(name) { if (window.__HWV) return window.__HWV(name); try { return (0, eval)(name); } catch (e) { return undefined; } }
  var WKEYS = HW.D.COLLECTIONS;

  /* ── owner write-back: only the records that actually changed on this screen ── */
  var watches = [];
  function snap(a, key) { var m = {}; a.forEach(function (x) { if (x && x.id != null) m[HW.D.keyOf(key, x)] = JSON.stringify(x); }); return m; }
  function own(arrName, key, merge) {
    var a = val(arrName); if (!a) return;
    watches.push({ name: arrName, key: key, merge: merge, last: JSON.stringify(a), ids: snap(a, key) });
  }
  function mergeChanged(key, arr, before) {
    var K = function (r) { return HW.D.keyOf(key, r); };
    var cur = HW.get(key), m = {}, now = snap(arr, key), changed = {}, gone = {}, byK = {};
    cur.forEach(function (x) { m[K(x)] = x; }); arr.forEach(function (x) { if (x && x.id != null) byK[K(x)] = x; });
    Object.keys(now).forEach(function (id) { if (now[id] !== before[id]) changed[id] = 1; });
    Object.keys(before).forEach(function (id) { if (!(id in now)) gone[id] = 1; });
    if (!Object.keys(changed).length && !Object.keys(gone).length) return null;
    var out = cur.filter(function (x) { return !gone[K(x)]; }).map(function (x) { return changed[K(x)] ? Object.assign({}, x, byK[K(x)]) : x; });
    Object.keys(changed).forEach(function (id) { if (!m[id]) out.push(Object.assign({}, byK[id])); });
    return out;
  }
  var busy = false;
  function flush() {
    if (busy) return; busy = true;
    try {
      watches.forEach(function (w) {
        var a = val(w.name); if (!a) return; var s = JSON.stringify(a); if (s === w.last) return;
        var before = w.ids; w.last = s; w.ids = snap(a, w.key);
        try { var next = w.merge ? w.merge(a, before) : mergeChanged(w.key, a, before); if (next) HW.save(w.key, next); }
        catch (e) { console.error('[hawwa-sync] ' + w.name, e); }
      });
    } finally { busy = false; }
  }
  var tmr = null; function soon() { clearTimeout(tmr); tmr = setTimeout(flush, 500); }
  ['click', 'change', 'input', 'keyup'].forEach(function (e) { document.addEventListener(e, soon, true); });
  setInterval(flush, 4000);
  window.addEventListener('pagehide', flush);

  /* actions queued from screen changes run one after another; the page reloads afterwards when the change reshapes it */
  var chain = Promise.resolve(), reloadAfter = false;
  function act(name, args, reload) {
    if (reload) reloadAfter = true;
    chain = chain.then(function () { return HW.cmd(name, args); })
      .then(function () { HW.notify('Saved', 'ok'); })
      .catch(function (e) { HW.notify(e.message, 'err', true); reloadAfter = true; });
    clearTimeout(act.t); act.t = setTimeout(function () { chain.then(function () { if (reloadAfter) { reloadAfter = false; setTimeout(function () { location.reload(); }, 600); } }); }, 50);
  }
  /* a status picked on a screen → the session lifecycle action (delivered, verified, moved, back to scheduled) */
  var STATUSES = { scheduled: 1, delivered: 1, verified: 1, moved: 1 };
  function sessionDiffs(list, statusOf) {
    var cur = HW.by(HW.get('sessions')), edits = [];
    list.forEach(function (c) {
      var s = cur[c.id]; if (!s || s.status === 'held') return;
      var st = statusOf(c, s);
      if (st && st !== s.status && STATUSES[st]) { act('sessionStatus', { id: s.id, status: st, date: c.date || s.date, log: c.log || undefined }); return; }
      if ((c.date && c.date !== s.date) || (c.staffId !== undefined && c.staffId !== s.staffId)) edits.push({ id: s.id, date: c.date || s.date, staffId: c.staffId === undefined ? s.staffId : c.staffId });
    });
    if (!edits.length) return null;
    var em = HW.by(edits);
    return HW.get('sessions').map(function (s) { return em[s.id] ? Object.assign({}, s, { date: em[s.id].date, staffId: em[s.id].staffId }) : s; });
  }
  function lineStaff(list, idKey) {   /* staff allocation on a plan line */
    var m = {}; list.forEach(function (c) { m[c[idKey || 'id']] = c; });
    var dirty = false;
    var next = HW.get('plans').map(function (p) {
      var ch = false, lines = p.lines.map(function (l) { var c = m[l.id]; if (!c || c.staffId === undefined || c.staffId === l.staffId) return l;
        ch = true; return Object.assign({}, l, { staffId: c.staffId || null, assign: c.staffId ? 'staff' : 'vendor' }); });
      if (ch) { dirty = true; return Object.assign({}, p, { lines: lines }); } return p;
    });
    return dirty ? next : null;
  }

  if (MOD === 'crm') {
    [['LEADS', 'leads'], ['CONSULTS', 'consults'], ['REFERRALS', 'referrals'], ['TICKETS', 'tickets'], ['FEEDBACK', 'feedback'], ['PARTNERS', 'partners'], ['AFFILIATES', 'affiliates'], ['PAYOUTS', 'payouts']]
      .forEach(function (x) { own(x[0], x[1]); });
  }
  if (MOD === 'services') {
    [['VENDORS', 'vendors'], ['OFFERS', 'offers'], ['STAFF', 'staff']].forEach(function (x) { own(x[0], x[1]); });
    own('PLANS', 'plans', function (sp) {   /* a plan's state follows payments and birth; only cancelling is a decision made here */
      var m = HW.by(sp);
      HW.get('plans').forEach(function (p) { var s = m[p.id]; if (s && s.state === 'cancelled' && !p.cancelled) act('cancelPlan', { id: p.id, reason: 'Cancelled in Services Management' }, true); });
      return null;
    });
  }
  if (MOD === 'calendar') {
    own('SESSIONS', 'sessions', function (cs) {
      return sessionDiffs(cs, function (c, s) { return c.status === 'done' ? (s.status === 'verified' || s.status === 'delivered' ? s.status : 'delivered') : (c.status === 'moved' ? 'moved' : (s.status === 'delivered' ? 'scheduled' : s.status)); });
    });
    own('PLANS', 'plans', function (cl) {   /* birth confirmed → the shared rule moves held sessions and activates the plan */
      var plans = HW.by(HW.get('plans')), seen = {};
      cl.forEach(function (c) { if (!c.birth || seen[c.caseId]) return; var p = plans[c.caseId]; if (!p || p.birth) return; seen[c.caseId] = 1; act('confirmBirth', { leadId: p.leadId, birth: c.birth }, true); });
      return lineStaff(cl);
    });
  }
  if (MOD === 'finance' && HW.LIVE) { own('EXPENSES', 'expenses'); own('EMPLOYEES', 'employees'); }
  if (MOD === 'ops' || MOD === 'vendor') {
    own('SESSIONS', 'sessions', function (os) { return sessionDiffs(os, function (c) { return c.status; }); });
    own('PLANS', 'plans', function (op) { return lineStaff(op); });
  }

  /* ── another page or another person changed the shared records → this page offers the new truth ── */
  var stale = false;
  function isTyping() { var a = document.activeElement; return a && /INPUT|TEXTAREA|SELECT/.test(a.tagName) && a.value; }
  function showBanner(txt) {
    if (document.getElementById('hawwa-stale')) return;
    var b = document.createElement('button'); b.id = 'hawwa-stale';
    b.textContent = txt || 'Records were updated in another module — refresh';
    b.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483003;border:none;border-radius:999px;padding:9px 16px;background:#2A2A3C;color:#fff;font:600 12.5px Manrope,system-ui,sans-serif;box-shadow:0 10px 30px rgba(42,42,60,.25);cursor:pointer';
    b.onclick = function () { flush(); (HW.SERVER ? HW.push() : Promise.resolve()).then(function () { location.reload(); }); };
    document.body.appendChild(b);
  }
  if (!HW.SERVER) {
    window.addEventListener('storage', function (e) {
      if (!e.key || e.key.indexOf('hawwa.') !== 0) return;
      var k = e.key.slice(6); if (WKEYS.indexOf(k) < 0) return;
      stale = true; if (document.visibilityState !== 'hidden') showBanner();
    });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && stale && !isTyping()) location.reload(); });
  } else if (HW.USER && window.EventSource) {
    var es = new EventSource('/api/events'), me = HW.USER.name;
    es.addEventListener('change', function (e) {
      var d = {}; try { d = JSON.parse(e.data); } catch (x) {}
      if (d.by === me) return;
      showBanner((d.by ? d.by + ' updated records' : 'Records were updated') + ' — refresh to see the latest');
    });
    window.addEventListener('pagehide', function () { es.close(); });
  }
  HW.flush = flush;
})(window);
