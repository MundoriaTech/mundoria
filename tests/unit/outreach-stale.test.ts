import assert from "node:assert/strict";
import { test } from "node:test";

import { isStaleStep, STALE_CALLBACK_STEP_MS, STALE_STEP_MS } from "../../lib/outreach/engine";

const now = Date.parse("2026-12-10T12:00:00Z");

test("steps more than a week overdue are stale; normal delays are not", () => {
  assert.equal(isStaleStep("2026-11-20T19:38:51Z", now), true); // the real backlog's oldest
  assert.equal(isStaleStep(new Date(now - STALE_STEP_MS - 60_000).toISOString(), now), true);
  assert.equal(isStaleStep(new Date(now - 2 * 24 * 60 * 60_000).toISOString(), now), false);
  assert.equal(isStaleStep(new Date(now + 60_000).toISOString(), now), false);
  assert.equal(isStaleStep(null, now), false);
});

test("callback follow-ups stop after 2 days late; other journeys keep the week", () => {
  const threeDaysLate = new Date(now - 3 * 24 * 60 * 60_000).toISOString();
  assert.equal(isStaleStep(threeDaysLate, now, "callback_request"), true);
  assert.equal(isStaleStep(threeDaysLate, now, "signup_no_booking"), false);
  assert.equal(isStaleStep(threeDaysLate, now, "abandoned_quote"), false);
  assert.equal(isStaleStep(new Date(now - STALE_CALLBACK_STEP_MS + 60_000).toISOString(), now, "callback_request"), false);
});
