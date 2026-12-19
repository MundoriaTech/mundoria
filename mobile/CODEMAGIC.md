# iPhone builds with Codemagic

`codemagic.yaml` at the repo root has two workflows. Each builds a signed release
and uploads it to TestFlight:

| Workflow           | App                | Bundle ID            |
| ------------------ | ------------------ | -------------------- |
| `mundoria-ios`     | Mundoria (customer)| `uk.co.mundoria.app` |
| `mundoria-pro-ios` | Mundoria Pro       | `uk.co.mundoria.pro` |

Builds start only by hand (Codemagic → the app → Start new build → pick the
workflow and `master`). Each build points at the live site and live Stripe.

## One-time setup

### Apple Developer (developer.apple.com → Certificates, IDs & Profiles → Identifiers)
1. `uk.co.mundoria.app`: tick **Push Notifications** and **Sign in with Apple**.
2. `uk.co.mundoria.pro`: tick **Push Notifications**.

### App Store Connect (appstoreconnect.apple.com)
1. My Apps → + → New App, once for each bundle ID above.
2. Users and Access → Integrations → App Store Connect API → generate a key with
   the **App Manager** role. Download the `.p8` file (it can only be downloaded once)
   and note the Issuer ID and Key ID.

### Codemagic (codemagic.io)
1. Add application → connect the GitHub repo `MundoriaTech/mundoria` → Flutter App
   → use `codemagic.yaml`.
2. Settings (team or personal) → Integrations → Developer Portal → Connect → name it exactly
   **Mundoria ASC**. Paste the Issuer ID and Key ID, and upload the `.p8`.
3. Same settings page → Code signing identities:
   - iOS certificates → Generate certificate (type Apple Distribution), using
     **Mundoria ASC**. Save the password it shows.
   - iOS provisioning profiles → Fetch profiles. If there is no App Store profile
     for either bundle ID yet, create one in the Apple Developer portal first
     (Profiles → + → App Store Connect), then fetch again.
4. App → Environment variables → group **mundoria_app** (all values come from the
   website's `NEXT_PUBLIC_…` settings in Vercel):
   - `SUPABASE_URL` (= `NEXT_PUBLIC_SUPABASE_URL`)
   - `SUPABASE_ANON_KEY` (= `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - `STRIPE_PUBLISHABLE_KEY` (= `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`)
   - `ONESIGNAL_APP_ID` (= `NEXT_PUBLIC_ONESIGNAL_APP_ID`, the "Mundoria" OneSignal app)
   - `ONESIGNAL_PRO_APP_ID` (= `ONESIGNAL_PRO_APP_ID` in Vercel, the "Mundoria Pro" OneSignal app)

### OneSignal (for iPhone push)
There are two OneSignal apps because Apple ties push to one app bundle:
**Mundoria** (`uk.co.mundoria.app`, plus the website) and **Mundoria Pro**
(`uk.co.mundoria.pro`). In each: Settings → Push & In-App → Apple iOS (APNs) →
upload the same `.p8` APNs key (Apple Developer → Keys → + → Apple Push
Notifications service) with that app's bundle ID.

## After a build
The build appears in App Store Connect → TestFlight after Apple finishes processing it,
usually 10–30 minutes. Add yourself as an internal tester, then install it on the iPhone
through the TestFlight app.

## If the first build fails
The build log is in the Codemagic artifacts (`xcodebuild_logs`). The apps are pinned to
Flutter 3.24.5. If Xcode refuses it, change `flutter:` in `codemagic.yaml` to a newer
stable version and rebuild.
