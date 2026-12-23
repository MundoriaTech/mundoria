import { endOfMonth, endOfWeek, startOfMonth, startOfWeek } from "date-fns";

import { sendBrandedEmail } from "@/lib/email/send-email";
import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type LedgerEntryType =
  | "refund_clawback"
  | "chargeback_clawback"
  | "dispute_deduct"
  | "manual_debit"
  | "manual_credit"
  | "hold"
  | "hold_release";

export type LedgerEntryStatus =
  | "pending"
  | "applied"
  | "reversed_on_stripe"
  | "held"
  | "released"
  | "cancelled";

export type CleanerLedgerEntry = {
  amount_pence: number;
  applied_at: string | null;
  booking_id: string | null;
  cleaner_id: string;
  created_at: string;
  created_by: string | null;
  entry_type: LedgerEntryType;
  id: string;
  idempotency_key: string;
  metadata: Record<string, unknown>;
  payout_id: string | null;
  payout_item_id: string | null;
  reason: string;
  status: LedgerEntryStatus;
  stripe_reversal_id: string | null;
  stripe_transfer_id: string | null;
};

const LEDGER_SELECT =
  "id,cleaner_id,booking_id,payout_id,payout_item_id,amount_pence,entry_type,status,reason,created_by,idempotency_key,stripe_transfer_id,stripe_reversal_id,metadata,created_at,applied_at";

/**
 * Record a signed cleaner ledger entry and settle it when possible
 * (ADM-12.01). Debits are negative amount_pence.
 */
export async function recordCleanerLedgerEntry(input: {
  amountPence: number;
  bookingId?: string | null;
  cleanerId: string;
  createdBy?: string | null;
  entryType: LedgerEntryType;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  notifyCleaner?: boolean;
  reason: string;
}): Promise<CleanerLedgerEntry> {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("cleaner_ledger_entries")
    .select(LEDGER_SELECT)
    .eq("idempotency_key", input.idempotencyKey)
    .maybeSingle();
  if (existing) return existing as CleanerLedgerEntry;

  if (input.entryType === "hold") {
    return insertAndSettleHold({
      ...input,
      amountPence: 0,
    });
  }
  if (input.entryType === "hold_release") {
    return releaseBookingHolds({
      bookingId: input.bookingId ?? null,
      cleanerId: input.cleanerId,
      createdBy: input.createdBy ?? null,
      idempotencyKey: input.idempotencyKey,
      reason: input.reason,
    });
  }

  const amount = Math.trunc(input.amountPence);
  if (amount === 0) {
    throw new Error("Ledger amount must be non-zero.");
  }

  const { data: inserted, error } = await admin
    .from("cleaner_ledger_entries")
    .insert({
      amount_pence: amount,
      booking_id: input.bookingId ?? null,
      cleaner_id: input.cleanerId,
      created_by: input.createdBy ?? null,
      entry_type: input.entryType,
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata ?? {},
      reason: input.reason,
      status: "pending",
    })
    .select(LEDGER_SELECT)
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await admin
        .from("cleaner_ledger_entries")
        .select(LEDGER_SELECT)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (raced) return raced as CleanerLedgerEntry;
    }
    throw new Error(error.message);
  }

  const settled = await settleLedgerEntry(inserted as CleanerLedgerEntry);
  if (input.notifyCleaner !== false && settled.amount_pence < 0) {
    await notifyCleanerOfDebit(settled).catch(() => undefined);
  }
  return settled;
}

async function insertAndSettleHold(input: {
  amountPence: number;
  bookingId?: string | null;
  cleanerId: string;
  createdBy?: string | null;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  reason: string;
}): Promise<CleanerLedgerEntry> {
  const admin = createAdminClient();
  const { data: inserted, error } = await admin
    .from("cleaner_ledger_entries")
    .insert({
      amount_pence: 0,
      booking_id: input.bookingId ?? null,
      cleaner_id: input.cleanerId,
      created_by: input.createdBy ?? null,
      entry_type: "hold",
      idempotency_key: input.idempotencyKey,
      metadata: input.metadata ?? {},
      reason: input.reason,
      status: "held",
    })
    .select(LEDGER_SELECT)
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await admin
        .from("cleaner_ledger_entries")
        .select(LEDGER_SELECT)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (raced) return raced as CleanerLedgerEntry;
    }
    throw new Error(error.message);
  }
  if (input.bookingId) {
    await admin
      .from("bookings")
      .update({ payout_state: "held" })
      .eq("id", input.bookingId);
  }
  return inserted as CleanerLedgerEntry;
}

