import { headers } from "next/headers";
import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";

function webhookSecrets() {
  return [
    process.env.STRIPE_WEBHOOK_SECRET,
    process.env.STRIPE_WEBHOOK_SECRET_CONNECT,
  ].filter((value): value is string => Boolean(value?.trim()));
}

function constructStripeEvent(payload: string, signature: string) {
  const stripe = getStripe();
  const secrets = webhookSecrets();
  if (secrets.length === 0) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not configured.");
  }
  let lastError: unknown;
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(payload, signature, secret);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("Invalid webhook signature");
}

export async function POST(request: Request) {
  const signature = headers().get("stripe-signature");
  const secrets = webhookSecrets();
  if (!signature || secrets.length === 0) {
    return NextResponse.json({ error: "Webhook signature missing" }, { status: 400 });
  }
  let event: Stripe.Event;
  try {
    event = constructStripeEvent(await request.text(), signature);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid signature" },
      { status: 400 },
    );
  }
  const admin = createAdminClient();
  // Note: `transfer.failed` was removed by Stripe (API ≥ 2017-04-06). Connect
  // transfers succeed or throw synchronously in our payout routes; async bank
  // failures arrive as `payout.failed` on connected accounts.
  switch (event.type) {
    case "payment_intent.amount_capturable_updated": {
      const intent = event.data.object;
      // A customer approved a restore hold: finish restoring the booking even
      // if they closed the page before it did (idempotent).
      if (intent.metadata?.restore === "customer" && intent.metadata?.booking_id) {
        const { completeCustomerRestore } = await import("@/lib/bookings/payment-retry");
        await completeCustomerRestore({
          bookingId: intent.metadata.booking_id,
          intentId: intent.id,
        }).catch(() => undefined);
        break;
      }
      const { data: booking } = await admin
        .from("bookings")
        .update({ payment_status: "held" })
        .eq("stripe_payment_intent_id", intent.id)
        .in("payment_status", ["unpaid", "held"])
        .select("id,status")
        .maybeSingle();
      if (booking?.status === "pending_match") {
        const { runMatchingEngine } = await import("@/lib/matching/engine");
        await runMatchingEngine(booking.id).catch(() => undefined);
      }
      break;
    }
    case "charge.refunded": {
      // Refunds made in the Stripe dashboard: mark the booking refunded once
      // its own charge is refunded in full.
      const charge = event.data.object;
      const intentId =
        typeof charge.payment_intent === "string"
          ? charge.payment_intent
          : charge.payment_intent?.id;
      if (intentId && charge.refunded) {
        await admin
          .from("bookings")
          .update({ payment_status: "refunded" })
          .eq("stripe_payment_intent_id", intentId)
          .neq("payment_status", "refunded");
      }
      break;
    }
    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      const dispute = event.data.object;
      const { syncStripeDispute } = await import("@/lib/payments/chargebacks");
      await syncStripeDispute(dispute);
      break;
    }
    case "checkout.session.completed": {
      const session = event.data.object;
      if (session.metadata?.purpose !== "capture_recovery") break;
      const bookingId =
        typeof session.metadata.booking_id === "string"
          ? session.metadata.booking_id
          : typeof session.client_reference_id === "string"
            ? session.client_reference_id
            : null;
      if (!bookingId) break;
      const paymentIntentId =
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? null;
      const { markCaptureRecoveryPaid } = await import(
        "@/lib/payments/capture-recovery"
      );
      await markCaptureRecoveryPaid({
        bookingId,
        paymentIntentId,
        sessionId: session.id,
      });
      break;
    }
    case "payment_intent.succeeded": {
      const intent = event.data.object;
      if (intent.metadata?.purpose === "capture_recovery") {
        const bookingId =
          typeof intent.metadata.booking_id === "string"
            ? intent.metadata.booking_id
            : null;
        if (bookingId) {
          const { markCaptureRecoveryPaid } = await import(
            "@/lib/payments/capture-recovery"
          );
          await markCaptureRecoveryPaid({
            bookingId,
            paymentIntentId: intent.id,
          });
          break;
        }
      }
      await admin
        .from("bookings")
        .update({
          payment_capture_attempt_count: 0,
          payment_capture_failed_at: null,
          payment_capture_failure_reason: null,
          payment_capture_scheduled_for: null,
          payment_status: "released",
        })
        .eq("stripe_payment_intent_id", intent.id);
      break;
    }
    case "payment_intent.payment_failed": {
      const intent = event.data.object;
      const bookingId =
        typeof intent.metadata?.booking_id === "string"
          ? intent.metadata.booking_id
          : null;
      const { data: booking } = await admin
        .from("bookings")
        .select("id,customer_id,status,payment_status")
        .eq(
          bookingId ? "id" : "stripe_payment_intent_id",
          bookingId ?? intent.id,
        )
        .maybeSingle();

      if (
        booking &&
        (booking.status === "confirmed" ||
          booking.status === "cleaner_en_route") &&
        booking.payment_status === "unpaid"
      ) {
        const { markPreauthFailure } = await import(
          "@/lib/payments/lifecycle"
        );
        const failReason =
          intent.last_payment_error?.message ??
          "Card pre-authorisation failed.";
        await markPreauthFailure(booking.id, booking.customer_id, failReason, {
          intentId: intent.id,
        });
      } else {
        await admin
          .from("bookings")
          .update({ payment_status: "unpaid" })
          .eq("stripe_payment_intent_id", intent.id)
          .eq("payment_status", "unpaid");
        await alertAdmins(
          "payment_failed",
          "A customer payment failed",
          "The customer’s card was declined or could not be charged. Please open the booking and follow up with them.",
          {
            booking_id: booking?.id,
            payment_intent_id: intent.id,
          },
        );
      }
      break;
    }
    case "payment_intent.canceled": {
      // Uncaptured holds expire (~7 days) or are cancelled: keep Mundoria in
      // sync so we do not keep showing "held" after Stripe returned the money.
      const intent = event.data.object;
      const bookingId =
        typeof intent.metadata?.booking_id === "string"
          ? intent.metadata.booking_id
          : null;
      const { syncCanceledHeldPaymentIntent } = await import(
        "@/lib/payments/hold-guard"
      );
      await syncCanceledHeldPaymentIntent({
        bookingId,
        cancellationReason: intent.cancellation_reason ?? null,
        intentId: intent.id,
      });
      break;
    }
    case "payout.failed": {
      const payout = event.data.object;
      const payoutId = payout.metadata?.payout_id;
      if (payoutId) {
        await admin
          .from("payouts")
          .update({ status: "failed" })
          .eq("id", payoutId);
      }
      await alertAdmins(
        "payout_failed",
        "A cleaner payout failed",
        "Stripe could not send this cleaner their earnings. Please check payouts and the cleaner’s bank details.",
        { stripe_payout_id: payout.id },
      );
      break;
    }
    case "account.updated": {
      const account = event.data.object;
      await admin
        .from("cleaner_profiles")
        .update({
          stripe_onboarding_complete:
            account.details_submitted && account.payouts_enabled,
        })
        .eq(
          "id",
          (
            await admin
              .from("profiles")
              .select("id")
              .eq("stripe_account_id", account.id)
              .maybeSingle()
          ).data?.id ?? "",
        );
      break;
    }
  }
  return NextResponse.json({ received: true });
}
