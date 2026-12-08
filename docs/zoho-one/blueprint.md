# Mundoria on Zoho One: blueprint

How Mundoria's operations, customer service, sales, marketing, recruitment and
finance run across Zoho One and the Mundoria app, and how the data moves.

## 1. The core decision: what Zoho One should and should not own

Zoho One should run **every relationship and every team workflow**: sales,
customer service, marketing, recruitment, contracts, finance and reporting.

The Mundoria app (Supabase + Stripe + the cleaner app) should keep running **the
marketplace engine**, because Zoho cannot do these as well:

| Stays in the Mundoria app | Why it can't move to Zoho without getting worse |
| --- | --- |
| Online booking, live pricing and quotes | Pricing rules, schedule multipliers, extras and first-visit offers run on every page view; Zoho forms cannot price live. |
| Matching cleaners to jobs, offers, expiry, emergency list | Needs real-time cleaner locations, availability and scores; Deluge scripts have execution and API-credit limits. |
| Cleaner app: offers, GPS check-in/out, live location, photos, checklists | Geofenced check-in and live tracking need the native app. |
| Card saving, holds, capture, refunds, Stripe Connect payouts | Split payments to cleaners need Stripe Connect; Zoho Books/Checkout cannot pay out to contractors. |
| Pricing and platform settings, zones, promo codes | Read by the booking engine on every request. |

So the admin portal shrinks to an **operations console** (matching, live
bookings, payouts, pricing, zones), and everything else moves to Zoho. Every
record exists in one owner system, and the other system holds a synced copy
keyed by the owner's ID.

> Zoho FSM (field service) was considered for operations. It suits employed
> technicians dispatched by staff, not a self-booking marketplace where
> self-employed cleaners accept offers. Revisit only if Mundoria moves to
> employed cleaners.

## 2. Apps to switch on

| App | Used for | Replaces in admin portal |
| --- | --- | --- |
| **Zoho CRM** (hub) | Customers, sales enquiries, commercial clients and quotes, cleaner records, booking history mirror | Customers, Leads, Callback leads, Abandoned bookings (follow-up side) |
| **Zoho Desk** | One inbox for customers and cleaners: email, chat, phone, web form; complaints, disputes, damage, safety, incidents, refund requests, with SLAs | Inbox, Disputes, Feedback, Incidents, Safety (case handling) |
| **Zoho SalesIQ** | Website chat and bots (already live); hands chats to Desk/CRM | — |
| **Zoho Voice** (or PhoneBridge with current telephony) | Staff calls logged on CRM/Desk records, click-to-call | Callback desk calling |
| **Zoho Recruit** | Cleaner applications to hire: screening, interview, DBS, right to work, insurance, references (already partly live) | Verification, cleaner onboarding review |
| **Zoho Sign** | Cleaner contractor agreement, commercial contracts, DBS consent | Manual agreement handling |
| **Zoho Marketing Automation** | Lifecycle journeys: welcome, abandoned booking, first-clean follow-up, rebook nudges, win-back, referrals, cleaner re-engagement | Outreach journeys (marketing side) |
| **Zoho Campaigns** | One-off newsletters and announcements | — |
| **Zoho Social** | Social scheduling and monitoring | — |
| **Zoho Survey** | Post-clean CSAT/NPS and cleaner surveys | Feedback forms |
| **Zoho Books** | Accounting, VAT, commercial client invoices, Stripe reconciliation, payout records | Finance exports |
| **Zoho Analytics** | All dashboards: bookings, revenue, margin, matching rate, cleaner performance, SLAs, funnel, CAC | Admin Dashboard |
| **Zoho Cliq** | Real-time staff alerts and on-call channels | admin_alert_queue emails/SMS to staff |
| **Zoho WorkDrive** | Policies, SOPs, templates, evidence storage | — |
| **Zoho Flow** | No-code links between Zoho apps only | — |

Transactional customer messages (booking confirmation, OTP codes, payment and
check-in notices) stay in the app (Resend, Twilio, push) because they must be
instant and tied to app events. Zoho sends marketing and service messages.

## 3. Data ownership and sync map

Every synced Zoho record carries the Mundoria ID in a unique field
(`Mundoria_Customer_ID`, `Mundoria_Booking_ID`, `Mundoria_Cleaner_ID`) so sync
is an upsert, never a duplicate.

