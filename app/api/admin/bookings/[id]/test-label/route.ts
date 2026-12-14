import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  adminBookingClassification,
  BOOKING_TEST_MARKED,
  BOOKING_TEST_REMOVED,
  loadBookingTestMark,
} from "@/lib/admin/booking-classification";

const schema = z.object({ markedAsTest: z.boolean() });
const bookingIdSchema = z.string().uuid();

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !bookingIdSchema.safeParse(params.id).success) {
    return NextResponse.json({ error: "Invalid booking label request." }, { status: 400 });
  }

  const [{ data: booking, error: bookingError }, { data: latestMark, error: markError }] = await Promise.all([
    auth.admin
      .from("bookings")
      .select("customer_id,customer:profiles!bookings_customer_id_fkey(email)")
      .eq("id", params.id)
      .maybeSingle(),
    loadBookingTestMark(auth.admin, params.id),
  ]);

  if (bookingError || markError) return NextResponse.json({ error: "Couldn’t check the booking label." }, { status: 500 });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });

  const customer = Array.isArray(booking.customer) ? booking.customer[0] : booking.customer;
  if (adminBookingClassification(booking.customer_id, customer?.email) !== "customer") {
    return NextResponse.json({ error: "This booking is classified by its account." }, { status: 409 });
  }

  const { markedAsTest } = parsed.data;
  if (markedAsTest !== (latestMark?.action === BOOKING_TEST_MARKED)) {
    const { error } = await logAdminAction({
      action: markedAsTest ? BOOKING_TEST_MARKED : BOOKING_TEST_REMOVED,
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "booking",
      reason: markedAsTest ? "Marked as a test booking." : "Removed the test booking label.",
    });
    if (error) return NextResponse.json({ error: "Couldn’t save the booking label." }, { status: 500 });
  }

  revalidatePath("/admin/bookings");
  return NextResponse.json({ markedAsTest });
}
