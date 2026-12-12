/**
 * Signed-out journey check: opens the links customers, cleaners and admins
 * reach while signed out (booking links from emails, restore links, password
 * reset, the booking wizard...) the way a browser would, following HTTP
 * redirects *and* Next.js in-page redirects, and confirms each one lands on
 * the expected form. It catches redirect loops like the Dec 2026 one, where
 * /login bounced every /booking/<id> link straight back to itself.
 *
 * Pages mark their forms with data-journey="…" (login, signup, forgot
 * password, booking wizard). Runs after each production deploy (GitHub
 * Actions), hourly from the admin-alerts cron, and by hand:
 *   npm run check:journeys -- https://www.mundoria.co.uk
 */

/** A booking id that doesn't exist: signed-out checks never reach the data. */
const SAMPLE_BOOKING = "00000000-0000-4000-8000-000000000000";
/** A prepared-booking link token that doesn't exist. */
const SAMPLE_DRAFT = "journey-check-not-a-real-draft";

export type Journey = {
  id: string;
  /** What a person is doing, in plain words (shown in alerts). */
  title: string;
  start: string;
  /** data-journey marker the final page must contain. */
  expectMarker: string;
  /** The final page's path. */
  expectPath: string;
  /** After signing in they should come back here (login ?redirectTo=). */
  expectRedirectTo?: string;
  /** Query values the final page's URL must still carry (e.g. a booking link token). */
  expectParams?: Record<string, string>;
};

export const SIGNED_OUT_JOURNEYS: Journey[] = [
  {
    expectMarker: "login-form-customer",
    expectPath: "/login",
    expectRedirectTo: `/booking/${SAMPLE_BOOKING}`,
    id: "booking-link",
    start: `/booking/${SAMPLE_BOOKING}`,
    title: "Open a booking link from an email",
  },
  {
    expectMarker: "login-form-customer",
    expectPath: "/login",
    expectRedirectTo: `/booking/${SAMPLE_BOOKING}/restore`,
    id: "restore-link",
    start: `/booking/${SAMPLE_BOOKING}/restore`,
    title: "Open an 'update card and restore booking' link",
  },
  {
    expectMarker: "login-form-customer",
    expectPath: "/login",
    expectRedirectTo: "/bookings",
    id: "bookings-list",
    start: "/bookings",
    title: "Open My bookings",
  },
  {
    expectMarker: "login-form-customer",
    expectPath: "/login",
    id: "login-with-booking-return",
    start: `/login?redirectTo=${encodeURIComponent(`/booking/${SAMPLE_BOOKING}`)}`,
    title: "Sign in to view a booking",
  },
  {
    expectMarker: "forgot-password-form",
    expectPath: "/forgot-password",
    id: "forgot-password",
    start: `/forgot-password?redirectTo=${encodeURIComponent(`/booking/${SAMPLE_BOOKING}`)}`,
    title: "Reset a password from a booking link",
  },
  {
    expectMarker: "signup-form",
    expectPath: "/signup",
    id: "signup",
    start: `/signup?redirectTo=${encodeURIComponent(`/booking/${SAMPLE_BOOKING}`)}`,
    title: "Create an account from a booking link",
  },
  {
    expectMarker: "booking-wizard",
    expectPath: "/booking/new",
    id: "new-booking",
    start: "/booking/new?step=checkout",
    title: "Start a new booking as a guest",
  },
  {
    expectMarker: "booking-wizard",
    expectPath: "/booking/new",
    id: "new-booking-sign-in",
    start: `/login?redirectTo=${encodeURIComponent("/booking/new?step=checkout")}`,
    title: "Sign in during a new booking",
  },
  {
    expectMarker: "draft-unavailable",
    expectPath: "/booking/new",
    id: "dead-booking-link",
    start: `/booking/new?draft=${SAMPLE_DRAFT}&step=checkout`,
    title: "Open an old or unknown prepared-booking link",
  },
  {
    expectMarker: "draft-unavailable",
    expectParams: { draft: SAMPLE_DRAFT },
    expectPath: "/booking/new",
    id: "sign-in-keeps-booking-link",
    start: `/login?redirectTo=${encodeURIComponent(`/booking/new?step=checkout&draft=${SAMPLE_DRAFT}`)}`,
    title: "Sign in from a prepared-booking link (the link must be kept)",
  },
  {
    expectMarker: "login-form-customer",
    expectPath: "/login",
    id: "auth-confirm-without-token",
    start: "/auth/confirm",
    title: "Open an incomplete sign-in email link",
  },
  {
    expectMarker: "login-form-cleaner",
    expectPath: "/login/cleaner",
    expectRedirectTo: "/cleaner/dashboard",
    id: "cleaner-dashboard",
    start: "/cleaner/dashboard",
    title: "Cleaner opens their dashboard",
  },
  {
    expectMarker: "signup-form",
    expectPath: "/signup/cleaner",
    id: "cleaner-signup",
    start: "/signup/cleaner",
    title: "Start a cleaner application",
  },
  {
    expectMarker: "login-form-admin",
    expectPath: "/admin/login",
    id: "admin",
    start: "/admin",
    title: "Admin opens the admin portal",
  },
];

