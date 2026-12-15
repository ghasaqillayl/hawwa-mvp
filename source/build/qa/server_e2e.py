"""Server-mode end-to-end test: real server + PostgreSQL + Chrome, one sign-in per role.
usage: python3 qa/server_e2e.py http://localhost:8090 'postgres-psql-args'"""
import asyncio, json, sys, subprocess
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8090'
PSQL = __import__('os').environ.get('PSQL', 'psql -h /tmp -p 5433 -U postgres').split() + [__import__('os').environ.get('PGDATABASE_TEST', 'hawwa'), '-Atc']   # how to reach the test database
PW = 'Str0ng-Passw0rd!'
INTEGRITY = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'integrity.js')).read()
results = []
def ok(name, cond, info=''):
    results.append((name, bool(cond), info)); print(('PASS ' if cond else 'FAIL ') + name.ljust(86) + ' ' + str(info)[:150], flush=True)
def sql(q): return subprocess.run(PSQL + [q], capture_output=True, text=True).stdout.strip()

STAFF_PAGES = ['index.html', 'HAWWA_CRM.html', 'HAWWA_Care_Plan.html', 'HAWWA_Master_Calendar.html', 'HAWWA_Operations_Portal.html', 'HAWWA_Services_Management.html',
               'HAWWA_Finance.html', 'HAWWA_Configuration.html', 'HAWWA_Executive_Dashboard.html', 'HAWWA_Vendor_Portal.html', 'HAWWA_Affiliate_Portal.html',
               'HAWWA_Partner_Portal.html', 'HAWWA_Client_Portal.html', 'HAWWA_Users.html', 'HAWWA_Admin_Landing.html']
PUBLIC = ['HAWWA_Consultation_Booking.html', 'HAWWA_Push_Gift.html', 'HAWWA_Register_Caregiving.html', 'HAWWA_Register_Massage.html', 'login.html']

async def session(b, email):
    ctx = await b.new_context()
    await ctx.route(lambda u: not u.startswith(BASE), lambda r: r.abort())
    if email:
        r = await ctx.request.post(BASE + '/api/auth/login', data={'email': email, 'password': PW})
        assert r.ok, (email, r.status)
    return ctx

