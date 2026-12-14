# Email lifecycle implementation status — 11 December 2026

The supplied **Mundoria Lifecycle** document has been converted into a validated, editable content library at `lib/email/lifecycle-content.json`: **24 customer messages and 27 cleaner messages**. This library is not an enabled Campaigns workflow. No customer email was sent during the implementation.

## Connected changes in this branch

- Existing signup-without-booking outreach now uses customer.17 and customer.18 for its first two messages, retaining its current schedule (first step after the existing one-day enrollment delay; second step three days later), stop conditions, sending hours and frequency cap.
- Booking request email wording now says **received**, not confirmed. Cleaner acceptance remains the confirmation event. An unaccepted request no longer attaches a confirmed calendar appointment.
- Existing follow-up copy no longer promises blanket free cancellation, an unverified authorization window, an immediate response, or a discount on every charge.
- Automated journey email steps now have a durable `journey:<enrollment UUID>:<step>` key, provider idempotency key, persistent delivery ledger and a fresh consent/internal-account check. A provider-accepted send is not proof of inbox delivery.
- A repeated sent step does not resend. A pending, failed or ambiguous prior attempt requires review rather than blind replay. Do not clear the ledger just to make a button work.
- CRM reconciliation sends no lifecycle email itself. It uses silent writes and never enrolls/re-enrolls customers, preventing a second delivery engine from daily updates.
- Existing transactional templates and their event handlers remain in place. The new persistent journey guard does **not** claim to replace every existing transactional notification's deduplication.

## Content corrections

Email verification uses the runtime OTP/expiry (the current source uses a 15-minute OTP), not the document's incorrect 48-hour assertion. Booking receipt is separate from acceptance; application receipt is separate from approval. Card authorization and cancellation messages require actual per-booking payment summaries. Payout copy no longer promises an unsupported fixed seven-day arrival. Cleaner help addresses are required runtime values, not invented mailboxes. Recruitment or verification documents are not embedded in marketing copy.

Payment/hold/cancellation rules are not changed by this release. The supplied lifecycle document, older discussions and current backend defaults differ. The live booking/payment configuration must supply the wording; do not hardcode an old number into emails.

## Message-by-message ownership

“Prepared” means the reviewed source copy exists and renders correctly, but that exact new JSON copy is not wired into another live send path. A related existing handler is listed to prevent a developer creating a duplicate automation. Existing handler presence is not proof it is enabled in the production scheduler.

| ID | Subject | Current ownership / activation status |
|---|---|---|
| customer.01 | Verify your email | Prepared; reuse auth.signup_otp |
| customer.02 | Reset your Mundoria password | Prepared; reuse auth.password_reset |
| customer.03 | We've received your booking, {{first_name}} | Prepared source copy; existing booking-request template corrected in this branch |
| customer.04 | Meet your cleaner, {{cleaner_name}} | Prepared; reuse customer.session_confirmed |
| customer.05 | Your clean is coming up! | Prepared; reuse confirmation-gates reminders |
| customer.06 | Your booking details have changed | Prepared; reuse existing booking-change notifications |
| customer.07 | Update about your cleaner | Prepared; reuse existing cleaner-cancellation/replacement notifications |
| customer.08 | We have another cleaner for you | Prepared; reuse customer.session_confirmed on accepted replacement |
| customer.09 | Your cleaning booking has been cancelled | Prepared; reuse customer.booking_cancelled |
| customer.10 | Your cleaner is on the way | Prepared; reuse customer.cleaner_en_route |
| customer.11 | Your cleaner has arrived | Prepared; reuse customer.cleaner_checked_in |
| customer.12 | Your cleaning has been completed | Prepared; reuse customer.booking_completed |
| customer.13 | Was your clean completed? | Prepared; reuse customer.checklist_confirmation_reminder |
| customer.14 | We couldn't authorise your card | Prepared; reuse customer.payment_capture_failed / existing preauth flow |
| customer.15 | Your Mundoria payment receipt | Prepared; reuse existing capture receipt flow |
| customer.16 | Your refund has been initiated | Prepared; reuse customer.refund_issued |
| customer.17 | A little less cleaning. A little more living. | Connected to existing signup_no_booking journey in this branch; deployment required |
| customer.18 | Everything you need to manage your clean | Connected to existing signup_no_booking journey in this branch; deployment required |
| customer.19 | We've done our homework before your cleaner arrives | Built: 3rd step of signup_no_booking, day 8 (4 days after customer.18). Off until listed in LIFECYCLE_EMAILS |
| customer.20 | Continue booking your clean | Prepared; reuse existing abandoned-booking/outreach journey |
| customer.21 | Need another clean? | Built: lifecycle scheduler, 30–36 days after last completed clean, nothing rebooked. Opt-in only. Off until listed |
| customer.22 | What if you didn't have to book all the time? | Built: lifecycle scheduler, 14–20 days after a completed one-off, never had a regular clean. Opt-in only. Off until listed |
| customer.23 | Fancy having your last cleaner back? | Prepared; new trigger/timing not activated |
| customer.24 | Whenever you need a clean, we're here | Built: lifecycle scheduler, 90–96 days after last clean, nothing rebooked, max once per 6 months. Opt-in only. Off until listed |
| cleaner.01 | Welcome to Mundoria, {{first_name}} | Prepared; reuse cleaner.welcome |
| cleaner.02 | Verify your email | Prepared; reuse auth.signup_otp |
| cleaner.03 | Let's get your Mundoria profile ready | Built: lifecycle scheduler, day 1–3 after starting onboarding, not submitted. Off until listed |
| cleaner.04 | A little more about you, {{first_name}} | Built: lifecycle scheduler, approved cleaner missing photo/services/areas: 3 days after approval, one reminder 7 days later. Off until listed |
| cleaner.05 | A few things left to complete | Built: lifecycle scheduler, day 4–9, not submitted; lists server-known open steps. Day 10: recruitment.alert to admins. Off until listed |
| cleaner.06 | We have received your Mundoria application | Prepared; reuse cleaner.application_submitted |
| cleaner.07 | You're approved, {{first_name}}! | Prepared; reuse cleaner.application_approved |
| cleaner.08 | An update on your Mundoria application | Prepared; reuse cleaner.application_rejected / application_on_hold |
| cleaner.09 | Your Mundoria onboarding appointment is confirmed | Prepared; reuse existing onboarding-calendar flow |
| cleaner.10 | There's an issue with one of your documents | Prepared; reuse cleaner.application_needs_info |
| cleaner.11 | Training needed before you can take on this service | Built: lifecycle scheduler, specialist skills assessment needed for an active service: at once, reminder after 3 days. Off until listed |
| cleaner.12 | A new cleaning job is available near you | Prepared; reuse cleaner.job_offer |
| cleaner.13 | You've accepted a cleaning opportunity | Prepared; reuse cleaner.job_accepted |
| cleaner.14 | Your upcoming clean | Prepared; reuse confirmation-gates reminders |
| cleaner.15 | An update on your upcoming job | Prepared; reuse existing booking-change notifications |
| cleaner.16 | Your cleaning job has been cancelled | Prepared; reuse cleaner.job_cancelled |
| cleaner.17 | Your completed clean. | Prepared; reuse existing checkout/completion flow |
| cleaner.18 | Your payout is on its way | Prepared; reuse cleaner.payout_scheduled |
| cleaner.19 | Your payout of {{payout_amount}} has been sent | Prepared; reuse cleaner.payout_completed |
| cleaner.20 | We couldn't complete your payout | Prepared; reuse cleaner.payout_failed |
| cleaner.21 | Your {{document_name}} needs renewing soon | Prepared; reuse insurance-reminders cron |
| cleaner.22 | Has your availability changed, {{first_name}}? | Built: lifecycle scheduler, approved cleaner with no sign-in or accepted job for 30 days; then not for 60 days. Off until listed |
| cleaner.23 | There's an update to your Mundoria account | Prepared; reuse cleaner.account_update |
| cleaner.24 | Your Mundoria account access has been restored | Built: sent instead of cleaner.07 when a suspended cleaner is approved again. Off until listed |
| cleaner.25 | Are you still available for your clean today? | Prepared; reuse confirmation-gates reminders |
| cleaner.26 | Ready to start your clean? | Prepared; reuse existing check-in reminder |
| cleaner.27 | Finished your clean? | Prepared; reuse existing checkout reminder |

