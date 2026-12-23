import assert from "node:assert/strict";
import test from "node:test";

import { planPayoutTransfers, type PlanItem } from "../../lib/payments/payout-plan";

const item = (id: string, amount: number, extra: Partial<PlanItem> = {}): PlanItem => ({
  amount,
  booking_id: `b-${id}`,
  id,
  stripe_charge_id: `ch-${id}`,
  stripe_transfer_id: null,
  ...extra,
});

test("F03: a first run sends every item and nothing else", () => {
  const plan = planPayoutTransfers({ existing: [], heldBookingIds: new Set(), items: [item("a", 2600), item("b", 3900)], netAmount: 6500 });
  assert.deepEqual(plan.send.map((s) => [s.itemId, s.amount]), [["a", 2600], ["b", 3900]]);
  assert.equal(plan.rest, 0);
});

test("F03: a transfer Stripe made but we never recorded is recorded, not sent again", () => {
  const plan = planPayoutTransfers({
    existing: [{ amount: 2600, amount_reversed: 0, id: "tr_a", payoutItemId: "a" }],
    heldBookingIds: new Set(),
    items: [item("a", 2600), item("b", 3900)],
    netAmount: 6500,
  });
  assert.deepEqual(plan.record, [{ itemId: "a", transferId: "tr_a" }]);
  assert.deepEqual(plan.send.map((s) => s.itemId), ["b"]);
  assert.equal(plan.rest, 0);
});

test("F03: a retry after everything went out sends nothing, even days later", () => {
  const plan = planPayoutTransfers({
    existing: [
      { amount: 2600, amount_reversed: 0, id: "tr_a", payoutItemId: "a" },
      { amount: 1000, amount_reversed: 0, id: "tr_rest", payoutItemId: null },
    ],
    heldBookingIds: new Set(),
    items: [item("a", 2600, { stripe_transfer_id: "tr_a" })],
    netAmount: 3600,
  });
  assert.equal(plan.send.length, 0);
  assert.equal(plan.rest, 0, "the plain transfer for older money already went");
});

test("F03: a deduction shrinks what is sent, and chargeback-held items wait", () => {
  const plan = planPayoutTransfers({
    existing: [],
    heldBookingIds: new Set(["b-b"]),
    items: [item("a", 2600), item("b", 3900), item("c", 1000)],
    netAmount: 6000, // 7500 gross less a 1500 deduction
  });
  assert.equal(plan.heldUnpaid, true);
  assert.deepEqual(plan.send.map((s) => [s.itemId, s.amount]), [["a", 2100]]);
  assert.equal(plan.rest, 0);
});

test("F03: rows marked sent from before transfer lookups still count as sent", () => {
  const plan = planPayoutTransfers({
    existing: [],
    heldBookingIds: new Set(),
    items: [item("a", 2600, { stripe_transfer_id: "tr_old" }), item("b", 3900)],
    netAmount: 6500,
  });
  assert.deepEqual(plan.send.map((s) => s.itemId), ["b"]);
  assert.equal(plan.rest, 0);
});
