"""Production start, first real customer: the whole lifecycle on an empty database.
booking → vendor registration → approval → priced offer → care plan → payment → birth → sessions delivered & verified → vendor paid.
usage: python3 qa/live_flow.py http://localhost:8091"""
import asyncio, sys, subprocess, json, os, time, datetime
def start_server(date=None):
    """(re)start the live server; date simulates the calendar moving on"""
    subprocess.run(['pkill', '-f', 'hawwa-live-test'], capture_output=True); time.sleep(1)
    env = dict(os.environ, DATABASE_URL=os.environ.get('LIVE_DATABASE_URL', 'postgres://postgres@localhost:5433/hawwa_live?host=/tmp'), DATASET='live', PORT='8091',
               PUBLIC_DIR=os.environ.get('PUBLIC_DIR', '/home/claude/dist/hawwa-app/public')); env.pop('HAWWA_DATE', None)
    if date: env['HAWWA_DATE'] = date
    subprocess.Popen(['node', 'src/server.js', 'hawwa-live-test'], cwd=os.environ.get('APP_DIR', '/home/claude/build/server'), env=env, stdout=open('/tmp/server_live.log', 'a'), stderr=subprocess.STDOUT)
    time.sleep(2.5)
from playwright.async_api import async_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8091'
PSQL = __import__('os').environ.get('PSQL', 'psql -h /tmp -p 5433 -U postgres').split() + [__import__('os').environ.get('PGDATABASE_TEST', 'hawwa_live'), '-Atc']   # how to reach the test database
PW = 'Str0ng-Passw0rd!'
INTEGRITY = open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'integrity.js')).read()
results = []
def ok(name, cond, info=''):
    results.append(bool(cond)); print(('PASS ' if cond else 'FAIL ') + name.ljust(80) + ' ' + str(info)[:160], flush=True)
def sql(q): return subprocess.run(PSQL + [q], capture_output=True, text=True).stdout.strip()