## Scheduled lifecycle emails (approved 14 December 2026)

`lib/email/lifecycle-rules.ts` holds the timing rules (unit-tested); `lib/email/lifecycle-schedule.ts` runs them on the run-outreach heartbeat. A message sends only when its id is in `LIFECYCLE_EMAILS` (comma-separated) on production; `recruitment.alert` switches the day-10 admin alert. Customer messages also need `OUTREACH_ENABLED`, a current explicit email opt-in, no open dispute/support case, no other active follow-up and no marketing email in the last 7 days. Every send first claims `lifecycle:<id>:<person>:<anchor>` in `lifecycle_email_deliveries`, so it never repeats. Windows are a few days wide, so a missed or newly enabled message never mails the historic backlog. Preview who would get what with `npx tsx scripts/lifecycle-preview.ts [--render DIR]` (read-only). `RECRUITMENT_CONTACT_EMAIL` sets the cleaner help/reply-to address (default hello@mundoria.co.uk).

## Activation and review rules

1. Keep **one owner per message**: platform transaction handler, platform outreach journey or Campaigns workflow. Never enable the same welcome, abandoned-booking or follow-up in two systems.
2. Add new triggers only after documenting eligibility, exact delay, event key and stop condition. Proposed rebooking/availability/reactivation messages need a business-approved cadence; this work does not invent one or activate a bulk backlog.
3. For service messages, use actual source facts (accepted cleaner, actual appointment, actual capture/refund/payout). A CRM status merely being refreshed is not a new event.
4. For marketing, require recorded opt-in and current suppression checks. Exclude internal/test accounts and cancel queued messages after a withdrawal. Existing CRM opt-outs remain sticky pending explicit re-consent review.
5. Existing Campaigns integrations now use the correct opt-out field and return unsubscribe status to CRM. Two consent-based Customer/Cleaner segments were created and initially contain zero contacts. Confirm propagation with controlled test records after backend deployment before activating any campaign workflow.
6. Render every template using `lifecycleCopy(id, values, actionUrl)`. Missing required placeholders fail explicitly; CTA URLs must be HTTPS under Mundoria's domain. Do not silently send `{{placeholders}}` or invent financial facts.
7. Test with internal controlled recipients only, and inspect provider acceptance and recipient receipt separately. The implementation tests use mocked providers and send nothing.

## Delivery investigation

The service-only table `lifecycle_email_deliveries` contains event key, status, provider ID and timestamps. Compare it with `outreach_messages` and the provider's status before intervening. `sent` means provider acceptance; `uncertain` means the request may have been accepted but its final result could not be recorded. Investigate both pending and uncertain rows before any manual retry. This release adds no automatic retry button for ambiguous sends.

See `docs/zoho-reconciliation-and-support.md` for deployment, consent behavior, live configuration changes and acceptance checks.
