import assert from "node:assert/strict";
import { test } from "node:test";

import {
  agreedExtraTimeChargePence,
  agreedExtraTimePayPence,
  extraTimeChargeBreakdown,
} from "../../lib/bookings/extra-time-totals";
import {
  CLEANER_HOURLY_RATE_PENCE,
  cleanerPayPence,
  bookedDurationHours,
  cleanerHourlyPay,
  cleanerPayForOne,
  extraTimeCleanerPence,
  splitBookingAmount,
} from "../../lib/payments/cleaner-pay";

test("platform share is the customer total minus cleaner pay", () => {
  const split = splitBookingAmount(4000, { estimatedDurationHours: 2, serviceType: "regular" });
  assert.equal(split.amount_cleaner, 2 * CLEANER_HOURLY_RATE_PENCE);
  assert.equal(split.amount_platform, 4000 - split.amount_cleaner);
});

test("first-visit free hour can leave platform negative so checkout can still insert", () => {
  // Customer pays for 2h; cleaner is paid for 3h on site (2 booked + 1 gift).
  const customerTotal = 3500;
  const hoursOnSite = 3;
  const split = splitBookingAmount(customerTotal, {
    estimatedDurationHours: hoursOnSite,
    serviceType: "regular",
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
  assert.equal(cleanerHourlyPay({ serviceType: "regular" }).base, 1300);
  assert.equal(cleanerHourlyPay({ serviceType: "deep_clean", hourlyRatePence: 1500 }).base, 1500);
  assert.equal(cleanerPayPence({ estimatedDurationHours: 4, hourlyRatePence: 1500, serviceType: "regular" }), 6000);
  assert.equal(cleanerPayPence({ estimatedDurationHours: 3, allocatedCleaners: 2, hourlyRatePence: 1500, serviceType: "regular" }), 9000);
  assert.deepEqual(splitBookingAmount(8055, { estimatedDurationHours: 4, hourlyRatePence: 1500, serviceType: "regular" }), {
    amount_cleaner: 6000,
    amount_platform: 2055,
  });
  assert.equal(extraTimeCleanerPence(30, 1500), 750);
  assert.equal(extraTimeCleanerPence(30, 1300), 650);
});

test("each booked supply adds its hourly supplement to cleaner pay", () => {
  const hours = { estimatedDurationHours: 2.5, serviceType: "regular" };
  assert.equal(cleanerPayPence({ ...hours, addOnIds: ["cleaning_products"] }), 3625);
  assert.equal(cleanerPayPence({ ...hours, addOnIds: ["cleaning_equipment"] }), 3750);
  assert.deepEqual(splitBookingAmount(6500, {
    ...hours,
    addOnIds: ["cleaning_products", "cleaning_equipment", "cleaning_products", "ironing"],
  }), { amount_cleaner: 4125, amount_platform: 2375 });
});

test("supply pay follows team hours and approved extra time at a custom base rate", () => {
  const addOnIds = ["cleaning_products", "cleaning_equipment"];
  assert.equal(cleanerPayPence({
    addOnIds,
    allocatedCleaners: 3,
    cleanerHours: 5,
    estimatedDurationHours: 2,
    hourlyRatePence: 1500,
    serviceType: "deep_clean",
  }), 9250);
  assert.equal(extraTimeCleanerPence(30, cleanerHourlyPay({ serviceType: "deep_clean", hourlyRatePence: 1500, addOnIds }).total), 925);
});

test("deep cleaning pays £15 base and supplements are included separately", () => {
  const serviceType = "deep_clean";
  assert.equal(cleanerPayPence({ serviceType, estimatedDurationHours: 2 }), 3000);
  const productOnly = cleanerHourlyPay({ serviceType, addOnIds: ["cleaning_products"] });
  assert.equal(productOnly.total, 1650);
  const equipmentOnly = cleanerHourlyPay({ serviceType, addOnIds: ["cleaning_equipment"] });
  assert.equal(equipmentOnly.total, 1700);
  const addOnIds = ["cleaning_products", "cleaning_equipment"];
  assert.deepEqual(cleanerHourlyPay({ serviceType, addOnIds }), {
    base: 1500, standard: 1500, products: 150, equipment: 200, total: 1850,
  });
  assert.equal(extraTimeCleanerPence(30, 1850), 925);
  assert.equal(cleanerHourlyPay({ serviceType: "end_of_tenancy" }).base, 1500);
});

test("a deep clean pay display uses the booked hours and the full hourly rate", () => {
  // Booked before the 19 Dec 2026 change, so it keeps the £16 standard rate.
  const booking = {
    cleaner_standard_rate_pence: 1600,
    allocated_cleaners: 2,
    amount_cleaner: 7800,
    booking_add_ons: [{ add_on_id: "cleaning_products" }, { add_on_id: "cleaning_equipment" }],
    booking_time_extensions: [{ minutes: 30, status: "approved" }, { minutes: 60, status: "declined" }],
    estimated_duration_hours: 2.5,
    service_type: "deep_clean",
  };
  assert.equal(bookedDurationHours(2.5, booking.booking_time_extensions), 2);
  assert.deepEqual(cleanerPayForOne(booking), {
    customRate: false, hours: 2, pence: 3900, ratePence: 1950,
  });
  assert.equal(cleanerPayForOne({ ...booking, amount_cleaner: 3900 }, { amountIsShare: true }).ratePence, 1950);
  assert.equal(cleanerPayForOne({ ...booking, amount_cleaner: 6600 }).ratePence, null);
});

test("approved extra time updates both totals at their respective rates", () => {
  const rows = [
    { amount_pence: 1638, minutes: 30, status: "approved" },
    { amount_pence: 3275, minutes: 60, status: "pending" },
    { amount_pence: 3275, minutes: 60, status: "declined" },
    { amount_pence: 1638, minutes: 30, status: "cancelled" },
  ];
  const rate = cleanerHourlyPay({
    addOnIds: ["cleaning_products", "cleaning_equipment"],
    hourlyRatePence: 1500,
    serviceType: "deep_clean",
  });
  assert.equal(26200 + agreedExtraTimeChargePence(rows), 27838);
  assert.equal(14800 + agreedExtraTimePayPence(rows, rate.total), 15725);
  assert.deepEqual(extraTimeChargeBreakdown(rows), {
    approvedPence: 1638,
    chargedPence: 0,
    failedPence: 0,
    outstandingPence: 1638,
    totalPence: 1638,
  });
});

test("shown cleaner pay combines the recorded extra payout and pay for newly approved minutes", () => {
  const rows = [
    { amount_pence: 1638, minutes: 30, status: "charged" },
    { amount_pence: 1638, minutes: 30, status: "approved" },
    { amount_pence: 1638, minutes: 30, status: "failed" },
  ];
  assert.equal(agreedExtraTimeChargePence(rows), 4914);
  assert.equal(agreedExtraTimePayPence(rows, 1850, 900), 2750);
});

test("only uncollected approved extra time remains due even if payout recording failed after a charge", () => {
  assert.deepEqual(extraTimeChargeBreakdown([
    { amount_pence: 1638, status: "approved" },
    { amount_pence: 3275, status: "charged" },
    { amount_pence: 819, status: "failed", charged_at: "2026-12-12T09:00:00Z" },
    { amount_pence: 6550, status: "failed", charged_at: null },
  ]), {
    approvedPence: 1638,
    chargedPence: 4094,
    failedPence: 6550,
    outstandingPence: 8188,
    totalPence: 12282,
  });
});
