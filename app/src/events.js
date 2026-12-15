/* Live change notifications (Server-Sent Events). Only collection names are sent — never record data —
   so a page knows to refresh; the refreshed page then loads only what its user may see.
   Postgres LISTEN/NOTIFY fans out across several app instances. */
'use strict';
const { Client } = require('pg');
const cfg = require('./config');
const clients = new Set();
let pgListener = null;
function add(req, res) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write('retry: 5000\n\n');
  const c = { res, uid: req.user && req.user.id };
  clients.add(c);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => { clearInterval(ping); clients.delete(c); });
}
function fanout(msg) { const line = 'event: change\ndata: ' + JSON.stringify(msg) + '\n\n'; for (const c of clients) { try { c.res.write(line); } catch (e) {} } }
async function publish(pool, msg) {
  try { await pool.query('SELECT pg_notify($1, $2)', ['hawwa_changes', JSON.stringify(msg).slice(0, 7000)]); }
  catch (e) { fanout(msg); }
}
async function listen() {
  pgListener = new Client({ connectionString: cfg.databaseUrl, ssl: cfg.dbSsl ? { rejectUnauthorized: false } : false });
  pgListener.on('notification', (n) => { try { fanout(JSON.parse(n.payload)); } catch (e) {} });
  pgListener.on('error', (e) => { console.error('[events] listener error', e.message); setTimeout(() => listen().catch(() => {}), 5000); });
  await pgListener.connect(); await pgListener.query('LISTEN hawwa_changes');
}
async function close() { if (pgListener) try { await pgListener.end(); } catch (e) {} for (const c of clients) try { c.res.end(); } catch (e) {} }
module.exports = { add, publish, listen, close, count: () => clients.size };
