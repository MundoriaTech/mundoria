# Mundoria CRM reconciliation, lifecycle email and support integration

Implementation and live configuration audit: **11 December 2026, Europe/London**.

## Release status

The backend implementation, migrations, admin pages and automated tests are on the separate `codex/crm-reconciliation-and-support` review branch. They have **not** been merged or deployed to Mundoria production. No Vercel settings, production database migrations, billing, account region, DNS or mail routing were changed. No customer/test email or chat reply was sent during this work.

Live CRM field/layout corrections and existing Campaigns sync corrections were saved in the authenticated Zoho administrator session. This is different from proving the new backend worker is running: production credentials, cron-job.org configuration and an authenticated deployed admin session were not available for backend testing.

## What existed

- Next.js App Router / Supabase backend with `lib/zoho/crm.ts`, `sales-intake.ts`, `sync-jobs.ts`, `booking-notes.ts`, Recruit synchronization and server-side OAuth refresh.
- Callback forms enqueue `zoho_sales_intake`, immediately attempt a CRM Lead and retry through `/api/cron/run-outreach`. `Mundoria_Prospect_ID` is the stable Lead key. Existing CRM Leads can be adopted by email; Sales ownership is preserved. A genuine repeat callback uses the existing call-task/note flow. Reconciliation does **not** invoke that repeat-task flow.
- `zoho_sync_jobs` already supplied leases, retries and failure alerts. Booking changes mainly added Contact notes, rather than maintaining structured Booking records.
- The existing outreach heartbeat is documented as every five minutes in `docs/cron-job-org.md`. This change reuses it instead of introducing a second scheduler.
- Existing transactional notifications and outreach use the current platform email provider. This release does not migrate delivery to ZeptoMail or create a competing Campaigns email engine.
- Desk already receives website chat tickets. SalesIQ → Desk is enabled for all chats, while attending a chat, with Open tickets. The platform's original admin inbox reads separate Supabase conversations; that explains why Desk tickets were absent there.

## Live Zoho findings and saved corrections

CRM organization `946912729`; the module displayed as **Booking** has API name **Deals**. Customer and Cleaner are separate Contacts layouts. API names were inspected in the live organization, not inferred from display labels.

- Made `Contacts.Mundoria_User_ID` and `Deals.Booking_Reference` unique. Existing Lead key remains `Mundoria_Prospect_ID`.
- Added/placed `Is_Internal_Test` on Customer and Cleaner layouts; ensured Cleaner has Marketing Consent, Email Opt Out and Signup Date.
- Added Inactive to both relevant Account Status layouts, reusing the existing value where necessary.
- Added missing lifecycle/source/channel/frequency/service picklist values without replacing existing values.
- Added decimal `Deals.Review_Rating`. The existing `Review_Score` is integer and cannot faithfully store a score such as 4.75; it remains untouched.
- Confirmed `Assigned_Cleaner` looks up Contacts.
- Found **Signup Date = `Signup_Date1`**, while **Application Date = `Signup_Date`**. Confusing these would overwrite the wrong date.

Campaigns organization `946913238` already has active Leads and Contacts integrations. Saved changes:

- Contacts opt-out field was incorrectly **Marketing Consent**. Corrected it to **Email Opt Out**.
- Kept opt-out and deleted-contact handling as **Mark as Non-Marketing Contact**.
- Disabled empty-field overwrites for both integrations.
- Added Contacts field mappings for **Marketing Consent** and **Is Internal Test**, including destination fields in Campaigns.
- Enabled removal of converted Leads from the CRM Leads list, avoiding continued lead-list membership after conversion.
- Verified Campaigns → CRM return sync is on and Email Opt-out maps to Email Opt Out for both modules.
- Created active audience segments **Mundoria — Consented Customers** and **Mundoria - Consented Cleaners**, requiring Marketing Consent=true, Is Internal Test=false and the matching User Type. Both initially match zero contacts; no consent was inferred to fill them. These are reusable segments, not activated email workflows.
- Saved the existing mappings and initiated their normal sync. No campaign was sent and no workflow was activated.

The Campaigns dashboard showed no active/paused workflows, but showed test/internal contacts in the reachable audience and one domain authentication warning. The corrected integration alone does not establish that all existing audience records have been cleaned: the backend reconciliation must run and its resulting exclusions must be checked before marketing resumes. The domain warning was observed, not diagnosed or changed in this release.

