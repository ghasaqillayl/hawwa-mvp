/* hawwa-world.js — the ONE HAWWA dataset.
   Owners (Integration Note §3): Services Management → cats, subs, vendors, offers, staff
                                 CRM → leads (mothers), consults, partners, affiliates, referrals, payouts, tickets, feedback
                                 Care plan → plans (+ lines) · Master calendar → sessions · Finance → payments, vendor payouts
   Every rule (prices, fees, schedules, payouts) lives in hawwa-domain.js — the same file the server runs.
   Two modes:
     local  — no server: the dataset lives in this browser (localStorage); good for demos and review.
     server — the page was served by the HAWWA server with window.__HAWWA__ (this user's records);
              actions go to /api/cmd, edits go to /api/sync, other users' changes arrive over /api/events. */
(function (g) {
  'use strict';
  var H = g.Hawwa, D = g.HawwaDomain;
  var BOOT = g.__HAWWA__ && g.__HAWWA__.mode === 'server' ? g.__HAWWA__ : null, SERVER = !!BOOT;
  var SEED = SERVER ? null : __WORLD_SEED__;
  var VERSION = '__WORLD_VERSION__';
  var TODAY = SERVER ? BOOT.today : D.DEMO_BASE_DATE;
  if (SERVER && BOOT.fees) Object.keys(BOOT.fees).forEach(function (k) { D.FEES[k] = BOOT.fees[k]; });
  var KEYS = D.COLLECTIONS.concat(['expenses', 'employees']);
  var KEYSET = {}; KEYS.forEach(function (k) { KEYSET[k] = 1; });

  /* ── date helpers every module uses for "today" and its month windows ── */
  function dP(s) { var p = String(s).split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  function ym(s, n) { var d = dP(s.slice(0, 7) + '-01'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function monthsRange(from, to) { var out = []; for (var i = from; i <= to; i++) out.push(ym(TODAY, i)); return out; }

  /* ═════════════ LOAD / SAVE ═════════════ */
  var W = null, pending = {}, timer = null, listeners = [];
  function load() {
    if (W) return W;
    if (SERVER) {
      W = {}; KEYS.forEach(function (k) { W[k] = (BOOT.data && BOOT.data[k]) || []; });
      return W;
    }
    if (H.raw('worldVersion') !== VERSION) {
      var w = D.build(SEED, TODAY);
      KEYS.forEach(function (k) { H.adapter.write(k, w[k] || []); });
      H.adapter.write('worldVersion', VERSION);
    }
    W = {}; KEYS.forEach(function (k) { W[k] = H.raw(k) || []; });
    return W;
  }
  function emit(k, evt) { H.emit(evt || (k + ':changed'), { entity: k, at: new Date().toISOString(), by: H.role() }); }
  /* opts.fromServer: records that came back from the server (never sent again) */
  function save(k, list, evt, opts) {
    W = W || load(); var prev = W[k] || []; W[k] = list;
    if (!SERVER) H.adapter.write(k, list);
    else if (!(opts && opts.fromServer)) queue(k, prev, list);
    if (g.HW && g.HW.invalidate) g.HW.invalidate();
    emit(k, evt);
  }
  function upsert(k, rec, evt) {
    var list = (W || load())[k].slice(), i = -1;
    for (var j = 0; j < list.length; j++) if (list[j].id === rec.id) { i = j; break; }
    if (i > -1) list[i] = Object.assign({}, list[i], rec); else list.push(rec);
    save(k, list, evt); return i > -1 ? list[i] : rec;
  }

  /* ── server mode: edits made on a module's own screens go to /api/sync (only the records that changed) ── */
  function queue(k, prev, list) {
    var K = function (r) { return D.keyOf(k, r); };
    var pm = {}; prev.forEach(function (r) { if (r && r.id != null) pm[K(r)] = r; });
    var seen = {}, q = pending[k] = pending[k] || { upserts: {}, deletes: {} };
    list.forEach(function (r) {
      if (!r || r.id == null) return; var key = K(r); seen[key] = 1; var o = pm[key];
      if (o && JSON.stringify(o) === JSON.stringify(r)) return;
      var rec = Object.assign({}, r); if (o && o._v != null) rec._v = o._v; q.upserts[key] = rec; delete q.deletes[key];
    });
    Object.keys(pm).forEach(function (key) { if (!seen[key]) { q.deletes[key] = 1; delete q.upserts[key]; } });
    if (!Object.keys(q.upserts).length && !Object.keys(q.deletes).length) delete pending[k];
    clearTimeout(timer); timer = setTimeout(push, 400);
  }
  function push(keepalive) {
    var ks = Object.keys(pending); if (!ks.length) return Promise.resolve();
    var body = { changes: {} };
    ks.forEach(function (k) { var q = pending[k]; body.changes[k] = { upserts: Object.keys(q.upserts).map(function (id) { return q.upserts[id]; }), deletes: Object.keys(q.deletes) }; });
    pending = {};
    return api('/api/sync', body, keepalive).then(function (j) { applyChanges(j.changes); HW.notify('Saved', 'ok'); })
      .catch(function (e) { HW.notify(e.message + (e.status === 409 ? '' : ' — your last change was not saved'), 'err', true); });
  }
  function api(url, body, keepalive) {
    return fetch(url, { method: 'POST', credentials: 'same-origin', keepalive: !!keepalive, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
      .then(function (r) {
        if (r.status === 401) { location.href = '/login.html?next=' + encodeURIComponent(location.pathname + location.search); throw new Error('Please sign in again'); }
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok) { var e = new Error(j.error || 'Request failed'); e.status = r.status; e.code = j.code; e.conflicts = j.conflicts; throw e; }
          return j;
        });
      });
  }
  function applyChanges(ch) {
    if (!ch) return;
    Object.keys(ch).forEach(function (k) {
      var c = ch[k], list = (W[k] || []).slice(), idx = {}, K = function (r) { return D.keyOf(k, r); };
      list.forEach(function (r, i) { idx[K(r)] = i; });
      (c.upserts || []).forEach(function (r) { var key = K(r); if (idx[key] != null) list[idx[key]] = r; else { idx[key] = list.length; list.push(r); } });
      var del = {}; (c.deletes || []).forEach(function (id) { del[id] = 1; });
      save(k, list.filter(function (r) { return !del[K(r)]; }), null, { fromServer: true });
    });
  }

  /* ── actions: the same commands on both sides. local → run here; server → run there, then show the result ── */
  var localStore = { get: function (k) { return (W || load())[k] || []; }, save: function (k, list, evt) { save(k, list, evt); } };
  function cmdLocal(name, args) {
    var C = D.Commands(localStore, { today: TODAY, user: { name: H.role(), role: H.role() } });
    if (typeof C[name] !== 'function') throw new Error('Unknown action ' + name);
    return C[name](args || {});
  }
  function cmd(name, args) {
    if (!SERVER) { try { return Promise.resolve(cmdLocal(name, args)); } catch (e) { return Promise.reject(e); } }
    return push().then(function () { return api((BOOT.user ? '/api/cmd/' : '/api/public/') + name, args); })
      .then(function (j) { applyChanges(j.changes); return j.result; });
  }
  /* for module buttons that expect an answer straight away: in server mode send it, confirm, then reload the page */
  function serverAct(name, args, okMsg) {
    if (!SERVER) return false;
    cmd(name, args).then(function () { HW.notify(okMsg || 'Saved', 'ok'); setTimeout(function () { location.reload(); }, 700); })
      .catch(function (e) { HW.notify(e.message, 'err', true); });
    return true;
  }

  /* ── a small notice line every module can use ── */
  function notify(msg, tone, sticky) {
    var b = document.getElementById('hawwa-note');
    if (!b) { b = document.createElement('div'); b.id = 'hawwa-note'; b.setAttribute('role', 'status');
      b.style.cssText = 'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:2147483004;border-radius:12px;padding:10px 16px;font:600 13px Manrope,system-ui,sans-serif;box-shadow:0 10px 30px rgba(42,42,60,.25);max-width:90vw;cursor:pointer';
      b.onclick = function () { b.style.display = 'none'; }; (document.body || document.documentElement).appendChild(b); }
    b.textContent = msg; b.style.display = 'block';
    b.style.background = tone === 'err' ? '#9B2C2C' : '#2A2A3C'; b.style.color = '#fff';
    clearTimeout(b._t); if (!sticky) b._t = setTimeout(function () { b.style.display = 'none'; }, tone === 'ok' ? 1600 : 4000);
  }

  var HW = g.HW = {
    TODAY: TODAY, VERSION: VERSION, SERVER: SERVER, BOOT: BOOT, LIVE: SERVER && BOOT.dataset === 'live', USER: BOOT ? BOOT.user : null, D: D,
    FEES: D.FEES, split: D.split, addD: D.addD, diff: D.diff, seeded: D.seeded, clone: D.clone, by: D.by, groupBy: D.groupBy,
    load: load, save: save, upsert: upsert, get: function (k) { return (W || load())[k] || []; },
    find: function (k, id) { return this.get(k).filter(function (x) { return x.id === id; })[0] || null; },
    reset: function () { if (SERVER) return; H.adapter.write('worldVersion', null); W = null; },
    vendorCost: D.vendorCost, vendorPaysFor: D.vendorPaysFor, SETTLE_DAYS: D.SETTLE_DAYS,
    EVERY: D.EVERY, LAGS: D.LAGS, sessionsForBasis: D.sessionsForBasis, isPack: D.isPack, BASES: D.BASES, DEFDISC: D.DEFDISC,
    unitBasis: D.unitBasis, packBases: D.packBases, amountFor: D.amountFor, priceLine: D.priceLine, discOf: D.discOf, baseRate: D.baseRate,
    cmd: cmd, cmdLocal: cmdLocal, serverAct: serverAct, push: push, api: api, applyChanges: applyChanges, notify: notify,
    todayDate: function () { var p = TODAY.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); },
    dateBack: function (n) { var p = D.addD(TODAY, -n).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); },
    monthsBack: function (n) { return monthsRange(1 - n, 0); }, monthsRange: monthsRange,
    monthLabels: function (n) { return monthsRange(1 - n, 0).map(function (m) { return MON[+m.slice(5) - 1]; }); }
  };

  /* action items are raised and resolved through the shared rules too (one numbering, one audit trail) */
  H.raise = function (o) { var r = null; cmd('raise', o).then(function (x) { r = x; }).catch(function (e) { notify(e.message, 'err'); }); return r || o; };
  H.resolve = function (id, note) { cmd('resolve', { id: id, note: note || '' }).catch(function (e) { notify(e.message, 'err'); }); };

  if (SERVER) {
    /* the page's identity and fees come from the server, not from this browser */
    var R = BOOT.user ? BOOT.user.role : 'Public';
    H.role = function () { return R; };
    H.setRole = function () {};
    H.rightOn = function (area) { var r = BOOT.rights || {}; return r[area] || r['*'] || 'N'; };
    var CFGMAP = { 'VC-001': 'commission', 'VC-006': 'advance', 'VC-PAYLATER-VENDOR': 'payLaterExtra', 'VC-PAYLATER-HAWWA': 'payLaterExtra', 'PAY-003': 'mgmtFee', 'PAY-005': 'deposit', 'PAY-013': 'payLaterSettleDays' };
    var cfg0 = H.cfg.bind(H), setCfg0 = H.setCfg.bind(H);
    H.cfg = function (id) { if (id === 'PAY-006') return 100 - D.FEES.deposit; return CFGMAP[id] ? D.FEES[CFGMAP[id]] : cfg0(id); };
    H.setCfg = function (id, v) {
      if (!CFGMAP[id]) return setCfg0(id, v);
      var f = {}; f[CFGMAP[id]] = +v;
      fetch('/api/config', { method: 'PUT', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fees: f }) })
        .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || 'Not saved'); D.FEES[CFGMAP[id]] = +v; notify('Fee saved for everyone', 'ok'); }); })
        .catch(function (e) { notify(e.message, 'err', true); });
    };
    /* the shared record collections read and write the dataset, never this browser's storage */
    var rd = H.adapter.read, wr = H.adapter.write;
    H.adapter.read = function (k) { return KEYSET[k] ? (W || load())[k] : rd(k); };
    H.adapter.write = function (k, v) { if (KEYSET[k]) save(k, v); else wr(k, v); };
    g.addEventListener('pagehide', function () { push(true); });
  }
  load();
})(window);
