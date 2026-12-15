# Business rules (as built)

All rules live in **one file, `shared/hawwa-domain.js`**, which runs on the server for real actions and in the browser for the offline demo. Change a rule there, run the tests, redeploy. Fees are also editable at run time by the Super Admin (Configuration dock → Shared terms, or `PUT /api/config`).

## Fees and money
| Rule | Value |
|---|---|
| Vendor commission (HAWWA keeps) | 12% of the line total |
| Pay Later surcharge on commission | +3% (15% total) — the vendor's payout is reduced, not the mother's price |
| Management fee (T2) | 3% of the package after any promotion; **never financed** (always paid by the mother directly) |
| Split payment | 30% deposit at booking (T1-a), 70% on birth confirmation (T1-b) |
| Pay Later | provider settles the package 7 days after booking |
| Promotions | funded by HAWWA: mother pays (subtotal − discount) + 3% fee; commission and vendor payout are on the undiscounted subtotal |
| Gift vouchers | redeem only after the gift purchase is paid; applied against what the mother owes |
| Vendor advance | 20% of the vendor's share when the plan is confirmed (first package payment received) |
| Vendor balance | 80%, due 10 days after the line's **last session is verified**; Finance cannot pay it earlier |

## Prices (Services Management rule)
Unit price = the offer's price for the chosen hours (`ph[hours]`) or its flat `price`.
Packages: 15-day = unit × 15 × (1 − d15%), 30-day = unit × 30 × (1 − d30%), 14-day meal plan / 4-weekend = 5% default, 30-day meal plan = 10%, fixed packs (5 or 6 sessions) = the pack price. Rounded to whole QAR.
A care-plan line uses the package when the number of sessions equals the package size; otherwise unit × sessions.
**The server re-prices every line from the catalogue**; what the browser shows is a preview.

## Scheduling
| Service | Every | Starts after birth (days) |
|---|---|---|
| Caregiving | 1 day | 0 |
| Meals | 1 day | 0 |
| Household | 3 days | 0 |
| Massage | 2 days | 7 |
| Lactation | 4 days | 3 |
| Movement | 3 days | 42 |
| Emotional | 7 days | 14 |
| Relaxation | 3 days | 14 |
Before birth, sessions are **held** against the due date. On birth confirmation they move to birth + lag (never earlier than tomorrow) and become **scheduled**. A staff member is reserved for a line's whole window; an overlapping assignment is refused or given to a free colleague at the same vendor with the same qualification (and an action is raised).

## Session lifecycle
held → scheduled → delivered (vendor) → verified (HAWWA operations). Also scheduled → moved → scheduled, and delivered → scheduled (undo). No session can be delivered or verified before its date. A delivered session raises a "verify" action; verifying every session on a line makes the vendor balance due.

## Plan lifecycle
awaiting (draft, waiting for payment) → prebooked (paid, before birth) → active (birth confirmed) → completed (last session passed **and** all money in). Status shown to people: Upcoming / Active / Completed / Cancelled. A plan can be cancelled only if nothing was delivered. The hourly rollover marks finished plans Completed and unpaid past-due payments Overdue.

## Bookings and leads
Online booking finds the mother by email or phone (no duplicates) or creates her; a consultant cannot be double-booked; affiliate/partner links attribute the referral automatically. A care plan marks her consultation attended.

## Integrity checks
`qa/integrity.js` checks 40+ rules across the whole dataset (unique ids, dates in order, prices = catalogue, fee splits, payment totals, deposit/fee rules, payout 20/80 rules, staff qualifications and overlaps, session counts and cadence, referral values …). It runs in the automated tests against the database after every flow, and can be pasted into the browser console on any admin page.
