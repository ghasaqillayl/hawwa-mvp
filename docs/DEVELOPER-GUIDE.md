# Developer guide

## Architecture in one picture
```
Browser (30 pages)                                   Server (Node 22 + Express)                  PostgreSQL 16
─────────────────                                    ──────────────────────────                  ─────────────
module page (original prototype, patched at build)   GET /page.html → access check →             records (jsonb, versioned)
  ├ assets/hawwa-core.js    store, bus, rights         embeds this user's records                users, settings
  ├ assets/hawwa-domain.js  ALL business rules  ◄────► src/api.js  POST /api/cmd/<action>         audit_log
  ├ assets/hawwa-world.js   one dataset + projections   └ runs the SAME hawwa-domain.js inside
  │                         (canonical → module shape)    one serialised transaction (TxStore)
  ├ assets/hawwa-shell.js   module hooks → actions       POST /api/sync  owner-screen edits
  └ assets/hawwa-sync.js    screen edits → /api/sync     GET /api/events (SSE via LISTEN/NOTIFY)
```
- **One dataset.** Each module keeps its original screens; at build time its literal sample arrays are wrapped in projections (`HW.p('crm.LEADS', …)`) so it renders the shared records instead. No record exists twice.
- **One rule book.** `shared/hawwa-domain.js` (UMD) holds pricing, fees, schedules, payments, payouts and every action. The server runs it for real; the browser runs it only in the offline demo (local mode).
- **Two modes, same pages.** If the page was served by the server it finds `window.__HAWWA__` and works in server mode; opened as static files it works in local mode on the sample data in the browser (useful for reviews and design work).

## Repository layout (source/ in the pack)
| Path | What |
|---|---|
| `prototypes/` | The original 26 module files and 4 rule documents, untouched |
| `build/build.py` | Builds `public/` from the prototypes: renames, link fixes, patches, script injection, service worker |
| `build/patches.py` | Per-module patches (projections, today/month windows, empty-start handling, Finance actions…) |
| `build/world/` | `world-core.js` (dataset + modes + transport), `world-proj.js` (projections), `world-commit.js`, `world-sync.js`, `seed.json` (sample data source) |
| `build/shared/hawwa-domain.js` | **The business rules** (copied into `app/shared/` and `public/assets/`) |
| `build/assets/` | `hawwa-core.js`, `hawwa-shell.js` (hooks + HAWWA dock), icons |
| `build/web/` | Admin home, sign-in, Users & access, offline/404, manifest, service worker |
| `build/qa/` | Browser test suites (local mode, server mode, empty production start, full lifecycle) and `integrity.js` |
| `app/` | The deployable server (see below) — `app/public` is the build output |

`app/`: `src/server.js` (start, migrations, hourly rollover) · `src/app.js` (Express, security headers) · `src/pages.js` (page guard + data embedding) · `src/api.js` (all endpoints) · `src/bootstrap.js` (what each role receives) · `src/access.js` (roles, pages, permissions) · `src/auth.js` · `src/store.js` (TxStore: load → run rules → write only changed rows with versions + audit) · `src/events.js` · `migrations/` · `scripts/` (migrate, seed, create-user, backup, restore) · `test/`.

## Rebuilding the pages after a change
```bash
cd source/build
python3 build.py ../prototypes ../../out ./assets     # writes ../../out/public
cp -r ../../out/public/* ../../app/public/
cp shared/hawwa-domain.js ../../app/shared/ && cp world/seed.json ../../app/data/
```
`build.py` needs only Python 3.9+ (standard library).

## Adding a business action
1. Add `C.myAction = function (o) { … }` in `shared/hawwa-domain.js` (validate input with `req/opt`, read with `get/find`, write with `save/upsert`, throw `ValidationError` for user mistakes).
2. Allow it in `app/src/access.js` → `COMMANDS` (and `PUBLIC_COMMANDS` if anonymous). Add row checks in `runCommand` (`src/api.js`) if portal users may call it.
3. Call it from the page: `HW.cmd('myAction', {...}).then(result => …)`.
4. Add a test in `app/test/domain.test.js` and `app/test/api.test.js`. Copy the domain file to `app/shared/` and rebuild.

## Tests
| Suite | Command | Needs |
|---|---|---|
| Rules + API (24 tests) | `cd app && TEST_DATABASE_URL=postgres://…/hawwa_test npm test` | a throwaway PostgreSQL database |
| Browser, local mode | `python3 qa/run.py`, `qa/finance.py`, `audit2.py`, `audit3.py`, `smoke2.py <public dir>` | Python + Playwright + Chrome, static server on :8765 |
| Browser, server mode | `python3 qa/server_e2e.py http://localhost:8090` | demo database + users (see TEST-REPORT) |
| Empty production start | `python3 qa/live_empty.py http://localhost:8091` | `DATASET=live`, `seed --base` |
| Whole lifecycle on an empty database | `python3 qa/live_flow.py` | starts/stops its own server on :8091 |

## What is saved to the server today — and what is not yet
Saved (shared, audited): every action listed in API.md; and edits on the owner screens for mothers, consultations, referrals, tickets, feedback, partners, affiliates, payouts (CRM); vendors, offers, staff (Services Management); session dates and staff, plan-line staff, birth confirmation, session status (Master Calendar, Operations, Vendor portal); session status + vendor session logs (Operations, Vendor portal); expenses and employees (Finance, production start).

**Not yet saved to the server** (these screens still keep changes in the open page only, as in the prototypes): CRM campaigns, events, budgets, milestones, decisions, lead-source tree edits, influencer edits; Services evaluations, reviews, price history and package editor; Configuration screens (lists, templates, rules, rights — the fees in the dock *are* saved); Client portal wellbeing/mood/nutrition entries; Affiliate invites; Operations menus and staff unavailability; Finance payroll runs and manual journals. To persist one: give it a collection in `hawwa-domain.js` `COLLECTIONS`, add it to `WRITE` in `access.js`, project it in `world-proj.js` and add an `own('ARRAY','collection')` watcher in `world-sync.js` — the same four steps used for the others.

## Not connected yet (needs accounts/credentials)
- **Payment gateway / Pay Later provider**: the signed webhook endpoint exists; choose a provider and map its payload.
- **Email / SMS / WhatsApp** (booking confirmations, password resets, reminders): no provider connected; the action queue shows what needs a message.
- **File uploads** (vendor documents, photos): the registration forms collect file names only; add object storage (S3/Azure Blob) before accepting documents.
