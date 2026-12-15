import assert from "node:assert/strict";
import { test } from "node:test";

import { buildEmailEngagement, lifecycleIdFromKey } from "../../lib/admin/email-engagement";

const lead = (id: string, profile: string | null, bookedAt: string | null = null) => ({
  booked_at: bookedAt, email: `${id}@example.com`, first_name: id, id, last_name: null, profile_id: profile,
});
const msg = (id: string, leadId: string, at: string, extra: Partial<{ enrollment_id: string; provider_id: string }> = {}) => ({
  created_at: at, enrollment_id: extra.enrollment_id ?? null, id, lead_id: leadId, provider_id: extra.provider_id ?? null, subject: `s-${id}`,
});

test("credits a booking to the latest email within 7 days", () => {
  const snap = buildEmailEngagement({
    bookings: [{ amount_total: 6000, created_at: "2026-12-05T10:00:00Z", customer_id: "p1", id: "b1", status: "confirmed" }],
    journeys: new Map([["e1", "signup_no_booking"], ["e2", "callback_request"]]),
    leads: [lead("a", "p1")],
    lifecycle: new Map(),
    messages: [
      msg("m1", "a", "2026-12-01T10:00:00Z", { enrollment_id: "e1" }),
      msg("m2", "a", "2026-12-03T10:00:00Z", { enrollment_id: "e2" }),
    ],
  });
  assert.equal(snap.totals.converted, 1);
  assert.equal(snap.totals.revenue, 6000);
  const callback = snap.byCampaign.find((row) => row.key === "journey:callback_request");
  const signup = snap.byCampaign.find((row) => row.key === "journey:signup_no_booking");
  assert.equal(callback?.converted, 1);
  assert.equal(signup?.converted, 0);
  assert.equal(snap.conversions[0].subject, "s-m2");
});

test("ignores bookings before the email or more than 7 days after", () => {
  const snap = buildEmailEngagement({
    bookings: [
      { amount_total: 5000, created_at: "2026-11-30T10:00:00Z", customer_id: "p1", id: "early", status: "completed" },
      { amount_total: 5000, created_at: "2026-12-09T10:00:01Z", customer_id: "p1", id: "late", status: "confirmed" },
    ],
    journeys: new Map(), leads: [lead("a", "p1")], lifecycle: new Map(),
    messages: [msg("m1", "a", "2026-12-02T10:00:00Z")],
  });
  assert.equal(snap.totals.converted, 0);
  assert.equal(snap.conversions.length, 0);
});

test("lists cancelled bookings without counting them, and uses booked_at without an account", () => {
  const snap = buildEmailEngagement({
    bookings: [{ amount_total: 4000, created_at: "2026-12-02T12:00:00Z", customer_id: "p1", id: "b1", status: "cancelled_by_customer" }],
    journeys: new Map(),
    leads: [lead("a", "p1"), lead("b", null, "2026-12-03T09:00:00Z")],
    lifecycle: new Map([["prov-1", "customer.22"]]),
    messages: [msg("m1", "a", "2026-12-02T10:00:00Z"), msg("m2", "b", "2026-12-02T10:00:00Z", { provider_id: "prov-1" })],
  });
  assert.equal(snap.conversions.length, 2);
  assert.equal(snap.totals.converted, 1);
  assert.equal(snap.totals.revenue, 0);
  assert.equal(snap.byCampaign.find((row) => row.key === "lifecycle:customer.22")?.converted, 1);
  assert.equal(snap.totals.people, 2);
  assert.equal(snap.totals.conversionRate, 0.5);
});

test("reads the lifecycle email id from a delivery key", () => {
  assert.equal(lifecycleIdFromKey("lifecycle:customer.22:abc:def:send"), "customer.22");
  assert.equal(lifecycleIdFromKey("journey:abc:1"), null);
});

test("counts each person who clicked once per series", () => {
  const snap = buildEmailEngagement({
    bookings: [{ amount_total: 6000, created_at: "2026-12-03T10:00:00Z", customer_id: "p1", id: "b1", status: "confirmed" }],
    clicked: new Set(["x1", "x2"]),
    journeys: new Map([["e1", "signup_no_booking"]]),
    leads: [lead("a", "p1"), lead("b", null)],
    lifecycle: new Map(),
    messages: [
      msg("m1", "a", "2026-12-01T10:00:00Z", { enrollment_id: "e1", provider_id: "x1" }),
      msg("m2", "a", "2026-12-02T10:00:00Z", { enrollment_id: "e1", provider_id: "x2" }),
      msg("m3", "b", "2026-12-02T10:00:00Z", { enrollment_id: "e1", provider_id: "x3" }),
    ],
  });
  const row = snap.byCampaign[0];
  assert.equal(row.clicked, 1);
  assert.equal(row.clickRate, 0.5);
  assert.equal(snap.totals.clicked, 1);
  assert.equal(snap.conversions[0].clicked, true);
});
