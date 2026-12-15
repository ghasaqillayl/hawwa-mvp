# Per-module source patches: point each module's data at the one HAWWA dataset.
import re

def match_end(s, i):
    """s[i] is '[' or '{' — return index just past its matching close, skipping strings/templates/comments."""
    stack = []; n = len(s); j = i
    while j < n:
        c = s[j]
        if c in '[{(':
            stack.append(c); j += 1; continue
        if c in ']})':
            stack.pop(); j += 1
            if not stack: return j
            continue
        if c in '"\'':
            q = c; j += 1
            while j < n and s[j] != q:
                j += 2 if s[j] == '\\' else 1
            j += 1; continue
        if c == '`':
            j += 1; depth = 0
            while j < n:
                if s[j] == '\\': j += 2; continue
                if s[j] == '`' and depth == 0: break
                if s[j] == '$' and j + 1 < n and s[j + 1] == '{': depth += 1; j += 2; continue
                if s[j] == '}' and depth > 0: depth -= 1
                j += 1
            j += 1; continue
        if c == '/' and j + 1 < n and s[j + 1] == '/':
            j = s.find('\n', j); j = n if j < 0 else j; continue
        if c == '/' and j + 1 < n and s[j + 1] == '*':
            j = s.find('*/', j) + 2; continue
        j += 1
    raise ValueError('unbalanced at %d' % i)

def wrap_decl(s, kw_name, proj, occurrence=1):
    """`const NAME=<literal>` → `const NAME=HW.p('proj',<literal>)`"""
    pat = re.compile(r'(?m)^(\s*)(?:const|let|var)\s+' + re.escape(kw_name) + r'\s*=\s*')
    ms = list(pat.finditer(s))
    if len(ms) < occurrence: raise SystemExit('decl not found: %s (%s)' % (kw_name, proj))
    m = ms[occurrence - 1]; i = m.end()
    if s[i] not in '[{': raise SystemExit('not a literal: %s' % kw_name)
    e = match_end(s, i)
    return s[:i] + "HW.p('%s'," % proj + s[i:e] + ')' + s[e:]

def after_iife(s, start_marker, code):
    i = s.find(start_marker)
    if i < 0: raise SystemExit('marker not found: ' + start_marker)
    j = s.find('{', i)
    e = match_end(s, j)          # end of function body
    k = s.find(';', e) + 1       # past `)();`
    return s[:k] + '\n' + code + '\n' + s[k:]

def insert_before(s, anchor, code, count=1):
    if s.count(anchor) < 1: raise SystemExit('anchor not found: ' + anchor[:60])
    return s.replace(anchor, code + anchor, count)

def replace_once(s, old, new):
    if old not in s: raise SystemExit('text not found: ' + old[:60])
    return s.replace(old, new, 1)

def unify_today(s):
    s = re.sub(r"(const|let|var)\s+TODAY\s*=\s*'2026-\d\d-\d\d'", r"\1 TODAY='2026-08-20'", s)
    s = re.sub(r"(var|let|const)\s+TODAY\s*=\s*new Date\(2026,\s*\d+,\s*\d+\)", r"\1 TODAY=new Date(2026,7,20)", s)
    return s

def rolling(s):
    """every module's "today" and month windows follow the real date (server) or the demo date (local)"""
    s = re.sub(r"(const|let|var)\s+TODAY\s*=\s*'2026-08-20'", r"\1 TODAY=HW.TODAY", s)
    s = re.sub(r"(var|let|const)\s+TODAY\s*=\s*new Date\(2026,7,20\)", r"\1 TODAY=HW.todayDate()", s)
    s = s.replace("START=new Date(2026,0,18)", "START=HW.dateBack(214)")
    s = re.sub(r"\bCALMONTHS\s*=\s*\[(?:\s*'20\d\d-\d\d'\s*,?)+\]", "CALMONTHS=HW.monthsRange(-6,4)", s)
    s = re.sub(r"\bMONTHS\s*=\s*\[((?:\s*'20\d\d-\d\d'\s*,?)+)\]", lambda m: "MONTHS=HW.monthsBack(%d)" % len(re.findall(r"'20", m.group(1))), s)
    s = re.sub(r"\bMONTHS\s*=\s*\[((?:\s*'[A-Z][a-z]{2}'\s*,?)+)\]", lambda m: "MONTHS=HW.monthLabels(%d)" % len(re.findall(r"'[A-Z]", m.group(1))), s)
    s = s.replace("periodOpMonth('2026-08')", "periodOpMonth(HW.TODAY.slice(0,7))")
    return s

