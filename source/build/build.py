"""Build the deployable HAWWA web app from the prototype drop.
usage: python3 -I build.py <src Final dir> <out dir> <assets dir>"""
import os, re, sys, shutil, json, hashlib

SRC, OUT, ASSETS = sys.argv[1], sys.argv[2], sys.argv[3]
PUB = os.path.join(OUT, 'public')
ARC = os.path.join(OUT, 'archive-superseded')
VR, BR = 'Vendor Registrations/', 'Business Rules and Config Notes/'

# source file -> (deployed name, module key)
KEEP = {
    'HAWWA_Client_Consultation_Booking (8).html': ('HAWWA_Consultation_Booking.html', 'booking'),
    'HAWWA_CRM_BD_v42.html': ('HAWWA_CRM.html', 'crm'),
    'HAWWA_Care_Plan_v16 (1).html': ('HAWWA_Care_Plan.html', 'careplan'),
    'HAWWA_Master_Calendar (1).html': ('HAWWA_Master_Calendar.html', 'calendar'),
    'HAWWA_Operations_Portal_Network_v21.html': ('HAWWA_Operations_Portal.html', 'ops'),
    'HAWWA_Services_Management_v23 (2).html': ('HAWWA_Services_Management.html', 'services'),
    VR + 'HAWWA_Vendor_Portal.html': ('HAWWA_Vendor_Portal.html', 'vendor'),
    'HAWWA_Affiliate_Portal 6 (1).html': ('HAWWA_Affiliate_Portal.html', 'affiliate'),
    'HAWWA_Partner_Portal 1.html': ('HAWWA_Partner_Portal.html', 'partner'),
    'HAWWA_Push_Gift 2.html': ('HAWWA_Push_Gift.html', 'gift'),
    'HAWWA_Finance_Portal_v3.html': ('HAWWA_Finance.html', 'finance'),
    'HAWWA_Configuration_v24.html': ('HAWWA_Configuration.html', 'config'),
    'HAWWA_Executive_Dashboard_v2.html': ('HAWWA_Executive_Dashboard.html', 'exec'),
    'HAWWA_Client_Portal (2).html': ('HAWWA_Client_Portal.html', 'client'),
    VR + 'HAWWA_Caregiving_v18.html': ('HAWWA_Register_Caregiving.html', 'form-caregiving'),
    VR + 'HAWWA_Massage_BodyWorks_v26.html': ('HAWWA_Register_Massage.html', 'form-massage'),
    VR + 'HAWWA_Lactation_Support_v16.html': ('HAWWA_Register_Lactation.html', 'form-lactation'),
    VR + 'HAWWA_Postpartum_Meals_v13.html': ('HAWWA_Register_Meals.html', 'form-meals'),
    VR + 'HAWWA_Household_Assistance_v16.html': ('HAWWA_Register_Household.html', 'form-household'),
    VR + 'HAWWA_Movement_Exercise_v12.html': ('HAWWA_Register_Movement.html', 'form-movement'),
    VR + 'HAWWA_Emotional_Wellbeing_v16.html': ('HAWWA_Register_Emotional.html', 'form-emotional'),
    VR + 'HAWWA_Relaxation_Breathwork_v14.html': ('HAWWA_Register_Breathwork.html', 'form-breathwork'),
    BR + 'HAWWA_Integration_Development_Note_v2.html': ('HAWWA_Doc_Integration_Note.html', 'doc'),
    BR + 'HAWWA_Client_Journey_Complete.html': ('HAWWA_Doc_Client_Journey.html', 'doc'),
    BR + 'HAWWA_Vendor_Management_Complete.html': ('HAWWA_Doc_Vendor_Management.html', 'doc'),
    BR + 'HAWWA_Internal_Operations_Complete.html': ('HAWWA_Doc_Internal_Operations.html', 'doc'),
}
SUPERSEDED = ['HAWWA_Admin_Landing_v2 (3).html', 'HAWWA_Client_Portal (1).html',
              'HAWWA_Executive_Dashboard.html', 'HAWWA_Executive_Dashboard (1).html']

# every name a file uses for another module -> deployed name
LINKS = {}
def variants(n):
    b = os.path.basename(n)
    return {b, b.replace(' ', '_').replace('(', '_').replace(')', '_')}
for src, (dst, _) in KEEP.items():
    for v in variants(src):
        LINKS[v] = dst
for old in ['HAWWA_Executive_Dashboard.html', 'HAWWA_Executive_Dashboard (1).html']:
    for v in variants(old): LINKS[v] = 'HAWWA_Executive_Dashboard.html'
for v in variants('HAWWA_Client_Portal (1).html'): LINKS[v] = 'HAWWA_Client_Portal.html'
LINKS.update({
    'HAWWA_Admin_Landing_v2 (3).html': 'index.html', 'HAWWA_Admin_Landing_v2__3_.html': 'index.html',
    'HAWWA_Admin_Landing.html': 'index.html',
    'HAWWA_Vendor_Portal_v21 (1).html': 'HAWWA_Vendor_Portal.html', 'HAWWA_Vendor_Portal_v21__1_.html': 'HAWWA_Vendor_Portal.html',
    'HAWWA_Services_Management_v23 (1).html': 'HAWWA_Services_Management.html',
    'HAWWA_Services_Management_v23__1_.html': 'HAWWA_Services_Management.html',
    'HAWWA_Integration_Development_Note.html': 'HAWWA_Doc_Integration_Note.html',
    'HAWWA_Integration_Development_Note_1.html': 'HAWWA_Doc_Integration_Note.html',
})
# a link must not be a prefix-match inside a longer name: match whole file names only
pat = re.compile(r'(?<![A-Za-z0-9_\-])(' + '|'.join(re.escape(k) for k in sorted(LINKS, key=len, reverse=True)) + r')')

