import assert from "node:assert/strict";
import { test } from "node:test";

import { addressSetupKey, SETUP_FEE_PENCE } from "../../lib/bookings/setup-fee";

test("setup fee is £3.75", () => {
  assert.equal(SETUP_FEE_PENCE, 375);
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