async function releaseBookingHolds(input: {
  bookingId: string | null;
  cleanerId: string;
  createdBy: string | null;
  idempotencyKey: string;
  reason: string;
}): Promise<CleanerLedgerEntry> {
  const admin = createAdminClient();
  if (input.bookingId) {
    await admin
      .from("cleaner_ledger_entries")
      .update({
        applied_at: new Date().toISOString(),
        status: "released",
      })
      .eq("booking_id", input.bookingId)
      .eq("entry_type", "hold")
      .eq("status", "held");
  }

  const { data: inserted, error } = await admin
    .from("cleaner_ledger_entries")
    .insert({
      amount_pence: 0,
      booking_id: input.bookingId,
      cleaner_id: input.cleanerId,
      created_by: input.createdBy,
      entry_type: "hold_release",
      idempotency_key: input.idempotencyKey,
      reason: input.reason,
      status: "released",
      applied_at: new Date().toISOString(),
    })
    .select(LEDGER_SELECT)
    .single();
  if (error) {
    if (error.code === "23505") {
      const { data: raced } = await admin
        .from("cleaner_ledger_entries")
        .select(LEDGER_SELECT)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (raced) return raced as CleanerLedgerEntry;
    }
    throw new Error(error.message);
  }
  return inserted as CleanerLedgerEntry;
}

/** Apply a pending debit: reverse Stripe transfer if paid, else cut next payout. */
export async function settleLedgerEntry(
  entry: CleanerLedgerEntry,
): Promise<CleanerLedgerEntry> {
  if (entry.status !== "pending" || entry.amount_pence >= 0) return entry;
  const admin = createAdminClient();
  const debit = Math.abs(entry.amount_pence);

  if (entry.booking_id) {
    const { data: items } = await admin
      .from("payout_items")
      .select("id,amount,payout_id,stripe_transfer_id,cleaner_id")
      .eq("booking_id", entry.booking_id)
      .eq("cleaner_id", entry.cleaner_id)
      .order("created_at");

    const transferred = (items ?? []).filter((row) => row.stripe_transfer_id);
    if (transferred.length) {
      const stripe = getStripe();
      let left = debit;
      let lastReversal: string | null = null;
      let lastTransfer: string | null = null;
      let lastItemId: string | null = null;
      for (const item of transferred) {
        if (left <= 0) break;
        const reverseAmount = Math.min(Number(item.amount), left);
        if (reverseAmount <= 0 || !item.stripe_transfer_id) continue;
        const reversal = await stripe.transfers.createReversal(
          item.stripe_transfer_id,
          {
            amount: reverseAmount,
            metadata: {
              booking_id: entry.booking_id ?? "",
              ledger_entry_id: entry.id,
            },
          },
          { idempotencyKey: `ledger_rev_${entry.id}_${item.id}`.slice(0, 255) },
        );
        lastReversal = reversal.id;
        lastTransfer = item.stripe_transfer_id;
        lastItemId = item.id as string;
        left -= reverseAmount;
      }
      const { data: updated } = await admin
        .from("cleaner_ledger_entries")
        .update({
          applied_at: new Date().toISOString(),
          payout_item_id: lastItemId,
          status: "reversed_on_stripe",
          stripe_reversal_id: lastReversal,
          stripe_transfer_id: lastTransfer,
        })
        .eq("id", entry.id)
        .eq("status", "pending")
        .select(LEDGER_SELECT)
        .maybeSingle();
      if (entry.booking_id) {
        await admin
          .from("bookings")
          .update({ payout_state: "reversed" })
          .eq("id", entry.booking_id);
      }
      return (updated as CleanerLedgerEntry | null) ?? entry;
    }

    // Not yet transferred: reduce the pending payout that holds the items.
    const pendingItem = (items ?? []).find((row) => !row.stripe_transfer_id);
    if (pendingItem?.payout_id) {
      const { data: payout } = await admin
        .from("payouts")
        .select("id,net_amount,status")
        .eq("id", pendingItem.payout_id)
        .maybeSingle();
      if (payout && payout.status === "pending") {
        const nextNet = Math.max(0, Number(payout.net_amount) - debit);
        await admin
          .from("payouts")
          .update({ net_amount: nextNet })
          .eq("id", payout.id);
        const { data: updated } = await admin
          .from("cleaner_ledger_entries")
          .update({
            applied_at: new Date().toISOString(),
            payout_id: payout.id,
            payout_item_id: pendingItem.id,
            status: "applied",
          })
          .eq("id", entry.id)
          .eq("status", "pending")
          .select(LEDGER_SELECT)
          .maybeSingle();
        return (updated as CleanerLedgerEntry | null) ?? entry;
      }
    }
  }

  // Fall back: attach to the cleaner's next (or new) pending payout period.
  const payoutId = await ensurePendingPayoutForDebit(entry.cleaner_id, debit);
  const { data: updated } = await admin
    .from("cleaner_ledger_entries")
    .update({
      applied_at: new Date().toISOString(),
      payout_id: payoutId,
      status: "applied",
    })
    .eq("id", entry.id)
    .eq("status", "pending")
    .select(LEDGER_SELECT)
    .maybeSingle();
  return (updated as CleanerLedgerEntry | null) ?? entry;
}