BUILD = os.path.dirname(os.path.abspath(sys.argv[0]))
exec(open(os.path.join(BUILD, 'patches.py')).read())
def inject(html, mod):
    head = ('<head>\n<meta name="hawwa-module" content="%s">\n<link rel="manifest" href="manifest.webmanifest">\n'
            '<meta name="theme-color" content="#6E75FF">\n<link rel="icon" href="assets/icon.svg" type="image/svg+xml">\n'
            '<link rel="apple-touch-icon" href="assets/icon-192.png">\n<script src="assets/hawwa-core.js"></script>\n<script src="assets/hawwa-domain.js"></script>\n<script src="assets/hawwa-world.js"></script>' % mod)
    i = html.find('<head>')
    if i < 0: raise SystemExit('no <head>')
    html = html[:i] + head + html[i + 6:]
    j = html.rfind('</body>')
    if j < 0: raise SystemExit('no </body>')
    # names the shell and sync read from a module's own script; a direct accessor works under a strict CSP (no eval)
    names = ['LEADS', 'CONSULTS', 'REFERRALS', 'TICKETS', 'FEEDBACK', 'PARTNERS', 'AFFILIATES', 'PAYOUTS', 'VENDORS', 'OFFERS', 'STAFF', 'PLANS', 'SESSIONS',
             'CATS_ALL', 'CODE', 'CODES', 'CTX', 'P', 'PAYMODE', 'PLAN', 'S', 'T', 'state']
    acc = '<script>window.__HWV=function(n){try{switch(n){' + ''.join("case '%s':return typeof %s==='undefined'?undefined:%s;" % (x, x, x) for x in names) + '}}catch(e){}};</script>\n'
    return html[:j] + acc + '<script src="assets/hawwa-shell.js"></script>\n<script src="assets/hawwa-sync.js"></script>\n' + html[j:]

if os.path.exists(OUT): shutil.rmtree(OUT)
os.makedirs(PUB); os.makedirs(ARC)
report = []
for src, (dst, mod) in KEEP.items():
    with open(os.path.join(SRC, src), encoding='utf-8') as f: html = f.read()
    n = len(pat.findall(html))
    html = pat.sub(lambda m: LINKS[m.group(1)], html)
    html = patch_module(mod, html)
    html = inject(html, mod)
    with open(os.path.join(PUB, dst), 'w', encoding='utf-8') as f: f.write(html)
    report.append((src, dst, mod, n))
for s in SUPERSEDED:
    shutil.copy(os.path.join(SRC, s), os.path.join(ARC, s))
shutil.copytree(ASSETS, os.path.join(PUB, 'assets'))
WD = os.path.join(BUILD, 'world')
seed = open(os.path.join(WD, 'seed.json'), encoding='utf-8').read()
code = open(os.path.join(WD, 'world-core.js'), encoding='utf-8').read() + '\n' + open(os.path.join(WD, 'world-proj.js'), encoding='utf-8').read() + '\n' + open(os.path.join(WD, 'world-commit.js'), encoding='utf-8').read()
dom = open(os.path.join(BUILD, 'shared', 'hawwa-domain.js'), encoding='utf-8').read()
open(os.path.join(PUB, 'assets', 'hawwa-domain.js'), 'w', encoding='utf-8').write(dom)
wver = hashlib.sha1((seed + code + dom).encode()).hexdigest()[:10]
code = code.replace('__WORLD_SEED__', seed).replace('__WORLD_VERSION__', wver)
open(os.path.join(PUB, 'assets', 'hawwa-world.js'), 'w', encoding='utf-8').write(code)
shutil.copy(os.path.join(WD, 'world-sync.js'), os.path.join(PUB, 'assets', 'hawwa-sync.js'))
print('world', wver, len(code))
for extra in ['login.html', 'HAWWA_Users.html', 'index.html', 'HAWWA_Admin_Landing.html', 'manifest.webmanifest', 'sw.js', 'offline.html', '404.html', 'robots.txt']:
    p = os.path.join(os.path.dirname(ASSETS), 'web', extra)
    if os.path.exists(p): shutil.copy(p, os.path.join(PUB, extra))
# cache-bust version for the service worker = hash of all public files
h = hashlib.sha1()
for root, _, files in sorted(os.walk(PUB)):
    for fn in sorted(files):
        with open(os.path.join(root, fn), 'rb') as f: h.update(f.read())
ver = h.hexdigest()[:10]
swp = os.path.join(PUB, 'sw.js')
if os.path.exists(swp):
    pages = sorted(f for f in os.listdir(PUB) if f.endswith('.html'))
    s = open(swp).read().replace('__VERSION__', ver).replace('__PAGES__', json.dumps(pages))
    open(swp, 'w').write(s)
for r in report: print('%-55s -> %-36s %-16s links:%d' % r)
print('build', ver)
DEP = os.path.join(os.path.dirname(ASSETS), 'deploy')
if os.path.isdir(DEP):
    for item in os.listdir(DEP):
        s, d = os.path.join(DEP, item), os.path.join(OUT, item)
        (shutil.copytree if os.path.isdir(s) else shutil.copy2)(s, d)
