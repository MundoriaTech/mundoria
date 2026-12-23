import {
  cancellationWriteFields,
  freeCancellationSnapshot,
} from "@/lib/bookings/cancel-booking";
import { automaticCaptureBlock, CaptureBlockedError } from "@/lib/payments/capture-gate";
import { alertAdmins } from "@/lib/notifications/admin";
import {
  createInAppNotification,
  sendPushNotification,
} from "@/lib/notifications/send";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { captureBookingPayment } from "@/lib/payments/service";
import {
  bookingStartUtc,
  nextDayCaptureAtUk,
} from "@/lib/payments/uk-schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import { customerPaymentMethodTypes, getStripe } from "@/lib/stripe/server";
import { isAutoCancelProtected } from "@/lib/bookings/auto-cancel-test";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const PREAUTH_STATUSES = [
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
  "in_progress",
] as const;

/** Statuses where a failed hold should cancel the visit free of charge (WeCasa-like). */
const CANCEL_ON_PREAUTH_FAIL_STATUSES = [
  "confirmed",
  "cleaner_en_route",
] as const;

const PREAUTH_CANCEL_REASON =
  "We could not place a payment hold on your card, so this booking was cancelled free of charge. Update your payment method and book again when you are ready.";

export type PaymentTimingSettings = {
  payment_auth_open_hours_before: number;
  payment_preauth_hours_before: number;
  payment_capture_hour_uk: number;
  payment_capture_minute_uk: number;
};

export async function getPaymentTimingSettings(): Promise<PaymentTimingSettings> {
  // Preview builds have no service-role key: quote the defaults below rather
  // than failing the prerender of pages that show these timings.
  let data: Partial<PaymentTimingSettings> | null = null;
  try {
    const admin = createAdminClient();
    const result = await admin
      .from("platform_settings")
      .select(
        "payment_auth_open_hours_before,payment_preauth_hours_before,payment_capture_hour_uk,payment_capture_minute_uk",
      )
      .eq("id", true)
      .maybeSingle();
    data = result.data;
  } catch {
    data = null;
  }
  return {
    payment_auth_open_hours_before: data?.payment_auth_open_hours_before ?? 120,
    payment_capture_hour_uk: data?.payment_capture_hour_uk ?? 10,
    payment_capture_minute_uk: data?.payment_capture_minute_uk ?? 0,
    payment_preauth_hours_before: data?.payment_preauth_hours_before ?? 24,
  };
}

/** Create a SetupIntent so the customer can save a card without a hold. */
export async function createBookingSetupIntent({
  amount,
  customerId,
  idempotencyKey,
  metadata,
  stripeCustomerId,
}: {
  amount: number;
  customerId: string;
  idempotencyKey?: string;
  metadata: Record<string, string>;
  stripeCustomerId: string;
}) {
  const setupIntent = await getStripe().setupIntents.create(
    {
      customer: stripeCustomerId,
      metadata: {
        ...metadata,
        amount_pence: String(amount),
        supabase_user_id: customerId,
      },
      payment_method_types: customerPaymentMethodTypes(),
      usage: "off_session",
    },
    idempotencyKey
      ? { idempotencyKey: idempotencyKey.slice(0, 255) }
      : undefined,
  );
  return setupIntent;
}

/**
 * Reuse a card already on the Stripe Customer, confirm a SetupIntent
 * server-side so booking creation can keep verifying via setupIntentId.
 */
export async function confirmBookingSetupIntentWithSavedCard({
  amount,
  customerId,
  idempotencyKey,
  metadata,
  paymentMethodId,
  stripeCustomerId,
}: {
  amount: number;
  customerId: string;
  idempotencyKey?: string;
  metadata: Record<string, string>;
  paymentMethodId: string;
  stripeCustomerId: string;
}) {
  const stripe = getStripe();
  const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
  const owner =
    typeof paymentMethod.customer === "string"
      ? paymentMethod.customer
      : paymentMethod.customer?.id ?? null;
  if (owner !== stripeCustomerId) {
    throw new Error("That card does not belong to this account.");
  }
  if (paymentMethod.type !== "card") {
    throw new Error("Only card payment methods can be used for bookings.");
  }

  return stripe.setupIntents.create(
    {
      confirm: true,
      customer: stripeCustomerId,
      metadata: {
        ...metadata,
        amount_pence: String(amount),
        supabase_user_id: customerId,
      },
      payment_method: paymentMethodId,
      payment_method_types: customerPaymentMethodTypes(),
      usage: "off_session",
    },
    idempotencyKey
      ? { idempotencyKey: idempotencyKey.slice(0, 255) }
      : undefined,
  );
}

