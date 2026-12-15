# Deploying HAWWA to production

Everything needed is in the `app/` folder: the server, the 30 integrated pages (`app/public`), the database schema and the deployment files.

## What you need
- A Linux server (2 vCPU, 4 GB RAM, 40 GB disk is plenty to start) with Docker Engine 24+ and the Compose plugin.
  Good choices close to Qatar: Azure *Qatar Central*, AWS *me-central-1 (UAE)* / *me-south-1 (Bahrain)*, Google Cloud *me-central1 (Doha)*.
- A domain name, e.g. `app.hawwawellness.com`, with a DNS **A record** pointing at the server's public IP.
- Ports 80 and 443 open to the internet (Caddy uses them to get the HTTPS certificate automatically).

## Option A — Docker Compose (recommended, ~15 minutes)
```bash
# on the server
sudo mkdir -p /opt/hawwa && sudo chown $USER /opt/hawwa
# copy the contents of app/ into /opt/hawwa (scp, rsync, or git)
cd /opt/hawwa
cp .env.example .env
nano .env            # set DOMAIN, POSTGRES_PASSWORD, SESSION_SECRET (openssl rand -base64 48)
docker compose up -d --build
docker compose logs -f app          # wait for: "HAWWA platform listening on :8080 (production, dataset=live)"

# first run only — load the service taxonomy and create the first Super Admin
docker compose exec app node scripts/seed.js --base
docker compose exec app node scripts/create-user.js --email you@hawwawellness.com --name "Your Name" --role "Super Admin" --password 'a-long-password'
```
Open `https://<your domain>/` → sign in → **Users & access** (admin home) to create everyone else.

The database schema is created/updated automatically every time the app starts (`migrations/`).

### Staging / training copy with the sample data
Use a separate server or a separate compose project with `DATASET=demo` in `.env`, then
`docker compose exec app node scripts/seed.js --demo` (138 sample mothers, 24 vendors, 85 plans dated around today).
**Never load the demo data into the production database.** The seed script refuses to overwrite a database that already holds business records unless `--force` is given.

## Option B — managed services (no server to look after)
Any platform that runs a Dockerfile works (Azure Container Apps / App Service, AWS App Runner, Google Cloud Run, Render, Railway, Fly.io):
1. Create a managed **PostgreSQL 15 or 16** database. Copy its connection string.
2. Deploy `app/` as a Docker service (the platform builds `Dockerfile`). Port **8080**. Health check path **/healthz**.
3. Set environment variables: `NODE_ENV=production`, `DATABASE_URL=…`, `DATABASE_SSL=true` (most managed databases require TLS), `SESSION_SECRET=…`, `DATASET=live`, `TIME_ZONE=Asia/Qatar`, `TRUST_PROXY=1`.
4. Run the two first-run commands (seed `--base`, create the Super Admin) from the platform's console/shell.
5. Keep **one instance** for now (see "Scaling" below). The platform supplies HTTPS; skip Caddy.

## Option C — without Docker
Node.js 20+ and PostgreSQL 15+ on the same or separate machines:
```bash
cd app && npm ci --omit=dev
export NODE_ENV=production DATABASE_URL=postgres://hawwa:…@localhost:5432/hawwa SESSION_SECRET=… DATASET=live
node scripts/seed.js --base
node scripts/create-user.js --email … --name … --role "Super Admin" --password …
node src/server.js           # run under systemd or pm2 so it restarts on failure/reboot
```
Put Nginx or Caddy in front for HTTPS (`proxy_pass http://127.0.0.1:8080;`, and for `/api/events` disable buffering: `proxy_buffering off;`).
**HTTPS is required in production**: the sign-in cookie is `Secure`, so browsers will not send it over plain http.

## Environment variables
See `app/.env.example` — every variable is explained there. Required in production: `DATABASE_URL` (or `POSTGRES_PASSWORD` with compose), `SESSION_SECRET` (32+ characters; the app refuses to start without it), `DOMAIN` (compose only).

## Updating to a new version
```bash
cd /opt/hawwa
./scripts/backup.sh                       # always back up first
# replace src/ scripts/ migrations/ shared/ data/ public/ package*.json with the new version
docker compose up -d --build              # migrations run automatically on start
```
Rollback: restore the previous files and `docker compose up -d --build`; if a migration changed data, restore the backup taken just before (`./scripts/restore.sh`).

## Backups
`scripts/backup.sh` writes a compressed `pg_dump` to `backups/` and keeps 30 days. Schedule it daily with cron (example inside the script) **and** copy `backups/` off the server (object storage, another region). Test a restore on a staging server every month.

## Scaling
The app is a single Node process. Writes are serialised in PostgreSQL (advisory lock), so correctness does not depend on one instance. Fee settings are re-read from the database on every page load. For more than one instance: put the app behind a load balancer with sticky sessions disabled (sessions are cookies, so any instance can serve any user) and let only one instance run the hourly date rules (set `ROLLOVER=off` on the others). Live change notices are sent through PostgreSQL LISTEN/NOTIFY, so they reach users on every instance. Hundreds of staff and thousands of mothers run comfortably on one instance.

## Monitoring
- `GET /healthz` → `{"ok":true}` when the app and database are up (use for uptime checks).
- `docker compose logs app` — startup, errors, and the hourly rollover summary.
- Users & access page → **Recent changes**: every change with who, when and what.
