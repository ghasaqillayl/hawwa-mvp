import asyncio, json
from playwright.async_api import async_playwright
R=[]
def rec(c,ok,i=''): R.append(('PASS' if ok else 'FAIL',c,str(i)[:150]))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(); await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        errs=[]
        async def op(u):
            pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(str(e)[:150])); await pg.goto('http://localhost:8765/'+u); await pg.wait_for_timeout(900); return pg
        pg=await op('HAWWA_Finance.html')
        r=await pg.evaluate("""(()=>{const live=BOOKINGS.filter(b=>b.status!=='Cancelled').map(calc);const S=k=>live.reduce((a,c)=>a+c[k],0);
          const P=HW.get('plans').filter(p=>!p.cancelled),pays=HW.get('payments'),vp=HW.get('vendorPays');
          return {fin:{clientTotal:S('clientTotal'),collected:S('collected'),outstanding:S('outstanding'),hawwa:S('hawwaRevenue'),vendorCost:S('vendorCost'),vendorPaid:S('vendorPaid')},
            shared:{clientPays:P.reduce((a,p)=>a+p.clientPays,0),paid:pays.filter(x=>x.status==='Paid').reduce((a,x)=>a+x.amount,0),open:pays.filter(x=>x.status==='Due'||x.status==='Overdue').reduce((a,x)=>a+x.amount,0),
            earns:P.reduce((a,p)=>a+p.earns,0),payout:P.reduce((a,p)=>a+p.payout,0),vpaid:vp.filter(v=>v.status==='Paid').reduce((a,v)=>a+v.amount,0)},
            balanced:JOURNAL.every(j=>j.balanced),n:BOOKINGS.length}})()""")
        f,s=r['fin'],r['shared']; tol=lambda a,b,n=200: abs(a-b)<=n
        rec('Finance client total = Σ plan client pays (package + 3% fee)', tol(f['clientTotal'],s['clientPays']), (f['clientTotal'],round(s['clientPays'])))
        rec('Finance collected = Σ paid client transactions', tol(f['collected'],s['paid']), (f['collected'],s['paid']))
        rec('Finance HAWWA revenue = Services "HAWWA earns" (commission + fee)', tol(f['hawwa'],s['earns']), (f['hawwa'],round(s['earns'])))
        rec('Finance vendor cost = Services vendor payout', tol(f['vendorCost'],s['payout']), (f['vendorCost'],round(s['payout'])))
        rec('Finance vendor paid = Σ paid vendor payout records', tol(f['vendorPaid'],s['vpaid'],50), (f['vendorPaid'],s['vpaid']))
        rec('Every journal entry balances (debits = credits)', r['balanced'])
        # Record collection persists
        bk=await pg.evaluate("(()=>{const b=BOOKINGS.map(calc).find(c=>c.outstanding>0&&c.b.status!=='Cancelled');return b&&{id:b.b.id,plan:b.b.planId}})()")
        await pg.evaluate(f"collectFor('{bk['id']}')"); await pg.close()
        pg=await op('HAWWA_Finance.html')
        after=await pg.evaluate(f"(()=>({{open:HW.get('payments').filter(x=>x.planId==='{bk['plan']}'&&x.status!=='Paid'&&x.status!=='Cancelled').length,pct:BOOKINGS.filter(b=>b.planId==='{bk['plan']}').map(b=>b.collectedPct)}}))()")
        rec('“Record collection” is saved to the shared payments (survives reload)', after['open']==0 and all(x>=0.999 for x in after['pct']), after)
        # Settle vendor persists and respects the verified rule
        st=await pg.evaluate("""(()=>{const vp=HW.get('vendorPays');const due=vp.find(v=>v.kind==='balance'&&v.status==='Due');const early=vp.find(v=>v.kind==='balance'&&v.status==='Not due'&&HW.get('vendorPays').find(a=>a.lineId===v.lineId&&a.kind==='advance'&&a.status==='Paid'));
            const bDue=due&&BOOKINGS.find(b=>b.lineId===due.lineId),bEarly=early&&BOOKINGS.find(b=>b.lineId===early.lineId);if(bDue)settleFor(bDue.id);if(bEarly)settleFor(bEarly.id);return {due:due&&due.lineId,early:early&&early.lineId}})()""")
        await pg.close(); pg=await op('HAWWA_Finance.html')
        v2=await pg.evaluate(f"(()=>({{due:HW.get('vendorPays').find(v=>v.lineId==='{st['due']}'&&v.kind==='balance'),early:HW.get('vendorPays').find(v=>v.lineId==='{st['early']}'&&v.kind==='balance')}}))()")
        dd = v2['due'] or {}
        rec('“Settle vendor” pays a verified balance only once its 10 days have passed', (not st['due']) or (dd.get('status')=='Paid') == (dd.get('due','9999') <= '2026-08-20'), (st['due'], dd.get('status'), dd.get('due')))
        rec('“Settle vendor” refuses a balance before every session is verified', (not st['early']) or (v2['early'] and v2['early']['status']!='Paid'), (st['early'], v2['early'] and v2['early']['status']))
        ig=await pg.evaluate(open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'integrity.js')).read())
        rec('All business rules still hold after Finance actions', not ig['issues'], ig['issues'])
        await pg.close(); await b.close()
        for x in R: print('%-5s %-78s %s'%x)
        print('PASS',sum(x[0]=='PASS' for x in R),'/',len(R),'| errors:',errs or 'none')
asyncio.run(main())
