/* Writes into the one dataset. Every action runs the shared rules (hawwa-domain.js) — in this browser in
   local mode, on the server in server mode — so a booking, plan, payment or payout has one shape everywhere. */
(function (g) {
  'use strict';
  var HW = g.HW;
  function nextNum(key, prefix, floor) {
    return HW.get(key).reduce(function (m, x) { var n = parseInt(String(x.id).replace(prefix, '').replace(/\D/g, ''), 10); return String(x.id).indexOf(prefix) === 0 && !isNaN(n) ? Math.max(m, n) : m; }, floor || 0) + 1;
  }
  HW.nextId = function (key, prefix, floor) { return prefix + nextNum(key, prefix, floor); };
  /* synchronous forms used by module code in local mode (server mode goes through HW.serverAct first) */
  HW.recordPayment = function (id) { return HW.cmdLocal('recordPayment', { id: id }); };
  HW.collectPlan = function (planId) { return HW.cmdLocal('collectPlan', { planId: planId }); };
  HW.settleLine = function (lineId) { return HW.cmdLocal('settleLine', { lineId: lineId }).paid; };
})(window);