/**
 * Off-session manual-capture PaymentIntent using the saved card.
 * Sets payment_status to held when requires_capture / succeeded.
 * When `allowAwaitingPayment` is set, failures are returned to the caller
 * (retry orchestrator) instead of immediately cancelling the booking.
 */
export async function authorizeBookingPayment(
  bookingId: string,
  options?: {
    allowAwaitingPayment?: boolean;
    attemptNumber?: number;
  },
): Promise<{
  authorized: boolean;
  declineCode?: string;
  intentId?: string;
  reason?: string;
  requiresAction?: boolean;
}> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,amount_total,payment_status,status,scheduled_date,scheduled_start_time,stripe_payment_intent_id,stripe_payment_method_id,cleaner_id",
    )
    .eq("id", bookingId)
    .single();

  if (!booking) {
    return { authorized: false, reason: "Booking not found." };
  }
  if (booking.status === "cancelled") {
    return { authorized: false, reason: "Booking cancelled." };
  }
  if (booking.payment_status === "held" || booking.payment_status === "released") {
    return {
      authorized: true,
      intentId: booking.stripe_payment_intent_id ?? undefined,
    };
  }
  if (booking.payment_status === "refunded") {
    return { authorized: false, reason: "Booking was refunded." };
  }
  if (!PREAUTH_STATUSES.includes(booking.status as (typeof PREAUTH_STATUSES)[number])) {
    return {
      authorized: false,
      reason: "Cleaner has not accepted this booking yet.",
    };
  }
  if (!booking.cleaner_id) {
    return { authorized: false, reason: "No cleaner assigned." };
  }

  const amount = Number(booking.amount_total ?? 0);
  if (amount < 100) {
    return { authorized: false, reason: "Invalid booking amount." };
  }

  const deferFailure =
    Boolean(options?.allowAwaitingPayment) &&
    booking.status === "awaiting_payment";

  const { data: profile } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", booking.customer_id)
    .single();

  let paymentMethodId = booking.stripe_payment_method_id as string | null;
  if (!paymentMethodId && booking.stripe_payment_intent_id) {
    try {
      const existing = await getStripe().paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
      );
      const pm =
        typeof existing.payment_method === "string"
          ? existing.payment_method
          : existing.payment_method?.id;
      if (pm) paymentMethodId = pm;
      if (
        existing.status === "requires_capture" ||
        existing.status === "succeeded"
      ) {
        await admin
          .from("bookings")
          .update({
            payment_authorized_at: new Date().toISOString(),
            payment_preauth_failed_at: null,
            payment_preauth_failure_reason: null,
            payment_status:
              existing.status === "succeeded" ? "released" : "held",
            stripe_payment_method_id: paymentMethodId,
          })
          .eq("id", bookingId);
        if (existing.status === "requires_capture") {
          await scheduleNextDayCapture(bookingId).catch(() => undefined);
        }
        return { authorized: true, intentId: existing.id };
      }
      // Cancel a stale non-held intent so the next attempt can create a fresh one.
      if (
        existing.status === "requires_payment_method" ||
        existing.status === "requires_confirmation" ||
        existing.status === "canceled"
      ) {
        try {
          if (existing.status !== "canceled") {
            await getStripe().paymentIntents.cancel(existing.id);
          }
        } catch {
          // Continue with a new intent.
        }
      }
    } catch {
      // Fall through to create a fresh intent.
    }
  }

  if (!paymentMethodId || !profile?.stripe_customer_id) {
    const reason = "No saved payment method on this booking.";
    if (!deferFailure) {
      await markPreauthFailure(bookingId, booking.customer_id, reason);
    }
    return { authorized: false, reason };
  }

  const stripe = getStripe();
  const attemptNumber = Math.max(1, options?.attemptNumber ?? 1);
  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount,
        capture_method: "manual",
        confirm: true,
        currency: "gbp",
        customer: profile.stripe_customer_id,
        metadata: {
          attempt_number: String(attemptNumber),
          booking_id: bookingId,
          supabase_user_id: booking.customer_id,
        },
        off_session: true,
        payment_method: paymentMethodId,
      },
      {
        idempotencyKey: `preauth_${bookingId}_${attemptNumber}_${amount}`.slice(
          0,
          255,
        ),
      },
    );

    if (intent.status === "requires_action") {
      const reason =
        "Your bank needs extra confirmation before we can hold the payment.";
      await admin
        .from("bookings")
        .update({ stripe_payment_intent_id: intent.id })
        .eq("id", bookingId);
      try {
        await stripe.paymentIntents.cancel(intent.id);
      } catch {
        // Continue, caller decides cancel vs retry.
      }
      if (!deferFailure) {
        await markPreauthFailure(bookingId, booking.customer_id, reason, {
          intentId: intent.id,
        });
      }
      return {
        authorized: false,
        declineCode: "authentication_required",
        intentId: intent.id,
        reason,
        requiresAction: true,
      };
    }

    if (
      intent.status !== "requires_capture" &&
      intent.status !== "succeeded"
    ) {
      const reason = `Pre-authorisation ended in status ${intent.status}.`;
      if (!deferFailure) {
        await markPreauthFailure(bookingId, booking.customer_id, reason, {
          intentId: intent.id,
        });
      } else {
        await admin
          .from("bookings")
          .update({ stripe_payment_intent_id: intent.id })
          .eq("id", bookingId);
      }
      return { authorized: false, intentId: intent.id, reason };
    }

    await admin
      .from("bookings")
      .update({
        payment_authorized_at: new Date().toISOString(),
        payment_preauth_failed_at: null,
        payment_preauth_failure_reason: null,
        payment_status: intent.status === "succeeded" ? "released" : "held",
        stripe_payment_intent_id: intent.id,
        stripe_payment_method_id: paymentMethodId,
      })
      .eq("id", bookingId);

    if (intent.status === "requires_capture") {
      await scheduleNextDayCapture(bookingId).catch(() => undefined);
    }

    return { authorized: true, intentId: intent.id };
  } catch (error) {
    const stripeError =
      error && typeof error === "object" && "code" in error
        ? (error as { code?: string; decline_code?: string; message?: string })
        : null;
    const reason =
      stripeError?.message ||
      (error instanceof Error
        ? error.message
        : "Card pre-authorisation failed.");
    const declineCode =
      stripeError?.decline_code || stripeError?.code || undefined;
    if (!deferFailure) {
      await markPreauthFailure(bookingId, booking.customer_id, reason);
    }
    return { authorized: false, declineCode, reason };
  }
}