| Record | Owner | Copy in | Direction | Notes |
| --- | --- | --- | --- | --- |
| Customer | App | CRM Contact | App → CRM; marketing consent both ways | Lifecycle fields: first/last booking, bookings count, lifetime spend, services used, postcode district, account status |
| Sales enquiry / callback | CRM Lead | App `leads` (attribution only) | App → CRM on create; CRM → app on conversion | Already live for callback forms |
| Abandoned booking | App | CRM Contact/Lead field + Marketing Automation event | App → Zoho | Journey runs in Zoho; resume link points to the app |
| Commercial client | CRM Account + Deal | App customer + recurring booking | CRM → app when Deal is Won | Quote in Books, contract in Sign |
| Booking | App | CRM custom module **Bookings** (read-only) | App → CRM | Status, date, service, cleaner, total, payment status; no addresses beyond postcode district for non-ops roles |
| Cleaner applicant | Recruit | — | — | Until hired |
| Cleaner | App (operational status, scores, availability) | CRM custom module **Cleaners**; Recruit candidate | Recruit → app on Hired; app → CRM on change | Insurance and DBS expiry dates sync for reminders |
| Support case, dispute, incident, safety case | Desk ticket | App flag on the booking | Both ways | Desk decides; app executes money and safety actions |
| Refund / goodwill credit | App (Stripe) | Desk ticket note, Books entry | Desk → app (approved action) → Desk | Zoho never moves money itself |
| Payments and payouts | Stripe + app | Books (daily summary journal) | App → Books | Reconcile against Stripe payouts |
| Ratings / reviews | App | CRM Booking + Analytics | App → Zoho | Low ratings open a Desk ticket |
| Marketing consent | Both | Both | Both ways, most restrictive wins | Unsubscribe anywhere stops marketing everywhere |
| Pricing, zones, promos, settings | App | Analytics only | App → Analytics | Never edited in Zoho |

### How the sync is built

- **App → Zoho:** every change writes a row to a `zoho_sync_outbox` table in the
  same database transaction. A worker sends it to Zoho with retries, backoff,
  idempotency keys and a dead-letter view in the ops console. This is the
  pattern `zoho_sales_intake` already uses.
- **Zoho → app:** Zoho CRM/Desk/Recruit workflow webhooks call signed app
  endpoints (`/api/webhooks/zoho/*`) that verify a shared secret, re-read the
  record from Zoho's API, and apply the change idempotently.
- **Analytics:** Zoho Analytics reads the app database through a read-only
  Postgres user (views only, no personal data beyond what reports need), plus
  native connectors for CRM, Desk, Books and Marketing Automation.
- **Limits:** batch updates to stay within Zoho API credits; never sync
  high-volume data (GPS points, location events, activity events) into CRM.

## 4. Team workflows

### Sales
1. Website callback, chat, phone or ads form creates a **CRM Lead** (live).
   Assignment rule routes it; a **Blueprint** enforces: New, Contacted, Quoted,
   Booked, Lost (with reason).
2. Cadence: call within 15 minutes in hours, task reminders, SMS/email
   templates from CRM, every call logged by Zoho Voice.
3. Household lead: sales sends a booking link with the service pre-selected;
   when the customer books, the app marks the Lead Converted (live).
4. Commercial lead: convert to **Account + Deal**; site survey, quote as a Books
   estimate, contract through Sign; Deal Won calls the app to create the
   customer and recurring schedule.
5. Abandoned booking over a value threshold also creates a sales task.

### Customer service
1. Email, chat (SalesIQ), phone and the in-app help form all create **Desk
   tickets** linked to the CRM Contact and, where known, the Booking.
2. Ticket types with SLAs and Blueprints: booking change, quality complaint,
   damage/dispute, payment question, refund request, safety (P1), cleaner
   support.
3. The Desk side panel shows the customer's bookings, payment status and
   cleaner from CRM, so agents never need the admin portal for context.
4. Decisions that touch money or safety (refund, re-clean, rematch, cleaner
   suspension) are a Desk custom action that calls the app; the app executes
   and writes the result back to the ticket.
5. After resolution, Survey sends CSAT; low scores reopen or escalate.

### Operations
1. Matching, live jobs, check-ins and payouts stay in the ops console.
2. Exceptions become work items automatically: no cleaner matched by the
   deadline, no-show, late check-in, safety alert, failed payment hold,
   insurance expiring. Each opens a Desk ticket (customer-facing) or CRM task
   (internal) and posts to a **Cliq** channel; safety alerts also page on-call.
