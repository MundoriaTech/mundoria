import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createApprovalRequest,
  getApprovalThresholds,
} from "@/lib/admin/approvals";
import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
import { refundBookingPayment } from "@/lib/payments/service";

const schema = z.object({
  amount: z.number().int().positive().optional(),
  booking_id: z.string().uuid(),
  reason: z.string().trim().min(3),
});

export async function POST(request: Request) {
  // Refunds are a finance action (ADM-23.01): finance or management roles.
  const auth = await requirePermission("refunds:execute");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid refund" }, { status: 400 });

  const { data: booking } = await auth.admin
    .from("bookings")
    .select("payment_status,amount_total")
    .eq("id", parsed.data.booking_id)
    .maybeSingle();
  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }
  if (booking.payment_status === "refunded") {
    return NextResponse.json(
      { error: "This booking has already been refunded." },
      { status: 400 },
    );
  }

  // Over the D-07 threshold a second admin must approve before money moves.
  const thresholds = await getApprovalThresholds();
  const effectiveAmount = parsed.data.amount ?? Number(booking.amount_total ?? 0);
  if (effectiveAmount > thresholds.refund_pence) {
    const { data: open } = await auth.admin
      .from("approval_requests")
      .select("id")
      .eq("action_type", "refund")
      .eq("entity_id", parsed.data.booking_id)
      .eq("status", "pending")
      .maybeSingle();
    if (open) {
      return NextResponse.json(
        { error: "A refund for this booking is already waiting for approval." },
        { status: 409 },
      );
    }
    const approval = await createApprovalRequest({
      actionType: "refund",
      amountPence: effectiveAmount,
      entityId: parsed.data.booking_id,
      entityType: "booking",
      payload: { amount: parsed.data.amount ?? null },
      reason: parsed.data.reason,
      requestedBy: auth.user.id,
    });
    await logAdminAction({
      action: "approval_requested",
      adminId: auth.user.id,
      approvalRequestId: approval.id,
      entityId: approval.id,
      entityType: "approval_request",
      metadata: {
        actionType: "refund",
        amountPence: effectiveAmount,
        bookingId: parsed.data.booking_id,
      },
      reason: parsed.data.reason,
    });
    return NextResponse.json(
      { approval_request_id: approval.id, status: "pending_approval" },
      { status: 202 },
    );
  }

  try {
    const paymentIntentId = await refundBookingPayment(
      parsed.data.booking_id,
      parsed.data.amount,
    );
    await logAdminAction({
      action: "refund",
      adminId: auth.user.id,
      entityId: parsed.data.booking_id,
      entityType: "booking",
      metadata: {
        amount: parsed.data.amount ?? null,
        paymentIntentId,
      },
      reason: parsed.data.reason,
    });
    return NextResponse.json({ payment_intent_id: paymentIntentId });
  } catch (error) {
    // Failed money actions stay visible in the audit trail (ADM-25.01).
    await logAdminAction({
      action: "refund",
      adminId: auth.user.id,
      entityId: parsed.data.booking_id,
      entityType: "booking",
      metadata: {
        amount: parsed.data.amount ?? null,
        error: error instanceof Error ? error.message : "Refund failed",
      },
      result: "failed",
      reason: parsed.data.reason,
    }).catch(() => undefined);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Refund failed" },
      { status: 400 },
    );
  }
}
