import { sendBrandedEmail } from "@/lib/email/send-email";
import {
  getPaymentTimingSettings,
} from "@/lib/payments/lifecycle";
import { nextDayCaptureAtUk } from "@/lib/payments/uk-schedule";
import { createAdminClient } from "@/lib/supabase/admin";
import { customerPaymentMethodTypes, getStripe } from "@/lib/stripe/server";

/** Daily capture retries before the action-centre item is raised (ADM-11.02). */
export const MAX_CAPTURE_ATTEMPTS = 3;

function appUrl() {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    "https://www.mundoria.co.uk"
  );
}

function pounds(pence: number) {
  return `£${(pence / 100).toFixed(2)}`;
}

/**
 * Record a failed post-clean capture: schedule the next UK capture day while
 * attempts remain, email the customer once, and only leave the booking without
 * a schedule (so the action centre can pick it up) after the third failure.
 * Dispute-paused bookings must not call this — the cron skips them first.
 */
export async function recordCaptureFailure(
  bookingId: string,
  reason: string,
): Promise<{ attempt: number; exhausted: boolean; nextAttemptAt: string | null }> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,amount_total,payment_capture_attempt_count,payment_capture_customer_notified_at,payment_capture_paused_at,payment_write_off_at,scheduled_date,scheduled_start_time,stripe_payment_intent_id",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  if (booking.payment_write_off_at) {
    return { attempt: Number(booking.payment_capture_attempt_count ?? 0), exhausted: true, nextAttemptAt: null };
  }
  if (booking.payment_capture_paused_at) {
    throw new Error("Capture is paused while a dispute is open.");
  }

  const attempt = Number(booking.payment_capture_attempt_count ?? 0) + 1;
  const exhausted = attempt >= MAX_CAPTURE_ATTEMPTS;
  let nextAttemptAt: string | null = null;

  if (!exhausted) {
    const settings = await getPaymentTimingSettings();
    nextAttemptAt = nextDayCaptureAtUk({
      hour: settings.payment_capture_hour_uk,
      minute: settings.payment_capture_minute_uk,
    }).toISOString();
  }

  await admin
    .from("bookings")
    .update({
      payment_capture_attempt_count: attempt,
      payment_capture_failed_at: new Date().toISOString(),
      payment_capture_failure_reason: reason,
      payment_capture_scheduled_for: nextAttemptAt,
    })
    .eq("id", bookingId);

  // First failure only: email the customer (keep the hold so daily retries
  // can still capture it). Finance can send a Checkout link later.
  if (attempt === 1 && !booking.payment_capture_customer_notified_at) {
    await notifyCustomerCaptureFailed(bookingId).catch(() => undefined);
  }

  return { attempt, exhausted, nextAttemptAt };
}

/** Soft notice on the first failed capture — does not cancel the card hold. */
export async function notifyCustomerCaptureFailed(bookingId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,amount_total,scheduled_date,scheduled_start_time,payment_capture_customer_notified_at",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  if (booking.payment_capture_customer_notified_at) return;

  const { data: profile } = await admin
    .from("profiles")
    .select("email,full_name")
    .eq("id", booking.customer_id)
    .maybeSingle();
  if (!profile?.email) return;

  const amount = Math.round(Number(booking.amount_total ?? 0));
  await emailRecoveryLink({
    amountPence: amount,
    bookingId,
    checkoutUrl: `${appUrl()}/booking/${bookingId}`,
    email: profile.email,
    fullName: profile.full_name,
    scheduledDate: booking.scheduled_date,
    scheduledTime: booking.scheduled_start_time,
  });
  await admin
    .from("bookings")
    .update({ payment_capture_customer_notified_at: new Date().toISOString() })
    .eq("id", bookingId);
}

/**
 * Create (or reuse) a Stripe Checkout recovery link and email the customer.
 * Used on the first automatic failure and from the payment console / action centre.
 */
