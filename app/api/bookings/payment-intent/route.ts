import { customVisitDateIssue, customVisitDates } from "@/lib/bookings/custom-visit-dates";
import { paymentRequestKey } from "@/lib/payments/request-key";
import {
  FIRST_VISIT_OFFER_FREE_HOURS,
  FREE_HOUR_CODE_OFFER_KIND,
  FREE_HOUR_PREVIEW_MESSAGE,
  isFreeHourPromoCode,
} from "@/lib/bookings/first-visit-offer";
import {
  ADDRESS_NEEDS_STREET_MESSAGE,
  addressHasStreet,
} from "@/lib/customer/address-completeness";
import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";

import {
  frequencyAllowsOneOff,
  pricingServiceTypeFor,
} from "@/lib/customer/booking-flow";
import { bookingDraftSchema } from "@/lib/customer/booking-schema";
import { resolvePromoForCheckout } from "@/lib/customer/referrals";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import {
  PERCENT_OFFER_KIND,
  percentOfferDiscountPence,
} from "@/lib/bookings/percent-offer";
import {
  freeHourCodeIssue,
  resolveFirstVisitOffer,
  resolvePercentOffer,
} from "@/lib/bookings/redeem-first-visit-offer";
import {
  estimatePriceBreakdown,
  isOfferedService,
  serviceDefinition,
} from "@/lib/customer/services";
import {
  confirmBookingSetupIntentWithSavedCard,
  createBookingSetupIntent,
} from "@/lib/payments/lifecycle";
import { claimBookingDraftForUser, getBookingDraftByToken } from "@/lib/bookings/drafts";
import { deferredOfferFrom, offerMovesToSecondVisit } from "@/lib/bookings/deferred-offer";
import { promoDiscountPence } from "@/lib/bookings/discounts";
import { SETUP_FEE_PER_HOUR_PENCE, setupFeePenceFor } from "@/lib/bookings/setup-fee";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import type { Address } from "@/types/customer";
import {
  bookingNoticeError,
  CUSTOM_DATES_ADMIN_ONLY_MESSAGE,
  customDatesNotAllowed,
  isPreparedScheduleForCustomer,
} from "@/lib/bookings/prepared-booking";