3. Daily ops dashboard in Analytics: today's jobs, unmatched, at-risk, no-shows,
   holds failing, SLA breaches.

### Cleaner lifecycle
1. Application on the site creates a **Recruit** candidate (live).
2. Recruit Blueprint: screening, interview, right to work, DBS, insurance,
   references, contractor agreement in **Sign**.
3. Candidate marked Hired calls the app to activate the cleaner account and
   creates the CRM **Cleaners** record.
4. Ongoing: insurance and DBS expiry reminders, performance and incidents in
   Analytics, cleaner questions through Desk, re-engagement journeys in
   Marketing Automation.

### Marketing
1. Segments from CRM lifecycle fields synced from the app.
2. Journeys in Marketing Automation: welcome, abandoned booking (replaces
   app-side reminders once proven), first-clean follow-up and review ask,
   rebook nudge per service frequency, win-back at 60/90 days, referral,
   seasonal (end of tenancy peaks).
3. Consent synced both ways; every journey respects opt-out and quiet hours.
4. Attribution: UTM and source on Lead/Contact, revenue joined in Analytics.

### Finance
1. Stripe stays the payment processor. A daily job posts a summary journal to
   **Books**: gross bookings, refunds, Stripe fees, platform commission,
   cleaner payouts, by day.
2. Commercial clients invoiced from Books where they pay by invoice.
3. Monthly close: reconcile Books against Stripe payouts; VAT from Books.

### Management
Analytics dashboards: revenue and margin, bookings by service and area, matching
rate and time to match, cleaner supply vs demand by zone, CSAT/NPS, ticket
SLAs, funnel (visit, quote, book), CAC by channel, LTV and retention.

## 5. What happens to each admin portal page

| Admin page | Future home |
| --- | --- |
| Dashboard | Zoho Analytics |
| Matching, Bookings, Booking detail | Stay (ops console); CRM shows a read-only mirror |
| Leads, Callback leads | CRM Leads |
| Abandoned bookings | Marketing Automation journey + CRM view |
| Inbox, Feedback | Desk |
| Disputes, Incidents, Safety | Desk (case handling); app keeps the operational flags and actions |
| Customers, Customer detail | CRM Contacts (app keeps account actions) |
| Cleaners, Cleaner detail | CRM Cleaners for people management; app keeps operational status |
| Verification | Recruit onboarding |
| Payouts | Stay (Stripe Connect); summary to Books |
| Promos, Zones, Settings | Stay |
| Team | Zoho One directory for Zoho users; app admin roles stay for the console |
| Mag (blog) | Stays in the site CMS |

## 6. Rollout order

| Phase | Scope | Done when |
| --- | --- | --- |
| 0. Foundations | Org, roles and profiles, sandbox, field and module design, ID fields, picklists, outbox and webhook framework, API credentials per app | Sandbox receives test customers and bookings end to end |
| 1. CRM + Desk + Cliq | Contacts lifecycle sync, Bookings and Cleaners modules, Desk channels, ticket types, SLAs, exception tickets, Cliq alerts | Agents work a week of tickets without opening the admin portal for context |
| 2. Sales | Lead Blueprint, cadences, Voice, commercial Deals with Books estimates and Sign | Every enquiry has an owner and an outcome |
| 3. Cleaners | Recruit Blueprint, Sign agreement, Hired → app activation, expiry reminders | A new cleaner goes from application to first offer with no manual copying |
| 4. Marketing | Segments, journeys, consent sync, Survey | Abandoned-booking and rebook journeys outperform the current app reminders |
| 5. Finance + Analytics | Books journals and reconciliation, all dashboards | Month-end close and weekly board pack come from Zoho |
| 6. Retire duplicates | Remove admin pages listed above | No team uses the retired pages for 30 days |

## 7. Decisions needed before building

1. Zoho One edition and user count (affects API credits and Desk/Voice features).
2. Who works in which app: roles for sales, CS agents, ops, recruiters, finance.
3. Telephony: move to Zoho Voice, or keep Twilio/Vapi for automated outreach
   and use Voice for staff only.
4. Whether abandoned-booking and outreach automation moves fully to Zoho, or the
   AI calling (Vapi) stays in the app.
5. Data residency and retention (UK GDPR): which personal data may sync to which
   app, and for how long.
6. Commercial invoicing: card through Stripe, or invoice through Books.
