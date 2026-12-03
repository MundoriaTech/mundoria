import { NextResponse } from "next/server";
import { z } from "zod";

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
    .select("payment_status")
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
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Refund failed" },
      { status: 400 },
    );
  }
}