def patch_module(mod, s):
    s = unify_today(s)
    s = rolling(s)
    if mod == 'crm':
        for n in ['PERF', 'PERF_SS', 'LEADS', 'CUSTOMERS', 'CONSULTS', 'REFERRALS', 'TICKETS', 'FEEDBACK', 'PARTNERS', 'AFFILIATES', 'PAYOUTS', 'VENDORS']:
            s = wrap_decl(s, n, 'crm.' + n)
    elif mod == 'services':
        s = after_iife(s, '(function build(){', "HW.fill(VENDORS,'svc.VENDORS');HW.fill(OFFERS,'svc.OFFERS');HW.fill(STAFF,'svc.STAFF');HW.fill(SUBS,'svc.SUBS');")
        s = insert_before(s, 'const plansForSub=', "HW.fill(PLANS,'svc.PLANS');\n")
        s = after_iife(s, '(function relabelPlans(){', 'HW.svcPlanState(PLANS);')
        s = s.replace('o.bookings*o.price', 'HW.offerRev(o)')
    elif mod == 'careplan':
        s = wrap_decl(s, 'CTX', 'cp.CTX')
        last = [m.end() for m in re.finditer(r'(?m)^CATS_ALL\[[^\n]*\n', s)][-1]
        s = s[:last] + 'HW.cpCatalogue(CATS_ALL);window.CATS_ALL=CATS_ALL;\n' + s[last:]
        s = replace_once(s, 'CAT.V=VENDORS;CAT.P=PACKAGES;CAT.S=STAFF;', 'HW.cpPrice(CAT,PACKAGES,VENDORS);HW.cpStaff(CAT,STAFF,VENDORS);CAT.V=VENDORS;CAT.P=PACKAGES;CAT.S=STAFF;')
        s = replace_once(s, 'var n=pack.n,disc=pack.disc,gross=rate*n,saving=Math.round(gross*disc/100),care=gross-saving;', 'var n=pack.n,disc=pack.disc,gross=rate*n,care=disc?Math.round(gross*(1-disc/100)):Math.round(gross),saving=Math.round(gross)-care;')
    elif mod == 'calendar':
        s = wrap_decl(s, 'CATS', 'cal.CATS'); s = wrap_decl(s, 'SERVICES', 'cal.SERVICES'); s = wrap_decl(s, 'VENDORS', 'cal.VENDORS')
        s = after_iife(s, '(function seed(){', 'HW.calFill(CLIENTS,PLANS,SESSIONS,CASES,STAFF);')
        s = replace_once(s, 'client:"CL-101",vendor:"v1"', 'client:(CLIENTS[0]||{}).id,vendor:(VENDORS[0]||{}).id')
    elif mod == 'finance':
        s = wrap_decl(s, 'CATS', 'fin.CATS'); s = wrap_decl(s, 'VENDORS', 'fin.VENDORS')
        s = replace_once(s, '  MONTHS.forEach((mo,mi)=>{\n    for(let k=0;k<vol[mi];k++){', '  [].forEach((mo,mi)=>{\n    for(let k=0;k<vol[mi];k++){')
        s = after_iife(s, '(function seedBookings(){', "HW.fill(BOOKINGS,'fin.BOOKINGS');")
        s = replace_once(s, 'const marginPct=v?v.margin:POLICY.defaultVendorMargin;', "const marginPct=(v?v.margin:POLICY.defaultVendorMargin)+(b.plan==='PAYLATER'?HW.FEES.payLaterExtra/100:0);")
        s = replace_once(s, "function collectFor(id){const b=BOOKINGS.find(x=>x.id===id);b.collectedPct=1.0;", "function collectFor(id){const b=BOOKINGS.find(x=>x.id===id);if(HW.serverAct('collectPlan',{planId:b.planId},'Collection recorded'))return;HW.collectPlan(b.planId);BOOKINGS.filter(x=>x.planId===b.planId).forEach(x=>x.collectedPct=1.0);")
        s = replace_once(s, "function settleFor(id){const b=BOOKINGS.find(x=>x.id===id);b.advPaid=true;b.balPaid=true;", "function settleFor(id){const b=BOOKINGS.find(x=>x.id===id);if(HW.serverAct('settleLine',{lineId:b.lineId},'Vendor settlement recorded'))return;const paid=HW.settleLine(b.lineId),amt=paid.reduce((a,x)=>a+x.amount,0);paid.forEach(x=>{if(x.kind==='advance')b.advPaid=true;if(x.kind==='balance')b.balPaid=true;});if(!paid.length){toast('Nothing is due yet — the 80% balance is released 10 days after every session is verified');return;}")
        s = replace_once(s, "post(TODAY,'Vendor settlement — '+id,[{code:'2000',dr:c.vendorCost},{code:'1000',cr:c.vendorCost}],'Payables');", "post(TODAY,'Vendor settlement — '+id,[{code:'2000',dr:amt},{code:'1000',cr:amt}],'Payables');")
    elif mod == 'client':
        for n in ['ME', 'TEAM', 'PLAN', 'LINES', 'OFFERS']:
            s = wrap_decl(s, n, 'cli.' + n)
        s = after_iife(s, '(function build(){', "HW.fill(SESS,'cli.SESS');")
        s = replace_once(s, 'function person(id){return TEAM.filter(function(s){return s.id===id;})[0];}', 'function person(id){return TEAM.filter(function(s){return s.id===id;})[0]||{id:"",n:"To be assigned",role:"Your care team confirms the person",v:"",nat:"",langs:[],yrs:0,rating:0,visits:0,hue:"#C3C6FF"};}')
        s = s.replace('avatar("ST-1",56)', 'avatar((TEAM[0]||{}).id,56)').replace('person("ST-1")', 'person((TEAM[0]||{}).id)')
        s = replace_once(s, 't:"Amara added a gentle pelvic-floor routine to your plan.",w:"2 days ago",who:"ST-1"', 't:String((TEAM[0]||{}).n||"Your caregiver").split(" ")[0]+" added a gentle pelvic-floor routine to your plan.",w:"2 days ago",who:(TEAM[0]||{}).id')
        s = replace_once(s, 't:"Rekha moved your Thursday call to 11:00 at your request.",w:"6 days ago",who:"ST-2"', 't:String((TEAM[1]||TEAM[0]||{}).n||"Your care team").split(" ")[0]+" moved your Thursday session to 11:00 at your request.",w:"6 days ago",who:(TEAM[1]||TEAM[0]||{}).id')
        s = re.sub(r'var TODAY=new Date\(2026,5,10\)', 'var TODAY=new Date(2026,7,20)', s)
    elif mod == 'affiliate':
        s = wrap_decl(s, 'ME', 'aff.ME'); s = wrap_decl(s, 'REFERRALS', 'aff.REFERRALS')
        s = replace_once(s, 'if(d.ME)Object.assign(ME,d.ME);', 'if(d.ME&&d.ME.affId===ME.affId)Object.assign(ME,d.ME,{name:ME.name,code:ME.code,tier:ME.tier,rate:ME.rate});')
    elif mod == 'partner':
        s = wrap_decl(s, 'PARTNERS', 'par.PARTNERS')
        s = replace_once(s, "let PK='EM';", "let PK=Object.keys(PARTNERS)[0];")
    elif mod == 'exec':
        for n in ['SER', 'LEADS', 'CATS', 'VENDORS', 'PIPE', 'FIN', 'STATUS']:
            s = wrap_decl(s, n, 'exec.' + n)
        R = [("v:'41',u:'live'", "v:String(HW.ek().live),u:'live'"), ("v:'58',u:'plans'", "v:String(HW.ek().open),u:'plans'"),
             ("v:'9',u:'active'", "v:String(HW.ek().vendors),u:'active'"), ("v:'34.6',u:'%'", "v:HW.ek().conv,u:'%'"),
             ("v:'QAR 31.7',u:'K'", "v:'QAR '+HW.ek().avgK,u:'K'"), ("v:'QAR 8,940',u:''", "v:'QAR '+HW.ek().recv,u:''"),
             ("d:'+6 vs last month'", "d:HW.ek().liveD"), ("d:'+6'", "d:HW.ek().liveD"), ("d:'+9.1% QoQ'", "d:HW.ek().openD"),
             ("d:'2 onboarding'", "d:HW.ek().onb+' onboarding'"), ("d:'+4.1%'", "d:HW.ek().avgD"), ("d:'\u2212QAR 1,220'", "d:HW.ek().recvD"),
             ("['Lead \u2192 plan conversion','34.6%'", "['Lead \u2192 plan conversion',HW.ek().conv+'%'"), ("['Avg. plan value','QAR 31.7K'", "['Avg. plan value','QAR '+HW.ek().avgK+'K'"),
             ("['Session verification rate','96%'", "['Session verification rate',HW.ek().verRate"), ("['HAWWA gross margin','22%'", "['HAWWA gross margin',HW.ek().margin"),
             ("['Referral revenue share','34%'", "['Referral revenue share',HW.ek().refShare"),
             ("QAR 8,940 receivable/payable open beyond 7 days", "QAR ${HW.ek().recv} receivable overdue"),
             ("Across 3 clients \u2014 one Pay-Later plan drifting toward default.", "Across ${HW.ek().recvN} mothers \u2014 ${HW.ek().recvD}."),
             ("7 items need a HAWWA action today", "${HW.ek().acts} items need a HAWWA action today"),
             ("Seven items need a HAWWA decision today.", "'+HW.ek().acts+' items need a HAWWA decision today."),
             ("Referral leads up +18% this period", "Referral leads ${HW.ek().refTrend} on the previous 30 days"),
             ("Snapshot figures come from the HAWWA module files; trend series are illustrative around those anchors until the shared <span class=\"script\">hawwa.*</span> store is wired.", "Every figure is read live from the one shared HAWWA dataset."),
             ("Real anchors from the module files \u2014 41 mothers in active care, 9 vendor partners, 7 open HAWWA actions, QAR 8,940 open receivable/payable,", "Every figure is computed from the shared HAWWA dataset \u2014 ${HW.ek().live} mothers in active care, ${HW.ek().vendors} delivering vendors, ${HW.ek().acts} open HAWWA actions, QAR ${HW.ek().recv} overdue receivable,"),
             ("const badge=i[0]==='ops'?7:i[0]==='finance'?3:0;", "const badge=i[0]==='ops'?HW.ek().acts:i[0]==='finance'?HW.ek().recvN:0;"),
             ("d:'+22.4% vs last yr'", "d:HW.ek().revD"), ("d:'+14.8%'", "d:HW.ek().sessD"), ("d:'+3.2 pts'", "d:'target 32%'"),
             ("Affiliate is now the strongest source.", "${HW.ek().topSrc} is the strongest source."),
             ("Trend series over time are illustrative around those anchors; wire the shared <code>hawwa.*</code> store to make every series live.", "Trend series are computed month by month from the same records.")]
        for a, b in R:
            a = a.encode().decode('unicode_escape') if '\\u' in a else a
            b = b.encode().decode('unicode_escape') if '\\u' in b else b
            if a not in s: raise SystemExit('exec text not found: ' + a[:70])
            s = s.replace(a, b)
    elif mod == 'booking':
        s = wrap_decl(s, 'BOOKED', 'bk.BOOKED')
    elif mod == 'ops':
        s = wrap_decl(s, 'VENDOR_DEFS', 'ops.VENDOR_DEFS')
        s = replace_once(s, 'buildLedger();seedUnavail();', 'buildLedger();HW.opsFill(def);seedUnavail();')
        s = replace_once(s, 'DATASETS[ALL]={CATEGORIES:cats,REG:reg,CLIENTS:merged.CLIENTS,', 'DATASETS[ALL]={CATEGORIES:cats,REG:reg,CLIENTS:HW.dedupeClients(merged.CLIENTS),')
    elif mod == 'vendor':
        s = after_iife(s, '(function buildLedger(){', 'HW.vpPrep();HW.opsFill(HW.vendorPortalDef());')
    # ── production start (dataset=live): the module's own sample content is not shown; real records come from the database
    LIVE_EMPTY = {
        'crm': ['EVENTS', 'CAMPAIGNS', 'DECISIONS', 'AUDIT', 'MILESTONES', 'BUDREQ', 'INFLUENCERS'],
        'services': ['EVALS', 'REVIEWS', 'PRICEHIST'],
        'client': ['LOGS', 'WELL', 'NUT', 'UPDATES', 'NOTIFS'],
        'affiliate': ['PAYOUTS', 'INVITES'],
        'ops': ['OTHER_VENDORS', 'REQLOG'],
        'vendor': ['OTHER_VENDORS', 'REQLOG'],
        'finance': ['PAYRUNS'],
    }
    for n in LIVE_EMPTY.get(mod, []):
        s = wrap_decl(s, n, 'live.empty')
    LIVE_SKIP = {'ops': ['seedAffiliate', 'seedUnavail', 'seedMenus'], 'vendor': ['seedAffiliate', 'seedUnavail', 'seedMenus'], 'services': ['seedReviews'], 'finance': ['seedRecurring']}
    for fn in LIVE_SKIP.get(mod, []):   # sample generators do not run on a production start
        s = replace_once(s, 'function %s(){' % fn, 'function %s(){if(HW.LIVE)return;' % fn)
    if mod == 'client':
        s = replace_once(s, 'if(st==="done"&&r()>0.12){', 'if(st==="done"&&!HW.LIVE&&r()>0.12){')
        s = s.replace("esc(NOTIFS[0].t)", "esc((NOTIFS[0]||{t:'No new messages'}).t)")
        s = re.sub(r"\b(NOTIFS|UPDATES)\[0\]\.", r"(\1[0]||{}).", s)
    if mod == 'calendar':
        s = replace_once(s, "V.staff=STAFF[0].id;", "V.staff=(STAFF[0]||{}).id;")
    if mod == 'finance':
        s = wrap_decl(s, 'EMPLOYEES', 'fin.EMPLOYEES'); s = wrap_decl(s, 'EXPENSES', 'fin.EXPENSES')
        s = replace_once(s, "post('2026-02-01','Opening balances',[{code:'1000',dr:1800000},{code:'3000',cr:1800000}],'Opening');",
                         "if(!HW.LIVE)post(MONTHS[0]+'-01','Opening balances',[{code:'1000',dr:1800000},{code:'3000',cr:1800000}],'Opening');")
        s = replace_once(s, "let run=1800000;", "let run=HW.LIVE?0:1800000;")
    return s