/**
 * Pre-auth when a cleaner is assigned and the visit is inside the
 * auth-open window (default T−48h). Awaiting-payment bookings use the
 * retry orchestrator so soft declines do not cancel immediately.
 */
export async function maybeAuthorizeBookingIfDue(bookingId: string) {
  const settings = await getPaymentTimingSettings();
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,payment_status,status,cleaner_id,scheduled_date,scheduled_start_time,stripe_payment_method_id",
    )
    .eq("id", bookingId)
    .maybeSingle();

  if (!booking) return { authorized: false, reason: "Booking not found." };
  if (booking.payment_status !== "unpaid") {
    return { authorized: booking.payment_status === "held" };
  }
  if (!booking.cleaner_id) {
    return { authorized: false, reason: "No cleaner assigned." };
  }
  if (!PREAUTH_STATUSES.includes(booking.status as (typeof PREAUTH_STATUSES)[number])) {
    return { authorized: false, reason: "Cleaner not accepted." };
  }
  if (!booking.stripe_payment_method_id) {
    return { authorized: false, reason: "No payment method." };
  }

  if (booking.status === "awaiting_payment") {
    const { runAuthorizationAttempt } = await import(
      "@/lib/payments/preauth-flow"
    );
    return runAuthorizationAttempt(bookingId, { force: true });
  }

  const start = bookingStartUtc(
    booking.scheduled_date,
    String(booking.scheduled_start_time),
  );
  if (!start) {
    return { authorized: false, reason: "Invalid schedule." };
  }

  const hoursUntil =
    (start.getTime() - Date.now()) / (1000 * 60 * 60);
  const openHours = settings.payment_auth_open_hours_before;
  if (hoursUntil > openHours) {
    return {
      authorized: false,
      reason: `Pre-auth opens ${openHours}h before the visit.`,
    };
  }

  return authorizeBookingPayment(bookingId);
}

