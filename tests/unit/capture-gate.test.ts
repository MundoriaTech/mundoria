import assert from "node:assert/strict";
import test from "node:test";

import { automaticCaptureBlock, visitDelivered } from "../../lib/payments/capture-gate";

const held = { payment_capture_paused_at: null, payment_status: "held", payment_write_off_at: null };

test("F01: the automatic charge only runs once the visit was delivered", () => {
  assert.equal(automaticCaptureBlock({ ...held, status: "completed" }), null);
  assert.equal(automaticCaptureBlock({ ...held, status: "awaiting_customer_confirmation" }), null);
  for (const status of ["confirmed", "cleaner_en_route", "in_progress", "no_show", "disputed", "pending_match", "matched", "cancelled"]) {
    assert.equal(automaticCaptureBlock({ ...held, status }), "visit_not_delivered", status);
  }
});

test("F01: paused, written-off and non-held payments are never charged automatically", () => {
  assert.equal(automaticCaptureBlock({ ...held, payment_capture_paused_at: "2026-12-22T10:00:00Z", status: "completed" }), "capture_paused");
  assert.equal(automaticCaptureBlock({ ...held, payment_write_off_at: "2026-12-22T10:00:00Z", status: "completed" }), "written_off");
  assert.equal(automaticCaptureBlock({ ...held, payment_status: "released", status: "completed" }), "not_held");
  assert.equal(automaticCaptureBlock({ ...held, payment_status: "unpaid", status: "completed" }), "not_held");
});

test("delivered statuses", () => {
  assert.equal(visitDelivered("completed"), true);
  assert.equal(visitDelivered("confirmed"), false);
  assert.equal(visitDelivered(null), false);
});
