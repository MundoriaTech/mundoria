import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import {
  cancellationWriteFields,
  planCancellationFee,
} from "@/lib/bookings/cancel-booking";
import { canCustomerChangeSchedule } from "@/lib/bookings/schedule";
import { ukTodayIso } from "@/lib/cleaner/diary-dates";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { cancelSeriesVisits } from "@/lib/bookings/series-actions";
import { refundBookingPayment } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const schema = z
  .object({
    /** Work out the charge and refund without cancelling anything. */
    preview: z.boolean().optional(),
    reason: z.string().trim().max(500).default(""),
    scope: z.enum(["visit", "series"]).default("visit"),
  })
  .refine((value) => value.preview || value.reason.length >= 3);

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please include a cancellation reason." },
      { status: 400 },
    );
  }

  const { supabase, user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { data: booking } = await supabase
    .from("bookings")
    .select("*")
    .eq("id", params.id)
    .eq("customer_id", user.id)
    .single();
  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  if (parsed.data.preview) {
    return NextResponse.json(
      await cancellationPreview(booking, parsed.data.scope, user.id),
    );
  }

  // Cancelling always cancels. The reason is free text for our records and is
  // never read as an instruction: a cleaner change has its own endpoint
  // (POST /api/bookings/[id]/change-pro) and its own button.
  if (parsed.data.scope === "series" && booking.is_recurring) {
    try {
      const result = await cancelSeriesVisits({
        bookingId: params.id,
        customerId: user.id,
        reason: parsed.data.reason,
      });
      return NextResponse.json({ ...result, success: true });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Unable to cancel the series." },
        { status: 400 },
      );
    }
  }

  if (
    !canCustomerChangeSchedule({
      actualStartTime: booking.actual_start_time,
      checkinVerified: booking.checkin_verified,
      scheduledDate: booking.scheduled_date,
      scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
      status: booking.status,
    })
  ) {
    return NextResponse.json(
      { error: "This booking can no longer be cancelled online." },
      { status: 400 },
    );
  }

  const feePlan = await planCancellationFee({
    amountTotalPence: Number(booking.amount_total ?? 0),
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
  });
  const total = feePlan.totalPence;
  const fee = feePlan.feePence;
  const refundAmount = feePlan.refundPence;
  let paymentStatus: "unpaid" | "held" | "released" | "refunded" =
    booking.payment_status;

  if (booking.stripe_payment_intent_id) {
    try {
      if (fee <= 0) {
        await refundBookingPayment(params.id);
        paymentStatus = "refunded";
      } else if (refundAmount > 0) {
        await refundBookingPayment(params.id, refundAmount);
        paymentStatus = fee >= total ? "released" : "refunded";
      } else if (fee >= total && total > 0) {
        // Keep full amount: capture held auth, or leave succeeded charge as-is.
        const stripe = getStripe();
        const intent = await stripe.paymentIntents.retrieve(
          booking.stripe_payment_intent_id,
        );
        if (intent.status === "requires_capture") {
          await stripe.paymentIntents.capture(intent.id);
        }
        paymentStatus = "released";
      } else {
        await refundBookingPayment(params.id);
        paymentStatus = "refunded";
      }
    } catch {
      return NextResponse.json(
        { error: "Unable to process cancellation payment." },
        { status: 400 },
      );
    }
  } else if (fee > 0 && booking.stripe_payment_method_id) {
    // No hold yet, charge the cancellation fee off-session from the saved card.
    try {
      const adminClient = createAdminClient();
      const { data: profile } = await adminClient
        .from("profiles")
        .select("stripe_customer_id")
        .eq("id", user.id)
        .single();
      if (!profile?.stripe_customer_id) {
        throw new Error("Missing Stripe customer");
      }
      const intent = await getStripe().paymentIntents.create(
        {
          amount: fee,
          confirm: true,
          currency: "gbp",
          customer: profile.stripe_customer_id,
          metadata: {
            booking_id: params.id,
            cancellation_fee: "true",
            supabase_user_id: user.id,
          },
          off_session: true,
          payment_method: booking.stripe_payment_method_id,
        },
        { idempotencyKey: `cancel_fee_${params.id}_${fee}`.slice(0, 255) },
      );
      if (intent.status !== "succeeded") {
        throw new Error(`Cancellation fee status ${intent.status}`);
      }
      paymentStatus = "released";
      await adminClient
        .from("bookings")
        .update({ stripe_payment_intent_id: intent.id })
        .eq("id", params.id);
    } catch {
      return NextResponse.json(
        { error: "Unable to process cancellation payment." },
        { status: 400 },
      );
    }
  } else if (fee <= 0) {
    paymentStatus =
      booking.payment_status === "held" ? "refunded" : booking.payment_status;
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("bookings")
    .update({
      ...cancellationWriteFields({
        cancelledBy: user.id,
        initiator: "customer",
        reasonNote: parsed.data.reason,
        snapshot: feePlan.snapshot,
        type: "customer_request",
      }),
      payment_status: paymentStatus,
    })
    .eq("id", params.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await admin.from("notifications").insert({
    body:
      fee > 0
        ? `Cancelled. Cancellation fee £${(fee / 100).toFixed(2)}; £${(refundAmount / 100).toFixed(2)} refunded.`
        : booking.stripe_payment_intent_id
          ? "Your payment has been refunded in full."
          : "Your booking was cancelled. No charge was taken.",
    data: {
      booking_id: params.id,
      cancellation_fee_pence: fee,
      refund_pence: refundAmount,
    },
    title: "Booking cancelled",
    type: "booking_cancelled",
    user_id: user.id,
  });

  if (booking.cleaner_id) {
    const { data: cleaner } = await admin
      .from("profiles")
      .select("email,full_name,notification_preferences")
      .eq("id", booking.cleaner_id)
      .maybeSingle();
    const preferences = cleaner?.notification_preferences as
      | { email?: boolean }
      | null;
    await admin.from("notifications").insert({
      body: "The customer cancelled this visit.",
      data: { booking_id: params.id },
      title: "Job cancelled",
      type: "job_cancelled",
      user_id: booking.cleaner_id,
    });
    if (cleaner?.email && preferences?.email !== false) {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
      await sendBrandedEmail({
        data: {
          appUrl,
          bookingId: params.id,
          jobUrl: `${appUrl}/cleaner/jobs`,
          reason: parsed.data.reason,
          scheduledDate: booking.scheduled_date,
          scheduledTime: String(booking.scheduled_start_time).slice(0, 5),
        },
        template: "cleaner.job_cancelled",
        to: cleaner.email,
      });
    }
  }

  await noteBookingInZoho(
    params.id,
    "Cancelled by the customer",
    [
      parsed.data.reason ? `Reason: ${parsed.data.reason}` : null,
      fee > 0 ? `Cancellation fee £${(fee / 100).toFixed(2)}.` : null,
      refundAmount > 0 && booking.stripe_payment_intent_id ? `Refunded £${(refundAmount / 100).toFixed(2)}.` : null,
    ]
      .filter(Boolean)
      .join(" "),
  );

  // One visit of a regular clean is a skip: the plan carries on, so book
  // the next visit now rather than waiting for the nightly job.
  if (booking.is_recurring) {
    try {
      const { ensureFollowOnForParent } = await import("@/lib/bookings/recurring");
      await ensureFollowOnForParent(admin, booking.parent_booking_id ?? booking.id);
    } catch {
      // The rolling job books it later.
    }
  }

  return NextResponse.json({
    cancellationFeePence: fee,
    refundPence: refundAmount,
    success: true,
  });
}

type CancelBooking = {
  actual_start_time: string | null;
  amount_total: number | null;
  checkin_verified: boolean | null;
  id: string;
  is_recurring: boolean | null;
  parent_booking_id: string | null;
  payment_status: string;
  scheduled_date: string;
  scheduled_start_time: string;
  status: string;
};

const OPEN_FOR_CANCEL = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
];

