import assert from "node:assert/strict";
import test from "node:test";
import { PATCH } from "../../app/api/cleaner/onboarding/call/route";
import { upcomingInterviewDays } from "../../lib/cleaner/interview-slots";

test("draft choices only update the signed-in applicant's time and never reserve or change a booked call", async (t) => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  };
  const previous = { ...process.env };
  const previousFetch = globalThis.fetch;
  Object.assign(process.env, env);
  t.after(() => {
    globalThis.fetch = previousFetch;
    for (const key of Object.keys(env)) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  });

  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-21T08:00:00Z") });
  const [first, second, taken] = upcomingInterviewDays()[1].slots.map(
    (slot) => slot.startsAt,
  );
  const writes: unknown[] = [];
  let loggedIn = false;
  let activeCleaner = false;
  let submitted = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.NEXT_PUBLIC_SUPABASE_URL);
    if (url.pathname === "/auth/v1/user")
      return loggedIn
        ? Response.json({ id: userId })
        : Response.json({ message: "Invalid token" }, { status: 401 });
    const params = url.searchParams;
    if (url.pathname === "/rest/v1/profiles") {
      assert.equal(params.get("id"), "eq." + userId);
      assert.equal(params.get("role"), "eq.cleaner");
      assert.equal(params.get("closed_at"), "is.null");
      return Response.json(activeCleaner ? [{ id: userId }] : []);
    }
    assert.equal(url.pathname, "/rest/v1/cleaner_profiles");
    if (init?.method === "GET") {
      assert.equal(params.get("interview_status"), "in.(awaiting,completed)");
      assert.equal(params.get("id"), "neq." + userId);
      return Response.json([{ interview_scheduled_at: taken }]);
    }
    assert.equal(init?.method, "PATCH");
    assert.equal(params.get("id"), "eq." + userId);
    assert.equal(params.get("onboarding_complete"), "eq.false");
    assert.equal(params.get("interview_status"), "eq.not_started");
    assert.equal(params.get("status"), "eq.pending");
    if (submitted) return Response.json(null);
    writes.push(JSON.parse(String(init.body)));
    return Response.json({ id: userId });
  };

  function save(startsAt: string | null) {
    return PATCH(
      new Request(
        "https://mundoria.fixture.invalid/api/cleaner/onboarding/call",
        {
          method: "PATCH",
          headers: {
            Authorization: "Bearer fixture",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            startsAt,
            id: "someone-else",
            interview_status: "completed",
          }),
        },
      ),
    );
  }
  assert.equal((await save(first)).status, 401);
  loggedIn = true;
  assert.equal((await save(first)).status, 403);
  activeCleaner = true;
  assert.equal((await save("not-a-date")).status, 400);
  assert.equal((await save("2000-01-01T11:00:00Z")).status, 409);
  for (const day of ["2026-12-23", "2026-12-24", "2026-12-27", "2026-12-31", "2027-01-01"]) {
    const response = await save(day + "T11:00:00Z");
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "slot_unavailable");
  }
  assert.equal((await save(taken)).status, 409);
  assert.equal((await save(first)).status, 200);
  assert.equal((await save(second)).status, 200);
  assert.equal((await save(null)).status, 200);
  submitted = true;
  assert.equal((await save(first)).status, 409);
  assert.equal((await save(null)).status, 409);
  assert.deepEqual(
    writes,
    [first, second, null].map((interview_scheduled_at) => ({
      interview_scheduled_at,
    })),
  );
});
