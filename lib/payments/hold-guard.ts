import { upsertActionItem } from "@/lib/admin/action-items";
import { alertAdmins } from "@/lib/notifications/admin";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

/**
 * Stripe uncaptured card holds typically expire after ~7 days. Capture is
 * scheduled for the day after the booked visit (not gated on check-in/out).
 * We alert on ageing holds and sync Mundoria when Stripe releases a hold.
 */

export const HOLD_ALERT_AFTER_DAYS = 5;
export const HOLD_EXPIRED_REASON =
  "Card hold expired before capture (Stripe released the money back to the customer).";

const DAY_MS = 24 * 60 * 60 * 1000;

export function holdAgeDays(authorizedAt: string | null | undefined, now = Date.now()) {
  if (!authorizedAt) return 0;
  const at = Date.parse(authorizedAt);
  if (!Number.isFinite(at)) return 0;
  return (now - at) / DAY_MS;
}

export function isHoldNearingExpiry({
  authorizedAt,
  captureScheduledFor,
  now = Date.now(),
}: {
  authorizedAt: string | null | undefined;
  captureScheduledFor: string | null | undefined;
  now?: number;
}) {
  if (captureScheduledFor) return false;
  return holdAgeDays(authorizedAt, now) >= HOLD_ALERT_AFTER_DAYS;
}

/**
 * Mundoria still said "held" while Stripe had already cancelled the PI.
 * Mark unpaid so finance can re-charge, raise an action item, and alert ops.
 */
export async function syncCanceledHeldPaymentIntent(input: {
  bookingId?: string | null;
  cancellationReason?: string | null;
  intentId: string;
}) {
  const admin = createAdminClient();
  let query = admin
    .from("bookings")
    .select(
      "id,customer_id,cleaner_id,status,payment_status,amount_total,scheduled_date,scheduled_start_time,stripe_payment_intent_id,payment_capture_failed_at",
    )
    .eq("payment_status", "held");
  if (input.bookingId) query = query.eq("id", input.bookingId);
  else query = query.eq("stripe_payment_intent_id", input.intentId);

  const { data: booking } = await query.maybeSingle();
  if (!booking) return { synced: false as const };

  const failedAt = new Date().toISOString();
  const reason =
    input.cancellationReason === "automatic" || !input.cancellationReason
      ? HOLD_EXPIRED_REASON
      : `${HOLD_EXPIRED_REASON} (${input.cancellationReason})`;

  await admin
    .from("bookings")
    .update({
      payment_capture_attempt_count: 3,
      payment_capture_failed_at: failedAt,
      payment_capture_failure_reason: reason,
      payment_capture_scheduled_for: null,
      payment_status: "unpaid",
    })
    .eq("id", booking.id)
    .eq("payment_status", "held");

  await upsertActionItem({
    bookingId: booking.id,
    cleanerId: booking.cleaner_id,
    customerId: booking.customer_id,
    dedupeKey: `hold_expired:${booking.id}`,
    detail: `The £${(Number(booking.amount_total ?? 0) / 100).toFixed(2)} card hold for the visit on ${booking.scheduled_date} was released by Stripe before Mundoria charged it. Confirm whether the clean happened, then send a payment link or write the amount off.`,
    dueAt: null,
    priority: "urgent",
    title: "Card hold expired. Money returned to customer",
    type: "hold_expired",
  });

  await alertAdmins(
    "payment_failed",
    "A card hold expired before capture",
    reason,
    {
      booking_id: booking.id,
      payment_intent_id: input.intentId,
    },
  );

  await noteBookingInZoho(
    booking.id,
    "Card hold expired",
    reason,
  ).catch(() => undefined);

  return { synced: true as const, bookingId: booking.id as string };
}

/** Scan held bookings and sync any whose Stripe PaymentIntent is already canceled. */
export async function reconcileExpiredHolds(limit = 40) {
  const admin = createAdminClient();
  const { data: held } = await admin
    .from("bookings")
    .select("id,stripe_payment_intent_id")
    .eq("payment_status", "held")
    .not("stripe_payment_intent_id", "is", null)
    .order("payment_authorized_at", { ascending: true })
    .limit(limit);

  let synced = 0;
  const failures: string[] = [];
  const stripe = getStripe();

  for (const booking of held ?? []) {
    const intentId = booking.stripe_payment_intent_id as string;
    try {
      const intent = await stripe.paymentIntents.retrieve(intentId);
      if (intent.status !== "canceled") continue;
      const result = await syncCanceledHeldPaymentIntent({
        bookingId: booking.id,
        cancellationReason: intent.cancellation_reason ?? null,
        intentId,
      });
      if (result.synced) synced += 1;
    } catch (error) {
      failures.push(booking.id);
      console.error("reconcileExpiredHolds", booking.id, error);
    }
  }

  return { failures: failures.length, scanned: held?.length ?? 0, synced };
}
