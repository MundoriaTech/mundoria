import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { getBookingPaymentConsole } from "@/lib/payments/console";
import { authorizeBookingPayment } from "@/lib/payments/lifecycle";
import { captureBookingPayment } from "@/lib/payments/service";
import { getStripe } from "@/lib/stripe/server";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const schema = z.object({
  action: z.enum(["retry_authorisation", "capture_now", "release_hold"]),
  note: z.string().trim().min(3),
});

const ACTION_LABELS = {
  capture_now: "Captured the payment",
  release_hold: "Released the card hold",
  retry_authorisation: "Retried the card authorisation",
} as const;

/**
 * Payment console actions (ADM-11.01). Availability is re-checked here
 * against the same rules the panel renders, so an impossible action is
 * refused with the plain-language reason. Refunds live on
 * /api/payments/refund (permission + approval threshold); releasing a
 * hold never touches captured money.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  const { action, note } = parsed.data;

  const consoleData = await getBookingPaymentConsole(params.id);
  if (!consoleData) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }
  const availability =
    action === "retry_authorisation"
      ? consoleData.actions.retryAuthorisation
      : action === "capture_now"
        ? consoleData.actions.captureNow
        : consoleData.actions.releaseHold;
  if (!availability.ok) {
    return NextResponse.json(
      { error: availability.reason ?? "That action isn't available." },
      { status: 400 },
    );
  }

  try {
    if (action === "retry_authorisation") {
      const result = await authorizeBookingPayment(params.id);
      if (!result.authorized) {
        return NextResponse.json(
          { error: result.reason ?? "The authorisation didn't go through." },
          { status: 400 },
        );
      }
    } else if (action === "capture_now") {
      await captureBookingPayment(params.id);
    } else {
      // Release the hold: cancel the PaymentIntent and clear the local
      // hold fields so the booking can be authorised again later.
      const { data: booking } = await auth.admin
        .from("bookings")
        .select("stripe_payment_intent_id")
        .eq("id", params.id)
        .single();
      if (!booking?.stripe_payment_intent_id) {
        return NextResponse.json(
          { error: "There is no card hold to release." },
          { status: 400 },
        );
      }
      await getStripe().paymentIntents.cancel(booking.stripe_payment_intent_id);
      const { error } = await auth.admin
        .from("bookings")
        .update({
          payment_authorized_at: null,
          payment_capture_scheduled_for: null,
          payment_status: "unpaid",
          stripe_payment_intent_id: null,
        })
        .eq("id", params.id);
      if (error) throw new Error(error.message);
    }
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "That didn't go through.",
      },
      { status: 400 },
    );
  }

  await logAdminAction({
    action: `payment_${action}`,
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "booking",
    reason: `${ACTION_LABELS[action]}. Note: ${note}`,
  });
  await noteBookingInZoho(
    params.id,
    "Payment action by Mundoria",
    `${auth.profile?.full_name ?? "Mundoria admin"}: ${ACTION_LABELS[action]}. Note: ${note}`,
  ).catch(() => undefined);

  return NextResponse.json({ success: true });
}
