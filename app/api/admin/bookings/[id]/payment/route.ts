import { NextResponse } from "next/server";
import { z } from "zod";

import { createApprovalRequest } from "@/lib/admin/approvals";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
import { sendRecoveryPaymentLink } from "@/lib/payments/capture-recovery";
import { getBookingPaymentConsole } from "@/lib/payments/console";
import { authorizeBookingPayment } from "@/lib/payments/lifecycle";
import { captureBookingPayment } from "@/lib/payments/service";
import { getStripe } from "@/lib/stripe/server";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const schema = z.object({
  action: z.enum([
    "retry_authorisation",
    "capture_now",
    "release_hold",
    "send_payment_link",
    "write_off",
  ]),
  note: z.string().trim().min(3),
});

const ACTION_LABELS = {
  capture_now: "Captured the payment",
  release_hold: "Released the card hold",
  retry_authorisation: "Retried the card authorisation",
  send_payment_link: "Sent a recovery payment link",
  write_off: "Requested a write-off",
} as const;

/**
 * Payment console actions (ADM-11.01 / ADM-11.02). Availability is re-checked
 * here against the same rules the panel renders. Write-offs always create an
 * approval request (ADM-24.02); payment links email the customer a Checkout URL.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  const { action, note } = parsed.data;

  // Write-off is finance-only; other console actions stay available to admins.
  const auth =
    action === "write_off"
      ? await requirePermission("refunds:execute")
      : await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const consoleData = await getBookingPaymentConsole(params.id);
  if (!consoleData) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }
  const availability =
    action === "retry_authorisation"
      ? consoleData.actions.retryAuthorisation
      : action === "capture_now"
        ? consoleData.actions.captureNow
        : action === "release_hold"
          ? consoleData.actions.releaseHold
          : action === "send_payment_link"
            ? consoleData.actions.sendPaymentLink
            : consoleData.actions.writeOff;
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
    } else if (action === "release_hold") {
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
    } else if (action === "send_payment_link") {
      await sendRecoveryPaymentLink(params.id, { reason: "admin" });
    } else {
      // Write-offs always pass the two-person approval engine (ADM-11.02).
      const { data: open } = await auth.admin
        .from("approval_requests")
        .select("id")
        .eq("action_type", "write_off")
        .eq("entity_id", params.id)
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (open) {
        return NextResponse.json(
          { error: "A write-off for this booking is already waiting for approval." },
          { status: 409 },
        );
      }
      const amountPence = consoleData.amounts.stillToCollectPence;
      const approval = await createApprovalRequest({
        actionType: "write_off",
        amountPence,
        entityId: params.id,
        entityType: "booking",
        payload: { amountPence },
        reason: note,
        requestedBy: auth.user.id,
      });
      await logAdminAction({
        action: "approval_requested",
        adminId: auth.user.id,
        approvalRequestId: approval.id,
        entityId: approval.id,
        entityType: "approval_request",
        metadata: {
          actionType: "write_off",
          amountPence,
          bookingId: params.id,
        },
        reason: note,
      });
      await noteBookingInZoho(
        params.id,
        "Write-off requested",
        `${auth.profile?.full_name ?? "Mundoria admin"} requested a write-off of £${(amountPence / 100).toFixed(2)}. Note: ${note}`,
      ).catch(() => undefined);
      return NextResponse.json(
        { approval_request_id: approval.id, status: "pending_approval" },
        { status: 202 },
      );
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