## Data mapping

All exports use explicit allowlists. `null`, absent and blank source values normally preserve populated CRM fields; false and zero remain meaningful updates. An explicitly removed Assigned Cleaner is cleared. IDs and private integration checkpoints never appear in browser credentials.

| Platform source / meaning | Actual CRM API names | Notes |
|---|---|---|
| Profile UUID, role | `Mundoria_User_ID`, `User_Type`, `Layout` | One Contact per platform user; Customer/Cleaner layout selected from live metadata |
| Name, email, phone | `First_Name`, `Last_Name`, `Email`, `Phone` | No arbitrary profile JSON |
| Account creation, verified email, deactivation | `Signup_Date1`, `Account_Status` | Verified / Unverified / Inactive; no user activation performed |
| Auth last sign-in | `Last_Login_Date`, `Last_Activity_Date` | Private service-role RPC exposes only verification boolean and login time |
| Recorded email consent / withdrawal | `Marketing_Consent`, `Email_Opt_Out` | Explicit `opt_in` required; a callback request is not marketing consent |
| Internal/test account | `Is_Internal_Test`, `Email_Opt_Out` | Admin role, Mundoria domains, non-deliverable addresses, known test patterns and configured internal emails |
| Customer location | `Mailing_City`, `Mailing_Zip` | No street, door codes, key-safe details or access instructions |
| Customer booking summary | `Completed_Bookings_Count`, `First_Booking_Date`, `Last_Booking_Date`, `Booking_Status`, `Customer_Lifecycle_Stage`, `Lifetime_Value` | LTV uses completed bookings with captured/released payment; GBP minor units converted once |
| Open support case | `Complaint_Open` | Boolean only; no complaint body |
| Cleaner progression | `Cleaner_Stage`, `Onboarding_Status`, `Document_Verification_Status` | Submitted application is not approved/active; DBS, insurance and expiry checks included in verification summary |
| Cleaner working areas | `Cleaner_Service_Area` | Postcode prefixes only |
| Cleaner activity | `Completed_Bookings`, `Cancelled_Bookings`, `Bookings_Accepted`, `First_Accepted_Booking_Date`, `Last_Completed_Booking_Date`, `Last_Job_Date` | Uses actual accepted responses; a provisional cleaner ID does not imply acceptance |
| Cleaner paid payout totals | `Total_Earnings`, `Payout_Status` | Summary only; no bank/account/tax documents |
| Platform Lead UUID | `Mundoria_Prospect_ID` | Existing callback intake retained; pending intake owns first creation/assignment |
| Enquiry identity/time/type | `First_Name`, `Last_Name`, `Email`, `Phone`, `User_Type`, `Enquiry_Date`, `Enquiry_Type`, `Preferred_Contact_Method` | Callback contact method Phone; operational Sales status/owner retained |
| Lead conversion / consent | `Enquiry_Status`, `Email_Opt_Out` | Booked → Converted; already-converted CRM Lead preserved, not recreated |
| Immutable booking reference | `Booking_Reference`, `Deal_Name` | New full reference `MUN-` + UUID without hyphens; existing short display reference retained as Deal name |
| Booking lifecycle | `Booking_Status`, `Stage` | Accurate operational Booking Status; coarse stock Deal stages Qualification / Closed Won / Closed Lost |
| Creation and scheduled visit | `Booking_Date`, `Booking_Received_At`, `Scheduled_Cleaning_Date`, `Closing_Date` | Dates interpreted in Europe/London, including DST |
| Service / relationships | `Service_Type`, `Customer`, `Contact_Name`, `Assigned_Cleaner` | Contacts created/updated before lookup references |
| Origin / attribution | `Booking_Source`, `Booking_Channel`, `UTM_Source`, `UTM_Medium`, `UTM_Campaign` | Admin vs website; UTMs are linked Lead attribution, not a new booking-specific attribution model |
| Payment / amount / duration | `Payment_Reference`, `Payment_Status`, `Amount`, `Price_Quoted`, `Currency`, `Hours_Booked`, `Frequency` | Read-only summaries; no charging, payout or pricing logic changes |
| Cancellation / reschedule | `Cancelled_By`, `Cancelled_At`, `Rescheduled_At` | No free-text cancellation reason exported; no safe structured reason currently exists |
| Review | `Review_Rating`, `Review_Submitted_At` | Decimal precision retained; review body omitted |
| Accepted / started / completed / paid | `Cleaner_Accepted_At`, `Started_At`, `Completed_At`, `Payment_Taken_At` | Actual source timestamps only |
| Payout milestones | `Payout_Processing_At`, `Payout_Sent_At` | Future processing transition captured by trigger; actual paid timestamp from payouts |
| Booking area / test flag | `Postcode_Area`, `Is_Internal_Test` | Outward postcode only |

