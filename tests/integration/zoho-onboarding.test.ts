import test from "node:test";
import assert from "node:assert/strict";
import {
  appointmentRequest,
  bookingsReady,
  callAction,
  syncOnboardingCall,
  ukBookingTime,
} from "../../lib/zoho/onboarding-call";
import { buildCleanerSnapshot } from "../../lib/zoho/cleaner-snapshot";
import { associateCleanerApplication } from "../../lib/zoho/recruit";

const app = {
  interview_status: "awaiting",
  interview_scheduled_at: "2099-06-15T08:00:00Z",
  onboarding_complete: true,
};
const linked = {
  booking_id: "#FIX-1",
  starts_at: app.interview_scheduled_at,
  pending_action: null,
};
const person = {
  full_name: "Sample",
  phone: null,
  email: "test@fixture-mail.co.uk",
  role: "cleaner",
};
test("calls are local to London year round and repeated requests reuse a booking", () => {
  assert.equal(ukBookingTime("2027-07-01T08:00:00Z"), "01-Jul-2027 09:00:00");
  assert.equal(ukBookingTime("2027-12-01T09:00:00Z"), "01-Dec-2027 09:00:00");
  assert.equal(callAction(app, null), "create");
  assert.equal(callAction(app, linked), null);
  assert.equal(
    callAction({ ...app, interview_status: "completed" }, linked),
    "completed",
  );
  assert.equal(
    callAction({ ...app, interview_scheduled_at: null }, linked),
    "cancel",
  );
  assert.equal(
    callAction({ ...app, interview_scheduled_at: null }, null),
    null,
  );
  assert.equal(
    callAction({ ...app, interview_status: "failed" }, linked),
    null,
  );
  assert.equal(
    callAction(
      { ...app, interview_scheduled_at: "2099-06-16T08:00:00Z" },
      linked,
    ),
    "reschedule",
  );
  assert.throws(
    () => callAction(app, { ...linked, pending_action: "create" }),
    /CHECK_PREVIOUS_RESULT/,
  );
  assert.throws(
    () =>
      callAction(
        { ...app, interview_scheduled_at: "2000-01-01T00:00:00Z" },
        null,
      ),
    /PAST_SLOT/,
  );
  const edit = appointmentRequest(
    "reschedule",
    app.interview_scheduled_at,
    linked.booking_id,
    person,
  );
  assert.equal(edit.body.get("booking_id"), linked.booking_id);
  assert.equal(edit.body.get("customer_details"), null);
  const close = appointmentRequest("cancel", null, linked.booking_id, person);
  assert.equal(close.body.get("action"), "cancel");
});
test("Recruit clears removed hours and calls, sorts split shifts and never exports diary notes", () => {
  const slot = {
    day_of_week: 1,
    is_available: true,
    start_time: "11:00",
    end_time: "12:00",
  };
  const applicant = {
    cleaner: app,
    areas: [],
    services: [],
    availability: [
      slot,
      { ...slot, start_time: "09:00", end_time: "10:30" },
      slot,
      { ...slot, is_available: false, day_of_week: 0 },
    ],
  };
  assert.equal(
    buildCleanerSnapshot(applicant).Cleaner_Availability,
    "Mon 09:00–10:30; Mon 11:00–12:00",
  );
  const cleared = buildCleanerSnapshot({
    ...applicant,
    availability: [],
    cleaner: { ...app, interview_scheduled_at: null },
  });
  assert.equal(cleared.Onboarding_Call_At, null);
  assert.equal(cleared.Cleaner_Availability, null);
  assert.equal(cleared.Onboarding_Call_Status, "Not Scheduled");
});
test("mocked Bookings delivery, update, cancellation, uncertain delivery and Recruit routing", async () => {
  const original = globalThis.fetch,
    previous = { ...process.env };
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    ZOHO_PREVIEW_TEST_EMAIL: "",
    NEXT_PUBLIC_SUPABASE_URL: "https://db.fixture.invalid",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    ZOHO_BOOKINGS_ENABLED: "true",
    ZOHO_BOOKINGS_STAFF_ID: "42",
    ZOHO_BOOKINGS_SERVICE_ID: "31",
    ZOHO_BOOKINGS_ACCOUNTS_URL: "https://accounts.zoho.com",
    ZOHO_BOOKINGS_API_DOMAIN: "https://www.zohoapis.com",
    ZOHO_RECRUIT_ACCOUNTS_URL: "https://accounts.zoho.com",
    ZOHO_RECRUIT_API_DOMAIN: "https://recruit.zoho.com",
  });
  for (const service of ["BOOKINGS", "RECRUIT"])
    for (const key of ["CLIENT_ID", "CLIENT_SECRET", "REFRESH_TOKEN"])
      process.env[`ZOHO_${service}_${key}`] = "test";
  const source = { ...app } as {
    interview_scheduled_at: string | null;
    interview_status: string;
    onboarding_complete: boolean;
  };
  let row: Record<string, unknown> | null = null,
    timeout = false,
    routed = false;
  const writes: string[] = [];
  const respond = (value: unknown) => Response.json(value);
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "db.fixture.invalid") {
      if (url.pathname.endsWith("/profiles")) return respond([person]);
      if (url.pathname.endsWith("/cleaner_profiles")) return respond([source]);
      assert.ok(url.pathname.endsWith("/zoho_onboarding_calls"));
      if (init?.body)
        row = { ...(row ?? {}), ...JSON.parse(String(init.body)) };
      return respond(row ? [row] : []);
    }
    if (url.hostname === "accounts.zoho.com")
      return respond({ access_token: "test", expires_in: 3600 });
    if (url.hostname === "recruit.zoho.com") {
      assert.equal(init?.method, "PUT");
      assert.deepEqual(JSON.parse(String(init?.body)), {
        data: [{ jobids: ["22"], ids: ["11"] }],
      });
      if (routed)
        return respond({
          data: [{ code: "ALREADY_ASSOCIATED", status: "error" }],
        });
      routed = true;
      return respond({ data: [{ code: "SUCCESS", status: "success" }] });
    }
    assert.equal(url.hostname, "www.zohoapis.com");
    const form = init?.body as FormData;
    const op = url.pathname.split("/").at(-1)!;
    if (op === "appointment") {
      assert.equal(
        form.get("from_time"),
        ukBookingTime(source.interview_scheduled_at!),
      );
      assert.equal(form.get("timezone"), "Europe/London");
    } else assert.equal(form.get("booking_id"), linked.booking_id);
    writes.push(op);
    if (timeout) throw Error("synthetic timeout");
    return respond({
      response: {
        status: "success",
        returnvalue: { booking_id: linked.booking_id },
      },
    });
  };
  try {
    assert.equal(bookingsReady(), true);
    await syncOnboardingCall("cleaner");
    await syncOnboardingCall("cleaner");
    source.interview_scheduled_at = "2099-07-01T09:00:00Z";
    await syncOnboardingCall("cleaner");
    source.interview_scheduled_at = null;
    await syncOnboardingCall("cleaner");
    await syncOnboardingCall("cleaner");
    assert.deepEqual(writes, [
      "appointment",
      "rescheduleappointment",
      "updateappointment",
    ]);
    source.interview_scheduled_at = app.interview_scheduled_at;
    timeout = true;
    await assert.rejects(
      syncOnboardingCall("cleaner"),
      /CHECK_PREVIOUS_RESULT/,
    );
    await assert.rejects(
      syncOnboardingCall("cleaner"),
      /CHECK_PREVIOUS_RESULT/,
    );
    assert.equal(writes.length, 4);
    await associateCleanerApplication("11", "22");
    await associateCleanerApplication("11", "22");
    assert.ok(routed);
  } finally {
    globalThis.fetch = original;
    for (const key of Object.keys(process.env))
      if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});
