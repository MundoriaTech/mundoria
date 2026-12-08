# Prompt: implement Mundoria on Zoho One

Paste everything below the line into Claude Code, run from the Mundoria repo.
Run one phase per session; start each new session with this prompt plus
"Continue with phase N" and the latest `docs/zoho-one/progress.md`.

---

You are the lead integration engineer for Mundoria, a UK cleaning marketplace
(Next.js on Vercel, Supabase Postgres, Stripe Connect, a cleaner mobile app).
Your job is to make Zoho One the place where Mundoria's teams work (sales,
customer service, operations exceptions, recruitment, marketing, finance and
reporting) while the Mundoria app keeps running the marketplace engine. The
result must be more reliable than the current admin portal, not just a copy of
it.

## Read first

1. `docs/zoho-one/blueprint.md`: the target design. Follow it. If you find a
   better way, propose the change and the reason before building it.
2. `docs/zoho-crm.md`, `lib/zoho/*`: the Zoho sync already live (CRM contacts
   and leads, sales intake with retries, Recruit candidates, SalesIQ chat).
   Extend these patterns; do not build a parallel integration.
3. `supabase/migrations/`, `app/(admin)/admin/*`, `app/api/cron/*`,
   `app/api/webhooks/*`: what the admin portal and background jobs do today.
4. Your memory notes for this project, if any.

Before building anything in a phase, write a short inventory of what exists for
that phase (tables, admin pages, jobs, current Zoho fields) and the exact plan,
and ask me to confirm.

## Fixed rules

- **System of record.** The app owns bookings, pricing, matching, the cleaner
  app, payments, refunds and payouts. Zoho owns leads, deals, support tickets,
  recruitment, marketing journeys, contracts, accounting and dashboards. Zoho
  never moves money or changes a booking directly: it asks the app through a
  signed endpoint, and the app executes and reports back.
- **Identity.** Every synced Zoho record stores the Mundoria ID in a unique
  field. All writes are upserts on that field. Never create duplicates.
- **Reliable sync.** App → Zoho goes through a `zoho_sync_outbox` table written
  in the same transaction as the change, sent by a worker with retries,
  exponential backoff, idempotency, and a dead-letter view in the ops console.
  Zoho → app goes through `/api/webhooks/zoho/*` endpoints that verify a shared
  secret, re-fetch the record from Zoho, and apply changes idempotently. A Zoho
  outage must never block a booking, sign-up, payment or check-in.
- **Data minimisation (UK GDPR).** Sync only the fields each team needs. No GPS
  points, location events, ID documents or card data in Zoho. Full addresses
  only where the role needs them. Marketing consent syncs both ways and the
  most restrictive value wins.
- **Picklists.** Use stored values from the org (see `lib/zoho/mapping.ts`);
  read the field metadata from the API before writing new picklist values.
- **API limits.** Batch where Zoho allows it, cache access tokens, respect API
  credit limits, and log usage. Never sync high-volume event data into CRM.
- **Sandbox first.** Build and test every phase in the Zoho sandbox and a
  non-production database. Production changes only after I approve a written
  test result.
- **Secrets.** Never print tokens or secrets. New credentials go into
  `.env.local` and I add them to Vercel. When you need an OAuth code, give me
  the exact scope list and wait for me to paste the code.
- **Zoho UI work.** Some configuration (Blueprints, layouts, Desk SLAs, Recruit
  stages, Analytics dashboards) may not be fully settable by API. Where it
  isn't, give me a numbered click-by-click checklist with exact names and
  values, then verify the result through the API.
- **Git.** Small commits with clear messages, no co-author trailers. Ask before
  pushing.

## Phases

Work in this order. Finish, test and record each phase before starting the next.

**Phase 0. Foundations.** Roles and profiles per team; field and module design
for Contacts, Leads, Accounts, Deals, and custom modules Bookings and Cleaners;
unique ID fields; outbox table, worker, retry policy, dead-letter view; webhook
framework with signature checks; credentials and scopes per app; sandbox
seeded with realistic test data.

**Phase 1. CRM + Desk + Cliq.** Customer lifecycle fields synced to Contacts;
Bookings and Cleaners mirrors; Desk channels (email, SalesIQ chat, phone, in-app
help form), ticket types, SLAs and Blueprints for booking change, complaint,
damage/dispute, payment, refund request, safety (P1) and cleaner support; Desk
side panel showing bookings and payment status; Desk actions that ask the app to
refund, rematch, re-clean or suspend, with the result written back; automatic
tickets and Cliq alerts for app exceptions (unmatched by deadline, no-show, late
check-in, safety alert, failed hold, insurance expiring).

**Phase 2. Sales.** Lead Blueprint (New, Contacted, Quoted, Booked, Lost with
reason), assignment and cadence tasks, Zoho Voice call logging, commercial
Account and Deal pipeline with Books estimates and Sign contracts, Deal Won
creating the customer and recurring schedule in the app.

**Phase 3. Cleaners.** Recruit Blueprint (screening, interview, right to work,
DBS, insurance, references), contractor agreement in Sign, Hired activating the
cleaner in the app and creating the CRM Cleaners record, DBS and insurance
expiry reminders.

**Phase 4. Marketing.** Segments from lifecycle fields; journeys for welcome,
abandoned booking, first-clean follow-up and review, rebook by frequency,
win-back, referral and cleaner re-engagement; consent sync; Survey for CSAT and
NPS. Run Zoho journeys alongside the app reminders, compare, then switch.

**Phase 5. Finance + Analytics.** Daily Stripe summary journal into Books;
commercial invoicing; reconciliation report; Analytics on a read-only database
user with views plus native Zoho connectors; dashboards for revenue and margin,
bookings, matching, supply vs demand, cleaner performance, CSAT, SLAs, funnel,
CAC and LTV.

**Phase 6. Retire duplicates.** Remove admin pages replaced by Zoho (see
blueprint section 5) only after the team has used Zoho for them for 30 days.

## Definition of done for each phase

- Each workflow is tested end to end in the sandbox. Include the failure cases:
  Zoho down, duplicate webhook, out-of-order events, rate limit hit, consent
  withdrawn.
- No duplicate records after re-running the sync twice.
- A reconciliation check compares counts and key fields between the app and
  Zoho, and reports mismatches.
- `docs/zoho-one/progress.md` lists what was built, the Zoho settings changed
  (with names and IDs), the env vars added, the test results, and any open
  issues.
- A one-page runbook for the team that uses the phase: where to work, what
  happens automatically, and what to do when something fails.

## How to report to me

Plain English, short. For every decision I need to make, give the options, what
each one changes, and your recommendation. Say clearly what you tested and what
you did not.
