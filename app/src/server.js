'use strict';
const cfg = require('./config'), db = require('./db'), events = require('./events');
const migrate = require('../scripts/migrate');
const { create } = require('./app');
const { loadSettings } = require('./api');
(async () => {
  await migrate();
  await loadSettings();
  await events.listen();
  /* daily rules that depend on the date: plans whose last session has passed are completed, late payments marked overdue */
  const { runCommand } = require('./api');
  const rollover = () => runCommand('rollover', {}, { id: null, name: 'daily-rollover', role: 'system' }, null)
    .then((o) => { if (Object.keys(o.changes).length) console.log('rollover', JSON.stringify(o.result)); })
    .catch((e) => console.error('rollover failed', e.message));
  if (cfg.rollover) { await rollover(); const roll = setInterval(rollover, 3600e3); roll.unref(); }
  const server = create().listen(cfg.port, () => console.log(`HAWWA platform listening on :${cfg.port} (${cfg.env}, dataset=${cfg.dataset})`));
  const stop = async () => { console.log('shutting down'); server.close(); await events.close(); await db.pool.end(); process.exit(0); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
})().catch((e) => { console.error('failed to start', e); process.exit(1); });
