import asyncio, json, sys
from playwright.async_api import async_playwright
async def main():
    js=open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)), 'integrity.js')).read()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
        ctx=await b.new_context(); await ctx.route(lambda u: not u.startswith('http://localhost'), lambda r: r.abort())
        pg=await ctx.new_page(); await pg.goto('http://localhost:8765/index.html'); await pg.wait_for_timeout(600)
        r=await pg.evaluate(js); print(json.dumps(r['checked'])); 
        for k,v in sorted(r['issues'].items(), key=lambda x:-x[1]['n']): print(f"{v['n']:5d}  {k}   e.g. {v['e']}")
        print('TOTAL RULES BROKEN:', len(r['issues']))
        await b.close()
asyncio.run(main())
