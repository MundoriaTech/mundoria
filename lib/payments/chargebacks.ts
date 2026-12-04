import { upsertActionItem } from "@/lib/admin/action-items";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import type Stripe from "stripe";

function mapDisputeStatus(status: Stripe.Dispute.Status): string {
  return status;
}

async function findBookingId(input: {
  chargeId: string | null;
  paymentIntentId: string | null;
}): Promise<string | null> {
  const admin = createAdminClient();
  if (input.paymentIntentId) {
    const { data } = await admin
      .from("bookings")
      .select("id")
      .eq("stripe_payment_intent_id", input.paymentIntentId)
      .maybeSingle();
    if (data?.id) return data.id;
  }
  if (input.chargeId) {
    const { data } = await admin
      .from("bookings")
      .select("id")
      .or(
        `stripe_payment_intent_id.eq.${input.chargeId},stripe_recovery_payment_intent_id.eq.${input.chargeId}`,
      )
      .maybeSingle();
    if (data?.id) return data.id;
  }
  return null;
}

/** Assemble a first-pass evidence pack from booking records (ADM-11.03). */
export async function buildChargebackEvidencePack(bookingId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select(
      "id,status,scheduled_date,scheduled_start_time,actual_start_time,actual_end_time,arrived_at,checkin_verified,cleaner_id,customer_id,amount_total,service_type",
    )
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking) return {};

  const [{ data: messages }, { data: history }] = await Promise.all([
    admin
      .from("messages")
      .select("id,created_at,sender_id")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: false })
      .limit(50),
    admin
      .from("booking_status_history")
      .select("status,created_at")
      .eq("booking_id", bookingId)
      .order("created_at", { ascending: true })
      .limit(40),
  ]);

  return {
    arrivedAt: booking.arrived_at,
    actualEndTime: booking.actual_end_time,
    actualStartTime: booking.actual_start_time,
    amountTotalPence: booking.amount_total,
    checkinVerified: booking.checkin_verified,
    cleanerId: booking.cleaner_id,
    customerId: booking.customer_id,
    messageCount: messages?.length ?? 0,
    scheduledDate: booking.scheduled_date,
    scheduledStartTime: booking.scheduled_start_time,
    serviceType: booking.service_type,
    status: booking.status,
    statusHistory: history ?? [],
  };
}

/**
 * Upsert a Stripe dispute into stripe_chargebacks, pause capture, raise an
 * action item, and freeze a first evidence pack when we can link a booking.
 */
export async function syncStripeDispute(dispute: Stripe.Dispute) {
  const admin = createAdminClient();
  const chargeId =
    typeof dispute.charge === "string"
      ? dispute.charge
      : dispute.charge?.id ?? null;
  const paymentIntentId =
    typeof dispute.payment_intent === "string"
      ? dispute.payment_intent
      : dispute.payment_intent?.id ?? null;

  const bookingId = await findBookingId({ chargeId, paymentIntentId });
  const evidencePack = bookingId
    ? await buildChargebackEvidencePack(bookingId)
    : {};

  const status = mapDisputeStatus(dispute.status);
  const closed =
    status === "won" ||
    status === "lost" ||
    status === "warning_closed" ||
    status === "charge_refunded";

  const row = {
    amount_pence: dispute.amount,
    booking_id: bookingId,
    closed_at: closed ? new Date().toISOString() : null,
    currency: dispute.currency,
    evidence_due_by: dispute.evidence_details?.due_by
      ? new Date(dispute.evidence_details.due_by * 1000).toISOString()
      : null,
    evidence_pack: evidencePack,
    evidence_submitted_at: dispute.evidence_details?.submission_count
      ? new Date().toISOString()
      : null,
    fee_pence:
      typeof dispute.balance_transactions?.[0]?.fee === "number"
        ? dispute.balance_transactions[0].fee
        : null,
    reason: dispute.reason,
    status,
    stripe_charge_id: chargeId,
    stripe_dispute_id: dispute.id,
    stripe_payload: dispute as unknown as Record<string, unknown>,
    stripe_payment_intent_id: paymentIntentId,
    updated_at: new Date().toISOString(),
  };

  const { data: saved, error } = await admin
    .from("stripe_chargebacks")
    .upsert(row, { onConflict: "stripe_dispute_id" })
    .select("id,booking_id,status,evidence_due_by,amount_pence")
    .single();
  if (error) throw new Error(error.message);

  if (bookingId) {
    if (!closed) {
      await admin
        .from("bookings")
        .update({
          payment_capture_paused_at: new Date().toISOString(),
          status: "disputed",
        })
        .eq("id", bookingId)
        .neq("status", "cancelled");
      // ADM-12.01: hold cleaner pay for this booking until the dispute closes.
      const {
        holdCleanerPayForChargeback,
      } = await import("@/lib/payments/ledger");
      await holdCleanerPayForChargeback({
        bookingId,
        disputeId: dispute.id,
      }).catch((error) => console.error("[chargeback] hold", error));
    } else {
      // Capture can resume once the chargeback is closed; leave visit status
      // as disputed/completed for history — finance uses the chargeback row.
      await admin
        .from("bookings")
        .update({ payment_capture_paused_at: null })
        .eq("id", bookingId);
      const {
        clawbackCleanerPayForChargeback,
        releaseCleanerPayHoldsForChargeback,
      } = await import("@/lib/payments/ledger");
      if (status === "lost" || status === "charge_refunded") {
        await clawbackCleanerPayForChargeback({
          amountPence: dispute.amount,
          bookingId,
          disputeId: dispute.id,
        }).catch((error) => console.error("[chargeback] clawback", error));
      } else {
        await releaseCleanerPayHoldsForChargeback({
          bookingId,
          disputeId: dispute.id,
        }).catch((error) => console.error("[chargeback] release", error));
      }
    }
  }

  if (!closed) {
    await upsertActionItem({
      bookingId,
      dedupeKey: `chargeback_opened:${dispute.id}`,
      detail: `A Stripe chargeback of £${(dispute.amount / 100).toFixed(2)} needs a response${
        row.evidence_due_by
          ? ` by ${new Date(row.evidence_due_by).toLocaleString("en-GB")}`
          : ""
      }.`,
      dueAt: row.evidence_due_by,
      priority: "urgent",
      title: "Stripe chargeback opened",
      type: "chargeback_opened",
    });
    await alertAdmins(
      "chargeback_opened",
      "A Stripe chargeback needs attention",
      `Dispute ${dispute.id} for £${(dispute.amount / 100).toFixed(2)} (${dispute.reason ?? "no reason"}).`,
      { booking_id: bookingId ?? undefined, dispute_id: dispute.id },
    ).catch(() => undefined);
  }

  return saved;
}
