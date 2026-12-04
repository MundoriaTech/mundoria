import {
  cancellationWriteFields,
  planCancellationFee,
  type CancellationPolicySnapshot,
} from "@/lib/bookings/cancel-booking";
import { refundBookingPayment } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { endOfMonth, endOfWeek, startOfMonth, startOfWeek } from "date-fns";

const CLEANER_ACCEPTED = [
  "confirmed",
  "cleaner_en_route",
  "in_progress",
  "awaiting_customer_confirmation",
] as const;

export type AdminCancelPreview = {
  amountTotalPence: number;
  cleanerAccepted: boolean;
  cleanerCompensationPence: number;
  cleanerId: string | null;
  feePence: number;
  freeCancelHours: number;
  hoursUntilStart: number | null;
  platformSharePence: number;
  refundPence: number;
  snapshot: CancellationPolicySnapshot;
  waiveAvailable: boolean;
};

function cleanerHadAccepted(status: string, cleanerId: string | null) {
  return Boolean(cleanerId) && (CLEANER_ACCEPTED as readonly string[]).includes(status);
}

/**
 * Impact preview for an admin cancellation (ADM-13.02). Matches the customer
 * fee rule, then layers cleaner compensation when the cleaner had accepted.
 */
export async function previewAdminCancellation(
  bookingId: string,
  options?: { waiveFee?: boolean },
): Promise<AdminCancelPreview | null> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,status,cleaner_id,amount_total,amount_cleaner,amount_platform,scheduled_date,scheduled_start_time,payment_status",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return null;

  const plan = await planCancellationFee({
    amountTotalPence: Number(booking.amount_total ?? 0),
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
    waiveFee: Boolean(options?.waiveFee),
  });
  const accepted = cleanerHadAccepted(
    String(booking.status),
    booking.cleaner_id,
  );
  // Compensate when the cleaner had accepted and this isn't a free systemic
  // cancel — including when finance waives the customer fee (Mundoria covers it).
  const naturalFee = options?.waiveFee
    ? (
        await planCancellationFee({
          amountTotalPence: Number(booking.amount_total ?? 0),
          scheduledDate: booking.scheduled_date,
          scheduledStartTime: String(booking.scheduled_start_time).slice(0, 5),
        })
      ).feePence
    : plan.feePence;
  const compensationPence =
    accepted && naturalFee > 0
      ? Math.max(0, Math.round(Number(booking.amount_cleaner ?? 0)))
      : 0;

  const snapshot: CancellationPolicySnapshot = {
    ...plan.snapshot,
    compensationPence,
    compensationRule: accepted ? "cleaner_share_if_accepted" : "none",
  };

  return {
    amountTotalPence: plan.totalPence,
    cleanerAccepted: accepted,
    cleanerCompensationPence: compensationPence,
    cleanerId: booking.cleaner_id,
    feePence: plan.feePence,
    freeCancelHours: plan.freeCancelHours,
    hoursUntilStart: plan.snapshot.hoursUntilStart,
    platformSharePence: Math.max(
      0,
      Math.round(Number(booking.amount_platform ?? 0)),
    ),
    refundPence: plan.refundPence,
    snapshot,
    waiveAvailable: naturalFee > 0,
  };
}

/**
 * Execute an admin cancellation with optional fee waiver and cleaner
 * compensation. Payment side-effects mirror the customer cancel path.
 */
