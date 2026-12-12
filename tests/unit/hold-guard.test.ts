import assert from "node:assert/strict";
import test from "node:test";

import { checkoutDeadlines } from "../../lib/bookings/checkout-timing";
import {
  holdAgeDays,
  isHoldNearingExpiry,
} from "../../lib/payments/hold-guard";

test("hold is near expiry after five days without a capture schedule", () => {
  const authorizedAt = "2026-12-01T09:00:00.000Z";
  const now = Date.parse("2026-12-06T10:00:00.000Z");
  assert.equal(holdAgeDays(authorizedAt, now) >= 5, true);
  assert.equal(
    isHoldNearingExpiry({
      authorizedAt,
      captureScheduledFor: null,
      now,
    }),
    true,
  );
  assert.equal(
    isHoldNearingExpiry({
      authorizedAt,
      captureScheduledFor: "2026-12-08T09:00:00.000Z",
      now,
    }),
    false,
  );
});

const visit = {
  actual_end_time: null,
  actual_start_time: "2026-12-12T14:31:00Z",
  cleaner_marked_complete_at: null,
  estimated_duration_hours: 8,
  scheduled_date: "2026-12-12",
  scheduled_start_time: "14:00:00",
};

test("an eight-hour visit with a late check-in escalates two hours after the actual expected finish", () => {
  const deadlines = checkoutDeadlines(visit);
  assert.deepEqual(deadlines, {
    remindAt: Date.parse("2026-12-12T23:01:00Z"),
    overdueAt: Date.parse("2026-12-13T00:31:00Z"),
  });
});

test("an approved extension delays checkout notifications", () => {
  assert.deepEqual(checkoutDeadlines({ ...visit, estimated_duration_hours: "8.5" }), {
    remindAt: Date.parse("2026-12-12T23:31:00Z"),
    overdueAt: Date.parse("2026-12-13T01:01:00Z"),
  });
});

test("a missing actual start uses the booked UK time and legacy visits default to two hours", () => {
  assert.deepEqual(checkoutDeadlines({
    ...visit,
    scheduled_date: "2026-07-01",
    scheduled_start_time: "08:00:00",
    actual_start_time: null,
    estimated_duration_hours: null,
  }), {
    remindAt: Date.parse("2026-07-01T09:30:00Z"),
    overdueAt: Date.parse("2026-07-01T11:00:00Z"),
  });
});

test("either recorded checkout timestamp suppresses the alert", () => {
  const checkout = "2026-12-12T22:30:00Z";
  assert.equal(checkoutDeadlines({ ...visit, actual_end_time: checkout }), null);
  assert.equal(checkoutDeadlines({ ...visit, cleaner_marked_complete_at: checkout }), null);
});
