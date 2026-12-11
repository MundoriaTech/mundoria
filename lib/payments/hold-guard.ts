import { upsertActionItem } from "@/lib/admin/action-items";
import { alertAdmins } from "@/lib/notifications/admin";
import {
  createInAppNotification,
  sendPushNotification,
} from "@/lib/notifications/send";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

/**
 * Stripe uncaptured card holds typically expire after ~7 days. Capture is
 * scheduled for the day after the booked visit (not gated on check-in/out).
 * We still alert on ageing holds, chase missing checkouts for ops evidence,
 * and sync Mundoria when Stripe releases a hold.
 */

export const HOLD_ALERT_AFTER_DAYS = 5;
export const CHECKOUT_OVERDUE_AFTER_HOURS = 4;
export const HOLD_EXPIRED_REASON =
  "Card hold expired before capture (Stripe released the money back to the customer).";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const ACTIVE_VISIT_STATUSES = [
  "confirmed",
  "cleaner_en_route",
  "in_progress",
  "awaiting_customer_confirmation",
] as const;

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

export function isCheckoutOverdue({
  cleanerMarkedCompleteAt,
  now = Date.now(),
  scheduledDate,
  scheduledStartTime,
}: {
  cleanerMarkedCompleteAt: string | null | undefined;
  now?: number;
  scheduledDate: string;
  scheduledStartTime: string;
}) {
  if (cleanerMarkedCompleteAt) return false;
  const start = bookingStartUtc(scheduledDate, String(scheduledStartTime).slice(0, 5));
  if (!start) return false;
  return now >= start.getTime() + CHECKOUT_OVERDUE_AFTER_HOURS * HOUR_MS;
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
    title: "Card hold expired — money returned to customer",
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

/** One-shot cleaner chase when checkout is overdue (idempotent via matching_decisions). */
export async function chaseOverdueCheckout(bookingId: string) {
  const admin = createAdminClient();
  const { data: sent } = await admin
    .from("matching_decisions")
    .select("id")
    .eq("booking_id", bookingId)
    .eq("decision", "checkout_overdue_alert")
    .limit(1);
  if (sent?.length) return { alerted: false as const };

  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,cleaner_id,customer_id,scheduled_date,scheduled_start_time,cleaner:profiles!bookings_cleaner_id_fkey(full_name)",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking?.cleaner_id) return { alerted: false as const };

  await admin.from("matching_decisions").insert({
    booking_id: bookingId,
    cleaner_id: booking.cleaner_id,
    decision: "checkout_overdue_alert",
    reasons: {
      note: "Visit start passed without cleaner checkout.",
    },
  });

  const cleaner = booking.cleaner as { full_name?: string | null } | null;
  await createInAppNotification(
    booking.cleaner_id,
    "job_reminder",
    "Please check out of your Mundoria visit",
    "Your visit time has passed and checkout is still missing. Check out in the app so the visit is marked finished.",
    { booking_id: bookingId },
  ).catch(() => undefined);
  await sendPushNotification(
    booking.cleaner_id,
    "Please check out",
    "Your Mundoria visit still needs checkout so the job is marked finished.",
    { booking_id: bookingId },
  ).catch(() => undefined);

  await alertAdmins(
    "payment_failed",
    "Cleaner checkout overdue",
    `${cleaner?.full_name ?? "A cleaner"} has not checked out of a visit that should already be finished. Payment still runs the day after the booked visit; checkout is needed for completion records.`,
    { booking_id: bookingId },
  );

  return { alerted: true as const };
}

/** Cron: chase visits past start with no checkout, while a card hold is still live. */
export async function processCheckoutOverdueChases(limit = 40) {
  const admin = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - DAY_MS).toISOString().slice(0, 10);

  const { data: rows } = await admin
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,cleaner_marked_complete_at,payment_status,status",
    )
    .eq("payment_status", "held")
    .in("status", [...ACTIVE_VISIT_STATUSES])
    .is("cleaner_marked_complete_at", null)
    .gte("scheduled_date", yesterday)
    .lte("scheduled_date", today)
    .limit(limit);

  let alerted = 0;
  for (const booking of rows ?? []) {
    if (
      !isCheckoutOverdue({
        cleanerMarkedCompleteAt: booking.cleaner_marked_complete_at,
        scheduledDate: booking.scheduled_date,
        scheduledStartTime: String(booking.scheduled_start_time),
      })
    ) {
      continue;
    }
    const result = await chaseOverdueCheckout(booking.id);
    if (result.alerted) alerted += 1;
  }
  return { alerted, scanned: rows?.length ?? 0 };
}