async function ensurePendingPayoutForDebit(cleanerId: string, debitPence: number) {
  const admin = createAdminClient();
  const { data: existing } = await admin
    .from("payouts")
    .select("id,net_amount")
    .eq("cleaner_id", cleanerId)
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existing) {
    await admin
      .from("payouts")
      .update({
        net_amount: Math.max(0, Number(existing.net_amount) - debitPence),
      })
      .eq("id", existing.id);
    return existing.id as string;
  }

  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("payout_preference")
    .eq("id", cleanerId)
    .maybeSingle();
  const today = new Date();
  const weekly = cleaner?.payout_preference !== "monthly";
  const periodStart = (weekly ? startOfWeek(today, { weekStartsOn: 1 }) : startOfMonth(today))
    .toISOString()
    .slice(0, 10);
  const periodEnd = (weekly ? endOfWeek(today, { weekStartsOn: 1 }) : endOfMonth(today))
    .toISOString()
    .slice(0, 10);
  const { data: created, error } = await admin
    .from("payouts")
    .insert({
      cleaner_id: cleanerId,
      gross_amount: 0,
      net_amount: 0,
      period_end: periodEnd,
      period_start: periodStart,
      status: "pending",
      total_jobs: 0,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return created.id as string;
}

/** Booking IDs whose cleaner pay is held (open chargeback/dispute). */
export async function heldBookingIdsForPayout(payoutId: string): Promise<Set<string>> {
  const admin = createAdminClient();
  const { data: items } = await admin
    .from("payout_items")
    .select("booking_id")
    .eq("payout_id", payoutId);
  const bookingIds = Array.from(
    new Set(
      (items ?? [])
        .map((row) => row.booking_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  if (!bookingIds.length) return new Set();
  const { data: holds } = await admin
    .from("cleaner_ledger_entries")
    .select("booking_id")
    .in("booking_id", bookingIds)
    .eq("entry_type", "hold")
    .eq("status", "held");
  return new Set(
    (holds ?? [])
      .map((row) => row.booking_id as string | null)
      .filter((id): id is string => Boolean(id)),
  );
}

/** Apply any still-pending debits onto this payout before Stripe transfer. */
export async function applyPendingDebitsToPayout(payoutId: string) {
  const admin = createAdminClient();
  const { data: payout } = await admin
    .from("payouts")
    .select("id,cleaner_id,net_amount,status")
    .eq("id", payoutId)
    .maybeSingle();
  // Called by the run that has claimed the payout (status processing).
  if (!payout || !["pending", "processing"].includes(payout.status as string)) {
    return { applied: 0 };
  }

  const { data: pending } = await admin
    .from("cleaner_ledger_entries")
    .select(LEDGER_SELECT)
    .eq("cleaner_id", payout.cleaner_id)
    .eq("status", "pending")
    .lt("amount_pence", 0)
    .order("created_at");

  let applied = 0;
  let net = Number(payout.net_amount);
  for (const row of pending ?? []) {
    const debit = Math.abs(Number(row.amount_pence));
    if (debit <= 0) continue;
    // Audit F03: only the run that actually moves the entry counts it, so
    // two runs at once can't take the same deduction twice.
    const { data: moved } = await admin
      .from("cleaner_ledger_entries")
      .update({
        applied_at: new Date().toISOString(),
        payout_id: payoutId,
        status: "applied",
      })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id");
    if (!moved?.length) continue;
    net = Math.max(0, net - debit);
    applied += debit;
  }
  if (applied > 0) {
    await admin.from("payouts").update({ net_amount: net }).eq("id", payoutId);
  }
  return { applied };
}

/**
 * After a customer refund, claw back proportional cleaner share already
 * scheduled or paid for the booking.
 */
export async function clawbackCleanerPayForRefund(input: {
  bookingId: string;
  createdBy?: string | null;
  refundedPence: number;
  totalChargedPence?: number | null;
}) {
  if (input.refundedPence <= 0) return [] as CleanerLedgerEntry[];
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,amount_total,amount_cleaner,cleaner_id")
    .eq("id", input.bookingId)
    .maybeSingle();
  if (!booking) return [];

  const { data: items } = await admin
    .from("payout_items")
    .select("id,cleaner_id,amount,kind")
    .eq("booking_id", input.bookingId);

  const byCleaner = new Map<string, number>();
  for (const item of items ?? []) {
    if (item.kind === "tip") continue; // tips stay with the cleaner unless separately disputed
    const cleanerId = item.cleaner_id as string;
    byCleaner.set(
      cleanerId,
      (byCleaner.get(cleanerId) ?? 0) + Number(item.amount ?? 0),
    );
  }
  if (!byCleaner.size && booking.cleaner_id && Number(booking.amount_cleaner ?? 0) > 0) {
    byCleaner.set(booking.cleaner_id as string, Number(booking.amount_cleaner));
  }
  if (!byCleaner.size) return [];

  const charged =
    input.totalChargedPence != null && input.totalChargedPence > 0
      ? input.totalChargedPence
      : Number(booking.amount_total ?? 0) || input.refundedPence;
  const ratio = Math.min(1, input.refundedPence / charged);

  const results: CleanerLedgerEntry[] = [];
  for (const [cleanerId, scheduled] of Array.from(byCleaner.entries())) {
    const clawback = Math.round(scheduled * ratio);
    if (clawback <= 0) continue;
    const entry = await recordCleanerLedgerEntry({
      amountPence: -clawback,
      bookingId: input.bookingId,
      cleanerId,
      createdBy: input.createdBy ?? null,
      entryType: "refund_clawback",
      idempotencyKey: `refund_clawback:${input.bookingId}:${cleanerId}:${input.refundedPence}`,
      reason: `Customer refund of £${(input.refundedPence / 100).toFixed(2)}`,
    });
    results.push(entry);
  }
  return results;
}

/** Hold cleaner pay for a booking while a Stripe chargeback is open. */
export async function holdCleanerPayForChargeback(input: {
  bookingId: string;
  disputeId: string;
}) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("cleaner_id")
    .eq("id", input.bookingId)
    .maybeSingle();
  const { data: items } = await admin
    .from("payout_items")
    .select("cleaner_id")
    .eq("booking_id", input.bookingId);
  const cleanerIds = new Set<string>();
  if (booking?.cleaner_id) cleanerIds.add(booking.cleaner_id as string);
  for (const item of items ?? []) {
    if (item.cleaner_id) cleanerIds.add(item.cleaner_id as string);
  }
  const entries: CleanerLedgerEntry[] = [];
  for (const cleanerId of Array.from(cleanerIds)) {
    entries.push(
      await recordCleanerLedgerEntry({
        amountPence: 0,
        bookingId: input.bookingId,
        cleanerId,
        entryType: "hold",
        idempotencyKey: `chargeback_hold:${input.disputeId}:${cleanerId}`,
        notifyCleaner: false,
        reason: `Stripe chargeback ${input.disputeId} opened`,
      }),
    );
  }
  return entries;
}

/** On lost chargeback: release hold and claw back scheduled cleaner share. */
export async function clawbackCleanerPayForChargeback(input: {
  bookingId: string;
  disputeId: string;
  amountPence: number;
}) {
  const admin = createAdminClient();
  const { data: items } = await admin
    .from("payout_items")
    .select("cleaner_id,amount,kind")
    .eq("booking_id", input.bookingId);
  const byCleaner = new Map<string, number>();
  for (const item of items ?? []) {
    if (item.kind === "tip") continue;
    const cleanerId = item.cleaner_id as string;
    byCleaner.set(
      cleanerId,
      (byCleaner.get(cleanerId) ?? 0) + Number(item.amount ?? 0),
    );
  }
  if (!byCleaner.size) {
    const { data: booking } = await admin
      .from("bookings")
      .select("cleaner_id,amount_cleaner")
      .eq("id", input.bookingId)
      .maybeSingle();
    if (booking?.cleaner_id && Number(booking.amount_cleaner ?? 0) > 0) {
      byCleaner.set(
        booking.cleaner_id as string,
        Number(booking.amount_cleaner),
      );
    }
  }

  const totalScheduled = Array.from(byCleaner.values()).reduce((a, b) => a + b, 0);
  const disputeAmount = Math.max(0, Math.trunc(input.amountPence));
  const results: CleanerLedgerEntry[] = [];
  for (const [cleanerId, scheduled] of Array.from(byCleaner.entries())) {
    await recordCleanerLedgerEntry({
      amountPence: 0,
      bookingId: input.bookingId,
      cleanerId,
      entryType: "hold_release",
      idempotencyKey: `chargeback_hold_release:${input.disputeId}:${cleanerId}`,
      notifyCleaner: false,
      reason: `Chargeback ${input.disputeId} closed`,
    });
    const share =
      totalScheduled > 0
        ? Math.round((scheduled / totalScheduled) * disputeAmount)
        : disputeAmount;
    const amount = Math.min(scheduled, share);
    if (amount <= 0) continue;
    results.push(
      await recordCleanerLedgerEntry({
        amountPence: -amount,
        bookingId: input.bookingId,
        cleanerId,
        entryType: "chargeback_clawback",
        idempotencyKey: `chargeback_clawback:${input.disputeId}:${cleanerId}`,
        reason: `Lost Stripe chargeback ${input.disputeId}`,
      }),
    );
  }
  return results;
}

/** Release holds when a chargeback is won / closed without loss. */
export async function releaseCleanerPayHoldsForChargeback(input: {
  bookingId: string;
  disputeId: string;
}) {
  const admin = createAdminClient();
  const { data: holds } = await admin
    .from("cleaner_ledger_entries")
    .select("cleaner_id")
    .eq("booking_id", input.bookingId)
    .eq("entry_type", "hold")
    .eq("status", "held");
  const cleanerIds = new Set(
    (holds ?? []).map((row) => row.cleaner_id as string).filter(Boolean),
  );
  if (!cleanerIds.size) {
    const { data: booking } = await admin
      .from("bookings")
      .select("cleaner_id")
      .eq("id", input.bookingId)
      .maybeSingle();
    if (booking?.cleaner_id) cleanerIds.add(booking.cleaner_id as string);
  }
  const results: CleanerLedgerEntry[] = [];
  for (const cleanerId of Array.from(cleanerIds)) {
    results.push(
      await recordCleanerLedgerEntry({
        amountPence: 0,
        bookingId: input.bookingId,
        cleanerId,
        entryType: "hold_release",
        idempotencyKey: `chargeback_hold_release:${input.disputeId}:${cleanerId}`,
        notifyCleaner: false,
        reason: `Chargeback ${input.disputeId} closed without clawback`,
      }),
    );
  }
  return results;
}

export async function listLedgerEntriesForPayout(payoutId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("cleaner_ledger_entries")
    .select(LEDGER_SELECT)
    .eq("payout_id", payoutId)
    .order("created_at", { ascending: true });
  return (data ?? []) as CleanerLedgerEntry[];
}

export async function listLedgerEntriesForBooking(bookingId: string) {
  const admin = createAdminClient();
  const { data } = await admin
    .from("cleaner_ledger_entries")
    .select(LEDGER_SELECT)
    .eq("booking_id", bookingId)
    .order("created_at", { ascending: false });
  return (data ?? []) as CleanerLedgerEntry[];
}

async function notifyCleanerOfDebit(entry: CleanerLedgerEntry) {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("email,full_name,notification_preferences")
    .eq("id", entry.cleaner_id)
    .maybeSingle();
  const prefs = profile?.notification_preferences as { email?: boolean } | null;
  if (!profile?.email || prefs?.email === false) return;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
  await sendBrandedEmail({
    data: {
      actionLabel: "Open earnings",
      actionUrl: `${appUrl}/cleaner/earnings`,
      body: `£${(Math.abs(entry.amount_pence) / 100).toFixed(2)} will be deducted from your next Mundoria payout. Reason: ${entry.reason}`,
      firstName: (profile.full_name as string | null)?.split(" ")[0],
      subject: "A deduction was made from your Mundoria earnings",
      title: "Payout deduction",
    },
    template: "system.generic",
    to: profile.email as string,
  });
}
