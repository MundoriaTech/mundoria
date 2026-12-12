import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { ensureSupportCase } from "@/lib/admin/support-cases";
import { caseView, DISPUTE_CASE_COLUMNS } from "@/lib/disputes/case-view";
import { findDisputeOption } from "@/lib/disputes/options";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const photoUrl = z
  .string()
  .url()
  .max(2000)
  .refine((url) => url.includes("/storage/v1/object/public/message-media/"));

const schema = z.object({
  booking_id: z.string().uuid(),
  category_path: z.array(z.string().min(1)).min(1),
  description: z.string().trim().max(3000).optional(),
  /** Photos of the affected areas (uploaded to message-media). */
  evidence_urls: z.array(photoUrl).max(6).default([]),
  preferred_resolution: z
    .enum(["reclean", "payment_review", "discuss", "not_sure"])
    .optional(),
  rating_id: z.string().uuid().optional(),
  selected_option_key: z.string().min(1),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a dispute reason." }, { status: 400 });
  }

  const { user } = await getRequestUser(request);

  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const value = parsed.data;
  const option = findDisputeOption(value.selected_option_key);
  const description = value.description?.trim() ?? "";

  if ((option?.requiresDetails || value.selected_option_key.includes("other")) && description.length < 10) {
    return NextResponse.json(
      { error: "Tell us a little more about the issue." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,cleaner_id,payment_status,payment_capture_scheduled_for")
    .eq("id", value.booking_id)
    .single();

  if (
    !booking ||
    (booking.customer_id !== user.id && booking.cleaner_id !== user.id)
  ) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }

  if (value.rating_id && booking.cleaner_id !== user.id) {
    return NextResponse.json({ error: "Only the rated cleaner can dispute this rating." }, { status: 403 });
  }

  const { data: created, error } = await admin.from("disputes").insert({
    booking_id: value.booking_id,
    category_path: value.category_path,
    description:
      description ||
      value.category_path[value.category_path.length - 1] ||
      "Structured dispute submitted.",
    evidence_urls: value.evidence_urls,
    preferred_resolution: value.preferred_resolution ?? null,
    raised_by: user.id,
    rating_id: value.rating_id ?? null,
    selected_option_key: value.selected_option_key,
    structured_metadata: {
      selected_label: option?.label ?? value.selected_option_key,
    },
    type: inferDisputeType(value.category_path[0]),
  }).select("id").single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (value.rating_id) {
    const { data: heldRating, error: ratingError } = await admin
      .from("ratings")
      .update({ application_status: "disputed" })
      .eq("id", value.rating_id)
      .eq("booking_id", booking.id)
      .eq("cleaner_id", user.id)
      .eq("application_status", "pending_hold")
      .gt("dispute_deadline", new Date().toISOString())
      .select("id")
      .maybeSingle();

    if (ratingError || !heldRating) {
      const { error: cleanupError } = await admin.from("disputes").delete().eq("id", created.id);
      const failure = ratingError ?? cleanupError;
      return NextResponse.json(
        { error: failure?.message ?? "This rating is no longer open for dispute." },
        { status: failure ? 500 : 409 },
      );
    }
  }

  // A customer's dispute about a visit pauses the next-day charge until an
  // admin resolves it (resolving restarts it; a refund releases the hold).
  if (
    !value.rating_id &&
    user.id === booking.customer_id &&
    booking.payment_status === "held" &&
    booking.payment_capture_scheduled_for
  ) {
    await admin
      .from("bookings")
      .update({
        payment_capture_paused_at: new Date().toISOString(),
        payment_capture_scheduled_for: null,
      })
      .eq("id", booking.id);
  }

  // Booking disputes (not a cleaner challenging a rating) go on the customer's Contact.
  if (!value.rating_id) {
    await noteBookingInZoho(
      booking.id,
      "Dispute opened",
      `${user.id === booking.customer_id ? "The customer" : "The cleaner"} raised a dispute: ${value.category_path.join(" > ")}.${
        description ? ` ${description}` : ""
      }`,
    );
  }

  if (created?.id) {
    await ensureSupportCase({
      bookingId: value.booking_id,
      category: "dispute",
      cleanerId: booking.cleaner_id,
      customerId: booking.customer_id,
      disputeId: created.id,
      priority: "high",
      subject:
        description ||
        option?.label ||
        value.category_path[value.category_path.length - 1] ||
        "Dispute",
    }).catch(() => undefined);
  }

  return NextResponse.json({ id: created?.id ?? null, success: true });
}

/** The customer's issue reports, newest first, for the case tracker. */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const bookingId = new URL(request.url).searchParams.get("bookingId");
  let query = createAdminClient()
    .from("disputes")
    .select(DISPUTE_CASE_COLUMNS)
    .eq("raised_by", user.id)
    .is("rating_id", null)
    .order("created_at", { ascending: false })
    .limit(30);
  if (bookingId) query = query.eq("booking_id", bookingId);
  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  return NextResponse.json({ cases: (data ?? []).map(caseView) });
}

function inferDisputeType(topLevelKey: string) {
  if (topLevelKey === "payment_refund") return "payment";
  if (topLevelKey === "property_damage") return "damage";
  if (topLevelKey === "timing_attendance") return "no_show";
  if (topLevelKey === "cleaning_quality") return "quality";
  return "other";
}
