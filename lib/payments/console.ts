import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";

/**
 * Admin payment console data (ADM-11.01): the whole money picture for
 * one booking in a single read — booking amounts, the ADM-04.01 payment
 * dimension, authorisation attempts, live Stripe intent/charge figures
 * (fees from the balance transaction), refund headroom, and the cleaner
 * payout linkage. Action availability is decided here so the panel and
 * the actions API agree on what is possible and why not.
 */

export interface PaymentActionAvailability {
  ok: boolean;
  reason?: string;
}

export interface BookingPaymentConsole {
  actions: {
    captureNow: PaymentActionAvailability;
    refund: PaymentActionAvailability & { maxRefundPence: number };
    releaseHold: PaymentActionAvailability;
    retryAuthorisation: PaymentActionAvailability;
    sendPaymentLink: PaymentActionAvailability;
    writeOff: PaymentActionAvailability;
  };
  amounts: {
    /** Authorised (held) amount, when a hold exists. */
    authorisedPence: number | null;
    capturedPence: number;
    cleanerPence: number;
    /** The booking's current charge. */
    currentPence: number;
    platformPence: number;
    refundedPence: number;
    /** Still to collect: current charge minus captured. */
    stillToCollectPence: number;
    stripeFeePence: number | null;
  };
  attempts: Array<{
    attemptedAt: string | null;
    attemptNumber: number;
    declineCode: string | null;
    errorMessage: string | null;
    outcome: string;
  }>;
  auth: {
    attemptsMax: number | null;
    attemptsUsed: number;
    captureAttemptsUsed: number;
    captureFailedAt: string | null;
    captureFailureReason: string | null;
    captureNextAttemptAt: string | null;
    deadlineAt: string | null;
    lastFailureReason: string | null;
    nextAttemptAt: string | null;
    preauthFailedAt: string | null;
    stopRetries: boolean;
    windowOpensAt: string | null;
    writeOffAt: string | null;
  };
  bookingId: string;
  card: {
    paymentMethodId: string | null;
    saved: boolean;
    setupIntentId: string | null;
  };
  intent: { id: string; status: string } | null;
  payout: {
    amountPence: number;
    payoutId: string;
    status: string;
    transferredAt: string | null;
  } | null;
  paymentState: string;
  paymentStatus: string;
  stripeError: string | null;
}

const unavailable = (reason: string): PaymentActionAvailability => ({
  ok: false,
  reason,
});
const available: PaymentActionAvailability = { ok: true };

