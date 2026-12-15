# HAWWA API

Base URL: the site itself (same origin). All requests and responses are JSON. Sign-in uses an httpOnly cookie (`hawwa_sid`).
Every state-changing request must send `Content-Type: application/json` (cross-site form posts are refused with 415/403).

Errors: `{"error": "plain-language message", "code"?: "…", "conflicts"?: [...]}` with status
400 invalid input · 401 not signed in · 403 not allowed · 404 unknown · 409 conflict (slot taken, record changed by someone else) · 415 not JSON · 429 too many requests · 500 server error.

## Sign-in
| Method | Path | Who | Body / result |
|---|---|---|---|
| POST | `/api/auth/login` | anyone (20 tries / 15 min / IP) | `{email, password}` → `{ok, home}` + cookie |
| POST | `/api/auth/logout` | anyone | clears the cookie |
| GET | `/api/me` | signed in | `{user:{id,email,name,role,links}, home, today}` |

## Actions (business rules run on the server — `shared/hawwa-domain.js`)
`POST /api/cmd/<name>` (signed in) or `POST /api/public/<name>` (public pages, 30 / 15 min / IP). Body = the arguments. Result: `{ok, result, changes?}` where `changes` (staff only) lists every record the action created or changed, with new versions.

| Action | Who | Arguments | What it does |
|---|---|---|---|
| `book` | public, staff, Client | `name, phone|email, date, time, staff?, mins?, type?, due?, dob?, area?, notes?, src?, ref?, refNo?` | Finds or creates the mother (by email/phone), books the consultation (refuses an overlapping slot for that consultant: 409 `slot_taken`), records an affiliate referral when `src=affiliate|partner`, raises a follow-up. |
| `gift` | public, staff, Client | `amount (100–50,000), to:{name,mobile,email}, from:[{name}], message, mode, category, delivery, code?` | Registers a gift voucher (**Awaiting payment** — it redeems only once paid) and a lead for the recipient. |
| `fileVendor` | public | `family, submission:{company:{name,contact,email,mobile}, …}` | Vendor registration → filing waiting for evaluation. |
| `decideFiling` | Super Admin, Operations | `id, approve, note?` | Approve → vendor (+ offers copied from peer vendors when the catalogue has them). Reject → closed. |
| `carePlan` | Super Admin, Sales & CRM, Operations | `leadId, mode (draft|full|split|later), code?, lines:[{offerId, sessions, hours?, staffId?}]` | **The server prices every line from the catalogue** (prices sent by the browser are ignored), applies a promotion or a paid voucher, then creates the plan, its sessions (held until birth), client payments, vendor payouts, follow-up actions and counters. |
| `recordPayment` | Super Admin, Finance (+ payment webhook) | `id, ref?` | Marks a client payment paid; a first package payment confirms an awaiting plan and releases the vendor's 20% advance. |
| `collectPlan` | Super Admin, Finance | `planId, ref?` | Records every open payment on a plan. |
| `settleLine` | Super Admin, Finance | `lineId` | Pays the vendor what is due on a plan line: the 20% advance once confirmed; the 80% balance only when every session is verified **and** 10 days have passed. |
| `markVoucherPaid` | Super Admin, Finance (+ webhook) | `code, ref?` | Activates a gift voucher. |
| `sessionStatus` | Super Admin, Operations; Vendor (own sessions, `delivered` only) | `id, status (scheduled|delivered|verified|moved), date?, log?` | Session lifecycle with the allowed transitions; no future session can be delivered/verified; a vendor's session log is stored; when every session on a line is verified the balance falls due. |
| `confirmBirth` | Super Admin, Operations, Sales & CRM | `leadId, birth` | Moves held sessions to birth + lag, activates the plan, sets the 70% balance due date. |
| `cancelPlan` | Super Admin, Operations | `id, reason?` | Only if nothing was delivered: removes sessions, cancels open payments and payouts. |
| `clientChange` | staff; Client (own plan) | `planId, text` | Sends a change request to the care team (action queue). |
| `raise` / `resolve` | staff | `{type, refEntity, refId, severity, dueDate, link}` / `{id, note}` | Action queue. |
| `rollover` | server only (hourly) | — | Completes plans whose last session has passed; marks late payments Overdue. |

## Edits made on a module's own screens
`POST /api/sync` — `{changes: {<collection>: {upserts: [record...], deletes: [id...]}}}`
- Each record carries `_v` (the version it was loaded with). If someone else changed it since → **409** with `conflicts`; nothing is saved.
- A "new" record whose id already exists → 409 (two people created the same id at once).
- Who may edit what: leads/consults/referrals/feedback/partners/affiliates/nodes/influencers/profiles → Sales & CRM; vendors/offers/staff/plans/sessions → Operations; payouts/expenses/employees → Finance; promos → Super Admin; tickets → Sales & CRM, Operations; Vendor → its own sessions (date, staff) and the staff on its own plan lines.
- Never editable directly: **payments, vendorPays, vouchers, filings, actionItems** (actions only). On plans only line staff assignment (`staffId`, `assign`); on sessions only `date` (not before the plan's booking, not once delivered) and `staffId` (must work for that vendor). Plans, sessions, vendors, offers and staff are never deleted. A mother with a plan is never deleted.
- Staff records are keyed by person **and** service (`<id>|<sub>`) because one person can hold several qualifications.

## Settings, users, audit
| Method | Path | Who | |
|---|---|---|---|
| GET | `/api/config` | signed in | `{fees:{commission, payLaterExtra, mgmtFee, advance, deposit, payLaterSettleDays}}` |
| PUT | `/api/config` | Super Admin | `{fees:{…}}` (0–100). Takes effect for new actions everywhere. |
| GET | `/api/users` | Super Admin | list |
| POST | `/api/users` | Super Admin | `{email, name, role, password (10+), links:{vendorId|leadId|affiliateId}}` |
| PATCH | `/api/users/:id` | Super Admin | `{name?, role?, links?, active?, password?}` — password/role/disable signs the person out everywhere |
| GET | `/api/audit?collection=&id=` | Super Admin | last 200 changes |
| GET | `/api/events` | staff | Server-sent events: `event: change` `{by, what, collections}` |
| GET | `/healthz` | anyone | `{ok:true}` |

## Payment provider callback
`POST /api/webhooks/payments` with header `X-HAWWA-Signature: hex(HMAC-SHA256(raw body, PAYMENT_WEBHOOK_SECRET))`.
Body: `{"type":"payment.succeeded","paymentId":"INV-123","reference":"…"}` or `{"type":"voucher.paid","voucherCode":"HAWWA-PUSH-…","reference":"…"}`.
Adapt the provider's own payload to this shape in a small mapping function inside `src/api.js` once a gateway (e.g. QPay, CyberSource, Tap, Stripe) is chosen.

## Pages
`GET /<page>.html` — signed-in pages are served with that user's records embedded (`window.__HAWWA__`) and `Cache-Control: no-store`. Signed-out users are sent to `/login.html`; users without access to a page are sent to their own home page. Public: booking, gift, the 8 vendor registration forms, sign-in. Short links: `/book`, `/gift`, `/login`, `/admin`.