async def main():
    start_server()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        async def login(email):
            ctx = await b.new_context(); await ctx.route(lambda u: not u.startswith(BASE), lambda r: r.abort())
            if email: r = await ctx.request.post(BASE + '/api/auth/login', data={'email': email, 'password': PW}); assert r.ok, email
            return ctx
        async def page(ctx, name, wait=1300):
            pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)[:160]))
            await pg.goto(BASE + '/' + name); await pg.wait_for_timeout(wait); return pg, errs

        owner = await login('owner@hawwa.qa')
        pg, _ = await page(owner, 'HAWWA_Users.html')
        for e, n, r in [('ops@hawwa.qa', 'Ops', 'Operations'), ('sales@hawwa.qa', 'Sales', 'Sales & CRM'), ('fin@hawwa.qa', 'Fin', 'Finance')]:
            res = await pg.evaluate("(a) => fetch('/api/users', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email:a[0], name:a[1], role:a[2], password:a[3]})}).then(r => r.status)", [e, n, r, PW])
        ok('Owner creates staff accounts from Users & access', res in (200, 409), res)
        await pg.close()

        # 1. a mother books online
        pub = await login(None)
        pg, errs = await page(pub, 'HAWWA_Consultation_Booking.html')
        bk = await pg.evaluate("() => HW.cmd('book', {name:'Reem Al-Thani', phone:'+97455100200', email:'reem@example.qa', date: HW.addD(HW.TODAY, 1), time:'10:00', due: HW.addD(HW.TODAY, 20)}).then(r => r, e => ({error: e.message}))")
        ok('Mother books her consultation online', bk.get('lead'), bk)
        # 2. a vendor registers
        pg2, errs2 = await page(pub, 'HAWWA_Register_Massage.html')
        fd = await pg2.evaluate("() => HW.cmd('fileVendor', {family:'Massage & Body Works', submission:{company:{name:'Doha Mama Massage', contact:'Lina', email:'lina@dmm.qa', mobile:'+97455300400'}}}).then(r => r, e => ({error: e.message}))")
        ok('Vendor submits a registration', fd.get('id'), fd)
        await pg.close(); await pg2.close()

        # 3. operations approves it
        ops = await login('ops@hawwa.qa')
        pg, errs = await page(ops, 'HAWWA_Services_Management.html', 1800)
        dec = await pg.evaluate("(id) => HW.cmd('decideFiling', {id, approve: true}).then(r => r, e => ({error: e.message}))", fd.get('id'))
        ok('Operations approves the vendor', dec.get('vendor'), dec)
        await pg.close()
        # 4. operations prices its first offer and adds a therapist on the Services screen (module arrays → saved as edits)
        pg, errs = await page(ops, 'HAWWA_Services_Management.html', 1800)
        vid = dec.get('vendor')
        made = await pg.evaluate("""(vid) => { const sub = HW.get('subs').find(s => s.cat === 'massage');
            OFFERS.push({id: 'OF-001', vendor: vid, cat: 'massage', sub: sub.id, bases: sub.bases, hours: sub.hours || null, modes: ['home'], ph: null, price: 350, d15: 5, d30: 10, status: 'Live', bookings: 0, fill: 0});
            STAFF.push({id: vid + '-lina-haddad', vendor: vid, cat: 'massage', sub: sub.id, name: 'Lina Haddad', nat: 'Lebanese', langs: ['English','Arabic'], years: 7, rating: 4.8, status: 'Active', verified: true});
            HW.flush(); return sub.id; }""", vid)
        await pg.wait_for_timeout(1500)
        ok('Priced offer and therapist saved to the database', sql("select count(*) from records where collection='offers'") == '1' and sql("select count(*) from records where collection='staff'") == '1', made)
        ok('Services page has no script errors', not errs, errs[:2])
        await pg.close()

        # 5. sales confirms her care plan (split payment)
        sales = await login('sales@hawwa.qa')
        lead = bk['lead']['id']
        pg, errs = await page(sales, 'HAWWA_Care_Plan.html?lead=' + lead, 1800)
        plan = await pg.evaluate("(a) => HW.cmd('carePlan', {leadId: a[0], mode: 'split', lines: [{offerId: 'OF-001', sessions: 5, staffId: a[1]}]}).then(p => p, e => ({error: e.message}))", [lead, vid + '-lina-haddad'])
        ok('Care plan confirmed and priced by the server', plan.get('id') and plan.get('subtotal'), {k: plan.get(k) for k in ('id', 'subtotal', 'clientPays', 'state', 'error')})
        ok('Care Plan page has no script errors', not errs, errs[:2])
        await pg.close()

        # 6. finance collects the deposit
        fin = await login('fin@hawwa.qa')
        pg, errs = await page(fin, 'HAWWA_Finance.html', 1800)
        dep = sql(f"select id from records where collection='payments' and data->>'planId'='{plan['id']}' and data->>'kind'='T1-a'")
        r = await pg.evaluate("(id) => HW.cmd('recordPayment', {id}).then(() => 'ok', e => e.message)", dep)
        adv = sql(f"select data->>'status' from records where collection='vendorPays' and data->>'planId'='{plan['id']}' and data->>'kind'='advance'")
        ok('Deposit recorded; vendor 20% advance released', r == 'ok' and adv == 'Paid', (r, adv))
        ok('Finance page has no script errors', not errs, errs[:2])
        await pg.close()

        # 7. the baby arrives (confirmed by operations) → sessions scheduled from birth
        pg, errs = await page(ops, 'HAWWA_Master_Calendar.html', 1800)
        cb = await pg.evaluate("(lead) => HW.cmd('confirmBirth', {leadId: lead, birth: HW.addD(HW.TODAY, -1)}).then(r => r, e => ({error: e.message}))", lead)
        held = sql(f"select count(*) from records where collection='sessions' and data->>'planId'='{plan['id']}' and data->>'status'='held'")
        ok('Birth confirmed; held sessions are scheduled', cb.get('birth') and held == '0', (cb, held))
        ok('Calendar page has no script errors', not errs, errs[:2])
        await pg.close()

        # 8. the vendor gets a sign-in; then the calendar moves on 40 days (server restarted with that date)
        pg, _ = await page(owner, 'HAWWA_Users.html')
        await pg.evaluate("(v) => fetch('/api/users', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email:'lina@dmm.qa', name:'Lina', role:'Vendor', password:'Str0ng-Passw0rd!', links:{vendorId: v}})}).then(r => r.status)", vid)
        await pg.close()
        early = await (await page(ops, 'HAWWA_Operations_Portal.html'))[0].evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'delivered'}).then(() => 'ok', e => e.message)",
                                                                             sql(f"select id from records where collection='sessions' and data->>'planId'='{plan['id']}' limit 1"))
        ok('A session cannot be marked delivered before its date', early != 'ok', early)
        later = (datetime.date.fromisoformat(sql("select to_char(now(),'YYYY-MM-DD')")) + datetime.timedelta(days=40)).isoformat()
        start_server(later)
        ok('After 40 days the daily rollover completes the plan (money still open → not closed)', sql(f"select data->>'status' || '/' || (data->>'state') from records where collection='plans' and id='{plan['id']}'") == 'Completed/active', later)
        ss = json.loads(sql(f"select json_agg(id) from records where collection='sessions' and data->>'planId'='{plan['id']}'") or '[]')
        ven = await login('lina@dmm.qa')
        pg, errs = await page(ven, 'HAWWA_Vendor_Portal.html', 1800)
        mine = await pg.evaluate("() => ({v: HW.get('vendors').map(v => v.name), s: HW.get('sessions').length})")
        res = []
        for sid in ss: res.append(await pg.evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'delivered'}).then(() => 'ok', e => e.message)", sid))
        ok('Vendor sees its own work and marks every session delivered', mine['v'] == ['Doha Mama Massage'] and all(x == 'ok' for x in res), (mine, res[:2]))
        ok('Vendor portal has no script errors', not errs, errs[:2])
        await pg.close()
        pg, errs = await page(ops, 'HAWWA_Operations_Portal.html', 1500)
        res = [await pg.evaluate("(id) => HW.cmd('sessionStatus', {id, status: 'verified'}).then(() => 'ok', e => e.message)", sid) for sid in ss]
        bal = sql(f"select data->>'status' from records where collection='vendorPays' and data->>'planId'='{plan['id']}' and data->>'kind'='balance'")
        ok('Operations verifies; the 80% balance becomes due', all(x == 'ok' for x in res) and bal == 'Due', (res[:2], bal))
        await pg.close()

        # 9. finance settles the vendor and collects the rest
        pg, errs = await page(fin, 'HAWWA_Finance.html', 1500)
        line = sql(f"select data->'lines'->0->>'id' from records where collection='plans' and id='{plan['id']}'")
        st = await pg.evaluate("(l) => HW.cmd('settleLine', {lineId: l}).then(r => r, e => ({error: e.message}))", line)
        due = sql(f"select data->>'due' from records where collection='vendorPays' and data->>'planId'='{plan['id']}' and data->>'kind'='balance'")
        ok('Vendor 80% balance paid (its 10 days after the last session have passed)', [x['kind'] for x in st.get('paid', [])] == ['balance'] and due <= later, (st, due))
        co = await pg.evaluate("(p) => HW.cmd('collectPlan', {planId: p}).then(r => r, e => ({error: e.message}))", plan['id'])
        ok('Remaining client payments collected; plan closes', co.get('collected') is not None and sql(f"select count(*) from records where collection='payments' and data->>'planId'='{plan['id']}' and data->>'status'<>'Paid'") == '0' and sql(f"select data->>'state' from records where collection='plans' and id='{plan['id']}'") == 'completed', co)
        r = await pg.evaluate(INTEGRITY)
        ok('Every business rule holds on the live database', not r['issues'], r['issues'] or r['checked'])
        await pg.close()

        # 10. her portal
        pg, _ = await page(owner, 'HAWWA_Users.html')
        await pg.evaluate("(l) => fetch('/api/users', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email:'reem@example.qa', name:'Reem', role:'Client', password:'Str0ng-Passw0rd!', links:{leadId: l}})}).then(r => r.status)", lead)
        await pg.close()
        mom = await login('reem@example.qa')
        pg, errs = await page(mom, 'HAWWA_Client_Portal.html', 1800)
        txt = await pg.evaluate("() => document.body.innerText")
        ok('Mother signs in and sees her plan and therapist', 'Lina' in txt and not errs, errs[:2])
        await pg.close()
        await b.close()
    start_server()
    print(f'PASS {sum(results)} / {len(results)}')
asyncio.run(main())
