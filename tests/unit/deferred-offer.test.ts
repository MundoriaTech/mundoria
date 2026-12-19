import assert from "node:assert/strict";
import test from "node:test";

import {
  deferredDiscountPence,
  deferredOfferFrom,
  offerMovesToSecondVisit,
  parseDeferredOffer,
} from "../../lib/bookings/deferred-offer";
import { applyDeferredOffer, type ParentBooking } from "../../lib/bookings/recurring";
import { splitBookingAmount } from "../../lib/payments/cleaner-pay";

test("only regular cleans of 2 hours or less move the offer", () => {
  assert.equal(offerMovesToSecondVisit({ durationHours: 2, isRecurring: true }), true);
  assert.equal(offerMovesToSecondVisit({ durationHours: 1.5, isRecurring: true }), true);
  assert.equal(offerMovesToSecondVisit({ durationHours: 2.5, isRecurring: true }), false);
  assert.equal(offerMovesToSecondVisit({ durationHours: 3, isRecurring: true }), false);
  assert.equal(offerMovesToSecondVisit({ durationHours: 2, isRecurring: false }), false);
  assert.equal(offerMovesToSecondVisit({ durationHours: null, isRecurring: true }), false);
});

test("offers are kept and read back from metadata", () => {
  const freeHour = deferredOfferFrom({ freeHours: 1, offerKind: "free_hour", percentOffer: false, promo: null });
  assert.deepEqual(freeHour, { discount: null, freeHours: 1, offerKind: "free_hour", promoCodeId: null });
  assert.deepEqual(parseDeferredOffer(JSON.stringify(freeHour)), { ...freeHour, appliedToBookingId: null });

  const percent = deferredOfferFrom({ freeHours: 0, offerKind: null, percentOffer: true, promo: null });
  assert.equal(percent?.discount?.type, "percentage");
  assert.equal(percent?.discount?.value, 20);

  const promo = deferredOfferFrom({
    freeHours: 0,
    offerKind: null,
    percentOffer: false,
    promo: { discount_type: "fixed", discount_value: 500, id: "promo-1" },
  });
  assert.equal(promo?.promoCodeId, "promo-1");
  assert.equal(deferredDiscountPence(promo!, 400), 400, "capped at the cleaning amount");

  assert.equal(deferredOfferFrom({ freeHours: 0, offerKind: null, percentOffer: false, promo: null }), null);
  assert.equal(parseDeferredOffer(""), null);
  assert.equal(parseDeferredOffer("not json"), null);
  assert.equal(parseDeferredOffer({ freeHours: 0 }), null);
});

const parent: ParentBooking = {
  address_id: "a",
  allocated_cleaners: 1,
  amount_cleaner: null,
  amount_platform: null,
  amount_total: 4600,
  cleaner_hours: null,
  cleaner_standard_rate_pence: 1300,
  cleaning_standard: "standard",
  commercial_spaces: null,
  customer_id: "c",
  estimated_duration_hours: 2,
  id: "p",
  prefer_same_cleaner: false,
  property_condition: null,
  recently_moved: false,
  recurrence_pattern: "weekly",
  scheduled_date: "2027-01-04",
  scheduled_start_time: "09:00:00",
  service_category: null,
  service_type: "regular",
  special_attention_areas: [],
  special_instructions: null,
};

function secondVisitRow() {
  return {
    address_id: "a",
    allocated_cleaners: 1,
    amount_cleaner: 0,
    amount_platform: 0,
    amount_total: 0,
    cleaner_hourly_rate_pence: null,
    cleaner_hours: null,
    cleaner_standard_rate_pence: 1300,
    cleaning_standard: "standard",
    commercial_spaces: null,
    customer_id: "c",
    estimated_duration_hours: 2,
    is_recurring: true,
    parent_booking_id: "p",
    payment_status: "unpaid" as const,
    prefer_same_cleaner: false,
    preferred_cleaner_id: null,
    property_condition: null,
    recently_moved: false,
    recurrence_pattern: "weekly",
    scheduled_date: "2027-01-11",
    scheduled_start_time: "09:00:00",
    service_category: null,
    service_type: "regular",
    special_attention_areas: [],
    special_instructions: null,
    status: "pending_match" as const,
    stripe_payment_method_id: null,
  } as unknown as Parameters<typeof applyDeferredOffer>[1];
}

const supplies = [
  { add_on_id: "cleaning_products", amount: 400, label: "Products" },
  { add_on_id: "cleaning_equipment", amount: 400, label: "Equipment" },
];

test("second visit gets the free hour, its supplies and cleaner pay", () => {
  const { addOns, row } = applyDeferredOffer(
    parent,
    secondVisitRow(),
    supplies,
    { discount: null, freeHours: 1, offerKind: "free_hour", promoCodeId: null },
    3000,
  );
  // Supplies cover the free hour too: £2/h x 3 hours each.
  assert.deepEqual(addOns.map((a) => a.amount), [600, 600]);
  assert.equal(row.estimated_duration_hours, 3);
  assert.equal(row.amount_total, 3000 + 1200);
  assert.equal(row.offer_free_hours, 1);
  assert.equal(row.offer_kind, "free_hour");
  assert.equal(row.discount_pence, 0);
  const expected = splitBookingAmount(4200, {
    addOnIds: ["cleaning_products", "cleaning_equipment"],
    allocatedCleaners: 1,
    estimatedDurationHours: 3,
    serviceType: "regular",
    standardRatePence: 1300,
  });
  assert.equal(row.amount_cleaner, expected.amount_cleaner);
});

test("second visit gets the 20% off the cleaning only", () => {
  const { addOns, row } = applyDeferredOffer(
    parent,
    secondVisitRow(),
    supplies,
    { discount: { type: "percentage", value: 20 }, freeHours: 0, offerKind: "percent_20", promoCodeId: null },
    3000,
  );
  assert.deepEqual(addOns.map((a) => a.amount), [400, 400]);
  assert.equal(row.discount_pence, 600);
  assert.equal(row.amount_total, 3000 + 800 - 600);
  assert.equal(row.estimated_duration_hours, 2);
  assert.equal(row.offer_kind, "percent_20");
});
