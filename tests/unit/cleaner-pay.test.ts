import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLEANER_HOURLY_RATE_PENCE,
  splitBookingAmount,
} from "../../lib/payments/cleaner-pay";

test("platform share is the customer total minus cleaner pay", () => {
  const split = splitBookingAmount(4000, { estimatedDurationHours: 2 });
  assert.equal(split.amount_cleaner, 2 * CLEANER_HOURLY_RATE_PENCE);
  assert.equal(split.amount_platform, 4000 - split.amount_cleaner);
});

test("first-visit free hour can leave platform negative so checkout can still insert", () => {
  // Customer pays for 2h; cleaner is paid for 3h on site (2 booked + 1 gift).
  const customerTotal = 3500;
  const hoursOnSite = 3;
  const split = splitBookingAmount(customerTotal, {
    estimatedDurationHours: hoursOnSite,
  });
  assert.equal(split.amount_cleaner, 3 * CLEANER_HOURLY_RATE_PENCE);
  assert.equal(split.amount_platform, customerTotal - split.amount_cleaner);
  assert.ok(split.amount_platform < 0);
  assert.equal(
    split.amount_cleaner + split.amount_platform,
    customerTotal,
  );
});
