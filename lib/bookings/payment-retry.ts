import * as Sentry from "@sentry/nextjs";

import { reinstateCancelledBooking } from "@/lib/bookings/reinstate";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { checkManualAssignment } from "@/lib/matching/assignment-checks";
import { filterCleanersForBooking } from "@/lib/matching/seed-accounts";
import { alertAdmins } from "@/lib/notifications/admin";
import { createInAppNotification } from "@/lib/notifications/send";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Retrying payment on a booking cancelled because its card hold failed.
 *
 * - Admin (reinstate panel): picks one of the customer's saved cards; we
 *   place the hold off-session and reinstate only if it succeeds.
 * - Customer (restore link): picks a saved card or adds one and approves the
 *   hold on-session (so their bank can ask for extra confirmation); the
 *   booking is restored when the hold is in place.
 *
 * A card hold lasts 7 days, so a visit more than 6 days out just gets the
 * new card and the normal hold schedule instead.
 */

type Admin = ReturnType<typeof createAdminClient>;

export const ADMIN_RETRY_LIMIT = 3;
export const CUSTOMER_RETRY_LIMIT = 5;
const HOLD_MAX_DAYS_AHEAD = 6;
/** A customer can restore up to this close to the visit (a cleaner still needs time). */
export const CUSTOMER_MIN_HOURS_AHEAD = 3;

const SELECT =
  "id,customer_id,status,payment_status,payment_preauth_failed_at,amount_total,scheduled_date,scheduled_start_time,is_recurring,service_type,estimated_duration_hours,customer:profiles!bookings_customer_id_fkey(stripe_customer_id,email,full_name)";

export type RetryBooking = {
  amount_total: number | null;
  customer: { email: string | null; full_name: string | null; stripe_customer_id: string | null } | null;
  customer_id: string;
  estimated_duration_hours: number | null;
  id: string;
  is_recurring: boolean | null;
  payment_preauth_failed_at: string | null;
  payment_status: string;
  scheduled_date: string;
  scheduled_start_time: string;
  service_type: string;
  status: string;
};

export type SavedCard = { brand: string; expMonth: number; expYear: number; id: string; last4: string };

export async function loadRetryBooking(admin: Admin, bookingId: string): Promise<RetryBooking | null> {
  const { data } = await admin.from("bookings").select(SELECT).eq("id", bookingId).maybeSingle();
  if (!data) return null;
  const customer = Array.isArray(data.customer) ? data.customer[0] : data.customer;
  return { ...(data as unknown as RetryBooking), customer: customer ?? null };
}

/** Cancelled because the card hold failed, and nothing was taken. */
export function isPaymentFailureCancellation(booking: Pick<RetryBooking, "payment_preauth_failed_at" | "payment_status" | "status">) {
  return booking.status === "cancelled" && booking.payment_status === "unpaid" && Boolean(booking.payment_preauth_failed_at);
}

function visitStart(booking: Pick<RetryBooking, "scheduled_date" | "scheduled_start_time">, newDate?: string | null, newTime?: string | null) {
  return bookingStartUtc(newDate ?? booking.scheduled_date, newTime ?? String(booking.scheduled_start_time).slice(0, 5));
}

async function attemptsBy(admin: Admin, bookingId: string, actorType: "admin" | "customer") {
  const { count } = await admin
    .from("booking_payment_retries")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .eq("actor_type", actorType)
    .in("outcome", actorType === "admin" ? ["held", "declined", "needs_customer", "error"] : ["started"]);
  return count ?? 0;
}

async function recordRetry(
  admin: Admin,
  row: {
    actorId: string | null;
    actorType: "admin" | "customer";
    bookingId: string;
    declineCode?: string | null;
    intentId?: string | null;
    message?: string | null;
    note?: string | null;
    outcome: "held" | "card_updated" | "declined" | "needs_customer" | "started" | "error";
    paymentMethodId?: string | null;
  },
) {
  await admin.from("booking_payment_retries").insert({
    actor_id: row.actorId,
    actor_type: row.actorType,
    booking_id: row.bookingId,
    decline_code: row.declineCode ?? null,
    message: row.message ?? null,
    note: row.note ?? null,
    outcome: row.outcome,
    stripe_payment_intent_id: row.intentId ?? null,
    stripe_payment_method_id: row.paymentMethodId ?? null,
  });
}