export async function POST(request: Request) {
  const parsed = bookingDraftSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid booking details" },
      { status: 400 },
    );
  }

  if (
    !frequencyAllowsOneOff(parsed.data.serviceType) &&
    !parsed.data.isRecurring
  ) {
    return NextResponse.json(
      { error: "Workspace cleaning needs a repeat schedule." },
      { status: 400 },
    );
  }

  try {
    if (!isOfferedService(serviceDefinition(parsed.data.serviceType))) {
      return NextResponse.json(
        { error: "This service is no longer available to book." },
        { status: 400 },
      );
    }
  } catch {
    return NextResponse.json(
      { error: "This service is no longer available to book." },
      { status: 400 },
    );
  }

  const { supabase, user } = await getRequestUser(request);

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const [{ data: address }, { data: profile }] = await Promise.all([
    supabase
      .from("addresses")
      .select("*")
      .eq("id", parsed.data.addressId)
      .eq("customer_id", user.id)
      .single(),
    supabase
      .from("profiles")
      .select("full_name, email, phone, stripe_customer_id, role")
      .eq("id", user.id)
      .single(),
  ]);

  if (!address || !profile) {
    return NextResponse.json(
      { error: "Address or customer profile not found" },
      { status: 404 },
    );
  }

  // Same notice the booking form asks for; stops an old or edited request
  // booking a clean sooner than that. The one exception: a booking an admin
  // prepared for this customer, which they are continuing from the resume
  // link — those may start inside the usual notice, so long as the start
  // is still in the future.
  let resumedDraft = parsed.data.resumeToken
    ? await getBookingDraftByToken(parsed.data.resumeToken).catch(() => null)
    : null;
  // An admin may also prepare a guest's unfinished booking. Finish the
  // ownership handover here instead of racing the browser's background claim.
  if (resumedDraft && !resumedDraft.user_id && !resumedDraft.completed_at &&
      profile.role === "customer" &&
      resumedDraft.email.toLowerCase() === profile.email?.toLowerCase()) {
    await claimBookingDraftForUser(parsed.data.resumeToken!, user.id).catch(() => null);
    resumedDraft = await getBookingDraftByToken(parsed.data.resumeToken!).catch(() => null);
  }
  const preparedExempt = isPreparedScheduleForCustomer(resumedDraft, user.id, parsed.data);
  const noticeError = bookingNoticeError(parsed.data, preparedExempt);
  if (noticeError) {
    return NextResponse.json({ error: noticeError }, { status: 400 });
  }
  if (customDatesNotAllowed(parsed.data, resumedDraft, user.id)) {
    return NextResponse.json({ error: CUSTOM_DATES_ADMIN_ONLY_MESSAGE }, { status: 400 });
  }
  const dateIssue = customVisitDateIssue(parsed.data);
  if (dateIssue) return NextResponse.json({ error: dateIssue }, { status: 400 });
  const selectedDates = customVisitDates(parsed.data);

  if (profile.role !== "customer") {
    return NextResponse.json(
      {
        error:
          "Only customer accounts can book. Use a customer account, separate from your cleaner login.",
      },
      { status: 403 },
    );
  }

  // Saved addresses from before this check may lack a house number/street.
  if (!addressHasStreet(address)) {
    return NextResponse.json(
      {
        error: `${ADDRESS_NEEDS_STREET_MESSAGE} Update the address in your booking, then try again.`,
      },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  const freeHourCode = isFreeHourPromoCode(parsed.data.promoCode);
  let promo: {
    discount_type: "fixed" | "percentage";
    discount_value: number;
    id: string;
  } | null = null;

  if (freeHourCode) {
    const issue = await freeHourCodeIssue(admin, user.id, {
      durationHours: parsed.data.estimatedDurationHours,
      customRecurrenceDates: selectedDates,
      isRecurring: parsed.data.isRecurring,
      recurrencePattern: parsed.data.recurrencePattern,
      serviceType: parsed.data.serviceType,
    });
    if (issue) return NextResponse.json({ error: issue }, { status: 400 });
  } else if (parsed.data.promoCode) {
    try {
      promo = await resolvePromoForCheckout({
        code: parsed.data.promoCode,
        customerId: user.id,
      });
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
  }

  const pricing = await loadServicePricing();
  const pricedAddress = address as Address;
  const pricedServiceType =
    pricingServiceTypeFor({
      frequencyChosen: true,
      isRecurring: parsed.data.isRecurring,
      serviceType: parsed.data.serviceType,
    }) ?? parsed.data.serviceType;
  // An explicitly entered free-hour code selects that offer. Otherwise the
  // automatic 20% offer takes precedence over an automatic free hour.
  const percentOffer = freeHourCode ? null : await resolvePercentOffer({
    admin,
    customerId: user.id,
    email: profile.email,
    phone: profile.phone,
  });
  const callbackOffer = percentOffer ? null : await resolveFirstVisitOffer({
    admin,
    customerId: user.id,
    durationHours: parsed.data.estimatedDurationHours,
    email: profile.email,
    isRecurring: parsed.data.isRecurring,
    phone: profile.phone,
    serviceType: pricedServiceType,
  });
  const offer = freeHourCode
    ? { freeHours: FIRST_VISIT_OFFER_FREE_HOURS, leadId: callbackOffer?.leadId ?? null }
    : callbackOffer;
  const priceWithGift = (offerFreeHours: number, date = parsed.data.scheduledDate) => estimatePriceBreakdown(
    pricedServiceType,
    pricedAddress,
    parsed.data.cleaningStandard,
    parsed.data.selectedAddOns,
    {
      date,
      time: parsed.data.scheduledTime,
    },
    {
      durationHours: parsed.data.estimatedDurationHours,
      offerFreeHours,
      officeSpaces: parsed.data.officeSpaces,
      pricing,
      rooms: {
        bathrooms: parsed.data.numBathrooms,
        bedrooms: parsed.data.numBedrooms,
        otherRooms: parsed.data.otherRoomTypes?.length ?? null,
      },
    },
  );
  // Regular cleans of 2 hours or less get their promotion on the second
  // visit; the first is charged in full.
  const deferOffer = offerMovesToSecondVisit({
    durationHours: parsed.data.estimatedDurationHours,
    isRecurring: parsed.data.isRecurring,
  });
  const offeredBreakdown = priceWithGift(offer?.freeHours ?? 0);
  const breakdown = deferOffer ? priceWithGift(0) : offeredBreakdown;
  const baseAmount = breakdown.totalPence;
  // Discounts come off the cleaning rate only, never supplies or extras.
  const promoDiscount = promo ? promoDiscountPence(promo, offeredBreakdown.labourPence) : 0;
  const percentDiscount = percentOffer ? percentOfferDiscountPence(offeredBreakdown.labourPence) : 0;
  // One discount per booking: whichever is bigger.
  const usePercentOffer = percentDiscount > 0 && percentDiscount >= promoDiscount;
  if (usePercentOffer) promo = null;
  const offerDiscount = usePercentOffer ? percentDiscount : promoDiscount;
  const deferredOffer = deferOffer
    ? deferredOfferFrom({
        freeHours: offer?.freeHours ?? 0,
        offerKind: freeHourCode ? FREE_HOUR_CODE_OFFER_KIND : offer ? "free_hour" : null,
        percentOffer: usePercentOffer,
        promo,
      })
    : null;
  const discount = deferOffer ? 0 : offerDiscount;
  const visitAmount = Math.max(100, baseAmount - discount);
  // The first regular clean at an address pays the setup fee (one-offs never
  // do); discounts never touch it.
  const setupFeePence = await setupFeePenceFor(
    admin,
    user.id,
    address as Address,
    breakdown.siteHours,
    parsed.data.isRecurring,
  );
  const amount = visitAmount + setupFeePence;
  // The app's "Review and book" screen shows the total before any card step.
  if (new URL(request.url).searchParams.get("quote") === "1") {
    return NextResponse.json({
      amount,
      baseAmount,
      billableHours: breakdown.billableHours,
      discount,
      promoApplied: freeHourCode || Boolean(promo) || usePercentOffer,
      // Regular cleaning: each later visit (no setup fee, offer or free hour).
      followingAmount: parsed.data.isRecurring
        ? selectedDates.length || offer || deferredOffer
          ? priceWithGift(0, selectedDates[0]).totalPence
          : baseAmount
        : null,
      // First visit free hour: the cleaner stays this many extra hours on
      // the first visit; the customer pays for the hours they chose.
      offerFreeHours: deferOffer ? 0 : (offer?.freeHours ?? 0),
      // 2 hours or less: the promotion applies to the second visit instead.
      offerOnSecondVisit: Boolean(deferredOffer),
      secondVisitAmount: deferredOffer
        ? Math.max(100, priceWithGift(deferredOffer.freeHours, selectedDates[0]).totalPence - offerDiscount)
        : null,
      secondVisitDiscount: deferredOffer ? offerDiscount : 0,
      secondVisitFreeHours: deferredOffer?.freeHours ?? 0,
      firstVisitHours: breakdown.visitHours,
      percentOffer: usePercentOffer,
      setupFeeHours: setupFeePence > 0 ? breakdown.siteHours : 0,
      setupFeePence,
      setupFeePerHourPence: SETUP_FEE_PER_HOUR_PENCE,
    });
  }
  if (freeHourCode && process.env.VERCEL_ENV === "preview") {
    return NextResponse.json({ error: FREE_HOUR_PREVIEW_MESSAGE }, { status: 409 });
  }
  const stripe = getStripe();
  let stripeCustomerId = profile.stripe_customer_id as string | null;

  if (!stripeCustomerId) {
    const customerParams = {
      email: profile.email,
      metadata: { supabase_user_id: user.id },
      name: profile.full_name,
      phone: profile.phone ?? undefined,
    };
    const customer = await stripe.customers.create(customerParams, { idempotencyKey: paymentRequestKey("customer", { userId: user.id, ...customerParams }) });
    stripeCustomerId = customer.id;
    await admin
      .from("profiles")
      .update({ stripe_customer_id: stripeCustomerId })
      .eq("id", user.id);
  }

  const metadata = {
    prepared_draft_id: preparedExempt ? resumedDraft!.id : "",
    requested_hours: String(parsed.data.estimatedDurationHours),
    address_id: parsed.data.addressId,
    billed_hours: String(breakdown.billableHours),
    cleaning_standard: parsed.data.cleaningStandard,
    discount_pence: String(Math.max(0, baseAmount - visitAmount)),
    offer_callback_lead_id: usePercentOffer ? percentOffer!.leadId : (offer?.leadId ?? ""),
    offer_free_hours: String(deferOffer ? 0 : (offer?.freeHours ?? 0)),
    offer_kind: deferOffer ? "" : freeHourCode ? FREE_HOUR_CODE_OFFER_KIND : usePercentOffer ? PERCENT_OFFER_KIND : offer ? "free_hour" : "",
    promo_code_id: deferOffer ? "" : (promo?.id ?? ""),
    // Applied to the second visit when it is created.
    deferred_offer: deferredOffer ? JSON.stringify(deferredOffer) : "",
    ...(selectedDates.length ? { custom_visit_dates: selectedDates.join(",") } : {}),
    scheduled_date: parsed.data.scheduledDate,
    scheduled_time: parsed.data.scheduledTime,
    selected_add_ons: parsed.data.selectedAddOns.slice().sort().join(","),
    service_type: parsed.data.serviceType,
    setup_fee_pence: String(setupFeePence),
    work_hours: String(breakdown.visitHours),
  };

  const baseIdempotency = paymentRequestKey("booking_setup", {
    userId: user.id, stripeCustomerId, amount, metadata,
    paymentMethodId: parsed.data.paymentMethodId ?? null,
  });

  if (parsed.data.paymentMethodId) {
    try {
      const setupIntent = await confirmBookingSetupIntentWithSavedCard({
        amount,
        customerId: user.id,
        idempotencyKey: `reuse_${baseIdempotency}`,
        metadata,
        paymentMethodId: parsed.data.paymentMethodId,
        stripeCustomerId,
      });
      if (setupIntent.status !== "succeeded" || !setupIntent.id) {
        return NextResponse.json(
          {
            error:
              "That saved card needs another check. Please use a different card or try again.",
            clientSecret: setupIntent.client_secret,
            requiresAction: true,
            setupIntentId: setupIntent.id,
          },
          { status: 409 },
        );
      }
      return NextResponse.json({
        amount,
        confirmed: true,
        promoCodeId: promo?.id ?? null,
        setupIntentId: setupIntent.id,
      });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Unable to use that saved card.",
        },
        { status: 400 },
      );
    }
  }

  const setupIntent = await createBookingSetupIntent({
    amount,
    customerId: user.id,
    idempotencyKey: `setup_${baseIdempotency}`,
    metadata,
    stripeCustomerId,
  });

  return NextResponse.json({
    amount,
    clientSecret: setupIntent.client_secret,
    promoCodeId: promo?.id ?? null,
    setupIntentId: setupIntent.id,
  });
}