export async function sendRecoveryPaymentLink(
  bookingId: string,
  options?: { reason?: string },
): Promise<{ checkoutUrl: string; sessionId: string }> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,amount_total,payment_status,payment_write_off_at,payment_capture_failed_at,scheduled_date,scheduled_start_time,stripe_payment_intent_id,stripe_recovery_checkout_session_id",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  if (booking.payment_write_off_at) {
    throw new Error("This booking has already been written off.");
  }
  if (booking.payment_status === "released" || booking.payment_status === "refunded") {
    throw new Error("This booking is already paid.");
  }

  const amount = Math.round(Number(booking.amount_total ?? 0));
  if (amount < 100) throw new Error("There is nothing left to collect.");

  const { data: profile } = await admin
    .from("profiles")
    .select("id,email,full_name,stripe_customer_id")
    .eq("id", booking.customer_id)
    .maybeSingle();
  if (!profile?.email) throw new Error("The customer has no email on file.");

  const stripe = getStripe();
  let customerId = profile.stripe_customer_id ?? null;
  if (!customerId) {
    const created = await stripe.customers.create({
      email: profile.email,
      metadata: { supabase_user_id: profile.id },
      name: profile.full_name ?? undefined,
    });
    customerId = created.id;
    await admin
      .from("profiles")
      .update({ stripe_customer_id: customerId })
      .eq("id", profile.id);
  }

  // Reuse an open recovery session when possible.
  if (booking.stripe_recovery_checkout_session_id) {
    try {
      const existing = await stripe.checkout.sessions.retrieve(
        booking.stripe_recovery_checkout_session_id,
      );
      if (
        existing.status === "open" &&
        typeof existing.url === "string" &&
        existing.url
      ) {
        await emailRecoveryLink({
          amountPence: amount,
          bookingId,
          checkoutUrl: existing.url,
          email: profile.email,
          fullName: profile.full_name,
          scheduledDate: booking.scheduled_date,
          scheduledTime: booking.scheduled_start_time,
        });
        await admin
          .from("bookings")
          .update({
            payment_capture_customer_notified_at: new Date().toISOString(),
          })
          .eq("id", bookingId);
        return { checkoutUrl: existing.url, sessionId: existing.id };
      }
    } catch {
      // Create a fresh session below.
    }
  }

  // Cancel a stuck hold so the recovery charge is the only open intent.
  if (booking.stripe_payment_intent_id) {
    try {
      const intent = await stripe.paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
      );
      if (
        intent.status === "requires_capture" ||
        intent.status === "requires_payment_method" ||
        intent.status === "requires_confirmation" ||
        intent.status === "requires_action"
      ) {
        await stripe.paymentIntents.cancel(intent.id);
      }
    } catch {
      // Continue — recovery checkout is still the path forward.
    }
  }

  const session = await stripe.checkout.sessions.create({
    cancel_url: `${appUrl()}/booking/${bookingId}`,
    customer: customerId,
    client_reference_id: bookingId,
    line_items: [
      {
        price_data: {
          currency: "gbp",
          product_data: {
            description: "Outstanding charge after your Mundoria clean.",
            name: "Mundoria cleaning",
          },
          unit_amount: amount,
        },
        quantity: 1,
      },
    ],
    metadata: {
      booking_id: bookingId,
      purpose: "capture_recovery",
      trigger: options?.reason ?? "manual",
    },
    mode: "payment",
    payment_intent_data: {
      metadata: {
        booking_id: bookingId,
        purpose: "capture_recovery",
      },
    },
    payment_method_types: customerPaymentMethodTypes() as ("card" | "link")[],
    success_url: `${appUrl()}/booking/${bookingId}?paid=1`,
  });

  if (!session.url) throw new Error("Stripe did not return a payment link.");

  await admin
    .from("bookings")
    .update({
      payment_capture_customer_notified_at: new Date().toISOString(),
      payment_status: "unpaid",
      stripe_payment_intent_id: null,
      stripe_recovery_checkout_session_id: session.id,
    })
    .eq("id", bookingId);

  await emailRecoveryLink({
    amountPence: amount,
    bookingId,
    checkoutUrl: session.url,
    email: profile.email,
    fullName: profile.full_name,
    scheduledDate: booking.scheduled_date,
    scheduledTime: booking.scheduled_start_time,
  });

  return { checkoutUrl: session.url, sessionId: session.id };
}

