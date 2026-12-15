/* hawwa-shell.js — integration layer loaded after each module's own script.
   1. Module hooks: turns each prototype's "download / toast" end-points into
      writes on the shared store + events (R1, R2, R3, R4, R6, R7, R9).
   2. The HAWWA dock: a small floating launcher with the live integration panel
      for the current module, the Operations action queue, module navigation,
      role switcher and the event feed. Rendered in a shadow root so it never
      collides with a module's own CSS. */
(function () {
  'use strict';
  if (!window.Hawwa) return;
  var H = window.Hawwa;
  var meta = document.querySelector('meta[name="hawwa-module"]');
  var MOD = meta ? meta.content : 'unknown';
  var AREA = MOD.indexOf('form-') === 0 ? 'form' : MOD;
  var qs = new URLSearchParams(location.search);
  var today = function () { return new Date().toISOString().slice(0, 10); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var Q = H.money;
  /* top-level let/const of a classic script are visible here by name, not on window */
  function g(name) { if (window.__HWV) return window.__HWV(name); try { return (0, eval)(name); } catch (e) { return undefined; } }
  function wrap(name, after, before) {
    var orig = window[name];
    if (typeof orig !== 'function') return false;
    window[name] = function () {
      if (before) { var stop = before.apply(this, arguments); if (stop === false) return; }
      var r = orig.apply(this, arguments);
      try { after && after.apply(this, arguments); } catch (e) { console.error('[hawwa] hook ' + name, e); }
      return r;
    };
    return true;
  }
  var MODULES = [
    { k: 'home', f: 'index.html', n: 'Admin home', s: 'Console & live KPIs', who: 'admin' },
    { k: 'booking', f: 'HAWWA_Consultation_Booking.html', n: 'Consultation booking', s: 'Public booking flow', who: 'public' },
    { k: 'crm', f: 'HAWWA_CRM.html', n: 'CRM / BD', s: 'Leads & business development', who: 'admin' },
    { k: 'careplan', f: 'HAWWA_Care_Plan.html', n: 'Care plan', s: 'Service selection', who: 'admin' },
    { k: 'calendar', f: 'HAWWA_Master_Calendar.html', n: 'Master calendar', s: 'One calendar authority', who: 'admin' },
    { k: 'ops', f: 'HAWWA_Operations_Portal.html', n: 'Operations', s: 'Action queue & delivery', who: 'admin' },
    { k: 'services', f: 'HAWWA_Services_Management.html', n: 'Services management', s: 'Catalogue & approvals', who: 'admin' },
    { k: 'vendor', f: 'HAWWA_Vendor_Portal.html', n: 'Vendor portal', s: 'Registration & delivery', who: 'portal' },
    { k: 'affiliate', f: 'HAWWA_Affiliate_Portal.html', n: 'Affiliate portal', s: 'Referral sales', who: 'portal' },
    { k: 'partner', f: 'HAWWA_Partner_Portal.html', n: 'Partner portal', s: 'All other lead sources', who: 'portal' },
    { k: 'gift', f: 'HAWWA_Push_Gift.html', n: 'Push gift', s: 'Gifting page', who: 'public' },
    { k: 'finance', f: 'HAWWA_Finance.html', n: 'Finance', s: 'Receivables, payouts, ledger', who: 'admin' },
    { k: 'config', f: 'HAWWA_Configuration.html', n: 'Configuration', s: 'Lists, terms, rights', who: 'admin' },
    { k: 'exec', f: 'HAWWA_Executive_Dashboard.html', n: 'Executive dashboard', s: 'Board view', who: 'admin' },
    { k: 'client', f: 'HAWWA_Client_Portal.html', n: 'Client portal', s: "Mother's portal (draft)", who: 'portal' }
  ];
  window.HAWWA_MODULES = MODULES;

  /* ═════════════ MODULE HOOKS — every write goes into the one dataset (HW) ═════════════ */
  var HW = window.HW;
  function srcFromLink() {
    var src = (qs.get('src') || sessionStorage.getItem('hawwa.src') || '').toLowerCase(), ref = qs.get('ref') || sessionStorage.getItem('hawwa.ref') || '';
    if (qs.get('ref')) { sessionStorage.setItem('hawwa.ref', ref); sessionStorage.setItem('hawwa.src', src); }
    if (src === 'affiliate' || src === 'partner') {
      var a = HW.get('affiliates').filter(function (x) { return x.code === ref || x.id === ref || x.name === ref; })[0];
      return { node: a ? a.node : 'SS-11', sourceRef: a ? a.code : ref, aff: a };
    }
    if (src === 'gift') return { node: 'CM-9', sourceRef: ref };
    return { node: 'SS-12', sourceRef: ref || '' };
  }

  /* R1 — vendor registration forms: the filing waits for evaluation in Services Management */
  if (AREA === 'form') {
    var family = MOD.slice(5), filing = false;
    var FAMILY_LABEL = { massage: 'Massage & Body Works', caregiving: 'Caregiving', meals: 'Postpartum Meals', lactation: 'Lactation Support', emotional: 'Emotional Wellbeing', movement: 'Movement & Exercise', breathwork: 'Relaxation & Breathwork', household: 'Household Assistance' };
    var origAlert = window.alert;
    wrap('doSubmit', function () { filing = false; }, function () { filing = true; });
    wrap('exportJSON', function () {
      if (!filing || typeof window.buildSubmission !== 'function') return;
      var sub = window.buildSubmission(), c = sub.company || {};
      window.__hawwaFiled = 'pending';
      HW.cmd('fileVendor', { family: FAMILY_LABEL[family] || family, submission: sub })
        .then(function (r) { HW.notify('Registration received — reference ' + r.id, 'ok'); })
        .catch(function (e) { HW.notify('Your registration was not sent: ' + e.message, 'err', true); });
    });
    window.alert = function (m) {
      if (window.__hawwaFiled && /^Registration prepared/.test(String(m))) {
        m = 'Registration submitted to HAWWA.\n\nThe evaluation team reviews it in Services Management. A copy was also downloaded for your records.';
        window.__hawwaFiled = null;
      }
      return origAlert.call(window, m);
    };
  }

  /* R2 — a website / affiliate / partner / gift booking creates the CRM lead and the consultation */
  if (MOD === 'booking') {
    srcFromLink();
    wrap('submit', function () {
      var S = g('S'); if (!S || S.step !== 5 || !S.ref || HW.find('consults', S.ref)) return;
      var f = S.form || {}, qsrc = (qs.get('src') || sessionStorage.getItem('hawwa.src') || ''), qref = (qs.get('ref') || sessionStorage.getItem('hawwa.ref') || ''), T = g('T'), type = typeof T === 'function' ? T() : {};
      HW.cmd('book', { refNo: S.ref, name: f.name, phone: f.phone, email: f.email, due: f.due, dob: f.dob, area: f.area, notes: f.notes, date: S.date, time: S.time,
        type: (type.name || 'Consultation') + ' · ' + (type.mode || S.mode), staff: (S.who && S.who.id) || 'ST-A', mins: type.mins || 45, src: qsrc, ref: qref })
        .catch(function (e) { HW.notify(e.code === 'slot_taken' ? 'Sorry — that time was just taken by someone else. Please go back and choose another slot.' : 'Your booking was not saved: ' + e.message, 'err', true); });
    });
  }

  /* R3/R4/R7/R9 — the care plan she confirms becomes the plan every module reads */
  if (MOD === 'careplan') {
    var CODES = g('CODES');
    /* the only codes that work are the promotions on file and gift vouchers that were paid for */
    if (CODES) {
      Object.keys(CODES).forEach(function (k) { delete CODES[k]; });
      HW.get('promos').forEach(function (p) { if (p.active !== false) CODES[p.id] = { kind: p.kind === 'pct' ? 'pct' : 'flat', v: p.v, l: p.l || p.id }; });
      HW.get('vouchers').forEach(function (v) { if (v.paid && v.balance > 0) CODES[v.code] = { kind: 'gift', v: v.balance, l: 'Push gift from ' + (((v.from || [])[0] || {}).name || 'family') }; });
    }
    var savedPlan = null;
    wrap('step5', function () {
      if (savedPlan) return;
      var PLAN = g('PLAN'), PAYMODE = g('PAYMODE') || 'draft', CODE = g('CODE'), CTX = g('CTX'), CATS_ALL = g('CATS_ALL');
      if (!PLAN || !Object.keys(PLAN).length || !CTX || !CTX.lead) return;
      var vByName = HW.by(HW.get('vendors'), 'name'), lines = [];
      Object.keys(PLAN).forEach(function (k) {
        var x = PLAN[k], ix = x.ix || {}, cpCat = ix.cat || k.split('|')[0], cat = HW.cpCat(cpCat);
        var pkg = CATS_ALL && CATS_ALL[cpCat] && (CATS_ALL[cpCat].P || []).filter(function (p) { return p.id === ix.pkgId; })[0];
        var subId = (pkg && pkg.subId) || HW.cpSub(cpCat, pkg && pkg.sel), v = vByName[x.vendor] || vByName[ix.vendorName];
        var off = (pkg && pkg.offerId && HW.find('offers', pkg.offerId)) || HW.get('offers').filter(function (o) { return o.sub === subId && (!v || o.vendor === v.id); })[0];
        if (!off) return;
        var st = HW.get('staff').filter(function (s) { return s.vendor === off.vendor && s.sub === off.sub && x.staff && x.staff.indexOf(s.name) > -1; })[0];
        var n = x.qty || ix.packN || 1, hours = off.ph && off.ph[ix.dur] != null ? ix.dur : (off.ph ? +Object.keys(off.ph)[0] : null);
        var pl = HW.priceLine(off, HW.sub(off.sub), hours, n);          /* the Services price rule — same as every other plan */
        if (Math.abs(pl.unit * pl.qty - (x.total || 0)) > 1) console.warn('[hawwa] quote ' + x.total + ' re-priced to catalogue ' + pl.unit * pl.qty);
        lines.push({ sub: off.sub, cat: cat, offerId: off.id, vendor: off.vendor, basis: pl.basis, hours: hours,
          sessions: pl.sessions, qty: pl.qty, unit: pl.unit, total: pl.unit * pl.qty, staffId: st ? st.id : null });
      });
      if (!lines.length) return;
      savedPlan = 'sending';
      HW.cmd('carePlan', { leadId: CTX.lead.id, mode: PAYMODE, code: CODE ? CODE.code : null,
        lines: lines.map(function (x) { return { offerId: x.offerId, hours: x.hours, sessions: x.sessions, staffId: x.staffId }; }) })
        .then(function (p) { savedPlan = p; HW.notify('Care plan ' + p.id + ' saved' + (p.clashes && p.clashes.length ? ' — a staff clash was sent to the calendar' : ''), 'ok'); })
        .catch(function (e) { savedPlan = null; HW.notify('The plan was not saved: ' + e.message, 'err', true); });
    });
  }

  /* R9 — push gift: a registered voucher and a lead for the mother who receives it */
  if (MOD === 'gift') {
    wrap('next3', function () {
      var st = g('state'); if (!st || !st.code || H.find('vouchers', st.code)) return;
      HW.cmd('gift', { code: st.code, amount: st.amount, mode: st.mode, category: st.category, to: st.to, from: st.from, message: st.message, delivery: st.delivery })
        .then(function (r) { if (r.code !== st.code) HW.notify('Your gift code is ' + r.code, 'ok', true); })
        .catch(function (e) { HW.notify('The gift was not registered: ' + e.message, 'err', true); });
    });
  }

  /* ═════════════ DOCK PANELS — only what the module's own screens don't already show ═════════════ */
  function table(rows, cols) {
    if (!rows.length) return '<div class="empty">Nothing here yet.</div>';
    return '<div class="tw"><table><thead><tr>' + cols.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + cols.map(function (c) { return '<td>' + c[1](r) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table></div>';
  }
  function pill(t, tone) { return '<span class="pill ' + (tone || '') + '">' + esc(t) + '</span>'; }
  function btn(label, act, id, tone) { return '<button class="b ' + (tone || '') + '" data-act="' + act + '" data-id="' + esc(id) + '">' + label + '</button>'; }
  var tone = { Paid: 'good', Due: 'warn', Overdue: 'alert', Cancelled: 'alert', submitted: 'info', published: 'good', rejected: 'alert', active: 'good', prebooked: 'info', awaiting: 'warn', completed: 'good', cancelled: 'alert' };
  function shareLink(src, ref) { return location.href.replace(/[^/]*$/, '') + 'HAWWA_Consultation_Booking.html?src=' + src + '&ref=' + encodeURIComponent(ref); }
  function actionsHTML() {
    var list = H.openActions();
    if (!list.length) return '<div class="empty">No open actions. Everything that needs HAWWA lands here.</div>';
    return list.map(function (a) {
      return '<div class="ai ' + a.severity + '"><div><b>' + esc(a.type) + '</b><small>' + esc(a.refId || '') + ' · raised ' + esc((a.raisedAt || '').slice(0, 16).replace('T', ' ')) + '</small></div><div class="row">' +
        (a.link ? '<a class="b" href="' + esc(a.link) + '">Open</a>' : '') + btn('Resolve', 'resolve', a.id, 'pri') + '</div></div>';
    }).join('');
  }
  var PANELS = {
    ops: function () { return '<h4>Action queue <small>alert → warn → info</small></h4>' + actionsHTML(); },
    services: function () {
      return '<h4>Vendor filings <small>from the 8 registration forms</small></h4>' + table(H.get('filings'), [
        ['Vendor', function (r) { return '<b>' + esc(r.vendorName) + '</b><small>' + esc(r.id) + '</small>'; }], ['Family', function (r) { return esc(r.family); }],
        ['Status', function (r) { return pill(r.status, tone[r.status]); }], ['', function (r) { return r.status === 'submitted' ? btn('Approve', 'approve', r.id, 'pri') + btn('Reject', 'reject', r.id) : ''; }]]) +
        '<p style="color:#7C7B92;font-size:12px;margin-top:10px">Approving adds the vendor and its Live offers to the shared catalogue — they then appear in Services, Care Plan, Calendar, Finance and Operations.</p>';
    },
    finance: function () {
      var pays = HW.get('payments').filter(function (x) { return x.status !== 'Paid' && x.status !== 'Cancelled'; }).sort(function (a, b) { return a.due < b.due ? -1 : 1; });
      return '<h4>Open client transactions <small>' + pays.length + ' · T1 package, T2 fee (never financed)</small></h4>' + table(pays.slice(0, 60), [
        ['Mother', function (r) { var l = HW.lead(r.leadId) || {}; return '<b>' + esc(l.name) + '</b><small>' + esc(r.planId) + ' · ' + esc(r.label) + '</small>'; }],
        ['Amount', function (r) { return Q(r.amount) + '<small>due ' + esc(r.due) + '</small>'; }], ['', function (r) { return pill(r.status, tone[r.status]); }], ['', function (r) { return btn('Record payment', 'pay', r.id, 'pri'); }]]) +
        '<h4>Gift vouchers awaiting payment <small>a code redeems only once its purchase is paid</small></h4>' + table(HW.get('vouchers').filter(function (v) { return !v.paid; }), [
        ['Code', function (v) { return '<b>' + esc(v.code) + '</b><small>for ' + esc((v.to || {}).name) + '</small>'; }], ['Amount', function (v) { return Q(v.amount); }], ['', function (v) { return btn('Mark paid', 'vpaid', v.code, 'pri'); }]]);
    },
    config: function () {
      var keys = [['VC-001', 'Vendor commission %'], ['VC-006', 'Vendor advance %'], ['PAY-003', 'Management fee %'], ['PAY-005', 'Split deposit %'], ['PAY-013', 'Draft hold (days)'], ['AFF-RATE', 'Affiliate commission %']];
      return '<h4>Shared terms <small>publishing emits config:changed</small></h4>' + keys.map(function (k) { return '<label class="cfg"><span>' + k[1] + '<small>' + k[0] + '</small></span><input type="number" data-cfg="' + k[0] + '" value="' + esc(H.cfg(k[0])) + '"></label>'; }).join('') +
        '<div class="row" style="margin-top:10px">' + btn('Publish', 'publish', '', 'pri') + '</div>';
    },
    affiliate: function () {
      var a = HW.currentAff(); if (!a) return '';
      return '<h4>Your referral link</h4><div class="link">' + esc(shareLink('affiliate', a.code)) + '</div>' + btn('Copy link', 'copy', shareLink('affiliate', a.code), 'pri') +
        '<p style="color:#7C7B92;font-size:12px;margin-top:10px">Mothers who book through this link appear in your referrals and in the HAWWA CRM as the same record.</p>';
    },
    partner: function () {
      var P = g('P'), p = {}; try { p = P() || {}; } catch (e) {}
      var a = HW.get('affiliates').filter(function (x) { return x.id === p.affId || x.name === p.name; })[0]; if (!a) return '<div class="empty">This partner has no referral code yet.</div>';
      return '<h4>Referral link for ' + esc(a.name) + '</h4><div class="link">' + esc(shareLink('partner', a.code)) + '</div>' + btn('Copy link', 'copy', shareLink('partner', a.code), 'pri');
    },
    client: function () {
      var plans = HW.get('plans').filter(function (p) { return !p.cancelled; }), cur = HW.clientPlan();
      if (HW.SERVER && HW.USER && HW.USER.role === 'Client') return '<div class="row">' + btn('Request a change to my plan', 'change', cur ? cur.id : '', 'pri') + '</div>';
      return '<label class="cfg"><span>Viewing as</span><select data-client>' + plans.map(function (p) { var l = HW.lead(p.leadId) || {}; return '<option value="' + esc(p.leadId) + '"' + (cur && p.id === cur.id ? ' selected' : '') + '>' + esc(l.name) + ' · ' + esc(p.id) + '</option>'; }).join('') + '</select></label>' +
        '<div class="row" style="margin-top:10px">' + btn('Request a change to my plan', 'change', cur ? cur.id : '', 'pri') + '</div>';
    },
    careplan: function () {
      var ls = HW.get('leads').filter(function (l) { return l.status >= 1 && l.status <= 3 && !l.carePlanId; });
      return '<h4>Mothers ready for a plan <small>opens the plan prefilled from her CRM record</small></h4>' + table(ls, [
        ['Mother', function (l) { return '<b>' + esc(l.name) + '</b><small>' + esc(l.id) + ' · ' + esc(HW.nodePath(l.node)) + '</small>'; }], ['', function (l) { return '<a class="b pri" href="?lead=' + encodeURIComponent(l.id) + '">Open</a>'; }]]);
    },
    crm: function () {
      var ls = HW.get('leads').filter(function (l) { return l.status >= 1 && l.status <= 3 && !l.carePlanId; });
      return '<h4>Build a care plan <small>for a mother in consultation</small></h4>' + table(ls, [
        ['Mother', function (l) { return '<b>' + esc(l.name) + '</b><small>' + esc(l.id) + '</small>'; }], ['', function (l) { return '<a class="b pri" href="HAWWA_Care_Plan.html?lead=' + encodeURIComponent(l.id) + '">Build care plan</a>'; }]]);
    }
  };

  function act(a, id, el) {
    if (a === 'resolve') H.resolve(id);
    if (a === 'approve' || a === 'reject') {
      var ok = a === 'approve';
      HW.cmd('decideFiling', { id: id, approve: ok }).then(function (r) { toast(ok ? 'Vendor approved with ' + r.offers.length + ' Live offers — reloading' : 'Filing rejected'); setTimeout(function () { location.reload(); }, 900); })
        .catch(function (e) { HW.notify(e.message, 'err', true); });
    }
    if (a === 'pay') HW.cmd('recordPayment', { id: id }).then(function () { toast('Payment recorded — reloading'); setTimeout(function () { location.reload(); }, 700); }).catch(function (e) { HW.notify(e.message, 'err', true); });
    if (a === 'vpaid') HW.cmd('markVoucherPaid', { code: id }).then(function () { toast('Voucher is now active'); render(); }).catch(function (e) { HW.notify(e.message, 'err', true); });
    if (a === 'logout') { fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).then(function () { location.href = '/login.html'; }); return; }
    if (a === 'publish') {
      el.closest('.panel').querySelectorAll('[data-cfg]').forEach(function (inp) { if (String(H.cfg(inp.dataset.cfg)) !== inp.value) H.setCfg(inp.dataset.cfg, Number(inp.value)); });
      toast('Published — every open module has the new terms');
    }
    if (a === 'copy') { (navigator.clipboard ? navigator.clipboard.writeText(id) : Promise.reject()).then(function () { toast('Link copied'); }, function () { prompt('Copy this link', id); }); }
    if (a === 'change') {
      var txt = prompt('What would you like to change?'); if (!txt) return;
      HW.cmd('clientChange', { planId: id, text: txt }).then(function () { toast('Sent to the HAWWA care team'); }).catch(function (e) { HW.notify(e.message, 'err', true); });
    }
    if (a === 'reset' && !HW.SERVER) { if (confirm('Reset all shared demo data in this browser to the starting dataset?')) { H.reset(); location.reload(); } }
    render();
  }

  /* ═════════════ SERVER MODE: who is signed in, and honest empty states ═════════════ */
  if (HW.SERVER) {
    var U = HW.USER, initials = function (n) { return String(n || '').split(/\s+/).map(function (w) { return w[0] || ''; }).join('').slice(0, 2).toUpperCase(); };
    if (U) {   /* prototype headers named a sample person; show the signed-in person instead */
      document.querySelectorAll('.me-n').forEach(function (e) { e.textContent = U.name; });
      document.querySelectorAll('.me-r').forEach(function (e) { e.textContent = U.role; });
      document.querySelectorAll('.me-av').forEach(function (e) { e.textContent = initials(U.name); });
      if (MOD === 'careplan') document.querySelectorAll('.help').forEach(function (e) { if (/Consultant/.test(e.textContent)) e.innerHTML = 'Consultant: <b>' + esc(U.name) + '</b>'; });
    }
    var EMPTY = {
      careplan: function () { var q = qs.get('lead'); return !(q ? HW.lead(q) : HW.get('leads').some(function (l) { return l.status === 2 || l.status === 3; })) &&
        ['Choose a mother to plan for', 'Open a mother in the CRM after her consultation and choose “Build care plan”.', 'HAWWA_CRM.html', 'Open CRM']; },
      calendar: function () { return !HW.get('plans').length && ['Nothing scheduled yet', 'Sessions appear here as soon as the first care plan is confirmed.', 'HAWWA_Care_Plan.html', 'Build a care plan']; },
      ops: function () { return !HW.get('vendors').length && ['No vendors yet', 'Vendors appear here once a registration is approved in Services Management.', 'HAWWA_Services_Management.html?dock=open', 'Review registrations']; },
      vendor: function () { return !HW.get('vendors').length && [U && U.role === 'Vendor' ? 'Your vendor account is being set up' : 'No vendors yet', U && U.role === 'Vendor' ? 'HAWWA is linking your sign-in to your company. Please check back shortly.' : 'Approve a vendor registration in Services Management, then link a vendor user in Users & access.', U && U.role === 'Vendor' ? '' : 'HAWWA_Users.html', 'Users & access']; },
      partner: function () { return !HW.get('affiliates').length && ['No partners yet', 'Partners and affiliates are added in the CRM; each one gets a sign-in from Users & access.', U && U.role === 'Partner' ? '' : 'HAWWA_CRM.html', 'Open CRM']; },
      affiliate: function () { return !HW.currentAff() && ['No affiliates yet', 'Affiliates are added in the CRM; each one gets a sign-in from Users & access.', U && U.role === 'Affiliate' ? '' : 'HAWWA_CRM.html', 'Open CRM']; },
      client: function () { return !HW.clientPlan() && [U && U.role === 'Client' ? 'Your care plan is on its way' : 'No care plans yet', U && U.role === 'Client' ? 'Once your plan is confirmed with your HAWWA consultant, your sessions, team and payments appear here.' : 'Client portals fill in as soon as a care plan is confirmed.', U && U.role === 'Client' ? '' : 'HAWWA_Care_Plan.html', 'Build a care plan']; }
    };
    var emp = EMPTY[MOD] && EMPTY[MOD]();
    if (emp) {
      document.body.innerHTML = '<main style="min-height:100vh;display:grid;place-items:center;background:#F8F9FE;font:15px/1.6 Manrope,system-ui,sans-serif;color:#2A2A3C;padding:24px"><div style="max-width:460px;text-align:center;background:#fff;border:1px solid #E7E5F2;border-radius:20px;padding:36px 30px">' +
        '<div style="width:44px;height:44px;border-radius:12px;background:linear-gradient(140deg,#6E75FF,#565DE6);display:grid;place-items:center;color:#fff;font:500 22px Georgia,serif;margin:0 auto 14px">H</div>' +
        '<h1 style="font:500 24px Georgia,serif;margin:0 0 8px">' + esc(emp[0]) + '</h1><p style="color:#7C7B92;margin:0 0 20px">' + esc(emp[1]) + '</p>' +
        (emp[2] ? '<a href="' + esc(emp[2]) + '" style="display:inline-block;background:#6E75FF;color:#fff;border-radius:999px;padding:10px 18px;font-weight:700;text-decoration:none">' + esc(emp[3]) + '</a>' : '') +
        (U && !/Vendor|Client|Affiliate|Partner/.test(U.role) ? '<p style="margin:18px 0 0"><a href="index.html" style="color:#565DE6;font-weight:700">Admin home</a></p>' : '') +
        (U ? '<p style="margin:10px 0 0"><button onclick="fetch(\'/api/auth/logout\',{method:\'POST\'}).then(function(){location.href=\'/login.html\'})" style="border:none;background:none;color:#7C7B92;cursor:pointer;font:inherit">Sign out</button></p>' : '') + '</div></main>';
      return;
    }
  }

  /* ═════════════ DOCK UI ═════════════ */
  var hideDock = (MOD === 'booking' || MOD === 'gift' || AREA === 'form' || MOD === 'home') && qs.get('dock') !== '1';
  if (hideDock) return;
  var isPortal = ['vendor', 'affiliate', 'partner', 'client'].indexOf(MOD) > -1;
  var host = document.createElement('div');
  host.id = 'hawwa-dock';
  document.body.appendChild(host);
  var root = host.attachShadow({ mode: 'open' });
  var CSS = ':host{all:initial}*{box-sizing:border-box;font-family:Manrope,system-ui,-apple-system,sans-serif}' +
    '.fab{position:fixed;left:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:8px;padding:9px 14px 9px 10px;border-radius:999px;border:1px solid #E7E5F2;background:rgba(255,255,255,.94);backdrop-filter:blur(10px);box-shadow:0 14px 44px rgba(42,42,60,.14);cursor:pointer;color:#2A2A3C;font-size:12.5px;font-weight:700}' +
    '.fab i{width:26px;height:26px;border-radius:8px;background:linear-gradient(140deg,#6E75FF,#565DE6);display:grid;place-items:center;color:#fff;font-style:normal;font-family:"Playfair Display",Georgia,serif;font-size:14px}' +
    '.fab .n{background:#C4657E;color:#fff;border-radius:999px;padding:1px 7px;font-size:11px}' +
    '.dr{position:fixed;top:0;right:0;bottom:0;width:min(520px,100vw);z-index:2147483001;background:#FCFBFF;border-left:1px solid #E7E5F2;box-shadow:-20px 0 60px rgba(42,42,60,.12);transform:translateX(105%);transition:transform .32s cubic-bezier(.22,1,.36,1);display:flex;flex-direction:column;color:#2A2A3C;font-size:13px}' +
    '.dr.on{transform:none}.hd{padding:18px 20px 10px;display:flex;justify-content:space-between;align-items:center;gap:10px}.hd h3{margin:0;font:500 21px "Playfair Display",Georgia,serif}.hd small{display:block;color:#7C7B92;font-size:11px;letter-spacing:.14em;text-transform:uppercase;font-weight:700}' +
    '.x{border:none;background:#F1EFFB;width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:16px;color:#565DE6}' +
    '.tabs{display:flex;gap:6px;padding:0 20px 10px;border-bottom:1px solid #EFEDF7;flex-wrap:wrap}.tabs button{border:1px solid #E7E5F2;background:#fff;border-radius:999px;padding:6px 12px;font-size:12px;font-weight:700;color:#7C7B92;cursor:pointer}.tabs button.on{background:#6E75FF;color:#fff;border-color:#6E75FF}' +
    '.panel{padding:14px 20px 40px;overflow:auto;flex:1}h4{margin:16px 0 8px;font:600 13px Manrope,sans-serif}h4 small{font-weight:500;color:#A3A2B8;margin-left:6px}' +
    'table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #EFEDF7;border-radius:12px;overflow:hidden;font-size:12px}th{text-align:left;color:#A3A2B8;font-weight:700;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;padding:8px 10px;background:#F8F9FE}td{padding:8px 10px;border-top:1px solid #F3F2F9;vertical-align:top}td small{display:block;color:#A3A2B8;font-size:11px;margin-top:2px;word-break:break-all}.tw{overflow-x:auto;border-radius:12px}' +
    '.pill{display:inline-block;padding:2px 9px;border-radius:999px;background:#F1EFFB;color:#565DE6;font-size:11px;font-weight:700;white-space:nowrap;text-transform:capitalize}.pill.good{background:#F0F6E8;color:#6E9A4A}.pill.warn{background:#FAF3E6;color:#C08A2E}.pill.alert{background:#FBEDF0;color:#C4657E}.pill.info{background:#EAF2FC;color:#4E86C4}' +
    '.b{display:inline-block;border:1px solid #E7E5F2;background:#fff;color:#2A2A3C;border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:700;cursor:pointer;text-decoration:none;margin:2px 4px 2px 0;white-space:nowrap}.b.pri{background:#6E75FF;border-color:#6E75FF;color:#fff}.b:hover{filter:brightness(.96)}' +
    '.ai{display:flex;justify-content:space-between;gap:10px;align-items:center;background:#fff;border:1px solid #EFEDF7;border-left:4px solid #4E86C4;border-radius:12px;padding:10px 12px;margin-bottom:8px}.ai.warn{border-left-color:#C08A2E}.ai.alert{border-left-color:#C4657E}.ai small{display:block;color:#A3A2B8;font-size:11px;margin-top:3px}.row{display:flex;flex-wrap:wrap;gap:4px}' +
    '.empty{padding:16px;border:1px dashed #E7E5F2;border-radius:12px;color:#7C7B92;background:#fff}.kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px;margin:8px 0}.kpis div{background:#fff;border:1px solid #EFEDF7;border-radius:12px;padding:10px 12px}.kpis small{display:block;color:#7C7B92;font-size:11px}.kpis b{font:600 18px "Playfair Display",Georgia,serif}' +
    '.mods{display:grid;grid-template-columns:1fr 1fr;gap:8px}.tile,.mods a{display:block;background:#fff;border:1px solid #EFEDF7;border-radius:12px;padding:10px 12px;text-decoration:none;color:#2A2A3C;font-weight:700;font-size:12.5px}.mods a small{display:block;color:#A3A2B8;font-weight:500;font-size:11px;margin-top:2px}.mods a.me{border-color:#6E75FF;background:#F1EFFB}.grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
    '.cfg{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#fff;border:1px solid #EFEDF7;border-radius:12px;padding:8px 12px;margin-bottom:6px}.cfg small{display:block;color:#A3A2B8;font-size:10.5px}.cfg input,.cfg select{border:1px solid #E7E5F2;border-radius:8px;padding:6px 8px;font:inherit;width:120px}.cfg select{width:auto}' +
    '.link{font-family:ui-monospace,monospace;font-size:11px;background:#fff;border:1px solid #EFEDF7;border-radius:10px;padding:8px 10px;word-break:break-all;margin-bottom:6px}.ev{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #F3F2F9;font-size:12px}.ev code{color:#565DE6;font-weight:700}.ev small{color:#A3A2B8}' +
    '.toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%) translateY(20px);opacity:0;background:#2A2A3C;color:#fff;padding:10px 16px;border-radius:999px;font-size:12.5px;z-index:2147483002;transition:.25s}.toast.on{opacity:1;transform:translateX(-50%)}' +
    '.foot{padding:10px 20px;border-top:1px solid #EFEDF7;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11.5px;color:#7C7B92}.foot select{border:1px solid #E7E5F2;border-radius:8px;padding:4px 6px;font:inherit}';
  var tabs = (PANELS[MOD] ? [['live', 'Live']] : []).concat(isPortal ? [] : [['inbox', 'Action queue'], ['mods', 'Modules'], ['feed', 'Events']]);
  var tab = tabs.length ? tabs[0][0] : 'mods';
  var me = MODULES.filter(function (m) { return m.k === MOD; })[0] || { n: MOD };
  root.innerHTML = '<style>' + CSS + '</style><button class="fab" title="HAWWA integration dock"><i>H</i><span>HAWWA</span><span class="n" hidden></span></button>' +
    '<aside class="dr" role="dialog" aria-label="HAWWA integration dock"><div class="hd"><div><small>Connected · ' + esc(me.n) + '</small><h3>HAWWA platform</h3></div><button class="x" aria-label="Close">×</button></div><div class="tabs"></div><div class="panel"></div>' +
    (HW.SERVER ? '<div class="foot"><span>' + esc(HW.USER ? HW.USER.name + ' · ' + HW.USER.role : 'Not signed in') + '</span>' + (isPortal ? '' : '<a class="b" href="index.html">Admin home</a>') + (HW.USER ? '<button class="b" data-act="logout">Sign out</button>' : '') + '</div>'
      : '<div class="foot"><label>Role <select class="role"></select></label>' + (isPortal ? '' : '<a class="b" href="index.html">Admin home</a>') + '<button class="b" data-act="reset">Reset demo data</button></div>') + '</aside><div class="toast"></div>';
  var fab = root.querySelector('.fab'), dr = root.querySelector('.dr'), tb = root.querySelector('.tabs'), pn = root.querySelector('.panel');
  function toast(m) { var t = root.querySelector('.toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._x); t._x = setTimeout(function () { t.classList.remove('on'); }, 2200); }
  window.HawwaToast = toast;
  var rs = root.querySelector('.role') || document.createElement('select');
  rs.innerHTML = H.roles().map(function (r) { return '<option' + (r.id === H.role() ? ' selected' : '') + '>' + esc(r.id) + '</option>'; }).join('');
  rs.onchange = function () { H.setRole(rs.value); render(); };
  fab.onclick = function () { dr.classList.add('on'); render(); };
  root.querySelector('.x').onclick = function () { dr.classList.remove('on'); };
  root.addEventListener('click', function (e) {
    var t = e.target.closest('[data-act]'); if (t) { e.preventDefault(); act(t.dataset.act, t.dataset.id, t); return; }
    var tt = e.target.closest('[data-tab]'); if (tt) { tab = tt.dataset.tab; render(); }
  });
  root.addEventListener('change', function (e) { if (e.target.matches('[data-client]')) { sessionStorage.setItem('hawwa.client', e.target.value); location.reload(); } });

  function render() {
    var n = H.openActions().length, badge = root.querySelector('.fab .n');
    badge.hidden = !n || isPortal; badge.textContent = n;
    tb.innerHTML = tabs.map(function (t) { return '<button data-tab="' + t[0] + '" class="' + (t[0] === tab ? 'on' : '') + '">' + t[1] + (t[0] === 'inbox' && n ? ' · ' + n : '') + '</button>'; }).join('');
    if (!dr.classList.contains('on')) return;
    if (!H.can(AREA, 'V')) { pn.innerHTML = '<div class="empty">The role <b>' + esc(H.role()) + '</b> has no access to this module (Configuration A9).</div>'; return; }
    if (tab === 'live' && PANELS[MOD]) pn.innerHTML = PANELS[MOD]();
    if (tab === 'inbox') pn.innerHTML = '<h4>Needs HAWWA <small>from every module (R6)</small></h4>' + actionsHTML();
    if (tab === 'mods') pn.innerHTML = '<div class="mods">' + MODULES.filter(function (m) { return H.can(m.k, 'V'); }).map(function (m) { return '<a class="' + (m.k === MOD ? 'me' : '') + '" href="' + m.f + '">' + esc(m.n) + '<small>' + esc(m.s) + '</small></a>'; }).join('') + '</div>';
    if (tab === 'feed') pn.innerHTML = '<h4>Event bus <small>latest first</small></h4>' + ((H.raw('eventLog') || []).slice(0, 80).map(function (e) { return '<div class="ev"><span><code>' + esc(e.evt) + '</code> ' + esc(e.id || '') + '</span><small>' + esc((e.at || '').slice(11, 19)) + '</small></div>'; }).join('') || '<div class="empty">No events yet.</div>');
  }
  H.on('*', function () { render(); });
  window.addEventListener('storage', function (e) { if (e.key && e.key.indexOf('hawwa.') === 0) render(); });
  render();
  if (qs.get('dock') === 'open') fab.click();
})();
