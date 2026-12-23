import assert from "node:assert/strict";
import test from "node:test";

import { reschedulePaymentAction } from "../../lib/payments/reschedule-payment";

const day = 24 * 60 * 60 * 1000;
const authorizedAt = "2026-12-20T09:00:00.000Z";
const after = (days: number) => new Date(Date.parse(authorizedAt) + days * day);

test("F02: a held card's charge moves to the day after the new visit", () => {
  const captureAt = after(4);
  assert.deepEqual(reschedulePaymentAction({ authorizedAt, captureAt, paymentStatus: "held" }), { captureAt, kind: "move_capture" });
});

test("F02: a hold that would run out before the new charge date is released and taken again later", () => {
  assert.deepEqual(reschedulePaymentAction({ authorizedAt, captureAt: after(9), paymentStatus: "held" }), { kind: "release_hold" });
});

test("F02: no hold yet clears the old hold window; charged or refunded visits are left alone", () => {
  assert.deepEqual(reschedulePaymentAction({ authorizedAt: null, captureAt: after(9), paymentStatus: "unpaid" }), { kind: "clear_auth_window" });
  assert.deepEqual(reschedulePaymentAction({ authorizedAt, captureAt: after(9), paymentStatus: "released" }), { kind: "none" });
  assert.deepEqual(reschedulePaymentAction({ authorizedAt, captureAt: after(9), paymentStatus: "refunded" }), { kind: "none" });
});
