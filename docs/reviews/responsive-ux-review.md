# Mundoria responsive and interaction review

Review branch: `codex/responsive-ux-review`. Prepared 3 December 2026. Intended for Marita's review, staging validation and deployment through the normal process. No live bookings, messages, charges, refunds or deployment were performed.

The address dropdown implementation below is superseded by the [5 December inline address-search follow-up](inline-address-search.md). The remaining notes describe the original review.

## Main fixes

- Address suggestions now follow the visible viewport, including keyboard resize and scrolling. Upward lists align using their actual height. Typing is debounced, obsolete requests abort, picking a result does not reopen search, and touch selection survives input blur. Arrow keys, Enter and Escape work with combobox semantics. Loading, empty and failed searches have separate states.
- Editable mobile controls use at least 16px text to avoid iOS focus zoom. Keyboard-aware CSS clears fixed booking navigation and the Zoho chat launcher from the available editing space. The actual `.zsiq_float` launcher now clears the booking footer.
- Shared dialogs fit the visible viewport, trap focus, restore the opener, handle nested scroll locks and scroll internally. Dismissible mobile sheets have a drag handle; a short interrupted drag returns to its position. Notification sheets use the same focus and drag behaviour.
- Room counters stack on narrow phones and keep 44px controls. The mobile How it works page now exposes its visible title as an h1.
- Customer, cleaner and admin shells use dynamic viewport heights. Closed drawers are removed from keyboard navigation. Drawer contents scroll in landscape. Narrow admin search filters and chat attachments no longer enforce a desktop minimum width. Shared data tables have an accessible horizontal scrolling region.
- Back navigation keeps browser scroll restoration. Route changes no longer remount all persistent layouts. Marketing navigation avoids closing while the pointer takes a diagonal route into a submenu.

## The 20 requested details

| # | Detail | Change / status |
|---|---|---|
| 1 | Skeleton loaders | Added public, auth, blog/help and booking route skeletons; replaced the full-screen booking spinner and notification-list spinner with content placeholders. Small pending-action indicators remain where they communicate submission. |
| 2 | Optimistic updates | Address removal and marking notifications read update immediately, with rollback on failure. Payment success is never shown before server confirmation. |
| 3 | Cmd+K command menu | Added searchable page navigation, Cmd/Ctrl+K, arrows, Enter, Escape, visible triggers and role-specific portal destinations. Admin destinations follow existing access rules. |
| 4 | Shortcut hints | Added platform-aware Cmd/Ctrl+K hints and navigation-key hints in the command menu. |
| 5 | Undo toasts | Added accessible, dismissible toasts with async Undo and paused expiry during interaction. Saved addresses are archived rather than deleted; removal can be reversed. Notification read actions can be undone. Destructive financial/account confirmations remain. |
| 6 | Stale-while-revalidate | Added a short-lived, user-scoped in-memory notification cache with focus/online refresh, mutation version checks and synchronous logout clearing. Public pricing already had caching. Private booking/payment records are not given a public cache. |
| 7 | Pre-rendering | Added static parameters for the five service category roots and their primary service pages, retaining the existing five-minute revalidation. Home, blog and FAQ already contain pre-render/caching paths. No traffic analytics were supplied, so this prioritises primary navigation rather than claiming measured popularity. |
| 8 | Blurred image placeholders | Added 47 tiny previews derived from the actual local marketing photos, applied through LazyImage. Logos and unknown remote images are not fabricated. A regeneration script is included. |
| 9 | Page transitions | Added a short cancellable route fade and native cross-document view transitions where supported. Unsupported browsers use the normal page navigation. |
| 10 | Swipe-to-dismiss sheets | Shared AppModal and notification mobile sheets support handle dragging, threshold dismissal and snap-back. Scrolling content and browser screen edges are left available. |
| 11 | Interruptible animations | Route fades cancel on interaction or navigation; sheet drags respond directly to the pointer and can reverse. Reduced-motion preferences disable decorative movement. |
| 12 | Predictive back | Preserved native browser back/edge gestures and scroll restoration. A website cannot promise the OS predictive-back preview on every browser; no imitation swipe-history handler was added. Physical-device verification remains necessary. |
| 13 | Larger tap targets | Shared buttons and icon buttons use 44px targets; coarse-pointer icon controls receive larger hit areas without enlarging their icons. |
| 14 | Safe areas | Added viewport-fit=cover, visible-viewport tracking and safe-area spacing for shared sheets, drawers and existing fixed bars. |
| 15 | One-time code autofill | Existing customer/admin/cleaner OTP controls already use one-time-code autocomplete; retained. Real SMS/email autofill needs device and account testing. |
| 16 | Tabular numbers | Applied tabular numerals globally so prices, clocks and counters retain digit widths. |
| 17 | Balanced headlines | Added text-wrap:balance to headings and text-wrap:pretty to paragraphs with long-word wrapping. Browser balancing cannot guarantee no orphan word for every possible string/font/width. |
| 18 | Continuous corners | Opted dialogs into corner-shape:squircle under feature detection, retaining ordinary rounded corners elsewhere. |
| 19 | Idempotency | Retained existing synchronous card/wallet submission guards, setup-intent booking uniqueness, charge and refund keys. Strengthened checkout keys to hash the full canonical payload, sort add-ons and avoid 255-character truncation collisions; added an idempotent Stripe customer-creation key. See payment limits below. |
| 20 | Safe triangle | Added pointer-intent protection to landing, magazine and account dropdowns, alongside keyboard dismissal and focus handling. |

