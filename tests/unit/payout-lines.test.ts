import assert from "node:assert/strict";
import test from "node:test";

import { payoutTotalsFromLines } from "../../lib/payments/payout-lines";

test("F03: the payout total is the sum of its lines", () => {
  const totals = payoutTotalsFromLines(
    [
      { amount: 2600, booking_id: "a", kind: "visit" },
      { amount: 3900, booking_id: "b", kind: "visit" },
      { amount: 650, booking_id: "b", kind: "extra_time" },
    ],
    [],
  );
  assert.deepEqual(totals, { netAmount: 7150, totalJobs: 2 });
});

test("F03: deductions already taken stay taken, never below zero", () => {
  assert.equal(payoutTotalsFromLines([{ amount: 2600, booking_id: "a", kind: "visit" }], [-600]).netAmount, 2000);
  assert.equal(payoutTotalsFromLines([{ amount: 500, booking_id: "a", kind: "visit" }], [-900]).netAmount, 0);
});

test("F03: re-totalling the same lines twice gives the same answer", () => {
  const lines = [{ amount: "5200", booking_id: "a", kind: "visit" }];
  assert.deepEqual(payoutTotalsFromLines(lines, []), payoutTotalsFromLines(lines, []));
  assert.equal(payoutTotalsFromLines(lines, []).netAmount, 5200);
});

test("F03: compensation and tips are paid but are not counted as jobs", () => {
  const totals = payoutTotalsFromLines(
    [
      { amount: 1500, booking_id: "c", kind: "cancellation_compensation" },
      { amount: 300, booking_id: "d", kind: "tip" },
    ],
    [],
  );
  assert.deepEqual(totals, { netAmount: 1800, totalJobs: 0 });
});