Not invented: Application Date when no reliable submission timestamp exists; individual service-interest values absent from an enquiry; full cleaner biographies/photos/documents in CRM; historical lifecycle times absent from the source; a Booking for an anonymous abandoned draft. Registered abandoned drafts update the Contact to Abandoned after 24 hours. Recruit continues to own detailed recruitment documentation.

## Daily and event processing

1. Transactional database triggers enqueue IDs into the existing outbox. They make no HTTP requests and send no emails.
2. Triggers cover profiles, cleaner profiles/services/areas/availability, bookings, accepted responses, reviews, lead consent, Leads, drafts, addresses, support-case status and payouts/items. Auth login/verification changes enqueue Contacts through a private trigger.
3. The existing five-minute heartbeat drains at most 30 due jobs, with a 150-second worker budget. Normal event latency is therefore approximately one heartbeat plus any backlog, not instantaneous push.
4. At the first heartbeat after **02:00 Europe/London**, a daily run begins. Each heartbeat enqueues a 100-record page of Contacts, Leads, Bookings or drafts. UUID cursors and a transaction-level advisory lock checkpoint progress. Incomplete runs resume before a new run starts.
5. Daily records go through the **same** mapping/upsert path as events. Reconciliation does not restart lifecycle email enrollment.

`finished_at` on a daily run means all source pages were **queued**, not that every CRM write succeeded. Check both the run and the queue/record status. The current 30-per-five-minute maximum is 8,640 jobs/day before failures or time limits; monitor backlog as volume grows. Do not increase concurrency blindly against Zoho credits.

### Duplicate and action protection

- Stable unique CRM keys, 200-result search with ambiguity checks, and one-time adoption only of an unbound email match.
- A possible legacy Booking with the same short display reference is blocked as `CRM_LEGACY_BOOKING_LINK_REVIEW_REQUIRED`; a person must link it to the correct full reference. Do not create a second record to bypass this.
- Field-level comparison skips unchanged CRM writes. Metadata validates actual fields, layout membership, picklist values and numeric precision. `If-Unmodified-Since` protects updates against concurrent changes.
- New reconciliation writes specify `trigger: []` and skip cadences. No new marketing automation runs are requested by the worker. Native CRM→Campaigns field sync remains independent; keep campaign workflows inactive until verified with test data.
- Deleted source records retain CRM history; Contacts are opted out and marked Inactive. A change to an internal/admin role suppresses the existing Contact.
- Consent withdrawal propagates to CRM then through the corrected native Campaigns sync. Campaigns unsubscribe returns to CRM; subsequent reconciliation preserves it and records a suppression flag used by platform outreach.
- **Re-consent is deliberately conservative:** an existing CRM opt-out is sticky. A later general platform opt-in does not automatically reverse a Campaigns unsubscribe. Explicit re-consent must be reviewed in the consent system before reactivation. A generic CRM Modified Time is not reliable evidence of consent timing.

## Retries, logging and operations

Use Admin → **CRM sync** (`/admin/zoho-sync`) for created/updated/skipped/failed attempts in the last 24 hours, pending jobs, daily cursor progress and the latest 100 records requiring attention. Rows contain platform IDs and sanitized error codes, not credentials or private source payloads.

