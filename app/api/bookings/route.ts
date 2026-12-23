import { customVisitDateIssue, customVisitDates } from "@/lib/bookings/custom-visit-dates";
import { PERCENT_OFFER_KIND } from "@/lib/bookings/percent-offer";
import {
  FIRST_VISIT_OFFER_FREE_HOURS,
  FREE_HOUR_CODE_OFFER_KIND,
  FREE_HOUR_PREVIEW_MESSAGE,
  FREE_HOUR_USED_MESSAGE,
} from "@/lib/bookings/first-visit-offer";
import { getRequestUser } from "@/lib/supabase/request-client";
import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { sendBookingSms } from "@/lib/notifications/booking-sms";

import { trackUserActivity } from "@/lib/analytics/user-activity";
import { frequencyAllowsOneOff } from "@/lib/customer/booking-flow";
import { createBookingSchema } from "@/lib/customer/booking-schema";
import { calculateOfficeQuote } from "@/lib/customer/office-pricing";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import { getPaymentTimingSettings } from "@/lib/payments/lifecycle";
import {
  addOnAmountPence,
  bookingServiceName,
  formatMoney,
  isOfferedService,
  SERVICE_ADD_ONS,
  serviceDefinition,
} from "@/lib/customer/services";
import { offerMovesToSecondVisit, parseDeferredOffer } from "@/lib/bookings/deferred-offer";
import { createRecurringFollowOnBookings } from "@/lib/bookings/recurring";
import { completeBookingDraft, getBookingDraftByToken } from "@/lib/bookings/drafts";
import {
  bookingNoticeError,
  CUSTOM_DATES_ADMIN_ONLY_MESSAGE,
  customDatesNotAllowed,
  isPreparedScheduleForCustomer,
} from "@/lib/bookings/prepared-booking";
import { attributeBooking } from "@/lib/sales/attribution";
import {
  freeHourCodeIssue,
  resolveFirstVisitOffer,
  stampFirstVisitOfferLead,
} from "@/lib/bookings/redeem-first-visit-offer";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { runMatchingEngine } from "@/lib/matching/engine";
import { recordAddressSetup } from "@/lib/bookings/setup-fee";
import { createAdminClient } from "@/lib/supabase/admin";
import { splitBookingAmount, standardCleanerRatePence } from "@/lib/payments/cleaner-pay";
import { getStripe } from "@/lib/stripe/server";
import { sendZohoBookingEmailPreview, usesZohoBookingEmailPreview } from "@/lib/zoho/booking-email";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";
import { upsertZohoContact } from "@/lib/zoho/crm";

