# Admin-prepared booking handover

## Intended behaviour

Customers making their own booking need at least 48 hours' notice. An administrator can prepare an earlier booking, including later the same day. The customer can confirm that specific approved date/time, provided it is still in the future. The exception belongs to the server-side draft and its customer; it is not granted by a browser flag.

This change fixes reproduced handover defects. “Couldn’t sign you in” is a generic authentication heading, so the original customer's exact failure is not established without its underlying error.

## Changes

- Keep the draft continuation token in the booking URL through refresh, password setup/reset, sign-in and Google OAuth. Load the server draft ahead of stale browser storage, including on a new device.
- Preserve the booking destination when an authentication link expires or has already been used. Keep the retry explanation visible in the booking auth form.
- Keep the approved slot in server-managed `adminApprovedSchedule` data within the existing draft JSON. Customer autosaves cannot change it. Existing prepared drafts are supported by preserving their current slot on the first subsequent autosave.
- Refuse attempts by another signed-in account to claim or overwrite an owned draft. Resolve a saved address only when it belongs to the draft's customer.
- Complete an unclaimed guest draft's handover at card setup when its email matches the signed-in customer, so checkout does not race the browser's background claim.
- Apply the existing 1–12 hour checkout range to admin preparation and unfinished-draft editing. The admin editor for an already-created booking is outside this change.
- Validate notice in Europe/London, filter out unavailable times on the first selectable date, and recheck notice and quoted schedule/duration before final booking creation. A changed short-notice slot needs new admin approval.
- Keep sequential confirmation and unique-insert-race recovery idempotent. After a lost confirmation response, “Check booking” retries the same confirmed card attempt while that checkout remains open. The server closes the owned draft after creating the booking, before optional integrations run. The wallet callback reads the current draft token rather than the token present when the wallet first mounted.

No environment variables, paid services or database migrations are added. No production records were manually modified for this change. Existing drafts longer than 12 hours need an administrator to choose a supported length; this branch does not silently shorten them.

## Automated verification

```bash
npm run test:unit
npm run test:booking-handover
npm run typecheck
npm run lint
NODE_OPTIONS=--max-old-space-size=4096 NEXT_TELEMETRY_DISABLED=1 MUNDORIA_LOCAL_VALIDATION=1 npm run build
```

The handler regression harness uses actual source modules with in-memory database, Stripe and notification substitutes. Network access is disabled. It includes same-day admin card setup/final confirmation, ordinary under-48-hour rejection, wrong-owner/changed-slot rejection, expired and reused auth links, refresh, blocked storage, changed quotes, actual checkout-handler double-clicks, lost-response retries and a simulated unique-insert race. It does not prove real provider delivery, database isolation, browser cookies or Stripe 3DS behaviour. The same-attempt retry is held in memory; a refresh depends on successful server draft completion. Cross-tab submissions using different SetupIntents are not made atomic by this change.

## Preview acceptance checks before production

Use designated customer/admin accounts, controlled inboxes and Stripe test mode. Do not run these scenarios against real customers or live payment credentials.

1. Prepare a two-hour booking for later today. Open its link while signed out. Refresh at sign-in, sign in, refresh checkout, then confirm. Address, date/time, duration and admin exemption must survive. Exactly one booking must exist.
2. Repeat in a clean browser profile/new device, with another unfinished booking already in local storage, and with storage disabled. The linked server draft must take precedence.
3. Create a new test customer through admin. Follow password setup, sign in and finish the prepared booking. Repeat via Google sign-in for an appropriate test account.
4. Reuse an auth link and test an expired one. The fresh sign-in/reset route must retain the booking destination. Do not log or publish token-bearing URLs.
5. Make an ordinary customer booking at 47h59 and 48h. The former must be refused, the latter permitted. Check UK summer and winter dates. An admin-prepared past start must always be refused.
6. Change the customer's prepared date/time to a different under-48-hour slot. It must require the administrator to approve the new slot. Admin editing the draft must update that approval.
7. Confirm twice and simulate a connection loss after success. Confirm one row and one set of resulting notifications; inspect the real unique SetupIntent constraint in the test database.
8. Try an owned draft while signed in as a different customer or administrator. It must not reassign ownership or reveal another customer's saved address.
9. Test 12 hours and 13 hours in initial admin preparation, unfinished-draft editing and checkout. A valid-looking 13-hour draft must not be offered.
10. Complete new-card, saved-card/3DS and wallet checks with Stripe test credentials. The separate saved-card `requires_action` limitation identified in the wider audit is not repaired here.

The public website remains unchanged until this branch is reviewed, these preview checks pass and the release is deployed. Other findings in the wider QA report, including suppressed email alerts and the Zoho queue backlog, remain separate work.
