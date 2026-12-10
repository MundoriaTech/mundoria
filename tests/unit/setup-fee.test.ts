import assert from "node:assert/strict";
import { test } from "node:test";

import { addressSetupKey, SETUP_FEE_PER_HOUR_PENCE, setupFeeAppliesTo, setupFeeForHours } from "../../lib/bookings/setup-fee";

test("setup fee is £3.75 per hour on site", () => {
  assert.equal(SETUP_FEE_PER_HOUR_PENCE, 375);
  assert.equal(setupFeeForHours(2), 750);
  assert.equal(setupFeeForHours(4), 1500);
  assert.equal(setupFeeForHours(2.5), 938);
  assert.equal(setupFeeForHours(0), 0);
  assert.equal(setupFeeForHours(null), 0);
});

test("the same address typed differently is one address", () => {
  const a = addressSetupKey({ address_line_1: "12 Oak Road", postcode: "B28 9AB" });
  const b = addressSetupKey({ address_line_1: "12, oak road ", postcode: "b289ab" });
  assert.equal(a, b);
  assert.equal(a, "b289ab|12oakroad");
});

test("different houses on the same postcode are different addresses", () => {
  assert.notEqual(
    addressSetupKey({ address_line_1: "12 Oak Road", postcode: "B28 9AB" }),
    addressSetupKey({ address_line_1: "14 Oak Road", postcode: "B28 9AB" }),
  );
});

test("only regular cleans pay the setup fee, never one-offs", () => {
  assert.equal(setupFeeAppliesTo({ isRecurring: true }), true);
  assert.equal(setupFeeAppliesTo({ isRecurring: false }), false);
});