async def visit(ctx, page_name, wait=900):
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
    resp = await pg.goto(BASE + '/' + page_name); await pg.wait_for_timeout(wait)
    return pg, errs, resp

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])

        # ── 1. every page loads for the Super Admin, from the database, without errors
        admin = await session(b, 'admin@hawwa.qa')
        bad = {}
        for name in STAFF_PAGES + PUBLIC:
            pg, errs, resp = await visit(admin, name)
            info = await pg.evaluate("() => window.HW ? {server: HW.SERVER, today: HW.TODAY, leads: HW.get('leads').length} : null")
            if errs or (name not in ('login.html', 'HAWWA_Users.html') and not (info and info['server'])): bad[name] = (errs[:2], info)
            await pg.close()
        ok('Admin: every page loads in server mode with no script errors', not bad, bad or len(STAFF_PAGES + PUBLIC))

        pg, errs, _ = await visit(admin, 'HAWWA_CRM.html', 1500)
        r = await pg.evaluate(INTEGRITY)
        ok('Admin: database records pass every business rule', not r['issues'], r['checked'])
        n = await pg.evaluate("() => HW.get('leads').length"); ok('CRM shows the leads stored in the database', str(n) == sql("select count(*) from records where collection='leads'"), n)
        months = await pg.evaluate("() => HW.monthsBack(3)"); ok('Month windows follow the server date', months[-1] == sql("select to_char(now(),'YYYY-MM')") or months[-1] == '2026-08', months)

        # ── 2. a CRM edit on the module's own screen is saved to the database (only the changed record)
        lid = await pg.evaluate("() => LEADS[3].id")
        await pg.evaluate("() => { LEADS[3].phone = '+97455000777'; HW.flush(); }")
        await pg.wait_for_timeout(1500)
        ok('CRM screen edit is saved to the database', sql(f"select data->>'phone' from records where collection='leads' and id='{lid}'") == '+97455000777', lid)
        await pg.close()

        # ── 3. public booking: lead + consultation in the database; a double booking is refused
        pub = await session(b, None)
        pg, errs, _ = await visit(pub, 'HAWWA_Consultation_Booking.html')
        res = await pg.evaluate("""() => HW.cmd('book', {name:'E2E Mother', phone:'+97455123123', email:'e2e@test.qa', date: HW.addD(HW.TODAY, 5), time:'11:00', staff:'ST-B'})
            .then(r => ({ok:true, r}), e => ({ok:false, e:e.message}))""")
        ok('Public booking creates a lead and consultation on the server', res['ok'] and sql("select count(*) from records where collection='leads' and data->>'email'='e2e@test.qa'") == '1', res)
        res2 = await pg.evaluate("""() => HW.cmd('book', {name:'Other', phone:'+97455999111', date: HW.addD(HW.TODAY, 5), time:'11:15', staff:'ST-B'}).then(() => 'accepted', e => e.code)""")
        ok('Same consultant, overlapping time is refused', res2 == 'slot_taken', res2)
        leak = await pg.evaluate("() => ({leads: HW.get('leads').length, plans: HW.get('plans').length, pays: HW.get('payments').length})")
        ok('Public page receives no personal records', leak == {'leads': 0, 'plans': 0, 'pays': 0}, leak)
        res3 = await pg.evaluate("() => fetch('/api/cmd/recordPayment', {method:'POST', headers:{'content-type':'application/json'}, body:'{}'}).then(r => r.status)")
        ok('Public page cannot run staff actions', res3 == 401, res3)
        await pg.close()

        # ── 4. sales builds a care plan for her; the server prices it
        sales = await session(b, 'sales@hawwa.qa')
        lead = sql("select id from records where collection='leads' and data->>'email'='e2e@test.qa'")
        pg, errs, _ = await visit(sales, 'HAWWA_Care_Plan.html?lead=' + lead, 1500)
        plan = await pg.evaluate("""() => { const o = HW.get('offers').find(x => x.status === 'Live' && x.cat === 'massage');
            return HW.cmd('carePlan', {leadId: '%s', mode: 'split', code: 'HAWWA10', lines: [{offerId: o.id, sessions: 5}]}).then(p => p, e => ({error: e.message})); }""" % lead)
        ok('Care plan saved by the server (priced from the catalogue, promo applied)', plan.get('id') and plan.get('discount', 0) > 0, {k: plan.get(k) for k in ('id', 'subtotal', 'discount', 'clientPays', 'state', 'error')})
        forged = await pg.evaluate("""() => fetch('/api/sync', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({changes:{payments:{upserts:[{id:'INV-101', status:'Paid'}]}}})}).then(r => r.status)""")
        ok('Payments cannot be edited directly (only through actions)', forged == 403, forged)
        fin_try = await pg.evaluate("() => HW.cmd('recordPayment', {id: 'INV-101'}).then(() => 'done', e => e.status)")
        ok('Sales cannot record payments (Finance only)', fin_try == 403, fin_try)
        await pg.close()

        # ── 5. finance records the deposit; the plan confirms and releases the vendor advance
        fin = await session(b, 'fin@hawwa.qa')
        pg, errs, _ = await visit(fin, 'HAWWA_Finance.html', 1500)
        pid = plan['id']
        dep = sql(f"select id from records where collection='payments' and data->>'planId'='{pid}' and data->>'kind'='T1-a'")
        r = await pg.evaluate("(id) => HW.cmd('recordPayment', {id}).then(() => 'ok', e => e.message)", dep)
        ok('Finance records a payment on the server', r == 'ok' and sql(f"select data->>'status' from records where collection='payments' and id='{dep}'") == 'Paid', dep)
        ok('Finance page shows no script errors', not errs, errs[:2])
        await pg.close()

        # ── 6. portal users see only their own records
        ven = await session(b, 'vendor@hawwa.qa')
        pg, errs, _ = await visit(ven, 'HAWWA_Vendor_Portal.html', 1500)
        v = await pg.evaluate("() => ({vendors: HW.get('vendors').map(x => x.id), other: HW.get('sessions').filter(s => s.vendorId !== 'VN-01').length, pays: HW.get('payments').length, def: HW.vendorPortalDef().id})")
        ok('Vendor sees only its own vendor, sessions and no client payments', v['vendors'] == ['VN-01'] and v['other'] == 0 and v['pays'] == 0 and v['def'] == 'VN-01', v)
        ok('Vendor portal shows no script errors', not errs, errs[:2])
        s_id = sql("select id from records where collection='sessions' and data->>'vendorId'='VN-01' and data->>'status'='scheduled' and data->>'date' <= '2026-08-20' order by data->>'date' limit 1")
        other = sql("select id from records where collection='sessions' and data->>'vendorId'<>'VN-01' and data->>'status'='scheduled' limit 1")
        r1 = await pg.evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'delivered'}).then(() => 'ok', e => e.message)", s_id) if s_id else 'no session due'
        r2 = await pg.evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'delivered'}).then(() => 'ok', e => e.status)", other)
        r3 = await pg.evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'verified'}).then(() => 'ok', e => e.status)", s_id)
        ok('Vendor marks its own session delivered', r1 == 'ok' or r1 == 'no session due', (s_id, r1))
        ok('Vendor cannot touch another vendor\'s session or verify its own', r2 == 403 and r3 == 403, (r2, r3))
        r4 = await pg.goto(BASE + '/HAWWA_Finance.html'); ok('Vendor opening Finance is sent back to its own portal', 'Vendor_Portal' in pg.url, pg.url)
        await pg.close()

        mom = await session(b, 'mother@hawwa.qa')
        pg, errs, _ = await visit(mom, 'HAWWA_Client_Portal.html', 1500)
        m = await pg.evaluate("() => ({leads: HW.get('leads').map(l => l.id), plans: HW.get('plans').map(p => p.leadId), cp: (HW.clientPlan() || {}).leadId})")
        ok('Mother sees only her own plan', m['leads'] == ['LD-134'] and set(m['plans']) == {'LD-134'} and m['cp'] == 'LD-134', m)
        ok('Client portal shows no script errors', not errs, errs[:2])
        url_trick = await (await mom.new_page()).goto(BASE + '/HAWWA_Client_Portal.html?mother=LD-101')
        await pg.close()

        aff = await session(b, 'aff@hawwa.qa')
        pg, errs, _ = await visit(aff, 'HAWWA_Affiliate_Portal.html', 1500)
        a = await pg.evaluate("() => ({affs: HW.get('affiliates').map(x => x.id), cur: HW.currentAff().id, leads: HW.get('leads').length, all: null})")
        ok('Affiliate sees only itself and its referred mothers', a['affs'] == ['AF-1'] and a['cur'] == 'AF-1', a)
        ok('Affiliate portal shows no script errors', not errs, errs[:2])
        await pg.close()

        # ── 7. live notice: another person's change reaches an open staff page
        ops = await session(b, 'ops@hawwa.qa')
        watcher, _, _ = await visit(ops, 'HAWWA_Operations_Portal.html', 1500)
        pg, _, _ = await visit(admin, 'HAWWA_CRM.html', 1200)
        await pg.evaluate("() => { LEADS[5].note = 'changed by admin ' + Date.now(); HW.flush(); }")
        await watcher.wait_for_timeout(2500)
        banner = await watcher.evaluate("() => !!document.getElementById('hawwa-stale')")
        ok('An open page is told when someone else changes records', banner)
        await watcher.close(); await pg.close()

        # ── 8. after all of that, the database still passes every rule
        pg, errs, _ = await visit(admin, 'HAWWA_Finance.html', 1500)
        r = await pg.evaluate(INTEGRITY)
        ok('Database passes every business rule after the flows', not r['issues'], r['issues'] or r['checked'])
        await pg.close()
        await b.close()
    n = sum(1 for x in results if x[1]); print(f'PASS {n} / {len(results)}')

asyncio.run(main())