- Five-minute leases plus version checks protect overlapping workers and preserve newer events.
- Temporary network/5xx/conflict failures back off 5, 10, 20… minutes (capped at six hours), respecting longer `Retry-After`; 401 refreshes once. Stop the batch on a recoverable provider failure.
- Maximum eight attempts per queue job. Invalid scopes/schema/permissions/identity conflicts stop for review. The next daily run can retry the latest record after a correction.
- Successful/skipped job history and sync log entries are retained 60 days. Failed records stay visible. The existing once-per-day admin alert reports permanent failures.
- `zoho_crm_records` is the latest record checkpoint; `zoho_crm_sync_log` is attempt history; `zoho_crm_reconcile_runs` is source paging history; `zoho_sync_jobs` is delivery state.
- A failed daily enqueue/drain makes the heartbeat visibly fail instead of reporting a healthy run. Existing outreach work still gets its opportunity to run.

## SalesIQ and Desk inside Mundoria admin

New Admin → Inbox → **Zoho support** (`/admin/inbox/zoho`) reads the existing Desk and SalesIQ conversations through `/api/admin/zoho-support`.

- Support tickets and Website chats are separate tabs; lists are paginated and refresh every 30 seconds while visible.
- Desk thread history uses paging; SalesIQ displays the newest 100 messages and links to native Zoho for older history/attachments.
- A Desk reply sends an email to the ticket's server-derived recipient. A SalesIQ reply posts in the website chat. The UI makes that distinction explicit.
- Existing admin authentication/MFA is required, restricted to management, operations or support roles. Department checks apply to reads and writes. POST requests require the same Origin.
- Provider hosts, portal and numeric IDs are validated. OAuth stays server-side. Content renders as text; provider HTML is never inserted into the page.
- A client action UUID and service-only `zoho_support_actions` ledger prevent replay of the same reply. Ambiguous sends are not automatically retried; check native Zoho before any new attempt.
- Replies use the connected Zoho operator identity. Claiming/transferring chats, ticket administration and attachments remain in native Zoho; this is not a replacement for every Desk/SalesIQ operator function.
- Do not create another chat→ticket webhook: the existing native SalesIQ→Desk integration owns that operation.

## Manual deployment (Maritha / authorized operator)

1. Review this branch and its tests. Auto-deployment is disabled for this review branch in `vercel.json`. Do not merge as a substitute for review.
2. In an isolated test Supabase project, apply these migrations in order using the existing migration workflow:
   - `20261211160000_crm_reconciliation.sql`
   - `20261211170000_zoho_support_actions.sql`
   - `20261211180000_lifecycle_delivery_guard.sql`
3. Apply the same reviewed migrations to production before enabling the features that use their tables. The first migration backfills immutable references and creates triggers, so use the normal database backup and migration procedure.
4. Keep `ZOHO_CRM_RECONCILIATION_ENABLED=false`, `ZOHO_SUPPORT_REPLIES_ENABLED=false` and `OUTREACH_EMAIL_DELIVERY_GUARD_ENABLED=false` during initial deployment. Existing outreach can run without the new database tables. Once the delivery ledger migration is applied and verified, enable `OUTREACH_EMAIL_DELIVERY_GUARD_ENABLED=true` to persist journey email delivery claims. Keep the current `OUTREACH_ENABLED` setting when testing CRM.
5. Retain existing server-only `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_ACCOUNTS_URL`, `ZOHO_API_DOMAIN`, Supabase credentials and cron secret. Never paste values into chat, a PR, the browser console or a `NEXT_PUBLIC_*` variable. Do not switch account region. The signed-in CRM UI was on `.com`; validate against the existing token's actual organization rather than assuming EU from earlier notes.
6. Confirm existing OAuth access includes Contacts/Leads/Deals READ/CREATE/UPDATE plus `ZohoCRM.settings.fields.READ` and `ZohoCRM.settings.layouts.READ`. Retain existing callback Notes/Tasks/assignment access. Any new OAuth grant must be authorized by the account administrator; do not overwrite a working grant blindly.
7. In preview, set `ZOHO_PREVIEW_TEST_EMAIL` to one controlled QA account, leave outreach disabled and prevent cron from using production records. Preview permits only that email. Run synthetic Customer/Cleaner/Lead/Booking round trips, repeat them, and inspect CRM/Campaigns field values and workflow history. Never use real customer addresses for these checks.
8. Set `ZOHO_INTERNAL_EMAILS` to a comma-separated list of all staff/test addresses using outside domains (for example personal staff Gmail accounts). Mundoria domains and known Mundoria QA patterns are already excluded. Review existing test records and reporting filters.
9. After successful preview, enable `ZOHO_CRM_RECONCILIATION_ENABLED=true` in production and redeploy. Confirm cron-job.org's **existing** `/api/cron/run-outreach` job runs every five minutes with its existing Authorization header. Do not create a duplicate job. Check the new monitor and wait for a complete reconciliation plus an empty/healthy delivery backlog.
10. Verify a known withdrawal makes the Campaigns contact Non-Marketing, an unsubscribed contact stays excluded after another run, and internal/test contacts are excluded from campaign audiences/reports. Recheck the observed domain authentication warning before sending campaigns.

