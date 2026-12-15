> **Note:** this file describes hosting the pages as static files only (offline demo mode, data kept in each browser).
> For the real multi-user platform with sign-in and a database, use the `app/` folder and `docs/DEPLOY.md` in the production pack.

# HAWWA Platform — integrated web app build

The 26 prototype files are combined into one deployable static web app. Every module now reads one shared dataset — each record owned by one module and shown everywhere else — plus one event bus and one action queue, following the Integration & Development Note v2.

## Make it live (pick one)

| Host | Steps |
|---|---|
| **Netlify** (fastest) | Go to app.netlify.com/drop and drag this whole folder onto the page. `netlify.toml` sets `public/` as the site root and adds the headers and short links. |
| **Vercel** | Run `vercel deploy` in this folder, or import the repo. `vercel.json` is included. |
| **GitHub Pages** | Push this folder to a repo. Then go to Settings → Pages → Source: GitHub Actions. The workflow in `.github/workflows/pages.yml` deploys `public/`. |
| **Own server / Docker** | Run `docker build -t hawwa-app . && docker run -p 8080:80 hawwa-app`. This uses the included `nginx.conf`. |
| **Any static host** | Upload the contents of `public/` (cPanel, S3, Azure Static Web Apps and so on). |
| **Local preview** | Run `./serve.sh`, then open http://localhost:8080 |

The app has to be served over http(s). If you double-click the files instead, the offline cache and the cross-tab sync are switched off.

Short links: `/admin`, `/book`, `/gift` and `/register`.

## What's in `public/`

| URL | Module | Audience |
|---|---|---|
| `index.html` | Admin home: rebuilt to R12. It shows live KPIs, the data-flow strip, the action queue, the event feed and role-aware tiles | Admin |
| `HAWWA_Consultation_Booking.html` | Consultation booking | Public |
| `HAWWA_CRM.html` | CRM / BD (v42) | Admin |
| `HAWWA_Care_Plan.html` | Care plan (v16) | Admin / consultant |
| `HAWWA_Master_Calendar.html` | Master calendar | Admin |
| `HAWWA_Operations_Portal.html` | Operations (v21) | Admin |
| `HAWWA_Services_Management.html` | Services management (v23) | Admin |
| `HAWWA_Vendor_Portal.html` | Vendor portal | Vendors |
| `HAWWA_Register_*.html` | The 8 vendor registration forms | Vendors |
| `HAWWA_Affiliate_Portal.html` / `HAWWA_Partner_Portal.html` | Lead-source portals | Affiliates / partners |
| `HAWWA_Push_Gift.html` | Push gift | Public |
| `HAWWA_Finance.html` | Finance (v3) | Admin |
| `HAWWA_Configuration.html` | Configuration (v24) | Admin |
| `HAWWA_Executive_Dashboard.html` | Executive dashboard (v2) | Admin |
| `HAWWA_Client_Portal.html` | Client portal, draft (2). The final file is still to come | Mothers |
| `HAWWA_Doc_*.html` | The 4 business-rule documents | Internal |
| `assets/hawwa-core.js` | Shared store, event bus, rights, action queue (Note §11) | — |
| `assets/hawwa-shell.js` | Integration hooks for each module, plus the HAWWA dock | — |

Superseded versions are kept in `archive-superseded/` and are not deployed: Admin Landing v2, Client Portal (1), and Executive Dashboard base and (1). Every old link name (`… (1).html`, `_v21`, the bridge `PORTALS[]` names and so on) was rewritten to the single naming convention above. No link in the build is left pointing at a missing file.

## One source of truth — how the modules are integrated

Every record lives once, in one shared dataset (`assets/hawwa-world.js`, stored under `hawwa.*`). Each record is **owned** by one module (Integration Note §3). Every other module shows that same record in its own layout. Nothing is generated or typed twice.

| Record | Owner (the only place it is created/edited) | Shown in |
|---|---|---|
| Vendors, services catalogue, prices, staff (24 vendors · 126 offers · 505 staff) | Services Management | Care Plan, Calendar, Operations, Vendor portal, Finance, CRM, Client portal, Executive |
| Mothers (leads), consultations, partners, affiliates, referrals, payouts, complaints, feedback | CRM / BD | Booking page, Care Plan, Calendar, Operations, Finance, Client, Affiliate & Partner portals, Executive |
| Care plans and their lines | Care Plan | Services (plans), CRM (customer 360), Calendar, Operations, Vendor portal, Finance (one booking per line), Client portal |
| Sessions (held → scheduled → delivered → verified) | Master Calendar | Operations, Vendor portal, Client portal, CRM, Executive |
| Client payments (T1 package · T2 3% fee) and vendor payouts (20% advance · 80% balance) | Finance | CRM, Services, Client portal, Executive, Admin home |