export async function POST(request: Request) {
  const parsed = createBookingSchema.safeParse(await request.json());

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
      { error: "This service needs a repeat schedule." },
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

  const { user } = await getRequestUser(request);

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const admin = createAdminClient();
  const confirmedDraftToken = parsed.data.resumeToken;
  const customerId = user.id;
  async function closeConfirmedDraft(bookingId: string) {
    if (!confirmedDraftToken) return;
    try {
      await completeBookingDraft({ bookingId, resumeToken: confirmedDraftToken, userId: customerId });
    } catch (error) {
      // The booking already exists; draft cleanup must not report it as failed.
      Sentry.captureException(error);
    }
  }
  const { data: roleProfile } = await admin
    .from("profiles")
    .select("role,restricted_at,closed_at")
    .eq("id", user.id)
    .single();

  if (roleProfile?.role !== "customer") {
    return NextResponse.json(
      {
        error:
          "Only customer accounts can create bookings. Sign in with a customer account, or create one separately from your cleaner account.",
      },
      { status: 403 },
    );
  }
  if (roleProfile.closed_at) {
    return NextResponse.json(
      { error: "This account has been closed and cannot book." },
      { status: 403 },
    );
  }
  if (roleProfile.restricted_at) {
    return NextResponse.json(
      {
        error:
          "This account is restricted and cannot place new bookings. Contact support if you think this is a mistake.",
      },
      { status: 403 },
    );
  }

  const stripe = getStripe();
  const setupIntent = await stripe.setupIntents.retrieve(
    parsed.data.setupIntentId,
    { expand: ["payment_method"] },
  );
  const metadata = setupIntent.metadata ?? {};
  const metadataAddOns = (metadata.selected_add_ons ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .sort()
    .join(",");
  const requestAddOns = [...parsed.data.selectedAddOns].sort().join(",");
  const amountPence = Number(metadata.amount_pence ?? 0);
  const paymentMethodId =
    typeof setupIntent.payment_method === "string"
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id ?? null;

  if (
    metadata.supabase_user_id !== user.id ||
    metadata.address_id !== parsed.data.addressId ||
    metadata.service_type !== parsed.data.serviceType ||
    (metadata.cleaning_standard &&
      metadata.cleaning_standard !== parsed.data.cleaningStandard) ||
    (metadata.selected_add_ons !== undefined &&
      metadataAddOns !== requestAddOns) ||
    setupIntent.status !== "succeeded" ||
    !paymentMethodId ||
    amountPence < 100
  ) {
    return NextResponse.json(
      { error: "Payment method could not be verified." },
      { status: 400 },
    );
  }

  const [{ data: address }, { data: profile }] = await Promise.all([
    admin
      .from("addresses")
      .select("*")
      .eq("id", parsed.data.addressId)
      .eq("customer_id", user.id)
      .single(),
    admin
      .from("profiles")
      .select("full_name, email, phone, notification_preferences")
      .eq("id", user.id)
      .single(),
  ]);

  if (!address || !profile) {
    return NextResponse.json({ error: "Booking details not found" }, { status: 404 });
  }

  const selectedAddOnDefs = SERVICE_ADD_ONS.filter((addOn) =>
    parsed.data.selectedAddOns.includes(addOn.id),
  );
  const pricing = await loadServicePricing();
  const officeQuote =
    parsed.data.serviceType === "office" && parsed.data.officeSpaces.length
      ? calculateOfficeQuote(
          parsed.data.officeSpaces,
          parsed.data.cleaningStandard,
        )
      : null;

  // A chosen cleaner is an explicit request (audit M01). Sending the ID is
  // the intent: older checkout screens could send it with the "same
  // cleaner" flag still off, which used to drop the choice silently. The
  // cleaner must be someone this customer has booked before; if we can't
  // confirm that, stop and say so rather than quietly matching someone else.
  let preferredCleanerId: string | null = null;
  const requestedCleanerId = parsed.data.preferredCleanerId ?? null;
  if (requestedCleanerId) {
    const { data: pastWithCleaner, error: pastError } = await admin
      .from("bookings")
      .select("id")
      .eq("customer_id", user.id)
      .eq("cleaner_id", requestedCleanerId)
      .limit(1)
      .maybeSingle();
    if (pastError) {
      return NextResponse.json(
        { error: "We couldn't confirm your cleaner choice just now. Please try again." },
        { status: 503 },
      );
    }
    if (!pastWithCleaner) {
      return NextResponse.json(
        {
          code: "preferred_cleaner_unknown",
          error:
            "We couldn't find a past clean with the cleaner you chose. Go back to “A familiar face?” and choose again, or let us match someone new.",
        },
        { status: 409 },
      );
    }
    preferredCleanerId = requestedCleanerId;
  }

  // A repeated confirmation must return the original booking, even after
  // another request already applied the code or closed the draft.
  async function reuseConfirmedBooking() {
    const { data: existingBooking } = await admin
      .from("bookings")
      .select("id")
      .eq("stripe_setup_intent_id", setupIntent.id)
      .eq("customer_id", customerId)
      .maybeSingle();
    if (!existingBooking) return null;
    await closeConfirmedDraft(existingBooking.id);
    return NextResponse.json({
      bookingId: existingBooking.id,
      matching: { matched: false },
      reused: true,
    });
  }
  const existingBooking = await reuseConfirmedBooking();
  if (existingBooking) return existingBooking;

  // Repeated successful confirmation returns above, even after the draft closes.
  // A new booking must still match the schedule/length for which the card was saved.
  const dateIssue = customVisitDateIssue(parsed.data);
  if (dateIssue) return NextResponse.json({ error: dateIssue }, { status: 400 });
  const selectedDates = customVisitDates(parsed.data);
  const customDatesMatch = (metadata.custom_visit_dates ?? "") === selectedDates.join(",");
  const quotedHours = Number(metadata.requested_hours ??
    (Number(metadata.work_hours) - Number(metadata.offer_free_hours ?? 0)));
  if (
    !customDatesMatch ||
    metadata.scheduled_date !== parsed.data.scheduledDate ||
    metadata.scheduled_time !== parsed.data.scheduledTime ||
    !Number.isFinite(quotedHours) ||
    Math.abs(quotedHours - parsed.data.estimatedDurationHours) > 0.001
  ) {
    return NextResponse.json(
      { error: "Your booking details changed. Review them and confirm your card again." },
      { status: 400 },
    );
  }
  const resumedDraft = parsed.data.resumeToken
    ? await getBookingDraftByToken(parsed.data.resumeToken).catch(() => null)
    : null;
  const preparedExempt = isPreparedScheduleForCustomer(resumedDraft, user.id, parsed.data);
  const noticeError = bookingNoticeError(parsed.data, preparedExempt);
  if (noticeError) return NextResponse.json({ error: noticeError }, { status: 400 });
  if (customDatesNotAllowed(parsed.data, resumedDraft, user.id)) {
    return NextResponse.json({ error: CUSTOM_DATES_ADMIN_ONLY_MESSAGE }, { status: 400 });
  }

  const metadataOfferHours = Number(metadata.offer_free_hours ?? 0);
  const metadataWorkHours = Number(metadata.work_hours ?? 0);
  // 2 hours or less on a regular clean: checkout kept the promotion for the
  // second visit; this first visit is charged in full.
  const deferOffer = offerMovesToSecondVisit({
    durationHours: parsed.data.estimatedDurationHours,
    isRecurring: parsed.data.isRecurring,
  });
  const deferredOffer = deferOffer ? parseDeferredOffer(metadata.deferred_offer) : null;
  if (deferredOffer?.offerKind === FREE_HOUR_CODE_OFFER_KIND) {
    if (process.env.VERCEL_ENV === "preview") {
      return NextResponse.json({ error: FREE_HOUR_PREVIEW_MESSAGE }, { status: 409 });
    }
    const issue = await freeHourCodeIssue(admin, user.id, {
      durationHours: parsed.data.estimatedDurationHours,
      customRecurrenceDates: selectedDates,
      isRecurring: parsed.data.isRecurring,
      recurrencePattern: parsed.data.recurrencePattern,
      serviceType: parsed.data.serviceType,
    });
    if (issue) {
      const reused = await reuseConfirmedBooking();
      return reused ?? NextResponse.json({ error: issue }, { status: 400 });
    }
  }
  if (metadata.offer_kind === FREE_HOUR_CODE_OFFER_KIND) {
    if (process.env.VERCEL_ENV === "preview") {
      return NextResponse.json({ error: FREE_HOUR_PREVIEW_MESSAGE }, { status: 409 });
    }
    const issue = await freeHourCodeIssue(admin, user.id, {
      durationHours: parsed.data.estimatedDurationHours,
      customRecurrenceDates: selectedDates,
      isRecurring: parsed.data.isRecurring,
      recurrencePattern: parsed.data.recurrencePattern,
      serviceType: parsed.data.serviceType,
    });
    if (issue) {
      const reused = await reuseConfirmedBooking();
      return reused ?? NextResponse.json({ error: issue }, { status: 400 });
    }
    const expectedHours = Number((quotedHours + FIRST_VISIT_OFFER_FREE_HOURS).toFixed(2));
    if (metadataOfferHours !== FIRST_VISIT_OFFER_FREE_HOURS || metadataWorkHours !== expectedHours) {
      return NextResponse.json({ error: "Review your free-hour booking and confirm your card again." }, { status: 400 });
    }
  }
  let offerLeadId = metadata.offer_callback_lead_id || "";
  let offerFreeHours =
    Number.isFinite(metadataOfferHours) && metadataOfferHours > 0
      ? metadataOfferHours
      : 0;
  let estimatedDurationHours = parsed.data.estimatedDurationHours;
  // 20% off the first clean was applied at checkout; it replaces the free hour.
  const percentOfferApplied = metadata.offer_kind === PERCENT_OFFER_KIND;
  if (percentOfferApplied || !parsed.data.isRecurring || deferOffer) {
    // The free hour is for regular cleaning only, never one-off visits, and
    // on a clean of 2 hours or less it belongs to the second visit.
    offerFreeHours = 0;
  } else if (offerFreeHours > 0 && Number.isFinite(metadataWorkHours) && metadataWorkHours > 0) {
    estimatedDurationHours = metadataWorkHours;
  } else {
    const offer = await resolveFirstVisitOffer({
      admin,
      customerId: user.id,
      durationHours: parsed.data.estimatedDurationHours,
      email: profile.email,
      isRecurring: parsed.data.isRecurring,
      phone: profile.phone,
      serviceType: parsed.data.serviceType,
    });
    if (offer) {
      offerLeadId = offer.leadId;
      offerFreeHours = offer.freeHours;
      estimatedDurationHours =
        parsed.data.estimatedDurationHours + offer.freeHours;
    }
  }

  // "Recently moved" is only asked implicitly by the move-in/move-out and
  // end-of-tenancy services; on any other service it is not an answer.
  const movingService = /move|tenancy/i.test(parsed.data.serviceType);
  // Set at checkout (payment intent) and already inside amountPence.
  const setupFeeRaw = Number(metadata.setup_fee_pence ?? 0);
  const setupFeePence =
    Number.isFinite(setupFeeRaw) && setupFeeRaw > 0 && setupFeeRaw < amountPence
      ? Math.round(setupFeeRaw)
      : 0;
  const bookingRow = {
      address_id: parsed.data.addressId,
      allocated_cleaners: officeQuote?.allocatedCleaners ?? 1,
      // Cleaner pay includes any booked supplies and free first-visit hours.
      ...splitBookingAmount(amountPence, {
        addOnIds: selectedAddOnDefs.map((addOn) => addOn.id),
        allocatedCleaners: officeQuote?.allocatedCleaners ?? 1,
        cleanerHours: officeQuote?.cleanerHours ?? null,
        estimatedDurationHours,
        serviceType: parsed.data.serviceType,
      }),
      // Locks today's standard cleaner rate to this booking.
      cleaner_standard_rate_pence: standardCleanerRatePence(parsed.data.serviceType),
      amount_total: amountPence,
      setup_fee_pence: setupFeePence,
      discount_pence: Math.max(0, Number(metadata.discount_pence ?? 0) || 0),
      offer_kind: metadata.offer_kind || null,
      cleaner_hours: officeQuote?.cleanerHours ?? null,
      cleaning_standard: parsed.data.cleaningStandard,
      commercial_spaces: officeQuote ? parsed.data.officeSpaces : null,
      customer_id: user.id,
      estimated_duration_hours: estimatedDurationHours,
      offer_free_hours: offerFreeHours,
      deferred_offer: deferredOffer,
      is_recurring: parsed.data.isRecurring,
      payment_status: "unpaid",
      promo_code_id: metadata.promo_code_id || null,
      // The customer's wish, even when there is no past cleaner to pin yet.
      prefer_same_cleaner: Boolean(parsed.data.preferSameCleaner || preferredCleanerId),
      preferred_cleaner_id: preferredCleanerId,
      property_condition: parsed.data.propertyCondition,
      recently_moved: movingService ? parsed.data.recentlyMoved : null,
      recommendation_outcome: parsed.data.recommendationOutcome,
      recommended_cleaning_standard: parsed.data.recommendedCleaningStandard,
      recommended_service_type: parsed.data.recommendedServiceType,
      recurrence_pattern: parsed.data.isRecurring
        ? parsed.data.recurrencePattern
        : null,
      scheduled_date: parsed.data.scheduledDate,
      scheduled_start_time: parsed.data.scheduledTime,
      service_category: parsed.data.serviceCategory,
      service_type: parsed.data.serviceType,
      special_attention_areas: parsed.data.specialAttentionAreas,
      special_instructions: parsed.data.specialInstructions || null,
      status: "pending_match",
      stripe_payment_method_id: paymentMethodId,
      stripe_setup_intent_id: setupIntent.id,
  };
  // Rooms and property type as they were when booked; the address row is
  // shared and edited by later bookings.
  const snapshot = {
    booked_num_bathrooms: address.num_bathrooms ?? null,
    booked_num_bedrooms: address.num_bedrooms ?? null,
    booked_num_other_rooms: address.num_other_rooms ?? null,
    booked_other_room_types: parsed.data.otherRoomTypes.length ? parsed.data.otherRoomTypes : null,
    booked_property_type: address.property_type ?? null,
  };
  let { data: booking, error } = await admin
    .from("bookings")
    .insert({ ...bookingRow, ...snapshot })
    .select()
    .single();
  // Before the snapshot migration is applied, book without it.
  if (error && (error.code === "PGRST204" || error.code === "42703")) {
    ({ data: booking, error } = await admin
      .from("bookings")
      .insert(bookingRow)
      .select()
      .single());
  }

  if (error) {
    const reused = await reuseConfirmedBooking();
    if (reused) return reused;
    if (error.code === "23505" && /bookings_free_hour_code_customer_idx|free_hour_code_redemptions_pkey/.test(error.message)) {
      return NextResponse.json({ error: FREE_HOUR_USED_MESSAGE }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (booking && setupFeePence > 0) {
    try {
      await recordAddressSetup(admin, {
        address,
        bookingId: booking.id,
        customerId: user.id,
      });
    } catch {
      // The booking stands; at worst the next booking here asks again.
    }
  }

  if (selectedAddOnDefs.length) {
    const sessionHours = parsed.data.estimatedDurationHours ?? 0;
    // Supplies cover the free gift hour too; the gift is labour only.
    const supplyHours =
      officeQuote?.cleanerHours ?? (Math.max(1, sessionHours) + offerFreeHours);
    const { error: addOnError } = await admin.from("booking_add_ons").insert(
      selectedAddOnDefs.map((addOn) => ({
        add_on_id: addOn.id,
        amount: addOnAmountPence(addOn, {
          durationHours: supplyHours,
          pricing,
          serviceType: parsed.data.serviceType,
          standard: parsed.data.cleaningStandard,
        }),
        booking_id: booking.id,
        label: addOn.label,
      })),
    );

    if (addOnError) {
      Sentry.captureException(addOnError);
      await admin.from("bookings").delete().eq("id", booking.id);
      return NextResponse.json(
        {
          error:
            "Unable to save booking add-ons. Please try again without add-ons, or contact support.",
          details: addOnError.message,
        },
        { status: 400 },
      );
    }
  }

  // Close the draft before optional integrations. A lost response must not leave
  // a successfully created booking looking unfinished.
  await closeConfirmedDraft(booking.id as string);

  // After the add-ons are saved, so each follow-on copies them.
  // Self-serve or rep-assisted, and which rep gets the credit.
  await attributeBooking(booking.id as string);

  let recurringError: string | null = null;
  // Matched after the first visit (below), so it is offered out first.
  let followOnIds: string[] = [];
  if (parsed.data.isRecurring) {
    try {
      followOnIds = await createRecurringFollowOnBookings({
        admin,
        customDates: selectedDates,
        parent: booking,
        pattern: parsed.data.recurrencePattern,
      });
    } catch (seriesError) {
      Sentry.captureException(seriesError);
      recurringError =
        seriesError instanceof Error
          ? seriesError.message
          : "The next visit in this series could not be created.";
      await admin.from("notifications").insert({
        body: "Your first visit is booked. The next visit in the series could not be created yet, contact support if it does not appear in your bookings.",
        data: { booking_id: booking.id },
        title: "Recurring visit needs attention",
        type: "booking_created",
        user_id: user.id,
      });
    }
  }

  if (offerLeadId && (offerFreeHours > 0 || percentOfferApplied || deferredOffer)) {
    await stampFirstVisitOfferLead({
      admin,
      bookingId: booking.id,
      leadId: offerLeadId,
    });
  }

  await admin.from("notifications").insert({
    body: `We're finding a cleaner for your ${bookingServiceName({ is_recurring: parsed.data.isRecurring, service_type: parsed.data.serviceType })} on ${parsed.data.scheduledDate} at ${parsed.data.scheduledTime}. We'll let you know as soon as one accepts.`,
    data: { booking_id: booking.id },
    title: "Booking request received",
    type: "booking_created",
    user_id: user.id,
  });

  // A code kept for the second visit is used now, at checkout.
  const usedPromoId = metadata.promo_code_id || deferredOffer?.promoCodeId || "";
  if (usedPromoId) {
    const { data: promo } = await admin
      .from("promo_codes")
      .select("uses_count")
      .eq("id", usedPromoId)
      .single();
    if (promo) {
      await admin
        .from("promo_codes")
        .update({ uses_count: promo.uses_count + 1 })
        .eq("id", usedPromoId);
    }
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
  const { payment_auth_open_hours_before: holdOpenHours } =
    await getPaymentTimingSettings();
  const preferences = profile.notification_preferences as {
    email?: boolean;
  };

  try {
    if (preferences.email !== false && usesZohoBookingEmailPreview()) {
      await sendZohoBookingEmailPreview({
        event: "request_received",
        bookingId: booking.id,
        email: profile.email,
        fullName: profile.full_name,
        scheduledDate: parsed.data.scheduledDate,
        scheduledTime: parsed.data.scheduledTime,
        serviceName: bookingServiceName({ is_recurring: parsed.data.isRecurring, service_type: parsed.data.serviceType }),
      }).catch((error) => Sentry.captureException(error));
    } else if (preferences.email !== false && process.env.RESEND_API_KEY) {
      await sendBrandedEmail({
        data: {
          address: `${address.address_line_1}, ${address.city}, ${address.postcode}`,
          amount: formatMoney(amountPence),
          appUrl,
          bookingId: booking.id,
          bookingUrl: `${appUrl}/booking/${booking.id}`,
          firstName: profile.full_name?.split(" ")[0],
          fullName: profile.full_name,
          holdOpenHours,
          scheduledDate: parsed.data.scheduledDate,
          scheduledTime: parsed.data.scheduledTime,
          serviceName: bookingServiceName({ is_recurring: parsed.data.isRecurring, service_type: parsed.data.serviceType }),
        },
        template: "customer.booking_requested",
        to: profile.email,
      });
    }
  } catch (notificationError) {
    Sentry.captureException(notificationError);
  }
  await sendBookingSms(booking.id, customerId, "requested").catch(() => undefined);

  let matching: { matched: boolean; cleanerId?: string } = { matched: false };
  try {
    const result = await runMatchingEngine(booking.id);
    matching = {
      cleanerId: result.matched ? result.cleanerId : undefined,
      matched: result.matched,
    };
  } catch (matchingError) {
    Sentry.captureException(matchingError);
  }
  for (const followOnId of followOnIds) {
    try {
      await runMatchingEngine(followOnId);
    } catch (matchError) {
      Sentry.captureException(matchError);
    }
  }

  await trackUserActivity({
    eventName: "booking_created",
    metadata: {
      bookingId: booking.id,
      serviceType: parsed.data.serviceType,
    },
    path: "/booking/new",
    userId: user.id,
  });

  try {
    await upsertZohoContact(
      {
        email: profile.email,
        fullName: profile.full_name,
        phone: profile.phone,
        userId: user.id,
      },
      {
        lastBookingDate: parsed.data.scheduledDate,
        serviceType: bookingServiceName({ is_recurring: parsed.data.isRecurring, service_type: parsed.data.serviceType }),
      },
    );
  } catch (zohoError) {
    Sentry.captureException(zohoError);
  }
  await noteBookingInZoho(booking.id, "Booked", parsed.data.isRecurring ? "A regular clean." : null);

  return NextResponse.json({
    bookingId: booking.id,
    matching,
    recurringError,
  });
}
