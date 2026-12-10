import assert from "node:assert/strict";
import { test } from "node:test";

import { checkJourney, type Journey } from "../../lib/health/signed-out-journeys";

const journey: Journey = {
  expectMarker: "login-form-customer",
  expectPath: "/login",
  expectRedirectTo: "/booking/abc",
  id: "booking-link",
  start: "/booking/abc",
  title: "Open a booking link",
};

/** A tiny fake site: path → response. */
function site(routes: Record<string, (url: URL) => Response>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const handler = routes[url.pathname];
    return handler ? handler(url) : new Response("not found", { status: 404 });
  }) as typeof fetch;
}

const redirect = (to: string) => new Response(null, { headers: { location: to }, status: 307 });
const page = (html: string) => new Response(html, { status: 200 });
const middleware = (url: URL) => redirect(`/login?redirectTo=${encodeURIComponent(url.pathname + url.search)}`);

test("catches the December login loop (in-page redirect back to the booking)", async () => {
  const broken = site({
    "/booking/abc": middleware,
    // The old login page: streams a redirect back to the booking with ?auth=signin.
    "/login": (url) =>
      page(`<script>NEXT_REDIRECT;replace;${(url.searchParams.get("redirectTo") ?? "").split("?")[0]}?auth=signin;307;</script>`),
  });
  const result = await checkJourney("https://example.test", journey, broken);
  assert.equal(result.ok, false);
  assert.match(result.problem ?? "", /Redirect loop/);
});

test("passes when the login form shows and will return them to the booking", async () => {
  const fixed = site({
    "/booking/abc": middleware,
    "/login": () => page('<form data-journey="login-form-customer"></form>'),
  });
  const result = await checkJourney("https://example.test", journey, fixed);
  assert.equal(result.ok, true, result.problem ?? "");
});

test("fails when login loses where to send them back", async () => {
  const lost = site({
    "/booking/abc": () => redirect("/login"),
    "/login": () => page('<form data-journey="login-form-customer"></form>'),
  });
  const result = await checkJourney("https://example.test", journey, lost);
  assert.equal(result.ok, false);
  assert.match(result.problem ?? "", /won't return them/);
});

test("follows an in-page redirect whose URL is HTML-escaped", async () => {
  const wizard: Journey = {
    expectMarker: "booking-wizard",
    expectPath: "/booking/new",
    id: "new-booking-sign-in",
    start: "/login?redirectTo=%2Fbooking%2Fnew",
    title: "Sign in during a new booking",
  };
  const live = site({
    "/login": () => page("<script>NEXT_REDIRECT;replace;/booking/new?step=auth&amp;auth=signin;307;</script>"),
    "/booking/new": (url) =>
      url.searchParams.get("auth") === "signin"
        ? page('<span data-journey="booking-wizard" hidden></span>')
        : page("<p>wrong step</p>"),
  });
  const result = await checkJourney("https://example.test", wizard, live);
  assert.equal(result.ok, true, result.problem ?? "");
});

test("fails on server errors and on pages missing the form", async () => {
  const error = site({ "/booking/abc": () => new Response("boom", { status: 500 }) });
  assert.match((await checkJourney("https://example.test", journey, error)).problem ?? "", /HTTP 500/);
  const blank = site({ "/booking/abc": middleware, "/login": () => page("<p>hi</p>") });
  assert.match((await checkJourney("https://example.test", journey, blank)).problem ?? "", /isn't on it/);
});

test("fails when a booking link token is dropped on the way", async () => {
  const keep: Journey = {
    expectMarker: "draft-unavailable",
    expectParams: { draft: "tok" },
    expectPath: "/booking/new",
    id: "keep",
    start: "/login?redirectTo=%2Fbooking%2Fnew%3Fdraft%3Dtok",
    title: "Sign in from a prepared-booking link",
  };
  const dropping = site({
    "/login": () => redirect("/booking/new?step=auth"),
    "/booking/new": () => page('<p data-journey="draft-unavailable"></p>'),
  });
  assert.match((await checkJourney("https://example.test", keep, dropping)).problem ?? "", /Lost draft/);
  const keeping = site({
    "/login": () => redirect("/booking/new?step=auth&draft=tok&auth=signin"),
    "/booking/new": () => page('<p data-journey="draft-unavailable"></p>'),
  });
  assert.equal((await checkJourney("https://example.test", keep, keeping)).ok, true);
});
