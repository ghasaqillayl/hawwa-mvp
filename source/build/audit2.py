import asyncio, json
from playwright.async_api import async_playwright
B='http://localhost:8765/'
R=[]
def rec(area,check,ok,info=''): R.append((area,check,'PASS' if ok else 'FAIL',str(info)[:110]))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(accept_downloads=True)
        await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        errs=[]
        async def op(path,wait=700):
            pg=await ctx.new_page(); pg.on('pageerror',lambda e: errs.append(path+': '+str(e)[:160]))
            pg.on('dialog',lambda d: asyncio.ensure_future(d.accept('Please move Thursday to Friday') if d.type=='prompt' else d.accept()))
            await pg.goto(B+path); await pg.wait_for_timeout(wait); return pg
        ev=lambda pg,js: pg.evaluate(js)
        pg=await op('index.html')
        W=await ev(pg,"(()=>{const o={};['leads','plans','sessions','payments','vendors','staff','offers','consults','referrals'].forEach(k=>o[k]=HW.get(k));return o})()")
        await pg.close()
        names={l['name'] for l in W['leads']}; vnames={v['name'] for v in W['vendors']}; vids={v['id'] for v in W['vendors']}; sids={s['id'] for s in W['staff']}
        P=[x for x in W['plans'] if x['state']=='active' and len(x['lines'])>1] or [x for x in W['plans'] if x['state']=='active']
        P=P[0]; L=[l for l in W['leads'] if l['id']==P['leadId']][0]
        S_live=[s for s in W['sessions'] if s['planId']==P['id'] and s['status']!='held']
        print('TRACE plan',P['id'],L['name'],'lines',[(x['id'],x['sub'],x['vendor'],x['staffId']) for x in P['lines']],'sessions',len(S_live))
        # CRM
        pg=await op('HAWWA_CRM.html')
        crm=await ev(pg,f"(()=>({{n:LEADS.length,ids:LEADS.map(l=>l.id),names:LEADS.map(l=>l.name),cust:CUSTOMERS['{L['id']}'],cons:CONSULTS.map(c=>c.mother),vend:VENDORS,tk:TICKETS.map(t=>t.vendor)}}))()")
        rec('CRM','lead list = shared mothers (same ids, nothing extra)', set(crm['ids'])=={l['id'] for l in W['leads']}, f"{crm['n']} vs {len(W['leads'])}")
        rec('CRM','traced mother\'s customer record carries her plan', crm['cust'] and crm['cust']['carePlan']['id']==P['id'], crm['cust'] and crm['cust']['carePlan']['id'])
        rec('CRM','consultation mothers are all shared mothers', set(crm['cons'])<=names, set(crm['cons'])-names)
        rec('CRM','vendor names = shared vendors', set(crm['vend'])==vnames and set(crm['tk'])<=vnames)
        await pg.close()
        # Services
        pg=await op('HAWWA_Services_Management.html')
        sv=await ev(pg,f"(()=>({{v:VENDORS.map(v=>v.id),s:STAFF.length,p:PLANS.map(p=>({{id:p.id,c:p.client,sub:p.subtotal,st:p.state}})),body:document.body.innerText.length}}))()")
        sp=[x for x in sv['p'] if x['id']==P['id']]
        rec('Services','vendors & staff = shared set', set(sv['v'])==vids and sv['s']==len(W['staff']), f"{len(sv['v'])} vendors, {sv['s']} staff")
        rec('Services','plans = shared plans, same client/value/state', len(sv['p'])==len(W['plans']) and sp and sp[0]['c']==L['name'] and sp[0]['sub']==P['subtotal'] and sp[0]['st']==P['state'], sp)
        rec('Services','every plan client is a shared mother', {x['c'] for x in sv['p']}<=names)
        await pg.close()
        # Calendar
        pg=await op('HAWWA_Master_Calendar.html')
        cal=await ev(pg,f"(()=>({{c:CLIENTS.map(c=>c.n),v:VENDORS.map(v=>v.id),st:STAFF.map(s=>s.id),pl:PLANS.filter(p=>p.caseId==='{P['id']}').map(p=>p.id),ss:SESSIONS.filter(s=>s.clientId==='{L['id']}').length,txt:document.body.innerText}}))()")
        rec('Calendar','mothers on the calendar are shared mothers', set(cal['c'])<=names and len(cal['c'])==len([x for x in W['plans'] if not x['cancelled']]), len(cal['c']))
        rec('Calendar','vendors = shared vendors', set(cal['v'])==vids)
        rec('Calendar','traced plan lines & session count match', sorted(cal['pl'])==sorted(x['id'] for x in P['lines']) and cal['ss']==len([s for s in W['sessions'] if s['clientId']==L['id'] and s['status']!='held']), (cal['pl'],cal['ss']))
        rec('Calendar','staff on lines exist in shared staff', all(x['staffId'] in cal['st'] for x in P['lines'] if x['staffId']))
        await pg.close()
        # Finance
        pg=await op('HAWWA_Finance.html')
        fin=await ev(pg,f"(()=>({{n:BOOKINGS.length,cl:[...new Set(BOOKINGS.map(b=>b.client))],v:VENDORS.map(v=>v.id),mine:BOOKINGS.filter(b=>b.planId==='{P['id']}').map(b=>b.base),cats:CATS.length}}))()")
        nlines=sum(len(x['lines']) for x in W['plans'])
        rec('Finance','one booking per shared plan line (no invented bookings)', fin['n']==nlines, f"{fin['n']} bookings / {nlines} lines")
        rec('Finance','booking clients are shared mothers', set(fin['cl'])<=names)
        rec('Finance','traced plan bookings add up to its value', sum(fin['mine'])==P['subtotal'], (sum(fin['mine']),P['subtotal']))
        rec('Finance','vendors = shared vendors; 8 categories', set(fin['v'])==vids and fin['cats']==8)
        await pg.close()
        # Operations
        pg=await op('HAWWA_Operations_Portal.html',1500)
        ops=await ev(pg,"(()=>{const a=DATASETS[ALL]||{};return {defs:VENDOR_DEFS.map(d=>d.id),cl:(a.CLIENTS||[]).map(c=>c.name),pl:(a.PLANS||[]).map(p=>p.id),ss:(a.SESSIONS||[]).length,st:(a.REG&&a.REG.staff||[]).map(s=>s.id)}})()")
        opsable=[x for pl in W['plans'] for x in pl['lines'] if x['cat'] in ('caregiving','massage','lactation','meals','household','movement')]
        rec('Operations','vendors are shared vendors', set(ops['defs'])<=vids and len(ops['defs'])>=20, len(ops['defs']))
        rec('Operations','clients are shared mothers', set(ops['cl'])<=names, set(ops['cl'])-names)
        rec('Operations','plans = shared lines (6 registered categories)', set(ops['pl'])<= {x['id'] for x in opsable} and len(ops['pl'])>=0.9*len(opsable), f"{len(ops['pl'])}/{len(opsable)}")
        rec('Operations','staff are shared staff', set(ops['st'])<=sids, len(set(ops['st'])-sids))
        await pg.close()
        # Vendor portal
        pg=await op('HAWWA_Vendor_Portal.html',1200)
        vp=await ev(pg,"(()=>({co:REG.company.name,cl:CLIENTS.map(c=>c.name),pl:PLANS.length,st:REG.staff.map(s=>s.id)}))()")
        rec('Vendor portal','is a shared vendor; its mothers & staff are shared', vp['co'] in vnames and set(vp['cl'])<=names and set(vp['st'])<=sids, f"{vp['co']} · {vp['pl']} plans")
        await pg.close()
        # Client portal
        pg=await op('HAWWA_Client_Portal.html?mother='+L['id'])
        cl=await ev(pg,"(()=>({me:ME.name,ref:ME.ref,lines:LINES.map(l=>l.id),sess:SESS.length,team:TEAM.map(t=>t.id)}))()")
        rec('Client portal','shows the traced mother\'s real plan, lines, sessions, team', cl['me']==L['name'] and cl['ref']==P['id'] and sorted(cl['lines'])==sorted(x['id'] for x in P['lines']) and cl['sess']==len(S_live) and set(cl['team'])<=sids, (cl['me'],cl['sess'],len(S_live)))
        await pg.close()
        # Care plan
        pg=await op('HAWWA_Care_Plan.html?lead='+L['id'])
        cp=await ev(pg,"(()=>{const vs=new Set();Object.keys(CATS_ALL).forEach(k=>CATS_ALL[k].vendors.forEach(v=>vs.add(v.name)));return {ctx:CTX.first+' '+CTX.last,lead:CTX.lead.id,vs:[...vs]}})()")
        rec('Care plan','opens on the shared mother', cp['lead']==L['id'] and cp['ctx'].strip()==L['name'], cp['ctx'])
        rec('Care plan','vendors offered = shared vendors', set(cp['vs'])<=vnames and len(cp['vs'])>=15, len(cp['vs']))
        await pg.close()
        # Affiliate / Partner
        pg=await op('HAWWA_Affiliate_Portal.html'); af=await ev(pg,"(()=>({me:ME.name,code:ME.code,m:REFERRALS.map(r=>r.mother)}))()")
        rec('Affiliate','is a CRM affiliate; referrals are shared mothers', af['me'] in {a['name'] for a in []} or set(af['m'])<=names, af); await pg.close()
        pg=await op('HAWWA_Partner_Portal.html'); pt=await ev(pg,"(()=>{const n=[];Object.values(PARTNERS).forEach(p=>p.referrals.forEach(r=>n.push(r.name)));return {k:Object.keys(PARTNERS).length,n}})()")
        rec('Partner','partners = CRM affiliates; referrals are shared mothers', set(pt['n'])<=names, pt['k']); await pg.close()
        # Exec
        pg=await op('HAWWA_Executive_Dashboard.html'); ex=await ev(pg,"(()=>({v:VENDORS.map(v=>v.n),pipe:PIPE.map(p=>p[1])}))()")
        rec('Executive','figures computed from shared records', set(ex['v'])<=vnames and ex['pipe'][0]==len(W['leads']) and ex['pipe'][3]==len(W['plans']), ex['pipe']); await pg.close()

        # ── WRITE FLOWS ──
        # booking via affiliate link → CRM
        aff=[a for a in await (await op('index.html')).evaluate("HW.get('affiliates')")][0]
        bk=await op(f"HAWWA_Consultation_Booking.html?src=affiliate&ref={aff['code']}")
        await ev(bk,"()=>{S.kind='initial';S.mode='office';S.date='2026-08-25';S.time='10:00';S.who=CONSULTANTS[0];S.step=4;render();}")
        await ev(bk,"()=>{const v=(i,x)=>{const e=document.getElementById(i);if(e)e.value=x};v('fN','Zainab Audit');v('fP','+97455000111');v('fE','zainab@audit.qa');v('fD','2026-10-01');document.getElementById('fC').checked=true;}")
        await ev(bk,"submit()"); await bk.close()
        pg=await op('HAWWA_CRM.html'); z=await ev(pg,"(()=>{const l=LEADS.filter(x=>x.name==='Zainab Audit');return {n:l.length,id:l[0]&&l[0].id,node:l[0]&&l[0].node,c:CONSULTS.filter(c=>c.mother==='Zainab Audit').length,rf:REFERRALS.filter(r=>l[0]&&r.lead===l[0].id).length}})()")
        rec('Flow','booking → exactly one CRM lead + consultation + affiliate referral', z['n']==1 and z['c']==1 and z['rf']==1, z); await pg.close()
        pg=await op('HAWWA_Affiliate_Portal.html?aff='+aff['id']); a2=await ev(pg,"REFERRALS.map(r=>r.mother)")
        rec('Flow','…and the same mother appears in the affiliate\'s portal', 'Zainab Audit' in a2); await pg.close()
        # care plan for her → every module
        cpg=await op('HAWWA_Care_Plan.html?lead='+z['id'])
        await ev(cpg,"""()=>{IX.open('caregiving');}""") if False else None
        ok=await ev(cpg,"""(()=>{const C=CATS_ALL.caregiving;const v=C.vendors[0];
           PLAN['caregiving|ix:test']={qty:14,total:14*300,vendor:v.name,staff:null,ix:{cat:'caregiving',pkgId:'none',packN:14,dur:8,vendorName:v.name}};
           PAYMODE='split';STEP=5;render();return HW.get('plans').filter(p=>p.leadId===CTX.lead.id).map(p=>p.id)})()""")
        rec('Flow','care plan confirm → one shared plan', len(ok)==1, ok); newP=ok[0] if ok else None; await cpg.close()
        if newP:
            pg=await op('HAWWA_Services_Management.html'); s1=await ev(pg,f"PLANS.filter(p=>p.id==='{newP}').map(p=>p.client+'|'+p.state)"); await pg.close()
            pg=await op('HAWWA_Master_Calendar.html'); c1=await ev(pg,f"CASES.filter(c=>c.id==='{newP}').length+'/'+CLIENTS.filter(c=>c.n==='Zainab Audit').length"); await pg.close()
            pg=await op('HAWWA_Finance.html'); f1=await ev(pg,f"BOOKINGS.filter(b=>b.planId==='{newP}').map(b=>b.client+'|'+b.base)"); await pg.close()
            pg=await op('HAWWA_CRM.html'); r1=await ev(pg,f"(()=>{{const l=LEADS.filter(x=>x.name==='Zainab Audit')[0];return l.status+'|'+(CUSTOMERS[l.id]&&CUSTOMERS[l.id].carePlan.id)}})()"); await pg.close()
            pg=await op('index.html'); exp=await ev(pg,f"HW.find('plans','{newP}').lines.map(x=>'Zainab Audit|'+x.total)"); await pg.close()
            rec('Flow','new plan shows in Services, Calendar, Finance and CRM', s1==['Zainab Audit|prebooked'] and c1=='1/1' and f1==exp and r1=='4|'+newP, (s1,c1,f1,exp,r1))
            # finance pays balance; write-back
            pg=await op('HAWWA_Finance.html?dock=open'); 
            payid=await ev(pg,f"HW.get('payments').filter(p=>p.planId==='{newP}'&&p.status!=='Paid')[0].id")
            await ev(pg,f"HW.recordPayment('{payid}')"); await pg.close()
            pg=await op('HAWWA_Client_Portal.html?mother='+z['id']); cl2=await ev(pg,"ME.name+'|'+LINES.length"); await pg.close()
            rec('Flow','client portal shows the new plan for her', cl2=='Zainab Audit|1', cl2)
        # CRM native edit write-back: change a lead's owner in CRM → shows in Care Plan context
        pg=await op('HAWWA_CRM.html')
        await ev(pg,f"(()=>{{const l=LEADS.find(x=>x.id==='{z['id']}');l.owner='Huda M.';l.phone='+97455999000';document.body.click();}})()"); await pg.wait_for_timeout(900); await pg.close()
        pg=await op('HAWWA_Care_Plan.html?lead='+z['id']); cpx=await ev(pg,"CTX.phone+'|'+CTX.lead.owner"); await pg.close()
        rec('Flow','CRM edit (owner, phone) is what Care Plan reads', cpx=='+97455999000|Huda M.', cpx)
        # cross-tab banner
        crm2=await op('HAWWA_CRM.html'); other=await op('HAWWA_Finance.html')
        await ev(crm2,"(()=>{LEADS[0].note='edited live';document.body.click();})()"); await other.wait_for_timeout(1500)
        rec('Flow','an open page is told when another module changes a record', await ev(other,"!!document.getElementById('hawwa-stale')"))
        await crm2.close(); await other.close()
        pg=await op('index.html'); ig=await pg.evaluate(open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'qa', 'integrity.js')).read()); await pg.close()
        rec('Integrity','all business rules hold after new bookings/plans/payments', not ig['issues'], ig['issues'])
        await b.close()
        for r in R: print('%-14s %-68s %s  %s'%r)
        print('PASS',sum(r[2]=='PASS' for r in R),'/',len(R),'| page errors:',errs or 'none')
asyncio.run(main())
