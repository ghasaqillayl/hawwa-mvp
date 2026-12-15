# HAWWA Platform — production pack

Everything needed to put the HAWWA platform live: the 30 integrated pages, the server, the database, sign-in for every role, deployment files, tests and documentation.

## For the developer — go live in 4 steps
1. Get a Linux server with Docker, and point a domain (e.g. `app.hawwawellness.com`) at it.
2. Copy the `app/` folder to the server, then `cp .env.example .env` and fill in `DOMAIN`, `POSTGRES_PASSWORD`, `SESSION_SECRET`.
3. `docker compose up -d --build` — this starts the database, the app and automatic HTTPS.
4. First run only:
   ```bash
   docker compose exec app node scripts/seed.js --base
   docker compose exec app node scripts/create-user.js --email you@hawwawellness.com --name "Your Name" --role "Super Admin" --password '…'
   ```
Then open `https://<domain>/`, sign in, and add the team in **Users & access**.
Full guide, other hosting options and backups: `docs/DEPLOY.md`.

## What's inside
| Folder | What it is |
|---|---|
| `app/` | **The deployable app.** Node.js server + the built pages (`app/public`) + database schema + Docker, Compose, Caddy (HTTPS), `.env.example`, backup/restore scripts, automated tests |
| `docs/` | `DEPLOY` · `RUNBOOK` (daily tasks) · `API` · `DATA-MODEL` · `BUSINESS-RULES` · `SECURITY` (incl. Qatar PDPPL notes) · `DEVELOPER-GUIDE` · `TEST-REPORT` |
| `source/` | Your original prototype files (untouched), the build tool that turns them into the integrated pages, and the browser test suites |

## How it works (simple version)
- **One record, one place.** A mother, vendor, plan, session or payment is stored once in the database. Every module shows that same record in its own layout.
- **One rule book.** Prices, fees, schedules, payments and vendor payouts are calculated by one file (`shared/hawwa-domain.js`) on the server. The browser cannot change a price or mark something paid by itself.
- **Everyone signs in.** Super Admin, Operations, Sales & CRM, Finance, Vendor, Mother (client), Affiliate, Partner. Each sees only what their role allows; vendors, mothers and partners see only their own records.
- **Public pages stay open.** Consultation booking, push gift and the 8 vendor registration forms work without signing in.
- **Nothing is lost silently.** If two people edit the same record, the second save is refused with a clear message. Every change is logged with who, when and what.
- **Starts empty.** Production starts with only the service list (8 categories and sub-services). A separate staging copy can load the sample data for training.

## Tested
All suites pass — business rules, API and database, all 30 pages in the browser, role isolation, an empty production start, and a full first-customer journey (booking → vendor approval → care plan → payment → birth → sessions delivered and verified → vendor paid → plan closed). Details: `docs/TEST-REPORT.md`.

## Please note before go-live
- **Docker images were not built in my environment** (no Docker engine there). The same app was run exactly as the image runs it, and the Compose file validates — but the first `docker compose up` happens on your server.
- **Not connected yet:** payment gateway (the secure callback is ready), email/SMS, document uploads.
- **Some screens still keep changes in the open page only** (as in the prototypes): CRM campaigns/events/budgets, Services evaluations and package editor, Configuration lists/templates/rules, client mood/nutrition entries, affiliate invites, Operations menus and staff unavailability, Finance payroll and manual journals. Everything about mothers, consultations, vendors, offers, staff, plans, sessions, payments and payouts **is** saved. The list and the 4-step recipe to connect each one are in `docs/DEVELOPER-GUIDE.md`.
- **Privacy:** HAWWA holds pregnancy and care information. Agree the privacy notice, consent wording and data retention with counsel (`docs/SECURITY.md`).

## Offline demo (no server)
`app/public` also works as plain static files (open `index.html` from any web host). The pages then run on the sample data inside the browser, which is useful for design reviews and training. No sign-in, no shared data in that mode.
