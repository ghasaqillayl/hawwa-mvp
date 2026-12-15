'use strict';
const express = require('express'), helmet = require('helmet'), compression = require('compression'), cookieParser = require('cookie-parser'), path = require('path');
const cfg = require('./config'), auth = require('./auth'), api = require('./api'), pages = require('./pages'), db = require('./db');
function create() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', /^\d+$/.test(cfg.trustProxy) ? +cfg.trustProxy : cfg.trustProxy);
  app.use(helmet({
    contentSecurityPolicy: { useDefaults: false, directives: {
      'default-src': ["'self'"], 'base-uri': ["'self'"], 'object-src': ["'none'"], 'frame-ancestors': ["'self'"], 'form-action': ["'self'"],
      'script-src': ["'self'", "'unsafe-inline'", 'https://unpkg.com', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://unpkg.com', 'https://cdnjs.cloudflare.com'],
      'font-src': ["'self'", 'data:', 'https://fonts.gstatic.com'], 'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'connect-src': ["'self'"], 'frame-src': ["'self'", 'https://www.google.com', 'https://maps.google.com'], 'worker-src': ["'self'"],
      'upgrade-insecure-requests': cfg.isProd ? [] : null } },
    crossOriginEmbedderPolicy: false, hsts: cfg.isProd ? { maxAge: 15552000, includeSubDomains: true } : false
  }));
  app.use((req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next(); });
  app.use(compression());
  app.use(cookieParser());
  app.get('/healthz', async (req, res) => { try { await db.query('SELECT 1'); res.json({ ok: true }); } catch (e) { res.status(503).json({ ok: false }); } });
  app.use(auth.attach);
  app.use('/api', api.router());
  app.get(['/', '/admin', '/book', '/gift', '/login'], (req, res, next) => {
    const m = { '/': 'index.html', '/admin': 'index.html', '/book': 'HAWWA_Consultation_Booking.html', '/gift': 'HAWWA_Push_Gift.html', '/login': 'login.html' };
    req.url = '/' + m[req.path]; next();
  });
  app.get(/\.html$/, (req, res, next) => pages.serve(req, res, next).catch(next));
  app.use(express.static(cfg.publicDir, { index: false, extensions: [], setHeaders: (res, p) => {
    if (/sw\.js$/.test(p)) res.set('Cache-Control', 'no-cache'); else if (/\/assets\//.test(p)) res.set('Cache-Control', 'public, max-age=3600'); } }));
  app.use((req, res) => res.status(404).sendFile(path.join(cfg.publicDir, '404.html'), (e) => e && res.end()));
  app.use((err, req, res, next) => { console.error('[app]', err); res.status(500).send('Something went wrong'); });
  return app;
}
module.exports = { create };
