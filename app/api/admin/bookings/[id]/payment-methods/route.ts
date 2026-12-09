import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";
import {
  ADMIN_RETRY_LIMIT,
  isPaymentFailureCancellation,
  loadRetryBooking,
  savedCards,
} from "@/lib/bookings/payment-retry";

export const dynamic = "force-dynamic";

/** The customer's saved cards and retry history, for the reinstate panel. */
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const booking = await loadRetryBooking(auth.admin, params.id);
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  if (!isPaymentFailureCancellation(booking)) {
    return NextResponse.json({ cards: [], eligible: false, history: [] });
  }
  const [cards, { data: history }, { data: lastFailed }] = await Promise.all([
    savedCards(booking.customer?.stripe_customer_id).catch(() => []),
    auth.admin
      .from("booking_payment_retries")
      .select("actor_type,outcome,decline_code,created_at,stripe_payment_method_id")
      .eq("booking_id", params.id)
      .neq("outcome", "started")
      .order("created_at", { ascending: false })
      .limit(10),
    auth.admin
      .from("booking_payment_auth_attempts")
      .select("stripe_decline_code")
      .eq("booking_id", params.id)
      .eq("outcome", "failed")
      .order("attempted_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const adminTries = (history ?? []).filter(
    (row) => row.actor_type === "admin" && row.outcome !== "card_updated",
  ).length;
  return NextResponse.json({
    attemptsLeft: Math.max(0, ADMIN_RETRY_LIMIT - adminTries),
    cards,
    eligible: true,
    history: history ?? [],
    lastDecline: (lastFailed?.stripe_decline_code as string | null) ?? null,
  });
}
