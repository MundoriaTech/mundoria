import assert from "node:assert/strict";
import test from "node:test";

import { promoDiscountPence } from "../../lib/bookings/discounts";
import { percentOfferDiscountPence } from "../../lib/bookings/percent-offer";
import { DEFAULT_SERVICE_PRICING, equipmentSupplyFromPricing } from "../../lib/customer/pricing-config";
import { cleanerHourlyPay, standardCleanerRatePence } from "../../lib/payments/cleaner-pay";

test("standard cleaner rates (19 Dec 2026 pricing)", () => {
  assert.equal(standardCleanerRatePence("regular"), 1300);
  assert.equal(standardCleanerRatePence("one_off"), 1300);
  for (const service of ["deep_clean", "move_in", "move_out", "end_of_tenancy"]) {
    assert.equal(standardCleanerRatePence(service), 1500, service);
  }
  for (const service of ["airbnb_turnover", "holiday_let", "serviced_accommodation"]) {
    assert.equal(standardCleanerRatePence(service), 1400, service);
  }
});

test("cleaner earnings with supplies match the rate card", () => {
  const both = ["cleaning_products", "cleaning_equipment"];
  assert.equal(cleanerHourlyPay({ addOnIds: both, serviceType: "regular" }).total, 1650);
  assert.equal(cleanerHourlyPay({ addOnIds: both, serviceType: "deep_clean" }).total, 1850);
  assert.equal(cleanerHourlyPay({ addOnIds: both, serviceType: "airbnb_turnover" }).total, 1750);
  assert.equal(cleanerHourlyPay({ addOnIds: ["cleaning_products"], serviceType: "regular" }).total, 1450);
  assert.equal(cleanerHourlyPay({ addOnIds: ["cleaning_equipment"], serviceType: "regular" }).total, 1500);
});

test("a booking keeps the standard rate it was booked at", () => {
  // A deep clean booked at £16 stays £16 after the change to £15.
  assert.equal(cleanerHourlyPay({ serviceType: "deep_clean", standardRatePence: 1600 }).base, 1600);
  // An admin's custom rate still wins.
  assert.equal(cleanerHourlyPay({ hourlyRatePence: 1800, serviceType: "deep_clean", standardRatePence: 1600 }).base, 1800);
  // Older rows without a locked rate use today's.
  assert.equal(cleanerHourlyPay({ serviceType: "deep_clean", standardRatePence: null }).base, 1500);
});

test("equipment is £3/h on every service by default", () => {
  for (const service of ["regular", "deep_clean", "move_in", "end_of_tenancy", "airbnb_turnover"] as const) {
    assert.equal(equipmentSupplyFromPricing(DEFAULT_SERVICE_PRICING, service), 300, service);
  }
});

test("discounts come off the cleaning rate only", () => {
  // 2 h regular = £35 cleaning; 20% off = £7, whatever supplies cost.
  assert.equal(percentOfferDiscountPence(3500), 700);
  assert.equal(promoDiscountPence({ discount_type: "percentage", discount_value: 20 }, 3500), 700);
  // A fixed code never takes more than the cleaning amount.
  assert.equal(promoDiscountPence({ discount_type: "fixed", discount_value: 5000 }, 3500), 3500);
  assert.equal(promoDiscountPence({ discount_type: "fixed", discount_value: 1000 }, 3500), 1000);
});