## Validation and scope

The accompanying JSON inventories every page file, including dynamic templates, redirects and private portals. It is a source inventory, not a claim that every database-backed page has been exercised while signed in.

Automated browser results: **54 passed** (46 route/fixture checks across nine sizes, plus eight interaction tests). This combines the initial sweep with the affected-case retest after fixing the mobile heading. See `responsive-browser-results.json`. Unit regression checks: **7 passed**. TypeScript and ESLint checks pass. The full production build passes with `MUNDORIA_LOCAL_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1` (Sentry upload plugin disabled). Existing OpenTelemetry/Supabase bundler warnings remain; no compiler or lint errors. The browser suite covers primary public templates and service pages at 320×568, 360×740, 390×844, 430×932, 768×1024, 844×390, 1024×768, 1440×900 and 1920×1080. The separate local fixture exercises the production shared components without writing customer data. Its route is unavailable unless `MUNDORIA_UI_TESTS=1`.

The owner confirmed that only the live website is currently available. No test account or payment credentials were supplied. These changes therefore remain a draft review: create an isolated preview with test data before production sign-off.

The following require that preview or physical devices:

- iPhone Safari: keyboard opening/closing, predictive text, browser bars, landscape, pinch zoom, VoiceOver and native swipe-back. Android Chrome: keyboard resize, back gesture and TalkBack. Browser emulation does not reproduce a physical software keyboard.
- Customer, cleaner and admin pages with real representative **test** data: long names/addresses, empty lists, populated tables, messages, calendar, onboarding, address removal/undo including failure, and account switching.
- All booking steps: refresh/back/resume, address API timeout/no matches, validation, calendar/time, products/extras, sign-in/OTP, summary, card and wallet checkout. Use Stripe test mode for decline, 3DS, network retry and simultaneous submission. No real money was used during this review.
- Images unavailable/slow, connection offline/reconnect, 200% zoom and large text. Verify third-party Zoho launcher behaviour in the staging integration, including its expanded window.

## Payment limits discovered during the source audit

The new-booking checkout already has several duplicate-submission defences; this branch strengthens its request keys. Stripe keys alone are not a permanent exactly-once guarantee: Stripe can prune them after 24 hours, and the database uniqueness rule remains important.

A separate existing concurrency risk remains in `lib/bookings/apply-booking-edit.ts`: replacement authorisations use a timestamp in their key and the update compares only booking status. Concurrent price edits need a durable operation/booking-version lock and Stripe test-mode concurrency verification. Replacing that key alone could let one failing request cancel another request's successful shared hold. This branch does **not** claim that payment-edit race is fixed. Do not approve the financial portion as fully verified until the staging tests and that follow-up are complete.

## Reproduce

```sh
npm ci
npm run test:unit
npm run typecheck
npm run lint
MUNDORIA_LOCAL_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run build
npx playwright install chromium
npm run test:ui
```

The UI runner starts its own local fixture server. Set `PLAYWRIGHT_CHROMIUM_PATH` only when using a preinstalled compatible Chromium. `PLAYWRIGHT_BASE_URL` can target a separately started test server; do not point the fixture tests at production. Local validation bypasses the Sentry build plugin so source maps cannot upload. Production Sentry configuration is retained.

Regenerate previews with `python3 scripts/generate-image-placeholders.py` (Pillow required).

## Technical references

- [VisualViewport and software keyboards](https://developer.mozilla.org/en-US/docs/Web/API/VisualViewport)
- [Next.js 14 static route parameters](https://nextjs.org/docs/14/app/api-reference/functions/generate-static-params)
- [Next.js 14 caching](https://nextjs.org/docs/14/app/building-your-application/caching)
- [Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests)
- [Progressive corner-shape support](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/corner-shape)
