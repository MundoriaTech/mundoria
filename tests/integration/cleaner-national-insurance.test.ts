import assert from "node:assert/strict";
import test from "node:test";

import { POST } from "../../app/api/cleaner/national-insurance/route";

test("a submitted cleaner can add their missing NI number only once", async (t) => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const otherId = "22222222-2222-4222-8222-222222222222";
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-admin",
  };
  const previous = Object.fromEntries(Object.keys(env).map((name) => [name, process.env[name]]));
  const previousFetch = globalThis.fetch;
  Object.assign(process.env, env);
  t.after(() => {
    globalThis.fetch = previousFetch;
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });

  let authenticated = true;
  let activeCleaner = true;
  let underReview = true;
  let numberOnFile: string | null = null;
  let competingSave: string | null = null;
  let duplicate = false;
  let updates = 0;

  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, env.NEXT_PUBLIC_SUPABASE_URL);
    if (url.pathname === "/auth/v1/user") {
      return authenticated
        ? Response.json({ id: userId })
        : Response.json({ message: "Invalid token" }, { status: 401 });
    }
    assert.equal(url.searchParams.get("id"), `eq.${userId}`);
    if (url.pathname === "/rest/v1/profiles") {
      assert.equal(url.searchParams.get("role"), "eq.cleaner");
      assert.equal(url.searchParams.get("closed_at"), "is.null");
      return Response.json(activeCleaner ? [{ id: userId }] : []);
    }
    assert.equal(url.pathname, "/rest/v1/cleaner_profiles");
    assert.equal(url.searchParams.get("onboarding_complete"), "eq.true");
    assert.equal(url.searchParams.get("status"), "in.(pending,in_training)");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer fixture-admin");
    if (init?.method !== "PATCH") {
      return Response.json(underReview ? [{ national_insurance_number: numberOnFile }] : []);
    }

    const previousNumber = numberOnFile;
    assert.equal(url.searchParams.get("national_insurance_number"), previousNumber === null ? "is.null" : `eq.${previousNumber}`);
    const update = JSON.parse(String(init.body));
    assert.deepEqual(Object.keys(update), ["national_insurance_number"]);
    if (competingSave) {
      numberOnFile = competingSave;
      return Response.json(null);
    }
    if (duplicate) {
      return Response.json({ code: "23505", message: "Duplicate NI fixture" }, { status: 409 });
    }
    assert.equal(url.searchParams.get("select"), "id");
    numberOnFile = update.national_insurance_number;
    updates++;
    return Response.json({ id: userId });
  };

  function submit(nationalInsuranceNumber: string, contentType = "application/json") {
    return POST(new Request("https://mundoria.fixture.invalid/api/cleaner/national-insurance", {
      method: "POST",
      headers: { Authorization: "Bearer fixture-user", "Content-Type": contentType },
      body: JSON.stringify({ nationalInsuranceNumber, id: otherId }),
    }));
  }

  authenticated = false;
  assert.equal((await submit("JG 10 37 59 A")).status, 401);
  authenticated = true;
  assert.equal((await submit("JG 10 37 59 A", "text/plain")).status, 415);
  assert.equal((await submit("1234567890")).status, 400);
  activeCleaner = false;
  assert.equal((await submit("JG 10 37 59 A")).status, 403);
  activeCleaner = true;
  underReview = false;
  assert.equal((await submit("JG 10 37 59 A")).status, 409);
  underReview = true;
  duplicate = true;
  const duplicateResponse = await submit("JG 10 37 59 A");
  assert.equal(duplicateResponse.status, 409);
  assert.doesNotMatch(await duplicateResponse.text(), /Duplicate NI fixture|JG103759A/);
  duplicate = false;
  assert.equal(updates, 0);

  // Include older blank values as well as records with a null column value.
  numberOnFile = " ";
  const response = await submit("jg 10 37 59 a");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
  assert.equal(numberOnFile, "JG103759A");
  assert.equal((await submit("JG103759A")).status, 200);
  assert.equal((await submit("JG 10 37 58 A")).status, 409);
  assert.equal(updates, 1);

  numberOnFile = null;
  competingSave = "JG103758A";
  assert.equal((await submit("JG 10 37 59 A")).status, 409);
  assert.equal(numberOnFile, competingSave);
  assert.equal(updates, 1);
});
