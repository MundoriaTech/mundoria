import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { draftFromBooking } from "@/lib/bookings/draft-from-booking";
import {
  bookingDraftResumeUrl,
  upsertBookingDraftLead,
} from "@/lib/bookings/drafts";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * ADM-03.01: copy service/address/preferences into a fresh draft at today's
 * prices. Never reuses a settled payment intent.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admin = createAdminClient();
  const [{ data: booking }, { data: addOns }] = await Promise.all([
    admin
      .from("bookings")
      .select(
        "id,customer_id,address_id,service_type,service_category,cleaning_standard,property_condition,recently_moved,special_attention_areas,special_instructions,estimated_duration_hours,is_recurring,recurrence_pattern,prefer_same_cleaner,preferred_cleaner_id,booked_num_bedrooms,booked_num_bathrooms,booked_num_other_rooms,booked_other_room_types,commercial_spaces,stripe_payment_intent_id",
      )
      .eq("id", params.id)
      .maybeSingle(),
    admin.from("booking_add_ons").select("add_on_id").eq("booking_id", params.id),
  ]);

  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const { data: customer } = await admin
    .from("profiles")
    .select("id,email,full_name")
    .eq("id", booking.customer_id)
    .maybeSingle();
  const email = (customer?.email as string | null)?.trim();
  if (!email) {
    return NextResponse.json(
      { error: "This customer needs an email before you can prepare a rebook." },
      { status: 400 },
    );
  }

  const draft = draftFromBooking(booking, addOns ?? []);
  // Explicitly omit any payment identifiers even if a caller ever merges
  // booking fields into the draft payload.
  delete (draft as { stripePaymentIntentId?: unknown }).stripePaymentIntentId;

  try {
    const saved = await upsertBookingDraftLead({
      currentStep: "schedule",
      draft,
      email,
      userId: booking.customer_id as string,
    });
    await admin
      .from("booking_drafts")
      .update({
        prepared_at: new Date().toISOString(),
        prepared_by: auth.user.id,
      })
      .eq("id", saved.id);

    const resumeUrl = bookingDraftResumeUrl(saved.resume_token as string);
    await logAdminAction({
      action: "duplicate_booking",
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "booking",
      metadata: {
        draftId: saved.id,
        sourcePaymentIntentId: booking.stripe_payment_intent_id ?? null,
      },
      reason: "Prepared a rebook draft from this booking",
    });

    return NextResponse.json({
      draftId: saved.id,
      resumePath: new URL(resumeUrl).pathname + new URL(resumeUrl).search,
      resumeUrl,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Couldn't prepare a rebook draft.",
      },
      { status: 400 },
    );
  }
}
