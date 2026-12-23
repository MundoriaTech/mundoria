/**
 * When may the automatic next-day charge take a held card payment?
 *
 * Only once the visit is verified as delivered: the cleaner has checked out
 * (awaiting the customer's confirmation) or the visit is completed. A visit
 * that is still confirmed, en route, in progress, a no-show, disputed or
 * unmatched is never charged automatically; the action centre raises it so
 * Operations can check what happened, then complete the visit (the charge
 * then runs) or release the hold. Cancellation fees use their own path and
 * are not affected. Admins can still capture by hand from the booking.
 */
export const VISIT_DELIVERED_STATUSES = ["awaiting_customer_confirmation", "completed"] as const;

export type CaptureBlockReason =
  | "visit_not_delivered"
  | "capture_paused"
  | "written_off"
  | "not_held";

export type CaptureGateRow = {
  payment_capture_paused_at?: string | null;
  payment_status?: string | null;
  payment_write_off_at?: string | null;
  status?: string | null;
};

export function visitDelivered(status: string | null | undefined) {
  return (VISIT_DELIVERED_STATUSES as readonly string[]).includes(String(status ?? ""));
}

/** Null when the automatic charge may run; otherwise why it must not. */
export function automaticCaptureBlock(row: CaptureGateRow): CaptureBlockReason | null {
  if (row.payment_status !== "held") return "not_held";
  if (row.payment_write_off_at) return "written_off";
  if (row.payment_capture_paused_at) return "capture_paused";
  if (!visitDelivered(row.status)) return "visit_not_delivered";
  return null;
}

/** Thrown when an automatic capture is refused, so callers skip without counting a failed attempt. */
export class CaptureBlockedError extends Error {
  constructor(public readonly reason: CaptureBlockReason) {
    super(`Automatic capture blocked: ${reason}`);
    this.name = "CaptureBlockedError";
  }
}
