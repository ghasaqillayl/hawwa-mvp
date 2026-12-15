/* Applies every migrations/*.sql file once, in order. Safe to run on every deploy. */
'use strict';
const fs = require('fs'), path = require('path');
const { pool } = require('../src/db');
async function migrate() {
  await pool.query('CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())');
  const dir = path.join(__dirname, '../migrations');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    const done = await pool.query('SELECT 1 FROM schema_migrations WHERE version=$1', [f]);
    if (done.rowCount) continue;
    const c = await pool.connect();
    try { await c.query('BEGIN'); await c.query(fs.readFileSync(path.join(dir, f), 'utf8')); await c.query('INSERT INTO schema_migrations(version) VALUES($1)', [f]); await c.query('COMMIT'); console.log('applied', f); }
    catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
  }
}
module.exports = migrate;
if (require.main === module) migrate().then(() => { console.log('migrations up to date'); return pool.end(); }).catch((e) => { console.error(e); process.exit(1); });