export type JourneyResult = {
  finalUrl: string;
  hops: string[];
  id: string;
  ok: boolean;
  problem: string | null;
  title: string;
};

const MAX_HOPS = 8;

/** Next.js streams a redirect from a page as NEXT_REDIRECT;<mode>;<url>;<status>; */
function inPageRedirect(html: string) {
  // The URL arrives HTML-escaped (&amp;), whose ";" would end the match early.
  const match = html
    .replaceAll("&amp;", "&")
    .match(/NEXT_REDIRECT;(?:replace|push);([^;"\\]+);\d{3};/);
  return match ? match[1] : null;
}

export async function checkJourney(
  baseUrl: string,
  journey: Journey,
  fetchImpl: typeof fetch = fetch,
): Promise<JourneyResult> {
  const base = baseUrl.replace(/\/$/, "");
  const hops: string[] = [];
  const seen = new Set<string>();
  let url = new URL(journey.start, base);
  const fail = (problem: string): JourneyResult => ({
    finalUrl: url.toString(),
    hops,
    id: journey.id,
    ok: false,
    problem,
    title: journey.title,
  });

  for (let hop = 0; hop <= MAX_HOPS; hop += 1) {
    const key = url.pathname + url.search;
    hops.push(key);
    if (seen.has(key)) return fail(`Redirect loop: ${hops.join(" → ")}`);
    seen.add(key);

    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { "user-agent": "MundoriaJourneyCheck/1.0" },
        redirect: "manual",
      });
    } catch (error) {
      return fail(`Couldn't load ${key}: ${error instanceof Error ? error.message : String(error)}`);
    }

    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    if (response.status >= 400) return fail(`${key} returned HTTP ${response.status}`);

    const html = await response.text();
    if (html.includes(`data-journey="${journey.expectMarker}"`)) {
      if (url.pathname !== journey.expectPath) {
        return fail(`Ended on ${url.pathname}, expected ${journey.expectPath}`);
      }
      for (const [key, expected] of Object.entries(journey.expectParams ?? {})) {
        if (url.searchParams.get(key) !== expected) {
          return fail(`Lost ${key} on the way (ended on ${url.pathname}${url.search})`);
        }
      }
      if (
        journey.expectRedirectTo &&
        url.searchParams.get("redirectTo") !== journey.expectRedirectTo
      ) {
        return fail(
          `Login won't return them to ${journey.expectRedirectTo} (redirectTo=${url.searchParams.get("redirectTo") ?? "missing"})`,
        );
      }
      return { finalUrl: url.toString(), hops, id: journey.id, ok: true, problem: null, title: journey.title };
    }
    const next = inPageRedirect(html);
    if (next) {
      url = new URL(next, url);
      continue;
    }
    return fail(`${key} loaded but the expected form (${journey.expectMarker}) isn't on it`);
  }
  return fail(`More than ${MAX_HOPS} redirects: ${hops.join(" → ")}`);
}

export async function checkSignedOutJourneys(
  baseUrl: string,
  fetchImpl: typeof fetch = fetch,
) {
  const results: JourneyResult[] = [];
  for (const journey of SIGNED_OUT_JOURNEYS) {
    results.push(await checkJourney(baseUrl, journey, fetchImpl));
  }
  return { failures: results.filter((result) => !result.ok), results };
}
