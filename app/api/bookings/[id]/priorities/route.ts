import { NextResponse } from "next/server";
import { z } from "zod";

import { sendPushNotification } from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({
  areas: z.array(z.string().trim().min(1).max(40)).max(12),
  note: z.string().trim().max(1000).optional(),
});

const EDITABLE = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
];

/**
 * The areas the customer wants their cleaner to focus on. They don't change
 * the price: the cleaner prioritises them within the booked time.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose up to 12 areas." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Sign in to update this booking." }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,cleaner_id,status,scheduled_date")
    .eq("id", params.id)
    .maybeSingle();
  if (!booking || booking.customer_id !== user.id) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }
  if (!EDITABLE.includes(booking.status)) {
    return NextResponse.json(
      { error: "Your clean has started, so its priorities can't be changed now." },
      { status: 409 },
    );
  }
  const areas = Array.from(new Set(parsed.data.areas));
  const update: Record<string, unknown> = { special_attention_areas: areas };
  if (parsed.data.note !== undefined) update.priority_note = parsed.data.note || null;
  const { error } = await admin.from("bookings").update(update).eq("id", params.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  if (booking.cleaner_id) {
    await sendPushNotification(
      booking.cleaner_id as string,
      "Cleaning priorities updated",
      areas.length
        ? `For your visit on ${booking.scheduled_date}, focus on: ${areas.join(", ")}.`
        : `The customer cleared their priorities for ${booking.scheduled_date}.`,
      { booking_id: params.id },
    ).catch(() => undefined);
  }
  return NextResponse.json({ areas, note: parsed.data.note ?? null });
}
