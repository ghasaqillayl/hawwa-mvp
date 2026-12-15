import asyncio
from playwright.async_api import async_playwright
B='http://localhost:8765/'; R=[]
def rec(a,c,ok,i=''): R.append((a,c,'PASS' if ok else 'FAIL',str(i)[:110]))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(accept_downloads=True); await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        errs=[]
        async def op(path,w=900):
            pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(path+': '+str(e)[:150])); pg.on('dialog',lambda d: asyncio.ensure_future(d.accept()))
            await pg.goto(B+path); await pg.wait_for_timeout(w); return pg
        # money agrees across modules
        crm=await op('HAWWA_CRM.html'); cr=await crm.evaluate("totals().revenue"); await crm.close()
        svc=await op('HAWWA_Services_Management.html'); sr=await svc.evaluate("OFFERS.reduce((a,o)=>a+HW.offerRev(o),0)*1.03"); await svc.close()
        fin=await op('HAWWA_Finance.html'); fr=await fin.evaluate("BOOKINGS.filter(b=>b.status!=='Cancelled').reduce((a,b)=>a+b.base,0)*1.03"); await fin.close()
        rec('Money','CRM revenue = Services client pays = Finance bookings (+3% fee)', abs(cr-sr)<5 and abs(sr-fr)<5, (round(cr),round(sr),round(fr)))
        ex=await op('HAWWA_Executive_Dashboard.html'); e=await ex.evaluate("(()=>({live:HW.ek().live,act:HW.get('plans').filter(p=>p.state==='active').length,txt:document.body.innerText.includes(HW.ek().live+' live')||document.body.innerText.includes(HW.ek().live+'\\nlive')}))()"); await ex.close()
        rec('Executive','“mothers in active care” = active shared plans', e['live']==e['act'], e)
        # one diary: CRM scheduled consult blocks the booking slot
        bk=await op('HAWWA_Consultation_Booking.html'); c=await bk.evaluate("(()=>{const c=HW.get('consults').find(x=>x.status==='Scheduled'&&x.date>=HW.TODAY);return c?{c:c.date+' '+c.time+' '+c.staff,taken:(BOOKED[c.date]||{})[c.staff]||[]}:null})()"); await bk.close()
        rec('Booking','a CRM consultation blocks that consultant\'s slot on the booking page', c and c['c'].split(' ')[1] in c['taken'], c)
        # vendor filing approved → in every module
        fm=await op('HAWWA_Register_Lactation.html')
        await fm.evaluate("""()=>{window.pricedCount=()=>1;Object.assign(state.company,{name:'Milk Moments Qatar',crNumber:'1',tradeLicence:'1',estCard:'1',type:'WLL',contact:'A',mobile:'+97455000000',email:'a@mm.qa',areas:['Doha']});
          state.transport=Object.assign(state.transport||{},{included:'yes'});state.paylater=Object.assign(state.paylater||{},{optin:'yes'});state.payterms=Object.assign(state.payterms||{},{mode:'standard'});
          (state.serviceBlocks||[]).length=0;['contract','declPrice','decl10','decl11'].forEach(k=>state[k]=Object.assign(state[k]||{},{ack:true}));}""")
        async with fm.expect_download(): await fm.evaluate("doSubmit()")
        await fm.close()
        sv=await op('HAWWA_Services_Management.html?dock=open')
        await sv.evaluate("(()=>{const r=document.getElementById('hawwa-dock').shadowRoot;r.querySelector('[data-act=approve]').click()})()"); await sv.wait_for_timeout(1800)
        s2=await sv.evaluate("(()=>({v:VENDORS.filter(v=>v.name==='Milk Moments Qatar').map(v=>v.id),o:OFFERS.filter(o=>VENDORS.some(v=>v.id===o.vendor&&v.name==='Milk Moments Qatar')).length}))()"); await sv.close()
        rec('Flow','approved filing → vendor + Live offers in Services', len(s2['v'])==1 and s2['o']>0, s2)
        vid=s2['v'][0] if s2['v'] else 'x'
        f2=await op('HAWWA_Finance.html'); fv=await f2.evaluate(f"VENDORS.some(v=>v.id==='{vid}')"); await f2.close()
        c2=await op('HAWWA_Master_Calendar.html'); cv=await c2.evaluate(f"VENDORS.some(v=>v.id==='{vid}')"); await c2.close()
        o2=await op('HAWWA_Operations_Portal.html',1500); ov=await o2.evaluate(f"VENDOR_DEFS.some(v=>v.id==='{vid}')"); await o2.close()
        p2=await op('HAWWA_Care_Plan.html'); pv=await p2.evaluate("CATS_ALL.lactation.vendors.some(v=>v.name==='Milk Moments Qatar')"); await p2.close()
        cr2=await op('HAWWA_CRM.html'); crv=await cr2.evaluate("VENDORS.includes('Milk Moments Qatar')"); await cr2.close()
        rec('Flow','…and the same vendor appears in Finance, Calendar, Operations, Care Plan and CRM', fv and cv and ov and pv and crv, (fv,cv,ov,pv,crv))
        # calendar reassignment → client portal team
        cal=await op('HAWWA_Master_Calendar.html')
        r=await cal.evaluate("""(()=>{const pl=PLANS.find(p=>p.staffId&&p.start&&SESSIONS.some(s=>s.planId===p.id&&s.status==='scheduled'));if(!pl)return null;
            const alt=STAFF.find(s=>s.v===pl.vendorId&&s.id!==pl.staffId&&s.cats.indexOf(pl.cat)>-1);if(!alt)return null;
            pl.staffId=alt.id;SESSIONS.filter(s=>s.planId===pl.id&&s.status==='scheduled').forEach(s=>s.staffId=alt.id);document.body.click();return {lead:pl.clientId,line:pl.id,staff:alt.id}})()""")
        await cal.wait_for_timeout(1200); await cal.close()
        if r:
            cl=await op('HAWWA_Client_Portal.html?mother='+r['lead']); t=await cl.evaluate(f"(()=>({{team:TEAM.map(t=>t.id),line:LINES.find(l=>l.id==='{r['line']}').staff}}))()"); await cl.close()
            rec('Flow','staff reassigned on the Master Calendar is who the mother sees', t['line']==r['staff'] and r['staff'] in t['team'], (r,t))
        else: rec('Flow','calendar reassignment test','False','no candidate')
        # reset
        h=await op('index.html'); n0=await h.evaluate("HW.get('vendors').length"); await h.evaluate("Hawwa.reset()"); await h.reload(); await h.wait_for_timeout(800); n1=await h.evaluate("HW.get('vendors').length"); await h.close()
        rec('Reset','“Reset demo data” returns every module to the one starting dataset', n1==24 and n0==25, (n0,n1))
        await b.close()
        for x in R: print('%-12s %-78s %s  %s'%x)
        print('PASS',sum(x[2]=='PASS' for x in R),'/',len(R),'| errors:',errs or 'none')
asyncio.run(main())
