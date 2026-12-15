/* Serves the app's pages. Before a page's own scripts run, it receives exactly the records its user may see
   (window.__HAWWA__), so every module renders from the database with no change to how it reads data. */
'use strict';
const fs = require('fs'), path = require('path');
const cfg = require('./config'), access = require('./access'), db = require('./db');
const bootstrap = require('./bootstrap');
const { loadSettings, today } = require('./api');
const files = new Map();
function read(name) {
  if (cfg.isProd && files.has(name)) return files.get(name);
  const p = path.join(cfg.publicDir, name); if (!p.startsWith(cfg.publicDir) || !fs.existsSync(p)) return null;
  const s = fs.readFileSync(p, 'utf8'); files.set(name, s); return s;
}
function safeJson(o) { return JSON.stringify(o).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16)); }
async function serve(req, res, next) {
  let name = decodeURIComponent(req.path.replace(/^\/+/, '')) || 'index.html';
  if (name === 'admin') name = 'index.html';
  if (!/^[A-Za-z0-9_.-]+\.html$/.test(name)) return next();
  const html = read(name); if (html == null) return next();
  const isPublic = access.PUBLIC_PAGES.has(name), area = access.PAGES[name];
  const u = req.user;
  if (!isPublic) {
    if (!u) return res.redirect('/login.html?next=' + encodeURIComponent(req.originalUrl));
    if (!area || !access.can(u.role, area, 'V')) return res.redirect('/' + access.ROLES[u.role].home);
  }
  if (name === 'login.html' || name === 'offline.html' || name === '404.html') return send(res, html);
  const data = await bootstrap.forUser(db, u, name);
  const settings = await loadSettings();
  const boot = { mode: 'server', dataset: cfg.dataset, today: today(), page: name, area: area || 'public',
    right: u ? access.right(u.role, area || 'home') : 'N', rights: u ? access.ROLES[u.role].rights : {}, user: u ? { name: u.name, email: u.email, role: u.role, links: u.links } : null,
    home: u ? access.ROLES[u.role].home : null, portal: u ? !!access.ROLES[u.role].portal : false, fees: settings.fees, data };
  const i = html.indexOf('<head>');
  const out = html.slice(0, i + 6) + '\n<script>window.__HAWWA__=' + safeJson(boot) + ';</script>' + html.slice(i + 6);
  send(res, out);
}
function send(res, html) {
  res.set('Cache-Control', 'no-store');   /* pages carry personal data — never cached */
  res.type('html').send(html);
}
module.exports = { serve };