export async function executeAdminCancellation(input: {
  actorId: string;
  bookingId: string;
  reasonNote: string;
  waiveFee?: boolean;
}): Promise<AdminCancelPreview> {
  const preview = await previewAdminCancellation(input.bookingId, {
    waiveFee: input.waiveFee,
  });
  if (!preview) throw new Error("Booking not found.");

  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,status,customer_id,cleaner_id,payment_status,amount_total,stripe_payment_intent_id,stripe_payment_method_id",
    )
    .eq("id", input.bookingId)
    .maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  if (booking.status === "cancelled") {
    throw new Error("This booking is already cancelled.");
  }

  const fee = preview.feePence;
  const refundAmount = preview.refundPence;
  const total = preview.amountTotalPence;
  let paymentStatus: string = booking.payment_status;

  if (booking.stripe_payment_intent_id) {
    if (fee <= 0) {
      await refundBookingPayment(input.bookingId).catch(() => undefined);
      paymentStatus =
        booking.payment_status === "held" ? "refunded" : booking.payment_status;
    } else if (refundAmount > 0) {
      await refundBookingPayment(input.bookingId, refundAmount);
      paymentStatus = fee >= total ? "released" : "refunded";
    } else if (fee >= total && total > 0) {
      const stripe = getStripe();
      const intent = await stripe.paymentIntents.retrieve(
        booking.stripe_payment_intent_id,
      );
      if (intent.status === "requires_capture") {
        await stripe.paymentIntents.capture(intent.id);
      }
      paymentStatus = "released";
    } else {
      await refundBookingPayment(input.bookingId).catch(() => undefined);
      paymentStatus = "refunded";
    }
  } else if (
    fee > 0 &&
    booking.stripe_payment_method_id &&
    booking.customer_id
  ) {
    const { data: profile } = await admin
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", booking.customer_id)
      .single();
    if (!profile?.stripe_customer_id) {
      throw new Error("The customer has no Stripe customer to charge.");
    }
    const intent = await getStripe().paymentIntents.create(
      {
        amount: fee,
        confirm: true,
        currency: "gbp",
        customer: profile.stripe_customer_id,
        metadata: {
          booking_id: input.bookingId,
          cancellation_fee: "true",
          supabase_user_id: booking.customer_id,
        },
        off_session: true,
        payment_method: booking.stripe_payment_method_id,
      },
      { idempotencyKey: `admin_cancel_fee_${input.bookingId}_${fee}`.slice(0, 255) },
    );
    if (intent.status !== "succeeded") {
      throw new Error(`Cancellation fee status ${intent.status}`);
    }
    paymentStatus = "released";
    await admin
      .from("bookings")
      .update({ stripe_payment_intent_id: intent.id })
      .eq("id", input.bookingId);
  }

  if (preview.cleanerCompensationPence > 0 && preview.cleanerId) {
    await scheduleCancellationCompensation({
      amountPence: preview.cleanerCompensationPence,
      bookingId: input.bookingId,
      cleanerId: preview.cleanerId,
    });
  }

  const { error } = await admin
    .from("bookings")
    .update({
      ...cancellationWriteFields({
        cancelledBy: input.actorId,
        initiator: "admin",
        reasonNote: input.reasonNote,
        snapshot: preview.snapshot,
        type: "admin_cancel",
      }),
      cancellation_compensation_pence: preview.cleanerCompensationPence || null,
      cancellation_fee_waived_at: input.waiveFee
        ? new Date().toISOString()
        : null,
      cancellation_fee_waived_by: input.waiveFee ? input.actorId : null,
      payment_status: paymentStatus,
    })
    .eq("id", input.bookingId);
  if (error) throw new Error(error.message);

  return preview;
}

async function scheduleCancellationCompensation(input: {
  amountPence: number;
  bookingId: string;
  cleanerId: string;
}) {
  const admin = createAdminClient();
  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("payout_preference")
    .eq("id", input.cleanerId)
    .maybeSingle();
  const today = new Date();
  const weekly = cleaner?.payout_preference !== "monthly";
  const periodStart = weekly
    ? startOfWeek(today, { weekStartsOn: 1 })
    : startOfMonth(today);
  const periodEnd = weekly
    ? endOfWeek(today, { weekStartsOn: 1 })
    : endOfMonth(today);

  const { data: existing } = await admin
    .from("payouts")
    .select("*")
    .eq("cleaner_id", input.cleanerId)
    .eq("period_start", periodStart.toISOString().slice(0, 10))
    .eq("period_end", periodEnd.toISOString().slice(0, 10))
    .eq("status", "pending")
    .maybeSingle();

  let payoutId: string;
  if (existing) {
    await admin
      .from("payouts")
      .update({
        gross_amount: Number(existing.gross_amount) + input.amountPence,
        net_amount: Number(existing.net_amount) + input.amountPence,
      })
      .eq("id", existing.id);
    payoutId = existing.id as string;
  } else {
    const { data: payout, error } = await admin
      .from("payouts")
      .insert({
        cleaner_id: input.cleanerId,
        gross_amount: input.amountPence,
        net_amount: input.amountPence,
        period_end: periodEnd.toISOString().slice(0, 10),
        period_start: periodStart.toISOString().slice(0, 10),
        status: "pending",
        total_jobs: 0,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    payoutId = payout.id as string;
  }

  await admin.from("payout_items").upsert(
    {
      amount: input.amountPence,
      booking_id: input.bookingId,
      cleaner_id: input.cleanerId,
      kind: "cancellation_compensation",
      payout_id: payoutId,
    },
    { onConflict: "payout_id,booking_id,kind" },
  );
}