export async function getBookingPaymentConsole(
  bookingId: string,
): Promise<BookingPaymentConsole | null> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id, status, payment_status, payment_state, amount_total, amount_cleaner, amount_platform, stripe_payment_intent_id, stripe_setup_intent_id, stripe_payment_method_id, payment_auth_attempt_count, payment_auth_max_attempts, payment_auth_window_opens_at, payment_auth_deadline_at, payment_auth_next_attempt_at, payment_auth_stop_retries, payment_preauth_failed_at, payment_preauth_failure_reason, payment_capture_failed_at, payment_capture_failure_reason, payment_capture_attempt_count, payment_capture_scheduled_for, payment_write_off_at",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return null;

  const [{ data: attemptRows }, { data: payoutItems }] = await Promise.all([
    admin
      .from("booking_payment_auth_attempts")
      .select(
        "attempt_number, outcome, stripe_decline_code, error_message, attempted_at",
      )
      .eq("booking_id", bookingId)
      .order("attempt_number", { ascending: true }),
    admin
      .from("payout_items")
      .select("payout_id, amount, transferred_at, payouts(status)")
      .eq("booking_id", bookingId)
      .limit(1),
  ]);

  let intent: BookingPaymentConsole["intent"] = null;
  let authorisedPence: number | null = null;
  let capturedPence = 0;
  let refundedPence = 0;
  let stripeFeePence: number | null = null;
  let stripeError: string | null = null;

  if (booking.stripe_payment_intent_id && process.env.STRIPE_SECRET_KEY) {
    try {
      const stripeIntent = await getStripe().paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
        { expand: ["latest_charge.balance_transaction"] },
      );
      intent = { id: stripeIntent.id, status: stripeIntent.status };
      if (stripeIntent.status === "requires_capture") {
        authorisedPence = stripeIntent.amount;
      }
      const charge =
        typeof stripeIntent.latest_charge === "object"
          ? stripeIntent.latest_charge
          : null;
      if (charge) {
        capturedPence = charge.amount_captured ?? 0;
        refundedPence = charge.amount_refunded ?? 0;
        const balanceTransaction =
          typeof charge.balance_transaction === "object"
            ? charge.balance_transaction
            : null;
        stripeFeePence = balanceTransaction?.fee ?? null;
        if (stripeIntent.status === "succeeded" && capturedPence === 0) {
          capturedPence = stripeIntent.amount_received ?? 0;
        }
      }
    } catch (error) {
      stripeError =
        error instanceof Error ? error.message : "Stripe data unavailable.";
    }
  }

  const currentPence = Number(booking.amount_total ?? 0);
  const paymentStatus = String(booking.payment_status ?? "unpaid");
  const bookingStatus = String(booking.status ?? "");

  const retryAuthorisation: PaymentActionAvailability =
    paymentStatus === "held" || paymentStatus === "released"
      ? unavailable("The payment is already authorised.")
      : paymentStatus === "refunded"
        ? unavailable("This booking has been refunded.")
        : bookingStatus === "cancelled"
          ? unavailable(
              booking.payment_preauth_failed_at && paymentStatus === "unpaid"
                ? "Cancelled because the card hold failed: use “Retry payment and reinstate” in the Reinstate booking panel below."
                : "This booking is cancelled.",
            )
          : !booking.stripe_payment_method_id
            ? unavailable("The customer has no saved card to authorise.")
            : booking.payment_auth_stop_retries
              ? unavailable("Retries were stopped for this booking.")
              : available;

  const captureNow: PaymentActionAvailability =
    paymentStatus !== "held"
      ? unavailable("Only an authorised hold can be captured.")
      : intent && intent.status !== "requires_capture"
        ? unavailable(`Stripe is not holding this payment (${intent.status}).`)
        : bookingStatus === "cancelled"
          ? unavailable("This booking is cancelled.")
          : available;

  const releaseHold: PaymentActionAvailability =
    paymentStatus !== "held"
      ? unavailable("There is no card hold to release.")
      : bookingStatus === "cancelled"
        ? unavailable(
            "Cancelling the booking releases the hold automatically.",
          )
        : available;

  const maxRefundPence = Math.max(0, capturedPence - refundedPence);
  const refund: BookingPaymentConsole["actions"]["refund"] =
    capturedPence === 0
      ? {
          maxRefundPence: 0,
          ok: false,
          reason:
            paymentStatus === "held"
              ? "Nothing has been captured yet — release the hold instead."
              : "Nothing has been captured on this booking yet.",
        }
      : maxRefundPence === 0
        ? {
            maxRefundPence: 0,
            ok: false,
            reason: "This booking has already been fully refunded.",
          }
        : { maxRefundPence, ok: true };

  const outstanding =
    paymentStatus !== "released" &&
    paymentStatus !== "refunded" &&
    !booking.payment_write_off_at &&
    Math.max(0, currentPence - capturedPence) > 0;
  const captureFailed = Boolean(booking.payment_capture_failed_at);
  const captureAttempts = Number(booking.payment_capture_attempt_count ?? 0);
  const sendPaymentLink: PaymentActionAvailability =
    booking.payment_write_off_at
      ? unavailable("This booking has been written off.")
      : !outstanding
        ? unavailable("There is nothing outstanding to collect.")
        : captureFailed || captureAttempts > 0
          ? available
          : unavailable("A payment link is only after a capture failure.");
  const writeOff: PaymentActionAvailability =
    booking.payment_write_off_at
      ? unavailable("Already written off.")
      : paymentStatus === "released" || paymentStatus === "refunded"
        ? unavailable("This booking is already paid.")
        : captureFailed
          ? available
          : unavailable("Write-off is for failed post-clean captures.");

  const payoutItem = (payoutItems ?? [])[0] as
    | {
        amount: number;
        payout_id: string;
        payouts: { status: string } | { status: string }[] | null;
        transferred_at: string | null;
      }
    | undefined;
  const payout = payoutItem
    ? {
        amountPence: Number(payoutItem.amount ?? 0),
        payoutId: payoutItem.payout_id,
        status: Array.isArray(payoutItem.payouts)
          ? (payoutItem.payouts[0]?.status ?? "unknown")
          : (payoutItem.payouts?.status ?? "unknown"),
        transferredAt: payoutItem.transferred_at,
      }
    : null;

  return {
    actions: {
      captureNow,
      refund,
      releaseHold,
      retryAuthorisation,
      sendPaymentLink,
      writeOff,
    },
    amounts: {
      authorisedPence,
      capturedPence,
      cleanerPence: Number(booking.amount_cleaner ?? 0),
      currentPence,
      platformPence: Number(booking.amount_platform ?? 0),
      refundedPence,
      stillToCollectPence: Math.max(0, currentPence - capturedPence),
      stripeFeePence,
    },
    attempts: (attemptRows ?? []).map((row) => ({
      attemptedAt: row.attempted_at,
      attemptNumber: Number(row.attempt_number),
      declineCode: row.stripe_decline_code,
      errorMessage: row.error_message,
      outcome: String(row.outcome),
    })),
    auth: {
      attemptsMax: booking.payment_auth_max_attempts
        ? Number(booking.payment_auth_max_attempts)
        : null,
      attemptsUsed: Number(booking.payment_auth_attempt_count ?? 0),
      captureAttemptsUsed: Number(booking.payment_capture_attempt_count ?? 0),
      captureFailedAt: booking.payment_capture_failed_at,
      captureFailureReason: booking.payment_capture_failure_reason,
      captureNextAttemptAt: booking.payment_capture_scheduled_for,
      deadlineAt: booking.payment_auth_deadline_at,
      lastFailureReason: booking.payment_preauth_failure_reason,
      nextAttemptAt: booking.payment_auth_next_attempt_at,
      preauthFailedAt: booking.payment_preauth_failed_at,
      stopRetries: Boolean(booking.payment_auth_stop_retries),
      windowOpensAt: booking.payment_auth_window_opens_at,
      writeOffAt: booking.payment_write_off_at,
    },
    bookingId,
    card: {
      paymentMethodId: booking.stripe_payment_method_id,
      saved: Boolean(booking.stripe_payment_method_id),
      setupIntentId: booking.stripe_setup_intent_id,
    },
    intent,
    payout,
    paymentState: String(booking.payment_state ?? "pending"),
    paymentStatus,
    stripeError,
  };
}
