/* hawwa-core.js — HAWWA shared data layer, event bus, rights, action queue.
   Implements Section 11 of the Integration & Development Note v2.
   Storage: localStorage under "hawwa.*" (prototype). To go multi-user, replace
   Hawwa.adapter.read / write with calls to your API — nothing else changes. */
(function (global) {
  'use strict';
  var NS = 'hawwa.';
  var bus = new EventTarget();
  var chan = null;
  try { chan = new BroadcastChannel('hawwa'); } catch (e) {}

  var adapter = {
    read: function (k) { try { var v = localStorage.getItem(NS + k); return v == null ? null : JSON.parse(v); } catch (e) { return null; } },
    write: function (k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch (e) { console.warn('[hawwa] storage full or blocked', e); } }
  };

  var guards = [];
  var MAX_LOG = 300;

  function now() { return new Date().toISOString(); }
  function uid(prefix) { return prefix + '-' + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase(); }

  /* ── defaults: config values the modules share (Config owns them; R8) ── */
  var DEFAULT_CONFIG = {
    'VC-001': 12,          // standard vendor commission %
    'VC-006': 20,          // vendor advance % on booking
    'VC-PAYLATER-VENDOR': 3,
    'VC-PAYLATER-HAWWA': 3,
    'PAY-003': 3,          // management fee %
    'PAY-005': 30,         // split deposit %
    'PAY-006': 70,         // split balance %
    'PAY-013': 7,          // draft hold days
    'SETTLE-DAYS': 10,
    'AFF-RATE': 5,
    lists: {
      leadSources: ['Website', 'Referral › Affiliate', 'Referral › Gift', 'Strategic Partner › Hospital', 'Strategic Partner › Clinic', 'Strategic Partner › Employer', 'Campaign', 'Influencer', 'Walk-in'],
      payWays: ['draft', 'full', 'split', 'later'],
      planStates: ['draft', 'prebooked', 'awaiting', 'active', 'completed', 'cancelled']
    }
  };

  /* roles → which modules each may open ('F' full, 'V' view, 'N' none) */
  var DEFAULT_ROLES = [
    { id: 'Super Admin', home: 'index.html', rights: { '*': 'F' } },
    { id: 'Operations', home: 'HAWWA_Operations_Portal.html', rights: { '*': 'V', ops: 'F', calendar: 'F', services: 'E', careplan: 'E', crm: 'V', finance: 'N', config: 'V' } },
    { id: 'Sales & CRM', home: 'HAWWA_CRM.html', rights: { '*': 'V', crm: 'F', careplan: 'F', booking: 'F', finance: 'N', config: 'N' } },
    { id: 'Finance', home: 'HAWWA_Finance.html', rights: { '*': 'V', finance: 'F', config: 'V' } },
    { id: 'Vendor', home: 'HAWWA_Vendor_Portal.html', rights: { '*': 'N', vendor: 'F', form: 'F' } },
    { id: 'Client', home: 'HAWWA_Client_Portal.html', rights: { '*': 'N', client: 'F', careplan: 'V', booking: 'F', gift: 'F' } },
    { id: 'Affiliate', home: 'HAWWA_Affiliate_Portal.html', rights: { '*': 'N', affiliate: 'F', booking: 'V' } },
    { id: 'Partner', home: 'HAWWA_Partner_Portal.html', rights: { '*': 'N', partner: 'F', booking: 'V' } }
  ];

  var Hawwa = {
    version: '1.0.0',
    adapter: adapter,
    uid: uid,

    /* ── store ── */
    raw: function (k) { return adapter.read(k); },
    get: function (k) { var v = adapter.read(k); return v == null ? [] : v; },
    set: function (k, v) { adapter.write(k, v); this.emit(k + ':set', { entity: k, action: 'set', data: v, by: this.role(), at: now() }); },
    seed: function (k, demo) { if (adapter.read(k) == null) adapter.write(k, demo); return this.get(k); },
    find: function (k, id) { return this.get(k).filter(function (r) { return r.id === id; })[0] || null; },
    where: function (k, fn) { return this.get(k).filter(fn); },
    upsert: function (k, rec, evt) {
      for (var g = 0; g < guards.length; g++) {
        var block = guards[g](k, rec);
        if (block) { this.emit('invariant:blocked', { entity: k, id: rec.id, rule: block, at: now() }); throw new Error(block); }
      }
      var list = this.get(k), i = -1;
      for (var j = 0; j < list.length; j++) if (list[j].id === rec.id) { i = j; break; }
      var action = i > -1 ? 'update' : 'create';
      if (i > -1) list[i] = Object.assign({}, list[i], rec, { updatedAt: now() });
      else list.unshift(Object.assign({ createdAt: now() }, rec));
      adapter.write(k, list);
      var out = i > -1 ? list[i] : list[0];
      this.audit(k, rec.id, action, rec);
      this.emit(evt || (k + ':changed'), { entity: k, id: rec.id, action: action, data: out, by: this.role(), at: now() });
      return out;
    },
    remove: function (k, id) {
      adapter.write(k, this.get(k).filter(function (r) { return r.id !== id; }));
      this.emit(k + ':changed', { entity: k, id: id, action: 'delete', by: this.role(), at: now() });
    },

    /* ── config (R8) ── */
    cfg: function (id) { var c = adapter.read('config') || {}; return c[id] !== undefined ? c[id] : (DEFAULT_CONFIG[id] !== undefined ? DEFAULT_CONFIG[id] : null); },
    list: function (key) { var c = adapter.read('config') || {}; return (c.lists && c.lists[key]) || (DEFAULT_CONFIG.lists[key] || []); },
    setCfg: function (id, v) { var c = adapter.read('config') || JSON.parse(JSON.stringify(DEFAULT_CONFIG)); c[id] = v; adapter.write('config', c); this.emit('config:changed', { entity: 'config', id: id, data: v, by: this.role(), at: now() }); },

    /* ── event bus: same page + other tabs ── */
    on: function (evt, fn) {
      bus.addEventListener(evt, function (e) { fn(e.detail, evt); });
      if (chan) chan.addEventListener('message', function (m) { if (m.data && (m.data.evt === evt || evt === '*')) fn(m.data.detail, m.data.evt); });
    },
    emit: function (evt, detail) {
      detail = detail || {};
      bus.dispatchEvent(new CustomEvent(evt, { detail: detail }));
      bus.dispatchEvent(new CustomEvent('*', { detail: Object.assign({ evt: evt }, detail) }));
      if (chan) { try { chan.postMessage({ evt: evt, detail: detail }); } catch (e) {} }
      if (!/:set$/.test(evt) && evt !== 'log:changed') {
        var log = adapter.read('eventLog') || [];
        log.unshift({ evt: evt, id: detail.id || null, entity: detail.entity || null, by: detail.by || null, at: detail.at || now() });
        adapter.write('eventLog', log.slice(0, MAX_LOG));
      }
    },

    /* ── rights (A9 matrix, extended with vendor / client roles) ── */
    roles: function () { return this.seed('roles', DEFAULT_ROLES); },
    role: function () { return adapter.read('currentRole') || 'Super Admin'; },
    setRole: function (r) { adapter.write('currentRole', r); this.emit('role:changed', { entity: 'role', id: r, at: now() }); },
    rightOn: function (area) {
      var r = this.roles().filter(function (x) { return x.id === Hawwa.role(); })[0];
      if (!r) return 'F';
      return r.rights[area] || r.rights['*'] || 'N';
    },
    can: function (area, need) { var rank = { N: 0, V: 1, E: 2, F: 3 }; return rank[this.rightOn(area)] >= rank[need || 'V']; },

    /* ── invariants (Config E1) ── */
    guard: function (fn) { guards.push(fn); },

    /* ── action items (R6) ── */
    raise: function (o) {
      var rec = Object.assign({ id: uid('AI'), severity: 'info', status: 'open', raisedBy: this.role(), raisedAt: now() }, o);
      return this.upsert('actionItems', rec, 'action:raised');
    },
    resolve: function (id, note) {
      var a = this.find('actionItems', id); if (!a) return null;
      return this.upsert('actionItems', { id: id, status: 'resolved', resolvedAt: now(), resolvedBy: this.role(), note: note || '' }, 'action:resolved');
    },
    openActions: function () {
      var rank = { alert: 0, warn: 1, info: 2 };
      return this.get('actionItems').filter(function (a) { return a.status === 'open'; })
        .sort(function (a, b) { return (rank[a.severity] - rank[b.severity]) || String(a.dueDate || '').localeCompare(String(b.dueDate || '')); });
    },

    /* ── audit trail ── */
    audit: function (entity, id, action, data) {
      var a = adapter.read('audit') || [];
      a.unshift({ at: now(), by: this.role(), entity: entity, id: id, action: action });
      adapter.write('audit', a.slice(0, 2000));
    },

    /* ── money helpers (R7) ── */
    money: function (n) { return 'QAR ' + Math.round(n || 0).toLocaleString('en-US'); },
    transactions: function (plan) {
      /* T1 = package, T2 = management fee (never financed — BR-SPLIT-02) */
      var pkg = (plan.net != null ? plan.net : plan.subtotal) || 0, fee = plan.mgmtFee || 0, gift = plan.giftApplied || 0;
      var t1 = Math.max(0, pkg - gift), dep = Hawwa.cfg('PAY-005') / 100;
      var rows = [];
      if (plan.payWay === 'draft') return rows;
      if (plan.payWay === 'full') rows.push({ kind: 'T1', label: 'Package — paid in full', amount: t1, due: 'at confirmation' });
      if (plan.payWay === 'split') {
        rows.push({ kind: 'T1-a', label: 'Package — deposit ' + Math.round(dep * 100) + '%', amount: Math.round(t1 * dep), due: 'at service selection' });
        rows.push({ kind: 'T1-b', label: 'Package — balance', amount: t1 - Math.round(t1 * dep), due: 'at activation / birth' });
      }
      if (plan.payWay === 'later') rows.push({ kind: 'T1', label: 'Package — financed by Pay Later provider', amount: t1, due: 'provider settles', method: 'paylater' });
      rows.push({ kind: 'T2', label: 'Management fee ' + Hawwa.cfg('PAY-003') + '%', amount: fee, due: 'same day, collected directly', method: 'direct' });
      return rows;
    },

    /* ── wipe demo data ── */
    reset: function () {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf(NS) === 0) keys.push(k); }
      keys.forEach(function (k) { localStorage.removeItem(k); });
      this.emit('store:reset', { at: now() });
    }
  };

  /* invariants from Configuration E1 */
  Hawwa.guard(function (k, rec) { return k === 'leads' && !rec.node && !Hawwa.find('leads', rec.id) ? 'BR-01 — a lead cannot be saved without a source' : null; });
  Hawwa.guard(function (k, rec) { return k === 'ledger' && rec.kind === 'T2' && rec.method === 'paylater' ? 'BR-SPLIT-02 — the management fee is never financed' : null; });

  /* first-run seeds */
  if (adapter.read('config') == null) adapter.write('config', DEFAULT_CONFIG);
  Hawwa.roles();

  /* other tabs writing to storage → tell this page */
  global.addEventListener('storage', function (e) {
    if (e.key && e.key.indexOf(NS) === 0) bus.dispatchEvent(new CustomEvent('store:external', { detail: { key: e.key.slice(NS.length) } }));
  });

  global.Hawwa = Hawwa;
})(window);

/* offline shell (served over http/https only) */
if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
}
