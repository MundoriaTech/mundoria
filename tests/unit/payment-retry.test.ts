import assert from "node:assert/strict";
import { test } from "node:test";

import { declineMessage, isPaymentFailureCancellation } from "../../lib/bookings/payment-retry";
import { assessReinstate } from "../../lib/bookings/reinstate";

const failed = {
  cancellation_reason: "We could not secure the cleaning payment before the 24-hour confirmation deadline.",
  payment_preauth_failed_at: "2026-12-09T07:30:06Z",
  payment_status: "unpaid",
  scheduled_date: "2026-12-10",
  scheduled_start_time: "08:00:00",
  status: "cancelled",
  stripe_payment_method_id: "pm_old",
};
const before = new Date("2026-12-09T09:00:00Z");

test("a payment-failure cancellation can't be reinstated without securing payment", () => {
  const plain = assessReinstate(failed, before);
  assert.equal(plain.eligible, false);
  assert.match(plain.reason ?? "", /payment hold failed/);
});

test("once the retry has secured payment, it can be reinstated", () => {
  const secured = assessReinstate(failed, before, { paymentSecured: true });
  assert.equal(secured.eligible, true);
  assert.equal(secured.needsNewDate, false);
});

test("a secured payment never overrides refunds, charges or series-tool cancellations", () => {
  assert.equal(assessReinstate({ ...failed, payment_status: "refunded" }, before, { paymentSecured: true }).eligible, false);
  assert.equal(assessReinstate({ ...failed, cancellation_reason: "Holiday pause" }, before, { paymentSecured: true }).eligible, false);
});

test("only unpaid, card-hold-failed cancellations qualify for the retry", () => {
  assert.equal(isPaymentFailureCancellation(failed), true);
  assert.equal(isPaymentFailureCancellation({ ...failed, payment_preauth_failed_at: null }), false);
  assert.equal(isPaymentFailureCancellation({ ...failed, payment_status: "released" }), false);
  assert.equal(isPaymentFailureCancellation({ ...failed, status: "pending_match" }), false);
});

test("declines are explained in plain English", () => {
  assert.match(declineMessage("insufficient_funds"), /enough money/);
  assert.match(declineMessage("authentication_required"), /approve/);
  assert.match(declineMessage("something_new"), /contact their bank/);
});
