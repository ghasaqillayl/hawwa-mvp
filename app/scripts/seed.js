/* Loads the starting records.
   --base : production start — the service taxonomy (8 categories, sub-services) and lead-source tree; no people, no money.
   --demo : the full sample dataset (138 mothers, 24 vendors, 505 staff …), dated around today.
   Refuses to run on a database that already has business records unless --force is given. */
'use strict';
const D = require('../shared/hawwa-domain.js');
const SEED = require('../data/seed.json');
const db = require('../src/db'), cfg = require('../src/config');
const { TxStore } = require('../src/store');
const migrate = require('./migrate');
(async () => {
  const mode = process.argv.includes('--demo') ? 'demo' : process.argv.includes('--base') ? 'base' : null;
  if (!mode) { console.error('usage: node scripts/seed.js --base | --demo [--force]'); process.exit(2); }
  await migrate();
  const n = (await db.query("SELECT count(*)::int n FROM records WHERE collection IN ('leads','plans','vendors')")).rows[0].n;
  if (n && !process.argv.includes('--force')) { console.error('The database already has ' + n + ' business records. Re-run with --force to replace everything.'); process.exit(3); }
  const today = cfg.fixedDate || D.todayIn(cfg.timeZone);
  const w = mode === 'demo' ? D.build(SEED, today) : D.buildBase(SEED);
  w.expenses = w.expenses || []; w.employees = w.employees || [];
  await db.writeTx(async (c) => {
    await c.query('DELETE FROM records');
    const st = new TxStore(c, { name: 'seed' });
    await st.preload(Object.keys(w));
    Object.keys(w).forEach((k) => st.save(k, w[k]));
    await st.flush('seed');
  });
  await db.query("INSERT INTO audit_log (action, user_name, after) VALUES ('seed', 'seed', $1)", [JSON.stringify({ mode, today })]);
  console.log('seeded', mode, 'dataset for', today, Object.fromEntries(Object.entries(w).map(([k, v]) => [k, v.length])));
  await db.pool.end();
})().catch((e) => { console.error(e); process.exit(1); });
