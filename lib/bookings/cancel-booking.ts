import {
  cancellationFeePence,
  DEFAULT_FREE_CANCEL_HOURS,
  hoursUntilBookingStart,
} from "@/lib/bookings/fees";
import { getPaymentTimingSettings } from "@/lib/payments/lifecycle";
import { createAdminClient } from "@/lib/supabase/admin";

/** PRD's ten cancellation types (ADM-13.01). */
export const CANCELLATION_TYPES = [
  "customer_request",
  "customer_series",
  "skipped_visit",
  "holiday_pause",
  "frequency_change",
  "admin_cancel",
  "safety_cancel",
  "no_cleaner",
  "no_replacement",
  "payment_failure",
] as const;

export type CancellationType = (typeof CANCELLATION_TYPES)[number];

export const CANCELLATION_INITIATORS = [
  "customer",
  "cleaner",
  "admin",
  "system",
] as const;

export type CancellationInitiator = (typeof CANCELLATION_INITIATORS)[number];

/** Bump when fee / compensation rules change so snapshots stay comparable. */
export const CANCELLATION_POLICY_VERSION = 1;

export type CancellationPolicySnapshot = {
  amountTotalPence: number;
  compensationPence: number;
  /** 13.02 fills this; systemic free cancels stay "none". */
  compensationRule: "none" | "cleaner_share_if_accepted";
  computedAt: string;
  feePence: number;
  feeRule: "full_or_zero";
  freeCancelHours: number;
  hoursUntilStart: number | null;
  refundPence: number;
  version: number;
};

export type CancellationFeePlan = {
  feePence: number;
  freeCancelHours: number;
  hoursUntilStart: number;
  refundPence: number;
  snapshot: CancellationPolicySnapshot;
  totalPence: number;
};

/** Work out the customer fee against current platform settings (not yet frozen). */
export async function planCancellationFee(input: {
  amountTotalPence: number;
  scheduledDate: string;
  scheduledStartTime: string;
  /** Systemic / free cancels skip the late-cancel fee. */
  waiveFee?: boolean;
}): Promise<CancellationFeePlan> {
  const settings = await getPaymentTimingSettings();
  const freeCancelHours =
    settings.payment_preauth_hours_before || DEFAULT_FREE_CANCEL_HOURS;
  const hoursUntilStart = hoursUntilBookingStart(
    input.scheduledDate,
    String(input.scheduledStartTime).slice(0, 5),
  );
  const totalPence = Math.max(0, Math.round(input.amountTotalPence));
  const feePence = input.waiveFee
    ? 0
    : cancellationFeePence({
        amountTotal: totalPence,
        freeCancelHours,
        hoursUntilStart,
      });
  const refundPence = Math.max(0, totalPence - feePence);
  const snapshot: CancellationPolicySnapshot = {
    amountTotalPence: totalPence,
    compensationPence: 0,
    compensationRule: "none",
    computedAt: new Date().toISOString(),
    feePence,
    feeRule: "full_or_zero",
    freeCancelHours,
    hoursUntilStart: Number.isFinite(hoursUntilStart) ? hoursUntilStart : null,
    refundPence,
    version: CANCELLATION_POLICY_VERSION,
  };
  return {
    feePence,
    freeCancelHours,
    hoursUntilStart,
    refundPence,
    snapshot,
    totalPence,
  };
}

/** Free systemic / ops cancel snapshot (fee and compensation both zero). */
export function freeCancellationSnapshot(
  amountTotalPence = 0,
): CancellationPolicySnapshot {
  return {
    amountTotalPence: Math.max(0, Math.round(amountTotalPence)),
    compensationPence: 0,
    compensationRule: "none",
    computedAt: new Date().toISOString(),
    feePence: 0,
    feeRule: "full_or_zero",
    freeCancelHours: DEFAULT_FREE_CANCEL_HOURS,
    hoursUntilStart: null,
    refundPence: Math.max(0, Math.round(amountTotalPence)),
    version: CANCELLATION_POLICY_VERSION,
  };
}

/**
 * Columns every cancel write must set (ADM-13.01). Merge into existing
 * `.update({...})` calls so path-specific filters and payment fields stay local.
 */
export function cancellationWriteFields(input: {
  cancelledBy: string | null;
  initiator: CancellationInitiator;
  reasonNote: string;
  snapshot?: CancellationPolicySnapshot;
  type: CancellationType;
}): Record<string, unknown> {
  const snapshot = input.snapshot ?? freeCancellationSnapshot();
  return {
    cancellation_fee_pence: snapshot.feePence,
    cancellation_initiator: input.initiator,
    cancellation_policy_snapshot: snapshot,
    cancellation_reason: input.reasonNote,
    cancellation_refund_pence: snapshot.refundPence,
    cancellation_type: input.type,
    cancelled_at: new Date().toISOString(),
    cancelled_by: input.cancelledBy,
    status: "cancelled",
  };
}

/**
 * Mark a booking cancelled with taxonomy + frozen policy snapshot.
 * Callers own Stripe side-effects and pass the resulting payment_status.
 */
export async function applyCancellation(input: {
  bookingId: string;
  cancelledBy: string | null;
  initiator: CancellationInitiator;
  /** Extra columns to merge (e.g. cleaner_id null). */
  patch?: Record<string, unknown>;
  paymentStatus?: string;
  reasonNote: string;
  /** Pre-built plan; when omitted a free systemic snapshot is stored. */
  snapshot?: CancellationPolicySnapshot;
  type: CancellationType;
}): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin
    .from("bookings")
    .update({
      ...cancellationWriteFields({
        cancelledBy: input.cancelledBy,
        initiator: input.initiator,
        reasonNote: input.reasonNote,
        snapshot: input.snapshot,
        type: input.type,
      }),
      ...(input.paymentStatus ? { payment_status: input.paymentStatus } : {}),
      ...(input.patch ?? {}),
    })
    .eq("id", input.bookingId);
  if (error) throw new Error(error.message);
}