Server-only support configuration:

| Variable | Value / instruction |
|---|---|
| `ZOHO_DESK_ORIGIN` | `https://desk.zoho.com` (observed current portal) |
| `ZOHO_DESK_ORG_ID` | `946920110` |
| `ZOHO_DESK_DEPARTMENT_ID` | `1494137000000006907` |
| `ZOHO_SALESIQ_ORIGIN` | `https://salesiq.zoho.com` (observed current portal) |
| `ZOHO_SALESIQ_PORTAL` | `fadiorabosoye` |
| `ZOHO_SALESIQ_DEPARTMENT_ID` | Optional restriction; use an actual authorized department ID, not the Desk department ID |
| `ZOHO_SUPPORT_ACCOUNTS_URL` | Accounts origin matching the authorized support OAuth grant |
| `ZOHO_SUPPORT_CLIENT_ID`, `ZOHO_SUPPORT_CLIENT_SECRET`, `ZOHO_SUPPORT_REFRESH_TOKEN` | Enter securely in Vercel server environment; values are not included here |
| `ZOHO_SUPPORT_USE_CRM_TOKEN` | Leave false/unset; use true only if the existing CRM grant is verified to include the required Desk/SalesIQ scopes |
| `ZOHO_DESK_FROM_EMAIL` | An existing verified Desk channel sender; do not invent one |
| `ZOHO_SUPPORT_REPLIES_ENABLED` | false initially; enable only after internal authenticated read/reply tests |

Support scopes used: `Desk.tickets.READ`, `Desk.tickets.UPDATE`, `SalesIQ.conversations.READ`, `SalesIQ.conversations.CREATE`. The admin's existing role/department rights still apply. After configuration, test one internally created ticket and live chat, including duplicate-click/network interruption handling; verify the correct receiving channel. Do not contact a real customer for this test.

## Tests and limits of evidence

- `npm run lint`: passed without warnings/errors.
- `npx tsc --noEmit`: passed.
- `node --import tsx --test tests/unit/*.test.ts tests/integration/*.test.ts`: **82 passed** (77 unit tests plus five integration tests; the callback-specific regression was run separately after the combined 81-test run).
- `npm run test:zoho`: **13 passed**, including the callback-intake regression.
- Production build passed with `NODE_OPTIONS=--max-old-space-size=4096 MUNDORIA_LOCAL_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run build`. The first attempt exhausted the default 2 GB Node heap; the retry completed. Existing Sentry/OpenTelemetry dynamic-dependency and Supabase Edge-runtime warnings remain. Build success does not validate production secrets or external services.
- Real PostgreSQL-compatible PGlite tests execute the migration SQL: transactional enqueue/rollback, immutable references, coalescing, lease preservation, auth trigger, cursor resume, tombstones and service-only access.
- Mocked provider/network tests exercise Customer/Cleaner/Lead/Booking creation/update, repeated sync, 1,001-row pagination, consent, precision, provisional assignment, missing verification, 429/401/network recovery and identity conflicts. The mock asserts no live provider call is made.
- Lifecycle tests render all 51 messages and exercise persistent replay protection, unknown delivery state and consent rechecking.
- Support tests exercise list/thread pagination, department restrictions, safe rendering, ID/origin validation and no POST timeout replay.
- Authenticated end-to-end production writes, live cron execution, Campaigns audience exclusion propagation and live Desk/SalesIQ replies remain deployment acceptance checks. Passing mocked tests is not proof of those external outcomes.

Rollback: disable the two feature flags, redeploy the previous application version if necessary, and retain the migrations/ledger/history. Do not drop identity columns, clear delivery ledgers or delete CRM records as an application rollback. Inspect any uncertain message in its provider before retrying.

See `docs/email-lifecycle-status.md` for exactly which email content is connected and which remains prepared for review.