What this means in practice:
- **One mother, one ID.** For example, LD-127 is the same person in the CRM, on the calendar, in Operations, in Finance and in her own portal.
- **The same totals everywhere.** CRM revenue, Services "total client pays" and Finance bookings all come to the same figure. The Executive and Admin home figures are calculated from the shared records, not typed in.
- **Edits flow through.** Editing a lead in the CRM, reassigning staff or confirming a birth on the Master Calendar, or approving a vendor in Services all update the shared record. Every other page then shows the change; pages already open in other tabs offer a refresh.
- **New records follow the same rules.** A booking, push gift, vendor filing or new care plan is created through the same shared functions as the starting data.
- **One demo date.** Every module now uses 20 Aug 2026 as "today".
- **Reset demo data** (in the HAWWA panel or on the Admin home) puts every module back to the same starting set: 136 mothers, 84 plans, 1,711 sessions.

### Business rules every record follows (checked by `qa/integrity.js`)
- **Prices** follow the Services Management rule. A per-unit service costs the unit price, or the price for the chosen shift length. A 15-day, 30-day, 14-day-plan or 4-weekend package costs unit × days × (1 − its d15/d30 discount, default 5% or 10%). A fixed 5- or 6-session pack costs its pack price. Care Plan quotes and saves at exactly these prices.
- **Fees:** HAWWA's commission is 12% (15% when the mother uses Pay Later). The management fee is 3%, charged as a separate client transaction (T2) and never financed.
- **Client payments:** full payment, or a 30% deposit at booking plus the 70% balance on birth confirmation, or Pay Later (the provider settles 7 days after booking).
- **Vendor payouts:** a 20% advance when the plan is confirmed, and the 80% balance 10 days after every session on that line is verified.
- **Dates in order:** lead → consultation (attended) → plan booked → sessions. Sessions are held against the due date until the birth is confirmed, then run from the birth + the service's lag at its cadence. Nothing is scheduled or paid before the plan was booked.
- **No staff clashes:** a staff member assigned to a line is reserved for that line's whole window (the Master Calendar's rule). New plans that would clash get someone else, or an action item for the vendor.
- **Counts stay true:** offer and service booking counts, vendor client counts, lead values and referral values always equal the plans behind them.
- **Consistent totals:** Finance totals reconcile with Services and the CRM to within rounding, and every journal entry balances.

### Known gaps (logical, not duplication)
- **Operations and the Vendor portal skip two categories.** Their registration template only covers 6 of the 8 categories, so emotional-wellbeing and relaxation lines don't appear there. They do appear everywhere else.
- **Configuration is only partly connected.** Commission, fee, deposit and affiliate rate publish to every module. Configuration's own lookup lists don't drive the other modules yet.
- **A few Executive KPIs stay typed in.** Cost per acquisition, vendor SLA and DSO have no source records yet. Marketing spend (CRM), and expenses, payroll and cash (Finance), stay inside their own modules by design.

## Before real mothers' data goes in — important

This build stores the one shared dataset in each browser's localStorage (about 1 MB). That is fine for demos, pilots and review. It is **not** a multi-user system, and it is **not** suitable for real client data:

- **No server, no sharing between devices.** Each browser has its own copy. Replace `Hawwa.adapter.read/write` in `assets/hawwa-core.js` with calls to a real API. Supabase, Firebase or your own backend all work, and no module code needs to change.
- **No login.** The role switcher is for demos only. Add real authentication (for example Supabase Auth, Auth0 or Azure AD B2C) before the admin pages go public. Until then, keep the URL private or put the site behind password protection (Netlify, Vercel and Cloudflare Access all offer this).
- **No real payments.** "Record payment" and "Pay in full" are simulated. A gateway (for example QPay, CyberSource or Stripe) and the Pay Later provider must emit `payment:posted`.
- **Health data.** Due dates, wellness and screening answers count as sensitive health data. They need server-side storage with access control and encryption, in line with Qatar's data-protection law (PDPPL), before you collect them from real clients.
- `robots.txt` and `X-Robots-Tag: noindex` keep the site out of search engines.