/**
 * UK capture time on the calendar day after the visit.
 * Payment does not depend on cleaner check-in/out; checkout may still mark the
 * visit complete for ops, but the charge is tied to the booked visit day.
 */
export async function captureTimeAfterVisit(
  scheduledDate: string,
  scheduledStartTime?: string | null,
) {
  const settings = await getPaymentTimingSettings();
  const startClock = String(scheduledStartTime ?? "12:00").slice(0, 5);
  const visit =
    bookingStartUtc(scheduledDate, startClock) ??
    new Date(`${scheduledDate}T12:00:00.000Z`);
  return nextDayCaptureAtUk({
    from: visit,
    hour: settings.payment_capture_hour_uk,
    minute: settings.payment_capture_minute_uk,
  });
}

/** Schedule next-day UK capture from the visit date (idempotent; keeps an earlier time). */
export async function scheduleNextDayCapture(bookingId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,payment_status,payment_capture_scheduled_for",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking || booking.payment_status !== "held") return null;

  const captureAt = await captureTimeAfterVisit(
    booking.scheduled_date,
    booking.scheduled_start_time,
  );
  const existingMs = booking.payment_capture_scheduled_for
    ? Date.parse(booking.payment_capture_scheduled_for)
    : NaN;
  if (Number.isFinite(existingMs) && existingMs <= captureAt.getTime()) {
    return new Date(existingMs);
  }

  await admin
    .from("bookings")
    .update({
      payment_capture_scheduled_for: captureAt.toISOString(),
    })
    .eq("id", bookingId)
    .eq("payment_status", "held");
  return captureAt;
}

/** Cron: held bookings that never got a capture time (legacy / race) get one. */
export async function scheduleMissingCapturesForHeldBookings(limit = 50) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select("id")
    .eq("payment_status", "held")
    .is("payment_capture_scheduled_for", null)
    .neq("status", "cancelled")
    .limit(limit);

  let scheduled = 0;
  for (const row of data ?? []) {
    const at = await scheduleNextDayCapture(row.id);
    if (at) scheduled += 1;
  }
  return { scheduled, scanned: data?.length ?? 0 };
}

/**
 * Cron safety net: pre-authorise confirmed/in-progress unpaid bookings
 * inside the auth-open window. Awaiting-payment retries are handled by
 * processDuePaymentAuthAttempts.
 */
export async function processDuePreauths(limit = 50) {
  const settings = await getPaymentTimingSettings();
  const admin = createAdminClient();
  const openHours = settings.payment_auth_open_hours_before;
  const horizonMs = openHours * 60 * 60 * 1000 + 60 * 60 * 1000;
  const horizonDate = new Date(Date.now() + horizonMs);
  const horizonDay = horizonDate.toISOString().slice(0, 10);

  const { data: bookings } = await admin
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,status,cleaner_id,stripe_payment_method_id",
    )
    .eq("payment_status", "unpaid")
    .in("status", ["confirmed", "cleaner_en_route", "in_progress"])
    .not("cleaner_id", "is", null)
    .not("stripe_payment_method_id", "is", null)
    .lte("scheduled_date", horizonDay)
    .gte("scheduled_date", new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10))
    .limit(limit);

  let authorized = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const booking of bookings ?? []) {
    const start = bookingStartUtc(
      booking.scheduled_date,
      String(booking.scheduled_start_time),
    );
    if (!start) {
      skipped += 1;
      continue;
    }
    const hoursUntil =
      (start.getTime() - Date.now()) / (1000 * 60 * 60);
    if (hoursUntil > openHours) {
      skipped += 1;
      continue;
    }
    const result = await authorizeBookingPayment(booking.id);
    if (result.authorized) authorized += 1;
    else if (result.reason) failures.push(booking.id);
    else skipped += 1;
  }

  return {
    authorized,
    failures: failures.length,
    scanned: bookings?.length ?? 0,
    skipped,
  };
}

