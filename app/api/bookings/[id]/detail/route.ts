import { NextResponse } from "next/server";

import { agreedExtraTimeChargePence } from "@/lib/bookings/extra-time-totals";
import { isRescheduleTestCustomer, RESCHEDULE_CUTOFF_HOURS } from "@/lib/bookings/lead-time";
import { canCustomerChangeSchedule, canCustomerReschedule } from "@/lib/bookings/schedule";
import { assessCustomerRestore, loadRetryBooking } from "@/lib/bookings/payment-retry";
import { pendingProposal } from "@/lib/bookings/time-proposals";
import { bookingServiceName } from "@/lib/customer/services";
import { shortName } from "@/lib/customer/short-name";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const OPEN = ["pending_match", "matched", "awaiting_payment", "confirmed", "cleaner_en_route"];

/** MUN- plus the first 6 characters of the booking id. */
function bookingReference(id: string) {
  return `MUN-${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

/**
 * Everything the customer app shows about one booking: the visit, the
 * cleaner, anything waiting for the customer (extra time, a suggested time)
 * and what they can still change.
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("*,address:addresses(label,address_line_1,address_line_2,city,postcode,property_type)")
    .eq("id", params.id)
    .maybeSingle();
  if (!booking || booking.customer_id !== user.id) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }
  const rootId = (booking.parent_booking_id as string | null) ?? booking.id;
  const time = String(booking.scheduled_start_time ?? "").slice(0, 5);

  const [
    cleanerRows,
    { data: extensions },
    { data: rating },
    { data: addOns },
    { data: root },
    { data: series },
    { count: openCases },
    proposal,
  ] = await Promise.all([
    booking.cleaner_id
      ? Promise.all([
          admin.from("profiles").select("full_name,avatar_url").eq("id", booking.cleaner_id).maybeSingle(),
          admin
            .from("cleaner_profiles")
            .select("rating,total_jobs,years_experience")
            .eq("id", booking.cleaner_id)
            .maybeSingle(),
          admin
            .from("favourite_cleaners")
            .select("cleaner_id")
            .eq("customer_id", user.id)
            .eq("cleaner_id", booking.cleaner_id)
            .maybeSingle(),
        ])
      : Promise.resolve(null),
    admin
      .from("booking_time_extensions")
      .select("id,minutes,amount_pence,reason,status")
      .eq("booking_id", booking.id)
      .in("status", ["pending", "approved", "charged", "failed"])
      .order("created_at", { ascending: false }),
    admin.from("ratings").select("id,mood,overall_score").eq("booking_id", booking.id).maybeSingle(),
    admin.from("booking_add_ons").select("add_on_id,label,amount").eq("booking_id", booking.id),
    booking.is_recurring
      ? admin
          .from("bookings")
          .select("id,recurrence_pattern,pause_starts_on,pause_ends_on,scheduled_date")
          .eq("id", rootId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    booking.is_recurring
      ? admin
          .from("bookings")
          .select("id,scheduled_date,scheduled_start_time,status")
          .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`)
          .gte("scheduled_date", new Date().toISOString().slice(0, 10))
          .in("status", OPEN)
          .order("scheduled_date")
          .limit(6)
      : Promise.resolve({ data: null }),
    admin
      .from("disputes")
      .select("id", { count: "exact", head: true })
      .eq("booking_id", booking.id)
      .eq("raised_by", user.id)
      .in("status", ["open", "under_review"]),
    pendingProposal(booking.id, user.id),
  ]);

  let cleaner = null;
  if (cleanerRows && booking.cleaner_id) {
    const [{ data: profile }, { data: stats }, { data: favourite }] = cleanerRows;
    cleaner = {
      avatarUrl: profile?.avatar_url ?? null,
      completedCleans: Number(stats?.total_jobs ?? 0),
      favourite: Boolean(favourite),
      id: booking.cleaner_id as string,
      name: shortName(profile?.full_name),
      rating: stats?.rating == null ? null : Number(stats.rating),
      yearsExperience: stats?.years_experience ?? null,
    };
  }

  // Cancelled because the card hold failed: the customer can pay and bring it back.
  const restore =
    booking.status === "cancelled"
      ? await assessCustomerRestore(admin, await loadRetryBooking(admin, booking.id), user.id).catch(() => null)
      : null;

  const scheduleInput = {
    actualStartTime: booking.actual_start_time,
    checkinVerified: booking.checkin_verified,
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: time,
    status: booking.status,
  };
  const address = (Array.isArray(booking.address) ? booking.address[0] : booking.address) as
    | Record<string, string | null>
    | null;
  const extension = extensions?.find((row) => row.status === "pending");
  const bookedAmountPence = Number(booking.amount_total ?? 0);
  const extraTimePence = agreedExtraTimeChargePence(extensions ?? []);

  return NextResponse.json({
    addOns: (addOns ?? []).map((row) => ({
      amountPence: Number(row.amount ?? 0),
      id: row.add_on_id,
      label: row.label,
    })),
    booking: {
      accessInstructions: booking.access_instructions ?? null,
      actualEndTime: booking.actual_end_time ?? null,
      actualStartTime: booking.actual_start_time ?? null,
      address: address
        ? {
            city: address.city,
            label: address.label,
            line1: address.address_line_1,
            line2: address.address_line_2,
            postcode: address.postcode,
            propertyType: address.property_type,
          }
        : null,
      amountTotalPence: bookedAmountPence + extraTimePence,
      bookedAmountPence,
      extraTimePence,
      cancellationReason: booking.cancellation_reason ?? null,
      cancelledAt: booking.cancelled_at ?? null,
      cleanerLocationUpdatedAt: booking.cleaner_location_updated_at ?? null,
      date: booking.scheduled_date,
      discountPence: Number(booking.discount_pence ?? 0),
      durationHours: Number(booking.estimated_duration_hours ?? 0),
      id: booking.id,
      isRecurring: Boolean(booking.is_recurring),
      paymentStatus: booking.payment_status,
      priorityAreas: booking.special_attention_areas ?? [],
      priorityNote: booking.priority_note ?? null,
      recurrencePattern: root?.recurrence_pattern ?? booking.recurrence_pattern ?? null,
      reference: bookingReference(booking.id),
      serviceName: bookingServiceName(booking),
      serviceType: booking.service_type,
      specialInstructions: booking.special_instructions ?? null,
      status: booking.status,
      time,
      tipPence: Number(booking.tip_pence ?? 0),
    },
    can: {
      cancel: canCustomerChangeSchedule(scheduleInput),
      changeCleaner: OPEN.includes(booking.status) && booking.status !== "cleaner_en_route",
      rate: Boolean(booking.cleaner_id) &&
        ["completed", "awaiting_customer_confirmation"].includes(booking.status) &&
        !rating,
      reportIssue: ["completed", "awaiting_customer_confirmation", "in_progress"].includes(booking.status),
      restore: Boolean(restore?.eligible),
      reschedule: canCustomerReschedule({
        ...scheduleInput,
        cutoffHours: isRescheduleTestCustomer(booking.customer_id) ? 0 : RESCHEDULE_CUTOFF_HOURS,
      }),
    },
    cleaner,
    extraTime: extension
      ? {
          amountPence: Number(extension.amount_pence ?? 0),
          id: extension.id,
          minutes: extension.minutes,
          reason: extension.reason,
        }
      : null,
    openCases: openCases ?? 0,
    proposal,
    rated: Boolean(rating),
    routine: root
      ? {
          pattern: root.recurrence_pattern,
          pauseEndsOn: root.pause_ends_on,
          pauseStartsOn: root.pause_starts_on,
          rootId,
          upcoming: (series ?? []).map((visit) => ({
            date: visit.scheduled_date,
            id: visit.id,
            status: visit.status,
            time: String(visit.scheduled_start_time).slice(0, 5),
          })),
        }
      : null,
  });
}
