# Test report

Run on 13 December 2026 against this exact pack (Node 22, PostgreSQL 16, Chrome via Playwright). Every suite passed.

| Suite | What it proves | Result |
|---|---|---|
| Business rules (`app/test/domain.test.js`) | Pricing = Services rule, fee splits with promotions, gifts, Pay Later, plan creation, staff clashes, session lifecycle, payout 20/80 + 10-day rule, birth confirmation, cancellation, hourly rollover, session logs; sample data passes all integrity rules on three different "today" dates | 13 / 13 |
| API + database (`app/test/api.test.js`) | Sign-in, page guard, per-role data, booking + double-booking refusal, server-side pricing, money only through actions, versions/conflicts, vendor and mother isolation, fees admin-only, signed payment webhook, user admin + instant sign-out, cross-site request refusal, database passes every rule | 11 / 11 |
| Browser — local mode (`qa/run.py`, `qa/finance.py`, `audit2.py`, `audit3.py`, `smoke2.py`) | All 30 pages load without errors; one dataset across modules; Finance totals reconcile with Services/CRM; booking → lead → plan → Calendar/Finance/Client portal flows; integrity after flows | 0 rules broken · 10/10 · 34/34 · 7/7 · 30/30 pages |
| Browser — server mode, sample data (`qa/server_e2e.py`) | Every page served from the database without errors for the Super Admin; screen edits saved; public booking; care plan priced by server; forged payment edits refused; Finance actions; vendor/mother/affiliate see only their own records; URL tricks cannot switch identity; live "records changed" notice between users; rules hold afterwards | 25 / 25 |
| Empty production start (`qa/live_empty.py`) | `DATASET=live` with only the service taxonomy: all 17 sign-in pages load with no errors, no sample people, vendors or money | 17 / 17 |
| First real customer (`qa/live_flow.py`) | On an empty database: staff accounts → online booking → vendor registration → approval → priced offer & therapist → care plan → deposit → birth → (40 days later) rollover → vendor delivers → operations verifies → vendor balance paid after its 10 days → remaining payments → plan closes → mother signs in and sees her plan and therapist; all rules hold | 21 / 21 |
| Production configuration | Runs as the Docker image would (`npm ci --omit=dev`, `NODE_ENV=production`): refuses to start without a strong secret; Secure/HttpOnly/SameSite cookie; HSTS and CSP headers; `docker compose config` validates | pass |
| Dependencies | `npm audit --omit=dev` | 0 vulnerabilities |

## Not tested here
- **Building and running the Docker images** (no Docker daemon in the build environment). The Dockerfile mirrors the tested production run exactly; run `docker compose up -d --build` on the server and check `/healthz`.
- **Real HTTPS certificate issuance** (Caddy) — needs the real domain and DNS.
- **Payment gateway, email/SMS** — not connected (see DEVELOPER-GUIDE).
- **Load testing** — expected to be comfortable for a single clinic-scale business on one instance; test before a marketing launch.
- **Mobile Safari** — tested in Chrome only.
