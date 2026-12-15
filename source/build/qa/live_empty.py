"""Production start: an empty business. Every page must load without errors and show no sample people, vendors or money.
usage: python3 qa/live_empty.py http://localhost:8091"""
import asyncio, json, sys, re
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8091'
PAGES = ['index.html', 'HAWWA_CRM.html', 'HAWWA_Care_Plan.html', 'HAWWA_Master_Calendar.html', 'HAWWA_Operations_Portal.html', 'HAWWA_Services_Management.html',
         'HAWWA_Finance.html', 'HAWWA_Configuration.html', 'HAWWA_Executive_Dashboard.html', 'HAWWA_Vendor_Portal.html', 'HAWWA_Affiliate_Portal.html',
         'HAWWA_Partner_Portal.html', 'HAWWA_Client_Portal.html', 'HAWWA_Users.html', 'HAWWA_Consultation_Booking.html', 'HAWWA_Push_Gift.html', 'HAWWA_Register_Caregiving.html']
SEED = json.load(open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), '..', 'world', 'seed.json')))
def names(o, out):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in ('name', 'mother', 'vendorName') and isinstance(v, str) and len(v) > 5 and ' ' in v: out.add(v)
            names(v, out)
    elif isinstance(o, list):
        for v in o: names(v, out)
    return out
PEOPLE = set()
for k in ('vendors', 'staff'): names(SEED['supply'][k], PEOPLE)
for k in ('leads', 'partners', 'affiliates', 'staff', 'influencers', 'customers', 'tickets', 'feedback'): names(SEED['crm'][k], PEOPLE)
BASE_WORDS = {'Commercial Registration (CR)', 'Establishment Card', 'Health clearance certificates', 'Trade Licence'} | names(SEED['supply']['cats'], set()) | names(SEED['supply']['subs'], set()) | names(SEED['crm']['nodes'], set())
DEMO = sorted(PEOPLE - BASE_WORDS)
print(len(DEMO), 'sample names to look for')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(); await ctx.route(lambda u: not u.startswith(BASE), lambda r: r.abort())
        await ctx.request.post(BASE + '/api/auth/login', data={'email': 'owner@hawwa.qa', 'password': 'Str0ng-Passw0rd!'})
        bad = 0
        for name in PAGES:
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
            await pg.goto(BASE + '/' + name); await pg.wait_for_timeout(1200)
            txt = await pg.evaluate("() => document.body.innerText")
            hits = [n for n in DEMO if n in txt][:6]
            money = [] if 'Push_Gift' in name else re.findall(r'QAR\s?[1-9][\d,]{3,}', txt)[:4]
            flag = errs or hits or money
            bad += 1 if flag else 0
            print(('FAIL ' if flag else 'PASS ') + name.ljust(36), 'errors:', errs[:2], 'sample names:', hits, 'money:', money, flush=True)
            await pg.close()
        print('PAGES CLEAN', len(PAGES) - bad, '/', len(PAGES))
        await b.close()
asyncio.run(main())