/** Cron: capture held payments whose next-day schedule has arrived. */
export async function processDueCaptures(limit = 50) {
  const admin = createAdminClient();
  const nowIso = new Date().toISOString();
  const { data: bookings } = await admin
    .from("bookings")
    .select(
      "id,status,payment_status,payment_capture_paused_at,payment_write_off_at,stripe_payment_intent_id",
    )
    .eq("payment_status", "held")
    .not("payment_capture_scheduled_for", "is", null)
    .lte("payment_capture_scheduled_for", nowIso)
    .not("stripe_payment_intent_id", "is", null)
    .order("payment_capture_scheduled_for", { ascending: true })
    .limit(limit);

  let captured = 0;
  let skipped = 0;
  let awaitingVisit = 0;
  const failures: string[] = [];

  for (const booking of bookings ?? []) {
    // Open disputes pause capture without burning a retry (ADM-11.02).
    // Visits not yet delivered (no checkout, no-show, unmatched) are never
    // charged automatically (F01): they stay scheduled, so the charge runs
    // once the visit is completed, and the action centre flags them.
    const block = automaticCaptureBlock(booking);
    if (block) {
      skipped += 1;
      if (block === "visit_not_delivered") awaitingVisit += 1;
      continue;
    }
    try {
      await captureBookingPayment(booking.id, { automatic: true });
      captured += 1;
    } catch (error) {
      if (error instanceof CaptureBlockedError) {
        // Changed since the list was read: skip without counting a failure.
        skipped += 1;
        if (error.reason === "visit_not_delivered") awaitingVisit += 1;
        continue;
      }
      failures.push(booking.id);
      const reason = error instanceof Error ? error.message : "Capture failed";
      const { recordCaptureFailure } = await import(
        "@/lib/payments/capture-recovery"
      );
      // Up to three daily retries; action centre only after exhaustion.
      // Ops are not emailed per failure — the action item is the signal.
      await recordCaptureFailure(booking.id, reason);
    }
  }

  return {
    awaitingVisit,
    captured,
    failures: failures.length,
    scanned: bookings?.length ?? 0,
    skipped,
  };
}

/**
 * Soft-notify or cancel free of charge when a pre-clean card hold fails.
 * Confirmed / en-route visits are cancelled (WeCasa-style). In-progress visits
 * stay open so the clean is not interrupted mid-job; ops are alerted instead.
 */
export async function markPreauthFailure(
  bookingId: string,
  customerId: string,
  reason: string,
  options?: { intentId?: string },
) {
  const admin = createAdminClient();
  const failedAt = new Date().toISOString();
  const customerReason = customerFacingPreauthReason(reason);

  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,status,cleaner_id,customer_id,payment_status,amount_total,scheduled_date,scheduled_start_time,stripe_payment_intent_id,cancelled_at,auto_cancel_exempt",
    )
    .eq("id", bookingId)
    .maybeSingle();

  if (!booking || booking.cancelled_at || booking.status === "cancelled") {
    return { cancelled: false as const };
  }

  // Protected bookings are never cancelled automatically; admins follow up.
  const shouldCancel =
    !isAutoCancelProtected(booking) &&
    (CANCEL_ON_PREAUTH_FAIL_STATUSES as readonly string[]).includes(booking.status);

  if (!shouldCancel) {
    await admin
      .from("bookings")
      .update({
        payment_preauth_failed_at: failedAt,
        payment_preauth_failure_reason: reason,
        ...(options?.intentId
          ? { stripe_payment_intent_id: options.intentId }
          : {}),
      })
      .eq("id", bookingId);
    await notifyCustomerPaymentIssue(
      customerId,
      bookingId,
      "Payment needs attention",
      customerReason,
    );
    await alertAdmins(
      "payment_failed",
      "Payment failed while a clean was in progress",
      reason,
      { booking_id: bookingId },
    );
    return { cancelled: false as const };
  }

  const cleanerId = booking.cleaner_id as string | null;

  await admin
    .from("bookings")
    .update({
      ...cancellationWriteFields({
        cancelledBy: null,
        initiator: "system",
        reasonNote: PREAUTH_CANCEL_REASON,
        snapshot: freeCancellationSnapshot(Number(booking.amount_total ?? 0)),
        type: "payment_failure",
      }),
      cleaner_id: null,
      payment_preauth_failed_at: failedAt,
      payment_preauth_failure_reason: reason,
      payment_status:
        booking.payment_status === "held" ? "refunded" : booking.payment_status,
      ...(options?.intentId
        ? { stripe_payment_intent_id: options.intentId }
        : {}),
    })
    .eq("id", bookingId)
    .neq("status", "cancelled");
  await noteBookingInZoho(bookingId, "Cancelled: card payment failed", `The card hold could not be taken. ${reason}`);

  const intentId =
    options?.intentId ?? (booking.stripe_payment_intent_id as string | null);
  if (intentId) {
    try {
      await getStripe().paymentIntents.cancel(intentId);
    } catch {
      // Already cancelled / not cancellable.
    }
  }

  await admin
    .from("cleaner_job_responses")
    .update({
      expires_at: failedAt,
      response: "expired",
      responded_at: failedAt,
    })
    .eq("booking_id", bookingId)
    .is("responded_at", null);

  await notifyCustomerPaymentIssue(
    customerId,
    bookingId,
    "Booking cancelled: payment hold failed",
    PREAUTH_CANCEL_REASON,
  );

  const { data: customer } = await admin
    .from("profiles")
    .select("email")
    .eq("id", customerId)
    .maybeSingle();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  if (customer?.email) {
    await sendBrandedEmail({
      data: {
        appUrl,
        bookingId,
        bookingUrl: `${appUrl}/booking/${bookingId}`,
        reason: PREAUTH_CANCEL_REASON,
        scheduledDate: booking.scheduled_date,
        scheduledTime: String(booking.scheduled_start_time).slice(0, 5),
      },
      template: "customer.booking_cancelled",
      to: customer.email,
    });
  }

  if (cleanerId) {
    await createInAppNotification(
      cleanerId,
      "job_cancelled",
      "Job cancelled",
      "This visit was cancelled because the customer payment hold failed. No charge was taken.",
      { booking_id: bookingId },
    );
    await sendPushNotification(
      cleanerId,
      "Job cancelled",
      "This visit was cancelled because the customer payment hold failed.",
      { booking_id: bookingId },
    );
    const { data: cleaner } = await admin
      .from("profiles")
      .select("email,notification_preferences")
      .eq("id", cleanerId)
      .maybeSingle();
    const preferences = cleaner?.notification_preferences as
      | { email?: boolean }
      | null;
    if (cleaner?.email && preferences?.email !== false) {
      await sendBrandedEmail({
        data: {
          appUrl,
          bookingId,
          jobUrl: `${appUrl}/cleaner/jobs`,
          reason: "Customer payment hold failed. The visit was cancelled free of charge.",
          scheduledDate: booking.scheduled_date,
          scheduledTime: String(booking.scheduled_start_time).slice(0, 5),
        },
        template: "cleaner.job_cancelled",
        to: cleaner.email,
      });
    }
  }

  await alertAdmins(
    "payment_failed",
    "A booking was cancelled because the card could not be held",
    reason,
    { booking_id: bookingId },
  );

  return { cancelled: true as const };
}

