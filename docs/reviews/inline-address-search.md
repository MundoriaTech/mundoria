# Address search follow-up — 5 December 2026

Branch: `codex/inline-address-search`, based on `master` at `2f21f1d918a73af0d103884ba88e487b1021f1f8`.

The owner reported that the deployed changes from PR #36 still allowed the suggestion panel to cover the address input on an iPhone inside Facebook's browser. Their Wecasa screenshots show the intended presentation: a visible input followed by simple, full-width address rows. Wecasa's live booking flow was also checked: results appear below the input and remain available after it loses focus.

## Changes

- Replaced the fixed, body-level suggestion portal with a list in the form's normal document flow. It cannot flip above or overlap the input. Later fields move down, and the page or containing sheet scrolls as one surface.
- Removed the floating card's border, shadow, rounded row cards and repeated city/postcode line. Rows show the complete address once, at 16px with a minimum 48px tap target and natural wrapping.
- Changed the compact booking field label to “Your full address”. Mundoria's branding and other booking fields remain in place.
- Keyboard dismissal and input blur keep results available, including when a search is still loading. Refocusing reuses the current results.
- The keyboard's Done/Enter key dismisses the keyboard when no row has been highlighted. It never silently chooses the only result. Arrow keys plus Enter, or a deliberate tap, select the address.
- Escape closes the results first; inside a dialog, a subsequent Escape can close the dialog. Tab closes the results and continues through the form.
- Preserved the Geoapify integration, UK filter, debounce, aborted obsolete requests, parsed house-number handling and existing address-saving logic. Loading, failed-search and no-match states are displayed below the field.
- Removed the obsolete viewport-positioning helper and its geometry tests. Added browser regressions that check actual input/list/next-field geometry and interaction. Fixed the existing sheet test to wait for its snap-back animation before a separate drag.
- Enabled Next.js's separate compilation worker only in the existing local-validation mode, after the combined build exceeded this review runner's memory limit. Production build settings and type/lint checks are unchanged.

## Verification

- Browser suite: **19 passed, 0 failed, 0 skipped**. Includes 320×568, 390×844, 844×390, 768×1024 and 1440×900; long addresses; all six results; touch selection; keyboard Done, arrows and Escape; slow/failed/empty searches; clearing an outstanding lookup; a scrolling mobile sheet; and the existing command menu, undo, reduced-motion and room-target checks.
- Unit tests: **9 passed**.
- TypeScript: passed.
- ESLint: passed.
- Production build: **passed**, with the local compilation worker and a 3GB Node heap allowance. Existing OpenTelemetry/Supabase bundler warnings remain; no compiler, type or lint errors.

Browser checks use the actual shared production components in the existing local-only `/dev/ui-review` fixture, with synthetic addresses and mocked API responses. The software-keyboard test simulates `VisualViewport` events; it is not a physical iPhone keyboard. No production address, booking, payment or account data was changed.

## Device check before merging

Use the branch preview's `/booking/new` flow on the same iPhone, in both Safari and Facebook's in-app browser:

1. Type a partial address that produces several results. The field must remain above the first result, with no floating panel over it.
2. Open and close the keyboard, including the keyboard accessory's Done button. Results must stay available without selecting an address.
3. Scroll to the last result, then tap it. The chosen address must remain filled and the results must close. Check that city, postcode and any house-number follow-up are correct.
4. Edit or clear the address, and repeat in landscape. There must be no horizontal scrolling or stale results from the previous query.
5. Check a saved-address form and the next booking fields. Results must push those fields down rather than cover them. Stop before creating a real booking or payment.

This physical-device check remains outstanding. The branch is for Maritha's review; it has not been merged or deployed to production by this change.

## Reproduce locally

```sh
npm ci
npm run test:unit
npm run lint
npm run typecheck
npm run test:ui -- tests/ui/address-search.spec.ts tests/ui/interactions.spec.ts
NODE_OPTIONS=--max-old-space-size=3072 MUNDORIA_LOCAL_VALIDATION=1 NEXT_TELEMETRY_DISABLED=1 npm run build
```

The UI runner starts its own local server. Install a compatible Playwright Chromium first, or set `PLAYWRIGHT_CHROMIUM_PATH` to an existing binary. Local validation bypasses the Sentry upload plugin; production configuration is unchanged.
