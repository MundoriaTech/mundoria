// Audit F03: work out what a payout still has to send, from what Stripe has
// ALREADY sent for it, so a retry (a double click, the cron and an admin at
// once, or a retry days later) can never pay the same money twice.

export interface PlanItem {
  id: string;
  amount: number;
  booking_id: string | null;
  stripe_charge_id: string | null;
  stripe_transfer_id: string | null;
}

/** A Stripe transfer already made for this payout (its transfer_group). */
export interface ExistingTransfer {
  id: string;
  amount: number;
  amount_reversed: number;
  payoutItemId: string | null;
}

export interface PayoutPlan {
  /** Transfers Stripe made whose id never reached the item row. */
  record: Array<{ itemId: string; transferId: string }>;
  send: Array<{ itemId: string; amount: number; sourceTransaction: string | null }>;
  /** Money not tied to an item (payouts from before items), still to send. */
  rest: number;
  /** Everything already sent for this payout, net of reversals. */
  alreadySent: number;
  transferIds: string[];
  /** Items left unpaid because their booking has an open chargeback. */
  heldUnpaid: boolean;
}

export function planPayoutTransfers(input: {
  netAmount: number;
  items: PlanItem[];
  heldBookingIds: Set<string>;
  existing: ExistingTransfer[];
}): PayoutPlan {
  const live = input.existing.filter((transfer) => transfer.amount - transfer.amount_reversed > 0);
  const byItem = new Map<string, ExistingTransfer>();
  for (const transfer of live) {
    if (transfer.payoutItemId && !byItem.has(transfer.payoutItemId)) {
      byItem.set(transfer.payoutItemId, transfer);
    }
  }
  const alreadySent = live.reduce(
    (sum, transfer) => sum + transfer.amount - transfer.amount_reversed,
    0,
  );

  const record: PayoutPlan["record"] = [];
  const transferIds = live.map((transfer) => transfer.id);
  const pending: PlanItem[] = [];
  let heldAmount = 0;
  let heldUnpaid = false;
  for (const item of input.items) {
    const found = byItem.get(item.id);
    if (item.stripe_transfer_id || found) {
      if (!item.stripe_transfer_id && found) {
        record.push({ itemId: item.id, transferId: found.id });
      }
      if (item.stripe_transfer_id && !transferIds.includes(item.stripe_transfer_id)) {
        transferIds.push(item.stripe_transfer_id);
      }
      continue;
    }
    if (item.booking_id && input.heldBookingIds.has(item.booking_id)) {
      heldAmount += Number(item.amount);
      heldUnpaid = true;
      continue;
    }
    pending.push(item);
  }

  // Items Stripe has no transfer for but the row says were sent (recorded
  // before transfer groups were looked up) still count as sent.
  const recordedOnly = input.items
    .filter((item) => item.stripe_transfer_id && !live.some((t) => t.id === item.stripe_transfer_id))
    .reduce((sum, item) => sum + Number(item.amount), 0);

  let remaining = Math.max(0, input.netAmount - alreadySent - recordedOnly - heldAmount);
  const send: PayoutPlan["send"] = [];
  for (const item of pending) {
    if (remaining <= 0) break;
    const amount = Math.min(Number(item.amount), remaining);
    if (amount <= 0) continue;
    send.push({ amount, itemId: item.id, sourceTransaction: item.stripe_charge_id });
    remaining -= amount;
  }
  return { alreadySent, heldUnpaid, record, rest: remaining, send, transferIds };
}