function customerFacingPreauthReason(raw: string) {
  const lower = raw.toLowerCase();
  if (lower.includes("insufficient") || lower.includes("funds")) {
    return "Your card did not have enough available funds for the payment hold.";
  }
  if (
    lower.includes("authentication") ||
    lower.includes("requires_action") ||
    lower.includes("extra confirmation")
  ) {
    return "Your bank needs extra confirmation before we can hold the payment.";
  }
  if (
    lower.includes("expired") ||
    lower.includes("invalid") ||
    lower.includes("no saved payment")
  ) {
    return "We could not use the saved card for this booking.";
  }
  if (lower.includes("declined") || lower.includes("do_not_honor")) {
    return "Your bank declined the payment hold.";
  }
  return "We could not place a payment hold on your saved card.";
}

async function notifyCustomerPaymentIssue(
  customerId: string,
  bookingId: string,
  title: string,
  body: string,
) {
  await createInAppNotification(
    customerId,
    "payment_failed",
    title,
    body,
    { booking_id: bookingId },
  );
  await sendPushNotification(customerId, title, body, {
    booking_id: bookingId,
  });
}

/**
 * Cron: visits the customer never confirmed are completed automatically
 * 48 hours after the cleaner checked out (payment is captured separately,
 * the day after the clean).
 */
export async function autoCompleteFinishedVisits(limit = 100) {
  const admin = createAdminClient();
  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  const { data } = await admin
    .from("bookings")
    .update({ status: "completed" })
    .eq("status", "awaiting_customer_confirmation")
    .not("cleaner_marked_complete_at", "is", null)
    .lte("cleaner_marked_complete_at", cutoff)
    .select("id")
    .limit(limit);
  for (const row of data ?? []) {
    await noteBookingInZoho(row.id as string, "Completed", "Marked complete automatically 48 hours after the cleaner finished.");
  }
  return { completed: data?.length ?? 0 };
}