/** Plain-English reason for a decline, safe to show admins and customers. */
export function declineMessage(code: string | null | undefined) {
  switch (code) {
    case "insufficient_funds":
      return "The bank declined it: there isn't enough money in the account.";
    case "expired_card":
      return "The card has expired.";
    case "incorrect_cvc":
    case "incorrect_number":
      return "The card details are incorrect.";
    case "lost_card":
    case "stolen_card":
    case "pickup_card":
      return "The bank has blocked this card.";
    case "card_velocity_exceeded":
    case "withdrawal_count_limit_exceeded":
      return "The card has hit a spending limit.";
    case "authentication_required":
      return "The bank wants the customer to approve this payment themselves.";
    default:
      return "The bank declined it without giving a reason. The customer should contact their bank or use another card.";
  }
}

export async function savedCards(stripeCustomerId: string | null | undefined): Promise<SavedCard[]> {
  if (!stripeCustomerId) return [];
  const methods = await getStripe().paymentMethods.list({ customer: stripeCustomerId, limit: 10, type: "card" });
  return methods.data
    .filter((method) => method.card)
    .map((method) => ({
      brand: method.card!.brand,
      expMonth: method.card!.exp_month,
      expYear: method.card!.exp_year,
      id: method.id,
      last4: method.card!.last4,
    }));
}

export function restoreUrl(bookingId: string) {
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk").replace(/\/$/, "");
  return `${base}/booking/${bookingId}/restore`;
}

/** Whether the customer can restore this booking themselves right now. */
export async function assessCustomerRestore(admin: Admin, booking: RetryBooking | null, customerId: string) {
  if (!booking || booking.customer_id !== customerId) return { eligible: false, reason: "Booking not found." };
  if (!isPaymentFailureCancellation(booking)) {
    return { eligible: false, reason: booking.status === "cancelled" ? "This booking can't be restored online. Please book again." : "This booking is already active." };
  }
  const start = visitStart(booking);
  if (!start || start.getTime() < Date.now() + CUSTOMER_MIN_HOURS_AHEAD * 3600_000) {
    return { eligible: false, reason: "It's too close to the visit to restore it online. Please book a new time." };
  }
  if ((await attemptsBy(admin, booking.id, "customer")) >= CUSTOMER_RETRY_LIMIT) {
    return { eligible: false, reason: "We couldn't take payment after several tries. Please contact us and we'll help." };
  }
  return { eligible: true, reason: null as string | null };
}

/** Admin: try the hold again on a saved card; reinstate only if it works. */
export async function adminRetryPayment(input: {
  adminId: string;
  assignCleanerId?: string | null;
  bookingId: string;
  newDate?: string | null;
  newTime?: string | null;
  note: string;
  paymentMethodId: string;
}): Promise<
  | { outcome: "held" | "card_updated"; reinstated: Array<{ date: string; id: string }> }
  | { declineCode: string | null; outcome: "declined" | "needs_customer"; reason: string }
