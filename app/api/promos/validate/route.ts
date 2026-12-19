import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { offerMovesToSecondVisit } from "@/lib/bookings/deferred-offer";
import { customVisitDateIssue } from "@/lib/bookings/custom-visit-dates";
import { FIRST_VISIT_OFFER_FREE_HOURS, isFreeHourPromoCode } from "@/lib/bookings/first-visit-offer";
import { promoDiscountPence } from "@/lib/bookings/discounts";
import { freeHourCodeIssue } from "@/lib/bookings/redeem-first-visit-offer";
import { pricingServiceTypeFor } from "@/lib/customer/booking-flow";
import { bookingDraftSchema } from "@/lib/customer/booking-schema";
import { resolvePromoForCheckout } from "@/lib/customer/referrals";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import { estimatePriceBreakdown } from "@/lib/customer/services";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Address } from "@/types/customer";

const schema = bookingDraftSchema
  .pick({
    cleaningStandard: true,
    customRecurrenceDates: true,
    numBathrooms: true,
    numBedrooms: true,
    officeSpaces: true,
    otherRoomTypes: true,
    recurrencePattern: true,
    scheduledDate: true,
    scheduledTime: true,
    selectedAddOns: true,
    serviceType: true,
  })
  .partial({ recurrencePattern: true })
  .extend({
    addressId: z.string().uuid().nullable().optional(),
    code: z.string().trim().min(1).max(40),
    /** Optional, formula hours used when the customer has not chosen a length yet. */
    estimatedDurationHours: z.number().min(1).max(12).nullable().optional(),
    /** Needed so regular + one-off uses the one-off rate card. */
    isRecurring: z.boolean().optional().default(true),
  });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid promo code." }, { status: 400 });
  }

  const { supabase, user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  if (isFreeHourPromoCode(parsed.data.code)) {
    const { customRecurrenceDates, estimatedDurationHours, isRecurring, recurrencePattern, scheduledDate, serviceType } = parsed.data;
    const dateIssue = customVisitDateIssue({ customRecurrenceDates, isRecurring,
      recurrencePattern: recurrencePattern ?? null, scheduledDate, serviceType });
    if (dateIssue) return NextResponse.json({ error: dateIssue }, { status: 400 });
    const issue = await freeHourCodeIssue(createAdminClient(), user.id, {
      durationHours: estimatedDurationHours,
      customRecurrenceDates,
      isRecurring,
      recurrencePattern,
      serviceType,
    });
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
    return NextResponse.json({
      freeHours: FIRST_VISIT_OFFER_FREE_HOURS,
      message: offerMovesToSecondVisit({ durationHours: estimatedDurationHours, isRecurring })
        ? "One free hour added to your second clean."
        : "One free hour added to your first clean.",
    });
  }

  if (!parsed.data.addressId) {
    return NextResponse.json({ error: "Address not found." }, { status: 404 });
  }
  const { data: address } = await supabase
    .from("addresses")
    .select("*")
    .eq("id", parsed.data.addressId)
    .eq("customer_id", user.id)
    .single();
  if (!address) {
    return NextResponse.json({ error: "Address not found." }, { status: 404 });
  }

  let promo: {
    discount_type: "fixed" | "percentage";
    discount_value: number;
    id: string;
  };
  try {
    const resolved = await resolvePromoForCheckout({
      code: parsed.data.code,
      customerId: user.id,
    });
    if (!resolved) {
      return NextResponse.json(
        { error: "That promo code is invalid or has expired." },
        { status: 400 },
      );
    }
    promo = resolved;
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "That promo code is invalid or has expired.",
      },
      { status: 400 },
    );
  }

  const pricing = await loadServicePricing();
  const pricedServiceType =
    pricingServiceTypeFor({
      frequencyChosen: true,
      isRecurring: parsed.data.isRecurring,
      serviceType: parsed.data.serviceType,
    }) ?? parsed.data.serviceType;
  const breakdown = estimatePriceBreakdown(
    pricedServiceType,
    address as Address,
    parsed.data.cleaningStandard,
    parsed.data.selectedAddOns,
    {
      date: parsed.data.scheduledDate,
      time: parsed.data.scheduledTime,
    },
    {
      durationHours: parsed.data.estimatedDurationHours,
      officeSpaces: parsed.data.officeSpaces,
      pricing,
      rooms: {
        bathrooms: parsed.data.numBathrooms,
        bedrooms: parsed.data.numBedrooms,
        otherRooms: parsed.data.otherRoomTypes?.length ?? null,
      },
    },
  );
  const baseAmount = breakdown.totalPence;
  // Off the cleaning rate only, never supplies or extras.
  const discount = promoDiscountPence(promo, breakdown.labourPence);

  return NextResponse.json({
    amount: Math.max(100, baseAmount - discount),
    discount,
    message: offerMovesToSecondVisit({
      durationHours: parsed.data.estimatedDurationHours,
      isRecurring: parsed.data.isRecurring,
    })
      ? "Code applied to your second clean."
      : "Promo or referral code applied.",
  });
}
