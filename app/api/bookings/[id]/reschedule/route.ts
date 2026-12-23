import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  BOOKING_MIN_LEAD_HOURS,
  hoursFromNow,
  isRescheduleTestCustomer,
  RESCHEDULE_CUTOFF_HOURS,
} from "@/lib/bookings/lead-time";
import {
  canCustomerReschedule,
} from "@/lib/bookings/schedule";
import { runMatchingEngine } from "@/lib/matching/engine";
import { applyReschedulePayment } from "@/lib/payments/reschedule-payment";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { createInAppNotification } from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const schema = z.object({
  reason: z.string().trim().max(500).optional(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  scheduledStartTime: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Choose a valid date and time." },
      { status: 400 },
    );
  }

  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,customer_id,cleaner_id,status,scheduled_date,scheduled_start_time,payment_status,estimated_duration_hours,checkin_verified,actual_start_time",
    )
    .eq("id", params.id)
    .single();

  if (!booking || booking.customer_id !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (
    !canCustomerReschedule({
      actualStartTime: booking.actual_start_time,
      checkinVerified: booking.checkin_verified,
      cutoffHours: isRescheduleTestCustomer(booking.customer_id) ? 0 : RESCHEDULE_CUTOFF_HOURS,
      scheduledDate: booking.scheduled_date,
      scheduledStartTime: booking.scheduled_start_time,
      status: booking.status,
    })
  ) {
    return NextResponse.json(
      {
        error:
          `You can change the date and time up to ${RESCHEDULE_CUTOFF_HOURS} hours before your visit. Within ${RESCHEDULE_CUTOFF_HOURS} hours, you can only cancel.`,
      },
      { status: 400 },
    );
  }

  const time = parsed.data.scheduledStartTime.slice(0, 5);
  const newStart = new Date(`${parsed.data.scheduledDate}T${time}:00`);
  if (Number.isNaN(newStart.getTime()) || newStart.getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "Choose a future date and time." },
      { status: 400 },
    );
  }
  // The new time needs the same notice as a new booking.
  if (
    !isRescheduleTestCustomer(booking.customer_id) &&
    hoursFromNow(parsed.data.scheduledDate, time) < BOOKING_MIN_LEAD_HOURS
  ) {
    return NextResponse.json(
      {
        error: `Choose a new time at least ${BOOKING_MIN_LEAD_HOURS} hours from now.`,
      },
      { status: 400 },
    );
  }

  const previousCleanerId = booking.cleaner_id as string | null;

  const { data: updated, error } = await admin
    .from("bookings")
    .update({
      cleaner_id: null,
      confirmation_due_at: null,
      confirmation_gate: "none",
      confirmation_responded_at: null,
      previous_cleaner_id: previousCleanerId,
      schedule_changed_at: new Date().toISOString(),
      scheduled_date: parsed.data.scheduledDate,
      scheduled_start_time: time,
      status: "pending_match",
    })
    .eq("id", params.id)
    .select("id,scheduled_date,scheduled_start_time,status,cleaner_id")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: error?.message ?? "Could not reschedule." },
      { status: 400 },
    );
  }

  // The charge date and card hold follow the new visit date (audit F02).
  await applyReschedulePayment(params.id, admin).catch(() => undefined);

  // Clear stale emergency list for the old schedule window.
  await admin
    .from("booking_emergency_list")
    .update({
      removed_reason: "rescheduled",
      status: "removed",
      updated_at: new Date().toISOString(),
    })
    .eq("booking_id", params.id)
    .in("status", ["reserve", "notified"]);

  if (previousCleanerId) {
    await createInAppNotification(
      previousCleanerId,
      "booking",
      "Job time changed",
      `A customer moved a clean to ${parsed.data.scheduledDate} at ${time}. It will be offered again if you are still the best match.`,
      { booking_id: params.id },
    );
    // Take the old visit out of their calendar; a new invite follows if
    // they accept the new time.
    const { data: cleaner } = await admin
      .from("profiles")
      .select("email,full_name,notification_preferences")
      .eq("id", previousCleanerId)
      .maybeSingle();
    const prefs = (cleaner?.notification_preferences ?? {}) as { email?: boolean };
    if (cleaner?.email && prefs.email !== false) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk";
      await sendBrandedEmail({
        calendar: { audience: "cleaner", bookingId: params.id, kind: "booking", method: "CANCEL" },
        data: {
          actionLabel: "Open your jobs",
          actionUrl: `${appUrl}/cleaner/dashboard`,
          body: `${cleaner.full_name?.split(" ")[0] ? `Hi ${cleaner.full_name.split(" ")[0]}, ` : ""}a customer moved this clean to ${parsed.data.scheduledDate} at ${time}, so it's been taken out of your calendar. It will be offered again if you're still the best match.`,
          bookingId: params.id,
          subject: "Mundoria: a job time changed",
          title: "Job time changed",
        },
        template: "system.generic",
        to: cleaner.email,
      }).catch(() => undefined);
    }
  }

  await runMatchingEngine(params.id);
  await noteBookingInZoho(params.id, "Rescheduled by the customer", `Moved to ${parsed.data.scheduledDate} at ${time}.`);

  return NextResponse.json({
    booking: updated,
    cleanerMustAccept: true,
    success: true,
  });
}