/** What a cancellation would cost, shown before the customer confirms. */
async function cancellationPreview(
  booking: CancelBooking,
  scope: "visit" | "series",
  customerId: string,
) {
  const total = Number(booking.amount_total ?? 0);
  const collected = ["held", "released"].includes(booking.payment_status)
    ? total
    : 0;
  if (scope === "series" && booking.is_recurring) {
    const rootId = booking.parent_booking_id ?? booking.id;
    const { data: visits } = await createAdminClient()
      .from("bookings")
      .select("id,scheduled_date,scheduled_start_time")
      .eq("customer_id", customerId)
      .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`)
      .gte("scheduled_date", ukTodayIso())
      .in("status", OPEN_FOR_CANCEL)
      .order("scheduled_date");
    const { data: root } = await createAdminClient()
      .from("bookings")
      .select("series_ended_at")
      .eq("id", rootId)
      .maybeSingle();
    return {
      // Ending is allowed while the plan runs, even between booked visits.
      allowed: (visits ?? []).length > 0 || !root?.series_ended_at,
      amountCollectedPence: collected,
      cancellationFeePence: 0,
      originalTotalPence: total,
      preview: true,
      refundPence: collected,
      scope,
      visits: (visits ?? []).map((visit) => ({
        date: visit.scheduled_date,
        id: visit.id,
        time: String(visit.scheduled_start_time).slice(0, 5),
      })),
    };
  }
  const allowed = canCustomerChangeSchedule({
    actualStartTime: booking.actual_start_time,
    checkinVerified: booking.checkin_verified,
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
    status: booking.status,
  });
  const plan = await planCancellationFee({
    amountTotalPence: total,
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
  });
  return {
    allowed,
    amountCollectedPence: collected,
    cancellationFeePence: plan.feePence,
    freeCancelHours: plan.freeCancelHours,
    originalTotalPence: total,
    preview: true,
    refundPence: Math.max(0, collected - plan.feePence),
    scope,
  };
}
