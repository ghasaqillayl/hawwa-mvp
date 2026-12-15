# Security and privacy

HAWWA holds **health-related personal data** (pregnancy, birth dates, care notes). In Qatar this falls under the Personal Data Privacy Protection Law (Law No. 13 of 2016, "PDPPL") and the NCGAA guidelines; health data is a "special nature" category. Before go-live: name a data owner, publish a privacy notice and consent wording on the booking/gift pages, agree a retention period, and keep the database in a region you are allowed to use (a Qatar or GCC cloud region is the safe default). This pack implements the technical side below; the legal side needs your counsel.

## What is built in
- **Sign-in**: bcrypt (cost 12) password hashes, minimum 10 characters; httpOnly, Secure (production), SameSite=Lax cookie with a signed token (12 h by default). Disabling a user, changing their role or password signs them out everywhere at once. Failed and successful sign-ins are logged. 20 attempts per IP per 15 minutes.
- **Roles** (server-enforced on every page and API call): Super Admin, Operations, Sales & CRM, Finance, Vendor, Client (mother), Affiliate, Partner. Matrix in `src/access.js`.
- **Row-level isolation for portals**: a vendor receives only its own vendor, offers, staff, sessions, plan lines and payouts; a mother only her own plan, sessions, payments and team; an affiliate/partner only itself and the mothers it referred (names and status, no health details). Public pages receive no personal records at all (the booking page gets only taken time slots). Identity comes from the sign-in, never from the URL.
- **Money is action-only**: payments, payouts, vouchers, filings and the action queue cannot be edited directly; prices are computed on the server from the catalogue.
- **Optimistic locking**: every record has a version; overwriting someone else's newer change is refused (409).
- **Audit trail**: every change to every record with who, when, before and after, and the IP.
- **Web protections**: Helmet security headers, HSTS (production), a Content-Security-Policy that only allows this site plus Google Fonts and the two script CDNs the prototypes use, `frame-ancestors 'self'`, JSON-only state changes with an Origin check (CSRF), rate limits on public forms, request size limits, `X-Robots-Tag: noindex` (the app is not meant for search engines), no caching of pages that contain records (also in the offline service worker).
- **Secrets** only in environment variables; the app refuses to start in production without a strong `SESSION_SECRET`.
- **Dependencies**: 8 well-known packages; `npm audit` reports 0 known vulnerabilities at packaging time.

## Known limits (please plan for these)
- The prototype pages use inline scripts, so the CSP needs `'unsafe-inline'` for scripts. Moving each module's script into its own file would allow a strict CSP.
- No two-factor sign-in yet; recommended for Super Admin and Finance (TOTP) before scale.
- No self-service "forgot password" (no email service is connected); the Super Admin resets passwords on the Users page.
- Data at rest: use the cloud provider's encrypted disks / managed database encryption, and encrypt off-site backups.
- Penetration test recommended before opening the public booking page widely.
