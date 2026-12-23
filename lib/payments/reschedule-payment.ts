import { alertAdmins } from "@/lib/notifications/admin";
import { captureTimeAfterVisit } from "@/lib/payments/lifecycle";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// Audit F02: moving a visit moves its payment dates with it.
//
// - A card hold already taken: the charge moves to the day after the NEW
//   visit. If the hold would run out before then (Stripe releases uncaptured
//   holds after about 7 days), it is released now and taken again in the
//   normal window before the new date, when a cleaner accepts.
// - No hold yet: the old hold window and deadline are cleared; they are
//   worked out from the new date when a cleaner accepts.

/** Stripe keeps an uncaptured card hold for 7 days; leave a margin. */
export const HOLD_SAFE_MS = 6.5 * 24 * 60 * 60 * 1000;

export const CLEARED_AUTH_FIELDS = {
  payment_auth_attempt_count: 0,
  payment_auth_deadline_at: null,
  payment_auth_next_attempt_at: null,
  payment_auth_stop_retries: false,
  payment_auth_window_opens_at: null,
  payment_preauth_failed_at: null,
  payment_preauth_failure_reason: null,
} as const;

export type ReschedulePaymentAction =
  | { kind: "none" }
  | { kind: "clear_auth_window" }
  | { kind: "move_capture"; captureAt: Date }
  | { kind: "release_hold" };

export function reschedulePaymentAction(input: {
  paymentStatus: string;
  authorizedAt: string | null;
  captureAt: Date;
}): ReschedulePaymentAction {
  if (input.paymentStatus === "unpaid") return { kind: "clear_auth_window" };
  if (input.paymentStatus !== "held") return { kind: "none" };
  const authorized = input.authorizedAt ? Date.parse(input.authorizedAt) : NaN;
  if (Number.isFinite(authorized) && input.captureAt.getTime() - authorized > HOLD_SAFE_MS) {
    return { kind: "release_hold" };
  }
  return { captureAt: input.captureAt, kind: "move_capture" };
}

/** Call after the booking's new date and time are saved. */
export async function applyReschedulePayment(
  bookingId: string,
  admin: AdminClient = createAdminClient(),
) {
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,payment_status,payment_authorized_at,stripe_payment_intent_id",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return { kind: "none" } as ReschedulePaymentAction;

  const captureAt = await captureTimeAfterVisit(
    booking.scheduled_date as string,
    booking.scheduled_start_time as string | null,
  );
  const action = reschedulePaymentAction({
    authorizedAt: booking.payment_authorized_at as string | null,
    captureAt,
    paymentStatus: booking.payment_status as string,
  });

  if (action.kind === "clear_auth_window") {
    await admin
      .from("bookings")
      .update(CLEARED_AUTH_FIELDS)
      .eq("id", bookingId)
      .eq("payment_status", "unpaid");
  }

  if (action.kind === "move_capture") {
    await admin
      .from("bookings")
      .update({ payment_capture_scheduled_for: action.captureAt.toISOString() })
      .eq("id", bookingId)
      .eq("payment_status", "held");
  }

  if (action.kind === "release_hold") {
    const intentId = booking.stripe_payment_intent_id as string | null;
    // Mark it unpaid first, so Stripe's "hold cancelled" webhook isn't read
    // as an expired hold that needs chasing.
    const { data: released } = await admin
      .from("bookings")
      .update({
        ...CLEARED_AUTH_FIELDS,
        payment_authorized_at: null,
        payment_capture_scheduled_for: null,
        payment_status: "unpaid",
        stripe_payment_intent_id: null,
      })
      .eq("id", bookingId)
      .eq("payment_status", "held")
      .select("id")
      .maybeSingle();
    if (released && intentId) {
      try {
        await getStripe().paymentIntents.cancel(intentId);
      } catch (error) {
        await alertAdmins(
          "payment_failed",
          "A moved booking's old card hold could not be released",
          "The visit was moved too far ahead for its card hold to last, so the hold should have been released. Stripe refused. Release it by hand in Stripe so the customer isn't held twice.",
          {
            booking_id: bookingId,
            error: error instanceof Error ? error.message : String(error),
            payment_intent_id: intentId,
          },
        ).catch(() => undefined);
      }
    }
  }
  return action;
}
