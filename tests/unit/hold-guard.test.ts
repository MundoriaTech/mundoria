import assert from "node:assert/strict";
import test from "node:test";

import {
  holdAgeDays,
  isCheckoutOverdue,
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

test("checkout is overdue a few hours after the visit start", () => {
  // 08:00 London on 7 Dec 2026 is 08:00 UTC (GMT).
  assert.equal(
    isCheckoutOverdue({
      cleanerMarkedCompleteAt: null,
      now: Date.parse("2026-12-07T13:00:00.000Z"),
      scheduledDate: "2026-12-07",
      scheduledStartTime: "08:00:00",
    }),
    true,
  );
  assert.equal(
    isCheckoutOverdue({
      cleanerMarkedCompleteAt: null,
      now: Date.parse("2026-12-07T10:00:00.000Z"),
      scheduledDate: "2026-12-07",
      scheduledStartTime: "08:00:00",
    }),
    false,
  );
  assert.equal(
    isCheckoutOverdue({
      cleanerMarkedCompleteAt: "2026-12-07T11:00:00.000Z",
      now: Date.parse("2026-12-07T13:00:00.000Z"),
      scheduledDate: "2026-12-07",
      scheduledStartTime: "08:00:00",
    }),
    false,
  );
});