> {
  const admin = createAdminClient();
  const booking = await loadRetryBooking(admin, input.bookingId);
  if (!booking) throw new Error("Booking not found.");
  if (!isPaymentFailureCancellation(booking)) {
    throw new Error("Payment retry is only for bookings cancelled because the card hold failed.");
  }
  if ((await attemptsBy(admin, booking.id, "admin")) >= ADMIN_RETRY_LIMIT) {
    throw new Error(`Payment has been retried ${ADMIN_RETRY_LIMIT} times already. Send the customer the restore link so they can approve it themselves.`);
  }
  const stripeCustomerId = booking.customer?.stripe_customer_id;
  const cards = await savedCards(stripeCustomerId);
  if (!stripeCustomerId || !cards.some((card) => card.id === input.paymentMethodId)) {
    throw new Error("That card isn't saved on this customer's account.");
  }
  const start = visitStart(booking, input.newDate, input.newTime);
  if (!start || start.getTime() <= Date.now()) {
    throw new Error("Choose a visit date and time in the future.");
  }
  const amount = Number(booking.amount_total ?? 0);
  if (amount < 100) throw new Error("This booking has no valid amount.");

  const reinstateArgs = {
    admin,
    assignCleanerId: input.assignCleanerId ?? null,
    bookingId: booking.id,
    newDate: input.newDate ?? null,
    newTime: input.newTime ?? null,
    scope: "visit" as const,
  };

  // Too far out for a 7-day hold: switch to the new card, hold on schedule.
  if (start.getTime() > Date.now() + HOLD_MAX_DAYS_AHEAD * 86400_000) {
    const result = await reinstateCancelledBooking({
      ...reinstateArgs,
      payment: { held: false, intentId: null, paymentMethodId: input.paymentMethodId },
    });
    await recordRetry(admin, { actorId: input.adminId, actorType: "admin", bookingId: booking.id, note: input.note, outcome: "card_updated", paymentMethodId: input.paymentMethodId });
    return { outcome: "card_updated", reinstated: result.reinstated };
  }

  const attempt = (await attemptsBy(admin, booking.id, "admin")) + 1;
  const stripe = getStripe();
  let intentId: string | null = null;
  try {
    const intent = await stripe.paymentIntents.create(
      {
        amount,
        capture_method: "manual",
        confirm: true,
        currency: "gbp",
        customer: stripeCustomerId,
        metadata: { booking_id: booking.id, restore: "admin", supabase_user_id: booking.customer_id },
        off_session: true,
        payment_method: input.paymentMethodId,
      },
      { idempotencyKey: `retry_hold_${booking.id}_${attempt}_${input.paymentMethodId}_${amount}`.slice(0, 255) },
    );
    intentId = intent.id;
    if (intent.status === "requires_action") {
      await stripe.paymentIntents.cancel(intent.id).catch(() => undefined);
      await recordRetry(admin, { actorId: input.adminId, actorType: "admin", bookingId: booking.id, declineCode: "authentication_required", intentId, note: input.note, outcome: "needs_customer", paymentMethodId: input.paymentMethodId });
      return { declineCode: "authentication_required", outcome: "needs_customer", reason: declineMessage("authentication_required") };
    }
    if (intent.status !== "requires_capture") {
      await stripe.paymentIntents.cancel(intent.id).catch(() => undefined);
      await recordRetry(admin, { actorId: input.adminId, actorType: "admin", bookingId: booking.id, intentId, message: intent.status, note: input.note, outcome: "declined", paymentMethodId: input.paymentMethodId });
      return { declineCode: null, outcome: "declined", reason: declineMessage(null) };
    }
  } catch (error) {
    const stripeError = error as { code?: string; decline_code?: string; message?: string; payment_intent?: { id?: string } };
    const code = stripeError?.decline_code ?? stripeError?.code ?? null;
    await recordRetry(admin, {
      actorId: input.adminId,
      actorType: "admin",
      bookingId: booking.id,
      declineCode: code,
      intentId: stripeError?.payment_intent?.id ?? null,
      message: stripeError?.message ?? null,
      note: input.note,
      outcome: code === "authentication_required" ? "needs_customer" : "declined",
      paymentMethodId: input.paymentMethodId,
    });
    return {
      declineCode: code,
      outcome: code === "authentication_required" ? "needs_customer" : "declined",
      reason: declineMessage(code),
    };
  }

  // The hold is in place: bring the booking back. If that fails, let the money go.
  try {
    const result = await reinstateCancelledBooking({
      ...reinstateArgs,
      payment: { held: true, intentId, paymentMethodId: input.paymentMethodId },
    });
    await recordRetry(admin, { actorId: input.adminId, actorType: "admin", bookingId: booking.id, intentId, note: input.note, outcome: "held", paymentMethodId: input.paymentMethodId });
    return { outcome: "held", reinstated: result.reinstated };
  } catch (error) {
    if (intentId) await stripe.paymentIntents.cancel(intentId).catch(() => undefined);
    await recordRetry(admin, { actorId: input.adminId, actorType: "admin", bookingId: booking.id, intentId, message: error instanceof Error ? error.message : "Reinstate failed", note: input.note, outcome: "error", paymentMethodId: input.paymentMethodId });
    throw new Error(`The payment went through but the booking couldn't be brought back, so the hold was released. ${error instanceof Error ? error.message : ""}`.trim());
  }
}

