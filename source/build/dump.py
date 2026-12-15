import asyncio, json, sys
from playwright.async_api import async_playwright
SPEC={
 'HAWWA_CRM.html':['LEADS','LEADREGION','CUSTOMERS','CONSULTS','PARTNERS','AFFILIATES','REFERRALS','PAYOUTS','TICKETS','FEEDBACK','STAFF','VENDORS','AFFTIERS','NODES','INFLUENCERS'],
 'HAWWA_Services_Management.html':['VENDORS','OFFERS','STAFF','CATS','SUBS','PLANS','PKGS','REVIEWS','EVALS'],
 'HAWWA_Care_Plan.html':['SERVICES','CTX','VENDORS'],
 'HAWWA_Master_Calendar.html':['PLANS','SESSIONS','STAFF','VENDORS','SERVICES','CASES','BLOCKS'],
 'HAWWA_Finance.html':['VENDORS','BOOKINGS','CATS','EXPENSES'],
 'HAWWA_Operations_Portal.html':['VENDOR_DEFS','REG','SESSIONS','STAFF','PLANS','VENDORS','CLIENTS','MOTHERS'],
 'HAWWA_Vendor_Portal.html':['VENDOR_DEFS','REG','SESSIONS','STAFF','PLANS','ME','VENDOR'],
 'HAWWA_Client_Portal.html':['LINES','TEAM','SESS','OFFERS','ME','MOTHER','PLAN'],
 'HAWWA_Executive_Dashboard.html':['LEADS','VENDORS','ANCHORS','DATA','KPI'],
 'HAWWA_Affiliate_Portal.html':['ME','REFERRALS','INVITES'],
 'HAWWA_Partner_Portal.html':['PARTNERS'],
}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(); await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        for page,names in SPEC.items():
            pg=await ctx.new_page(); await pg.goto('http://localhost:8765/'+page); await pg.wait_for_timeout(800)
            out={}
            for n in names:
                v=await pg.evaluate(f"""(()=>{{try{{const v=(0,eval)('{n}');return JSON.parse(JSON.stringify(v,(k,x)=>typeof x==='function'?undefined:x))}}catch(e){{return '__MISSING__'}}}})()""")
                if v!='__MISSING__': out[n]=v
            json.dump(out,open(f'dump/{page[:-5]}.json','w'))
            def shape(v):
                if isinstance(v,list): return f'list[{len(v)}] '+(shape(v[0]) if v else '')
                if isinstance(v,dict): return '{'+','.join(list(v.keys())[:18])+('…' if len(v)>18 else '')+'}'
                return type(v).__name__
            print('==',page); [print('  ',k,shape(v)[:230]) for k,v in out.items()]
            await pg.close()
        await b.close()
asyncio.run(main())
