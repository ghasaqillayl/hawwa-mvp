import asyncio, os, sys
from playwright.async_api import async_playwright
PUB=sys.argv[1]
pages=sorted(f for f in os.listdir(PUB) if f.endswith('.html') and f not in('offline.html','404.html'))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context()
        await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        first=True
        for f in pages:
            pg=await ctx.new_page(); errs=[]
            pg.on('pageerror',lambda e,errs=errs: errs.append('PAGEERR '+str(e)[:220]))
            pg.on('console',lambda m,errs=errs: m.type=='error' and 'ERR_FAILED' not in m.text and 'Failed to load resource' not in m.text and errs.append('CONSOLE '+m.text[:220]))
            await pg.goto('http://localhost:8765/'+f, wait_until='load'); await pg.wait_for_timeout(900)
            if first:
                st=await pg.evaluate("(()=>{const o={};['leads','consults','plans','sessions','payments','vendors','offers','staff','referrals'].forEach(k=>o[k]=HW.get(k).length);o.states={};HW.get('plans').forEach(p=>o.states[p.state]=(o.states[p.state]||0)+1);o.sess={};HW.get('sessions').forEach(s=>o.sess[s.status]=(o.sess[s.status]||0)+1);o.bytes=JSON.stringify(localStorage).length;return o})()")
                print('WORLD',st); first=False
            print(f'{f:40s} errs={len(errs)}'); [print('   ',e) for e in errs[:5]]
            await pg.close()
        await b.close()
asyncio.run(main())
