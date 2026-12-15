/* HAWWA service worker — offline shell. Pages: network first; assets & fonts: cache first. */
const VERSION = 'hawwa-b2e20e23c8';
const PAGES = ["404.html", "HAWWA_Admin_Landing.html", "HAWWA_Affiliate_Portal.html", "HAWWA_CRM.html", "HAWWA_Care_Plan.html", "HAWWA_Client_Portal.html", "HAWWA_Configuration.html", "HAWWA_Consultation_Booking.html", "HAWWA_Doc_Client_Journey.html", "HAWWA_Doc_Integration_Note.html", "HAWWA_Doc_Internal_Operations.html", "HAWWA_Doc_Vendor_Management.html", "HAWWA_Executive_Dashboard.html", "HAWWA_Finance.html", "HAWWA_Master_Calendar.html", "HAWWA_Operations_Portal.html", "HAWWA_Partner_Portal.html", "HAWWA_Push_Gift.html", "HAWWA_Register_Breathwork.html", "HAWWA_Register_Caregiving.html", "HAWWA_Register_Emotional.html", "HAWWA_Register_Household.html", "HAWWA_Register_Lactation.html", "HAWWA_Register_Massage.html", "HAWWA_Register_Meals.html", "HAWWA_Register_Movement.html", "HAWWA_Services_Management.html", "HAWWA_Users.html", "HAWWA_Vendor_Portal.html", "index.html", "login.html", "offline.html"];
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
