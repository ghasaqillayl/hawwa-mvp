'use strict';
const { Pool } = require('pg');
const cfg = require('./config');
const pool = new Pool({ connectionString: cfg.databaseUrl, ssl: cfg.dbSsl ? { rejectUnauthorized: false } : false, max: 10 });
pool.on('error', (e) => console.error('[db] idle client error', e.message));
/* One write transaction at a time (pg advisory lock): every command sees a consistent dataset. */
async function writeTx(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('SELECT pg_advisory_xact_lock(424242)');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) { try { await c.query('ROLLBACK'); } catch (_) {} throw e; }
  finally { c.release(); }
}
module.exports = { pool, writeTx, query: (q, p) => pool.query(q, p) };
