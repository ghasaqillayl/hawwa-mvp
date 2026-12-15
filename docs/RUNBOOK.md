# Runbook — everyday operation

| Task | How |
|---|---|
| Add a person | Admin home → **Users & access** → Add a person. Vendors, mothers, affiliates and partners must be linked to their record (the form lists them). Share the first password privately. |
| Reset a password / remove access | Users & access → Reset password / Disable (signs them out everywhere immediately). |
| Change fees | Any admin page → HAWWA dock → **Live** (on Configuration) → Shared terms → Publish. Applies to new actions only; existing plans keep their prices. |
| See who changed what | Users & access → Recent changes, or `GET /api/audit?collection=plans&id=CP-2001`. |
| Back up now | `./scripts/backup.sh` (in the app folder on the server) |
| Restore | `./scripts/restore.sh backups/hawwa-YYYYMMDD-HHMM.sql.gz` (asks for confirmation; replaces all data) |
| Logs | `docker compose logs --tail 200 app` |
| Restart | `docker compose restart app` |
| Health | `curl https://<domain>/healthz` |
| Create the first admin again (locked out) | `docker compose exec app node scripts/create-user.js --email … --role "Super Admin" --password …` (updates the account if it exists) |

## Typical messages and what they mean
| Message | Meaning / fix |
|---|---|
| "Someone else changed these records — refresh to see the latest" | Two people edited the same record; the second save was refused so nothing was lost. Refresh and redo the change. |
| "That time was just taken" (booking) | Another mother booked that consultant slot a moment earlier. Choose another slot. |
| "… is changed only through its action" | Money and statuses move through buttons (Record payment, Settle vendor, Confirm birth…), not by editing fields. |
| "A future session cannot be marked delivered" | Deliveries are recorded on or after the session date. |
| Vendor sees "Your vendor account is being set up" | Their sign-in is not linked to a vendor yet — Users & access → link it. |
| "SESSION_SECRET must be set…" at startup | Add a 32+ character secret to `.env`. |

## Hourly job
The app runs the date rules every hour (plans whose last session has passed become Completed; unpaid payments past their due date become Overdue). It logs `rollover {...}` when it changed something.