/** Customer: start a hold they approve in the browser (saved card or a new one). */
export async function startCustomerRestore(input: { bookingId: string; customerId: string; paymentMethodId?: string | null }) {
  const admin = createAdminClient();
  const booking = await loadRetryBooking(admin, input.bookingId);
  const check = await assessCustomerRestore(admin, booking, input.customerId);
  if (!check.eligible || !booking) throw new Error(check.reason ?? "This booking can't be restored.");
  const stripeCustomerId = booking.customer?.stripe_customer_id;
  if (!stripeCustomerId) throw new Error("We couldn't find your payment details. Please contact us.");
  if (input.paymentMethodId) {
    const cards = await savedCards(stripeCustomerId);
    if (!cards.some((card) => card.id === input.paymentMethodId)) throw new Error("That card isn't saved on your account.");
  }

  const stripe = getStripe();
  // Tidy up earlier unfinished attempts so only one can ever be approved.
  const { data: previous } = await admin
    .from("booking_payment_retries")
    .select("stripe_payment_intent_id")
    .eq("booking_id", booking.id)
    .eq("outcome", "started")
    .not("stripe_payment_intent_id", "is", null);
  for (const row of previous ?? []) {
    const id = row.stripe_payment_intent_id as string;
    const existing = await stripe.paymentIntents.retrieve(id).catch(() => null);
    if (existing && ["requires_payment_method", "requires_confirmation", "requires_action"].includes(existing.status)) {
      await stripe.paymentIntents.cancel(id).catch(() => undefined);
    }
  }

  const intent = await stripe.paymentIntents.create({
    amount: Number(booking.amount_total ?? 0),
    capture_method: "manual",
    currency: "gbp",
    customer: stripeCustomerId,
    metadata: { booking_id: booking.id, restore: "customer", supabase_user_id: booking.customer_id },
    payment_method_types: ["card"],
    // Keep a new card for future bookings.
    setup_future_usage: "off_session",
    ...(input.paymentMethodId ? { payment_method: input.paymentMethodId } : {}),
  });
  await recordRetry(admin, { actorId: input.customerId, actorType: "customer", bookingId: booking.id, intentId: intent.id, outcome: "started", paymentMethodId: input.paymentMethodId ?? null });
  return { amount: intent.amount, clientSecret: intent.client_secret!, intentId: intent.id };
}

