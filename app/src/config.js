/* All settings come from environment variables (see .env.example). */
'use strict';
const path = require('path');
const env = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);
const NODE_ENV = env('NODE_ENV', 'development');
const cfg = {
  env: NODE_ENV,
  isProd: NODE_ENV === 'production',
  port: +env('PORT', 8080),
  databaseUrl: env('DATABASE_URL', 'postgres://postgres@localhost:5432/hawwa'),
  dbSsl: env('DATABASE_SSL', 'false') === 'true',
  sessionSecret: env('SESSION_SECRET', ''),
  sessionHours: +env('SESSION_HOURS', 12),
  publicDir: path.resolve(env('PUBLIC_DIR', path.join(__dirname, '../public'))),
  timeZone: env('TIME_ZONE', 'Asia/Qatar'),
  fixedDate: env('HAWWA_DATE', ''),            // optional: freeze "today" (demos/tests only)
  dataset: env('DATASET', 'live'),              // 'live' (real data) or 'demo' (sample data shown)
  trustProxy: env('TRUST_PROXY', '1'),
  paymentWebhookSecret: env('PAYMENT_WEBHOOK_SECRET', ''),
  publicRateLimit: +env('PUBLIC_RATE_LIMIT', 30),   // public submissions per IP per 15 minutes
  loginRateLimit: +env('LOGIN_RATE_LIMIT', 20),
  rollover: env('ROLLOVER', 'on') !== 'off'          // run the hourly date rules here (keep on for exactly one instance)
};
if (cfg.isProd && (!cfg.sessionSecret || cfg.sessionSecret.length < 32)) {
  console.error('SESSION_SECRET must be set to at least 32 random characters in production.'); process.exit(1);
}
if (cfg.isProd && cfg.fixedDate) console.warn('WARNING: HAWWA_DATE is set — every page will use ' + cfg.fixedDate + ' as today. Remove it for real use.');
if (!cfg.sessionSecret) cfg.sessionSecret = 'dev-only-secret-change-me-dev-only-secret';
module.exports = cfg;