async function emailRecoveryLink(input: {
  amountPence: number;
  bookingId: string;
  checkoutUrl: string;
  email: string;
  fullName: string | null;
  scheduledDate: string | null;
  scheduledTime: string | null;
}) {
  await sendBrandedEmail({
    data: {
      amount: pounds(input.amountPence),
      appUrl: appUrl(),
      bookingId: input.bookingId,
      bookingUrl: `${appUrl()}/booking/${input.bookingId}`,
      fullName: input.fullName,
      paymentUrl: input.checkoutUrl,
      scheduledDate: input.scheduledDate,
      scheduledTime: String(input.scheduledTime ?? "").slice(0, 5),
    },
    template: "customer.payment_capture_failed",
    to: input.email,
  });
}

/**
 * Apply a successful recovery Checkout / PaymentIntent: mark the booking paid
 * and clear the failed-capture state so the action item auto-resolves.
 */
export async function markCaptureRecoveryPaid(input: {
  bookingId: string;
  paymentIntentId: string | null;
  sessionId?: string | null;
}) {
  const admin = createAdminClient();
  const patch: Record<string, unknown> = {
    payment_capture_attempt_count: 0,
    payment_capture_failed_at: null,
    payment_capture_failure_reason: null,
    payment_capture_scheduled_for: null,
    payment_captured_at: new Date().toISOString(),
    payment_status: "released",
    stripe_payment_intent_id: input.paymentIntentId,
    stripe_recovery_payment_intent_id: input.paymentIntentId,
  };
  if (input.sessionId) {
    patch.stripe_recovery_checkout_session_id = input.sessionId;
  }
  await admin
    .from("bookings")
    .update(patch)
    .eq("id", input.bookingId)
    .neq("payment_status", "released");
}

/**
 * Write off an uncollectable post-clean charge. Cancels any open hold and
 * clears the failed-capture flag so the action centre item resolves.
 */
export async function writeOffBookingPayment({
  actorId,
  bookingId,
  reason,
}: {
  actorId: string;
  bookingId: string;
  reason: string;
}): Promise<{ amountPence: number }> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,amount_total,payment_status,payment_write_off_at,payment_capture_failed_at,stripe_payment_intent_id,stripe_recovery_checkout_session_id",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  if (booking.payment_write_off_at) {
    throw new Error("This booking has already been written off.");
  }
  if (booking.payment_status === "released" || booking.payment_status === "refunded") {
    throw new Error("This booking is already paid — there is nothing to write off.");
  }
  if (
    booking.payment_status !== "held" &&
    !booking.payment_capture_failed_at &&
    booking.payment_status !== "unpaid"
  ) {
    throw new Error("Only failed or outstanding captures can be written off.");
  }

  const stripe = getStripe();
  if (booking.stripe_payment_intent_id) {
    try {
      const intent = await stripe.paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
      );
      if (
        ["requires_capture", "requires_payment_method", "requires_confirmation", "requires_action"].includes(
          intent.status,
        )
      ) {
        await stripe.paymentIntents.cancel(intent.id);
      }
    } catch {
      // The write-off still stands locally.
    }
  }
  if (booking.stripe_recovery_checkout_session_id) {
    try {
      await stripe.checkout.sessions.expire(
        booking.stripe_recovery_checkout_session_id,
      );
    } catch {
      // Ignore — session may already be complete or expired.
    }
  }

  const amountPence = Math.round(Number(booking.amount_total ?? 0));
  const { error } = await admin
    .from("bookings")
    .update({
      payment_capture_attempt_count: 0,
      payment_capture_failed_at: null,
      payment_capture_failure_reason: null,
      payment_capture_scheduled_for: null,
      payment_status: "unpaid",
      payment_write_off_at: new Date().toISOString(),
      payment_write_off_by: actorId,
      payment_write_off_pence: amountPence,
      payment_write_off_reason: reason,
      stripe_payment_intent_id: null,
      stripe_recovery_checkout_session_id: null,
    })
    .eq("id", bookingId);
  if (error) throw new Error(error.message);
  return { amountPence };
}
