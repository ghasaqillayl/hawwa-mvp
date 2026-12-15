/* HAWWA service worker — offline shell. Pages: network first; assets & fonts: cache first. */
const VERSION = 'hawwa-__VERSION__';
const PAGES = __PAGES__;
/* only static files are pre-cached; pages with records are never stored on the device when served by the HAWWA server (Cache-Control: no-store) */
const CORE = ['offline.html', 'manifest.webmanifest', 'assets/hawwa-core.js', 'assets/hawwa-domain.js', 'assets/hawwa-shell.js', 'assets/icon.svg', 'assets/icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;
  const isPage = req.mode === 'navigate' || url.pathname.endsWith('.html');
  if (isPage) {
    e.respondWith(fetch(req).then(res => {
      if (res.ok && !/no-store/.test(res.headers.get('Cache-Control') || '')) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('offline.html'))));
    return;
  }
  const cacheable = url.origin === location.origin || /fonts\.(googleapis|gstatic)\.com|unpkg\.com/.test(url.host);
  if (!cacheable) return;
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  })));
});
