// Runs qa/integrity.js (the browser rule check) against a dataset in Node, via a small HW shim.
const fs = require('fs'), vm = require('vm'), path = require('path');
module.exports = function check(world, D, today) {
  const HW = { get: k => world[k] || [], TODAY: today, FEES: D.FEES, split: D.split, diff: D.diff, amountFor: D.amountFor, BASES: D.BASES, vendorCost: D.vendorCost };
  const code = fs.readFileSync(path.join(__dirname, '../../qa/integrity.js'), 'utf8');
  return vm.runInNewContext(code, { HW, Object, Array, JSON, Math, Set });
};
