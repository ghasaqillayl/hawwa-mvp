// Runs inside the page: checks every shared record against the business rules.
(() => {
  const W = k => HW.get(k), T = HW.TODAY, F = HW.FEES;
  const out = {}; const bad = (rule, item) => { (out[rule] = out[rule] || []).push(item); };
  const by = (l) => Object.fromEntries(l.map(x => [x.id, x]));
  const L = by(W('leads')), P = by(W('plans')), V = by(W('vendors')), O = by(W('offers')), S = by(W('staff')), SU = by(W('subs'));
  const SK = {}; W('staff').forEach(s => (SK[s.id] = SK[s.id] || []).push(s));   // one person, one row per service she is trained for
  const lines = {}; W('plans').forEach(p => p.lines.forEach(x => lines[x.id] = { ...x, plan: p }));
  const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
  // unique ids
  for (const k of ['leads','plans','sessions','payments','consults','vendors','offers']) { const ids = W(k).map(x => x.id); if (new Set(ids).size !== ids.length) bad('duplicate ids in ' + k, ids.length - new Set(ids).size); }
  if (new Set(Object.keys(lines)).size !== W('plans').reduce((a,p)=>a+p.lines.length,0)) bad('duplicate line ids', 1);
  const nm = W('leads').map(l => l.name.toLowerCase()); if (new Set(nm).size !== nm.length) bad('duplicate mother names', nm.length - new Set(nm).size);
  const em = W('leads').map(l => l.email).filter(Boolean); if (new Set(em).size !== em.length) bad('duplicate mother emails', em.length - new Set(em).size);
  // leads
  W('leads').forEach(l => {
    if (l.created > T) bad('lead created in the future', l.id);
    if (l.birth && l.birth > T) bad('birth in the future', l.id);
    if (l.birth && l.due && Math.abs(HW.diff(l.due, l.birth)) > 42) bad('birth >6 weeks from due date', l.id + ' ' + l.due + '/' + l.birth);
    const pl = W('plans').filter(p => p.leadId === l.id);
    if (l.status === 4 && !pl.length) bad('Won lead without a plan', l.id);
    if (pl.length && ![3, 4].includes(l.status)) bad('lead with a plan not at Draft/Won', l.id + ' status ' + l.status);
    if (l.carePlanId && !P[l.carePlanId]) bad('lead points at missing plan', l.id);
    if (pl.length && !pl[0].cancelled && l.value !== Math.round(pl[0].clientPays)) bad('lead value ≠ plan client pays', l.id + ' ' + l.value + ' vs ' + Math.round(pl[0].clientPays));
  });
  // consults
  W('consults').forEach(c => {
    const l = L[c.lead]; if (!l) return bad('consult without lead', c.id);
    if (c.mother !== l.name) bad('consult mother ≠ lead name', c.id);
    if (c.date < l.created) bad('consult before lead was created', c.id + ' ' + c.date + ' < ' + l.created);
    if (c.status === 'Scheduled' && c.date < T) bad('past consult still Scheduled', c.id + ' ' + c.date);
    if (/Attended|No-show/.test(c.status) && c.date > T) bad('future consult marked ' + c.status, c.id);
  });
  // plans & lines
  W('plans').forEach(p => {
    const l = L[p.leadId]; if (!l) return bad('plan without lead', p.id);
    if (p.booked < l.created) bad('plan booked before lead created', p.id);
    if (p.booked > T) bad('plan booked in the future', p.id);
    const cons = W('consults').filter(c => c.lead === l.id && c.status === 'Attended');
    if (!cons.length) bad('plan without an attended consultation', p.id);
    else if (cons.every(c => c.date > p.booked)) bad('plan booked before her consultation', p.id + ' booked ' + p.booked + ' consult ' + cons[0].date);
    if ((p.birth || '') !== (l.birth || '')) bad('plan birth ≠ mother birth', p.id);
    const sub = p.lines.reduce((a, x) => a + x.total, 0);
    if (!near(sub, p.subtotal)) bad('subtotal ≠ Σ lines', p.id);
    const q = HW.split(p.subtotal, p.mode, p.discount || 0);
    for (const k of ['clientPays','commission','mgmt','payout','earns']) if (!near(q[k], p[k])) bad('fee split wrong: ' + k, p.id + ' ' + p[k] + ' vs ' + q[k]);
    if (!near(p.commission, p.subtotal * (p.mode === 'later' ? 0.15 : 0.12))) bad('commission % wrong', p.id);
    p.lines.forEach(x => {
      if (!near(x.unit * x.qty, x.total)) bad('line total ≠ unit × qty', x.id);
      const o = O[x.offerId]; if (!o) return bad('line offer missing', x.id);
      if (o.vendor !== x.vendor || o.sub !== x.sub) bad('line vendor/sub ≠ offer', x.id);
      if (o.status !== 'Live') bad('line on a non-Live offer', x.id);
      const priced = HW.amountFor(o, SU[x.sub], x.hours, x.basis); if (!near(priced, x.unit)) bad('line unit ≠ Services price rule', x.id + ' ' + x.basis + ' ' + x.unit + ' vs ' + priced);
      if (!(SU[x.sub].bases || []).includes(x.basis)) bad('line basis not sold for this service', x.id + ' ' + x.basis);
      if (x.sessions !== x.qty * HW.BASES[x.basis].mult) bad('sessions ≠ qty × basis size', x.id);
      if (!V[x.vendor]) bad('line vendor missing', x.id);
      if (x.staffId) { const s = S[x.staffId]; if (!s) bad('line staff missing', x.id); else if (s.vendor !== x.vendor) bad('line staff from another vendor', x.id); else if (!SK[x.staffId].some(r => r.sub === x.sub)) bad('line staff not qualified for the service', x.id); }
      if (SU[x.sub] && SU[x.sub].cat !== x.cat) bad('line category ≠ service category', x.id);
    });
    // status & state
    const ss = W('sessions').filter(s => s.planId === p.id);
    if (p.cancelled) { if (ss.length) bad('cancelled plan has sessions', p.id); if (p.state !== 'cancelled') bad('cancelled plan state', p.id); }
    else {
      if (!p.birth && p.status !== 'Upcoming') bad('no birth but not Upcoming', p.id);
      if (!p.birth && !['prebooked','awaiting'].includes(p.state)) bad('no birth but state ' + p.state, p.id);
      if (p.birth && p.status === 'Upcoming') bad('birth confirmed but still Upcoming', p.id);
      const last = ss.reduce((m, s) => s.date > m ? s.date : m, '');
      if (p.status === 'Completed' && last >= T) bad('Completed but sessions still to come', p.id);
      if (p.status === 'Active' && last < T) bad('Active but every session is in the past', p.id);
    }
  });
  // sessions
  const perLine = {}; W('sessions').forEach(s => (perLine[s.lineId] = perLine[s.lineId] || []).push(s));
  Object.values(lines).forEach(x => {
    if (x.plan.cancelled) return;
    const ss = (perLine[x.id] || []).sort((a, b) => a.n - b.n);
    if (ss.length !== x.sessions) bad('session count ≠ line sessions', x.id + ' ' + ss.length + '/' + x.sessions);
    ss.forEach((s, i) => {
      if (i && HW.diff(ss[i - 1].date, s.date) !== x.every) bad('session cadence ≠ line cadence', s.id);
      if (s.clientId !== x.plan.leadId || s.vendorId !== x.vendor || s.planId !== x.plan.id) bad('session links ≠ its line', s.id);
      if (x.plan.birth && s.date < x.plan.birth) bad('session before the birth', s.id);
      if (s.date < x.plan.booked && s.status !== 'held') bad('session dated before the plan was booked', s.id + ' ' + s.date + ' < ' + x.plan.booked);
      if (!x.plan.birth && s.status !== 'held') bad('pre-birth session not held', s.id);
      if (x.plan.birth && s.status === 'held') bad('held after birth', s.id);
      if (s.date > T && /verified|delivered/.test(s.status)) bad('future session delivered', s.id);
      if (s.date < T && s.status === 'scheduled') bad('past session still scheduled', s.id);
    });
    if (ss[0] && ss[0].date !== x.lockFrom) bad('first session ≠ line start', x.id);
  });
  // Master Calendar rule: one person, two assigned lines whose windows overlap
  const win = {}; W('plans').forEach(p => { if (p.cancelled) return; p.lines.forEach(x => { if (x.staffId) (win[x.staffId] = win[x.staffId] || []).push([x.lockFrom, x.lockTo, x.id]); }); });
  Object.entries(win).forEach(([sid, ws]) => { for (let i = 0; i < ws.length; i++) for (let j = i + 1; j < ws.length; j++) if (!(ws[i][1] < ws[j][0] || ws[i][0] > ws[j][1])) bad('staff reserved on two overlapping lines', sid + ' ' + ws[i][2] + '/' + ws[j][2]); });
  // staff double-booking (one person, two sessions the same day)
  const day = {}; W('sessions').forEach(s => { if (!s.staffId || s.status === 'held' || s.status === 'moved') return; const k = s.staffId + '|' + s.date; (day[k] = day[k] || []).push(s.id); });
  Object.entries(day).forEach(([k, v]) => { if (v.length > 1) bad('staff double-booked on a day', k + ' ×' + v.length); });
  // payments
  W('plans').forEach(p => {
    const ps = W('payments').filter(x => x.planId === p.id), t1 = ps.filter(x => x.kind.startsWith('T1')), t2 = ps.filter(x => x.kind === 'T2'), gift = ps.filter(x => x.kind === 'GIFT');
    const all = ps.filter(x => x.status !== 'Cancelled' || p.cancelled).reduce((a, x) => a + x.amount, 0);
    if (!near(all, p.clientPays, 2)) bad('Σ client transactions ≠ client pays', p.id + ' ' + all + ' vs ' + p.clientPays);
    if (t2.length !== 1 || t2[0].amount > Math.round(p.mgmt) + 1 || (!gift.length && !near(t2[0].amount, p.mgmt, 1))) bad('T2 fee ≠ 3%', p.id);
    if (!near(p.net == null ? p.subtotal : p.net, p.subtotal - (p.discount || 0))) bad('net ≠ subtotal − discount', p.id);
    if (t2[0] && t2[0].method === 'PayLater') bad('management fee financed (BR-SPLIT-02)', p.id);
    if (p.mode === 'split' && !gift.length) { const a = t1.find(x => x.kind === 'T1-a'); if (!a || !near(a.amount, Math.round((p.net == null ? p.subtotal : p.net) * 0.3), 2)) bad('deposit ≠ 30%', p.id); }
    ps.forEach(x => {
      if (x.status === 'Paid' && (!x.paid || x.paid > T)) bad('paid date missing or in the future', x.id);
      if (x.status === 'Paid' && x.paid < p.booked) bad('paid before the plan was booked', x.id + ' ' + x.paid + ' < ' + p.booked);
      if (x.status === 'Overdue' && x.due >= T) bad('Overdue but not yet due', x.id);
      if (x.status === 'Due' && x.due < T) bad('past due but not Overdue', x.id + ' due ' + x.due);
      if (p.cancelled && x.status === 'Paid') bad('cancelled plan shows a paid amount', x.id);
    });
    if (p.state === 'awaiting' && t1.some(x => x.status === 'Paid')) bad('awaiting payment but package paid', p.id);
    const settling = p.mode === 'later' && t2.some(x => x.status === 'Paid') && t1.every(x => x.method === 'PayLater' && x.due >= T);   // provider settles within 7 days
    if (['prebooked','active','completed'].includes(p.state) && !t1.some(x => x.status === 'Paid') && !settling) bad(p.state + ' but no package payment received', p.id);
    if (p.state === 'completed' && ps.some(x => x.status !== 'Paid')) bad('completed but money still open', p.id);
  });
  // vendor payouts: 20% advance on confirmation, 80% balance only after every session is verified + 10 days
  const VP = {}; W('vendorPays').forEach(v => (VP[v.lineId] = VP[v.lineId] || []).push(v));
  W('plans').forEach(p => p.lines.forEach(x => {
    const vp = VP[x.id] || [];
    if (p.cancelled) { if (vp.some(v => v.status === 'Paid')) bad('vendor paid on a cancelled plan', x.id); return; }
    const cost = HW.vendorCost(x, p.mode), adv = vp.find(v => v.kind === 'advance'), bal = vp.find(v => v.kind === 'balance');
    if (!adv || !bal) return bad('line without vendor payout records', x.id);
    if (adv.amount + bal.amount !== cost) bad('vendor advance + balance ≠ vendor cost', x.id);
    if (!near(adv.amount, cost * 0.2)) bad('vendor advance ≠ 20%', x.id);
    if (adv.status === 'Paid' && (p.state === 'awaiting' || p.draft)) bad('vendor advance paid before the plan was confirmed', x.id);
    if (adv.status !== 'Paid' && !['awaiting'].includes(p.state)) bad('confirmed plan but vendor advance unpaid', x.id);
    const ss = W('sessions').filter(s => s.lineId === x.id);
    if (bal.status === 'Paid' && !ss.every(s => s.status === 'verified')) bad('vendor balance paid before every session was verified', x.id);
    if (bal.status === 'Paid' && bal.paid > T) bad('vendor balance paid in the future', x.id);
  }));
  const vpaySum = W('plans').filter(p => !p.cancelled).reduce((a, p) => a + p.lines.reduce((b, x) => b + HW.vendorCost(x, p.mode), 0), 0);
  const payoutSum = W('plans').filter(p => !p.cancelled).reduce((a, p) => a + p.payout, 0);
  if (!near(vpaySum, payoutSum, W('plans').length)) bad('Σ vendor costs ≠ Σ plan payouts (Services)', vpaySum + ' vs ' + payoutSum);
  // referrals, offers, vendors
  W('referrals').forEach(r => { const pl = W('plans').find(p => p.leadId === r.lead); if (!L[r.lead]) bad('referral without lead', r.id); if (pl && r.value !== Math.round(pl.clientPays)) bad('referral value ≠ plan', r.id); });
  const lc = {}; Object.values(lines).forEach(x => lc[x.offerId] = (lc[x.offerId] || 0) + 1);
  W('offers').forEach(o => { if ((o.bookings || 0) !== (lc[o.id] || 0)) bad('offer bookings ≠ lines on it', o.id + ' ' + o.bookings + '/' + (lc[o.id] || 0)); });
  W('vendors').forEach(v => { const n = W('plans').filter(p => p.lines.some(x => x.vendor === v.id)).length; if ((v.clients || 0) !== n) bad('vendor client count ≠ plans', v.id); });
  const summary = Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { n: v.length, e: v.slice(0, 3) }]));
  return { checked: { leads: W('leads').length, plans: W('plans').length, lines: Object.keys(lines).length, sessions: W('sessions').length, payments: W('payments').length }, issues: summary };
})()
