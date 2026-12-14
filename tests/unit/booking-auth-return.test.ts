import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingCheckoutSignInPath } from "../../lib/customer/booking-auth-return";

test("the new-booking wizard keeps its in-wizard sign-in step", () => {
  assert.equal(
    bookingCheckoutSignInPath("/booking/new?step=checkout"),
    "/booking/new?step=auth&auth=signin",
  );
  assert.equal(
    bookingCheckoutSignInPath("/booking/new", { verify: true }),
    "/booking/new?step=auth&auth=signin&verify=1",
  );
});

test("other booking pages use the normal login form (no redirect loop)", () => {
  for (const path of [
    "/booking/6b69ffda-2293-4102-87a7-db4fb930f018",
    "/booking/6b69ffda-2293-4102-87a7-db4fb930f018/restore",
    "/bookings",
    "/booking/6b69ffda-2293-4102-87a7-db4fb930f018?tab=pay",
    "/booking/new?rebook=6b69ffda-2293-4102-87a7-db4fb930f018&keep=1&fresh=1",
  ]) {
    assert.equal(bookingCheckoutSignInPath(path), null, path);
  }
  assert.equal(bookingCheckoutSignInPath("/dashboard"), null);
  assert.equal(bookingCheckoutSignInPath(null), null);
});
