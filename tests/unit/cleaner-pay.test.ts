import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CLEANER_HOURLY_RATE_PENCE,
  cleanerPayPence,
  cleanerRatePence,
  extraTimeCleanerPence,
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

test("a custom hourly rate replaces the standard rate", () => {
  assert.equal(cleanerRatePence(null), 1300);
  assert.equal(cleanerRatePence(1500), 1500);
  assert.equal(cleanerPayPence({ estimatedDurationHours: 4, hourlyRatePence: 1500 }), 6000);
  assert.equal(cleanerPayPence({ estimatedDurationHours: 3, allocatedCleaners: 2, hourlyRatePence: 1500 }), 9000);
  assert.deepEqual(splitBookingAmount(8055, { estimatedDurationHours: 4, hourlyRatePence: 1500 }), {
    amount_cleaner: 6000,
    amount_platform: 2055,
  });
  assert.equal(extraTimeCleanerPence(30, 1500), 750);
  assert.equal(extraTimeCleanerPence(30), 650);
});