/** The cleaner who had accepted this visit, if they can still take it. */
async function previousCleaner(admin: Admin, booking: RetryBooking) {
  const { data } = await admin
    .from("cleaner_job_responses")
    .select("cleaner_id")
    .eq("booking_id", booking.id)
    .eq("response", "accepted")
    .order("responded_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const cleanerId = (data?.cleaner_id as string | undefined) ?? null;
  if (!cleanerId) return null;
  const allowed = await filterCleanersForBooking(admin, booking.id, [cleanerId]).catch(() => []);
  if (!allowed.length) return null;
  const check = await checkManualAssignment(
    admin,
    {
      estimated_duration_hours: booking.estimated_duration_hours,
      id: booking.id,
      scheduled_date: booking.scheduled_date,
      scheduled_start_time: String(booking.scheduled_start_time),
      service_type: booking.service_type,
    },
    cleanerId,
  ).catch(() => null);
  return check && !check.blockers.length ? cleanerId : null;
}

/**
 * Finish a customer restore once their hold is in place (called by the
 * restore page and, as a safety net, by the Stripe webhook). Idempotent.
 */
export async function completeCustomerRestore(input: { bookingId: string; customerId?: string | null; intentId: string }) {
  const admin = createAdminClient();
  const stripe = getStripe();
  const intent = await stripe.paymentIntents.retrieve(input.intentId);
  if (intent.metadata?.booking_id !== input.bookingId || intent.metadata?.restore !== "customer") {
    throw new Error("That payment doesn't belong to this booking.");
  }
  if (input.customerId && intent.metadata?.supabase_user_id !== input.customerId) {
    throw new Error("That payment doesn't belong to this booking.");
  }
  const booking = await loadRetryBooking(admin, input.bookingId);
  if (!booking) throw new Error("Booking not found.");

  // Already done (page and webhook can both arrive).
  const { data: current } = await admin.from("bookings").select("status,stripe_payment_intent_id").eq("id", booking.id).maybeSingle();
  if (current?.stripe_payment_intent_id === intent.id && current.status !== "cancelled") {
    return { alreadyDone: true };
  }
  if (intent.status !== "requires_capture") {
    throw new Error("Your payment hasn't gone through yet.");
  }
  if (!isPaymentFailureCancellation(booking) || intent.amount !== Number(booking.amount_total ?? 0)) {
    await stripe.paymentIntents.cancel(intent.id).catch(() => undefined);
    throw new Error("This booking can no longer be restored, so we've released the payment hold.");
  }

  const paymentMethodId = typeof intent.payment_method === "string" ? intent.payment_method : intent.payment_method?.id ?? "";
  try {
    const cleanerId = await previousCleaner(admin, booking);
    const result = await reinstateCancelledBooking({
      admin,
      assignCleanerId: cleanerId,
      bookingId: booking.id,
      payment: { held: true, intentId: intent.id, paymentMethodId },
      scope: "visit",
    });
    await recordRetry(admin, { actorId: booking.customer_id, actorType: "customer", bookingId: booking.id, intentId: intent.id, outcome: "held", paymentMethodId });
    // Push only: admins see it without another email.
    await alertAdmins(
      "booking_restored_by_customer",
      "Customer restored a cancelled booking",
      `${booking.customer?.full_name ?? "A customer"} paid and restored their booking for ${booking.scheduled_date}. ${cleanerId ? "It was offered to the same cleaner." : "It's back in matching."}`,
      { actionUrl: `/admin/booking/${booking.id}`, booking_id: booking.id },
      { email: "none" },
    ).catch(() => undefined);
    return { alreadyDone: false, reinstated: result.reinstated };
  } catch (error) {
    await stripe.paymentIntents.cancel(intent.id).catch(() => undefined);
    await recordRetry(admin, { actorId: booking.customer_id, actorType: "customer", bookingId: booking.id, intentId: intent.id, message: error instanceof Error ? error.message : "Restore failed", outcome: "error", paymentMethodId });
    Sentry.captureException(error);
    throw new Error("We couldn't restore the booking, so we've released the payment hold. Please contact us.");
  }
}

/** Admin: email the customer the restore link. */
export async function sendRestoreLink(input: { adminId: string; bookingId: string }) {
  const admin = createAdminClient();
  const booking = await loadRetryBooking(admin, input.bookingId);
  if (!booking) throw new Error("Booking not found.");
  const check = await assessCustomerRestore(admin, booking, booking.customer_id);
  if (!check.eligible) throw new Error(check.reason ?? "This booking can't be restored online.");
  const url = restoreUrl(booking.id);
  await createInAppNotification(
    booking.customer_id,
    "payment_failed",
    "Restore your booking",
    "Your booking can still go ahead. Update your card to restore it.",
    { booking_id: booking.id, url },
  );
  if (booking.customer?.email) {
    await sendBrandedEmail({
      data: {
        appUrl: (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, ""),
        bookingId: booking.id,
        fullName: booking.customer.full_name,
        restoreUrl: url,
        scheduledDate: booking.scheduled_date,
        scheduledTime: String(booking.scheduled_start_time).slice(0, 5),
      },
      template: "customer.booking_restore_link",
      to: booking.customer.email,
    });
  }
  return { sent: Boolean(booking.customer?.email) };
}
