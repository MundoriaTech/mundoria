import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// Audit F03: a payout's total is worked out from its lines, never added to.
// Each booking's visit, waiting charge or cancellation pay is one line, made
// once (a unique index backs this), so running the payout step again for the
// same booking can never pay the cleaner twice or inflate the header.

export const ONCE_PER_BOOKING_KINDS = [
  "visit",
  "waiting_charge",
  "cancellation_compensation",
] as const;

export interface PayoutLine {
  amount: number | string | null;
  booking_id: string | null;
  kind: string;
}

/** Net = lines less deductions already taken from this payout (never below 0). */
export function payoutTotalsFromLines(
  lines: PayoutLine[],
  appliedDebitsPence: number[],
) {
  const lineTotal = lines.reduce((sum, line) => sum + Number(line.amount ?? 0), 0);
  const debits = appliedDebitsPence.reduce((sum, value) => sum + Math.abs(Number(value)), 0);
  const jobs = new Set(
    lines
      .filter((line) => line.kind === "visit" && line.booking_id)
      .map((line) => line.booking_id as string),
  );
  return { netAmount: Math.max(0, lineTotal - debits), totalJobs: jobs.size };
}

/** The cleaner's pending payout for this period, made empty if there is none. */
export async function pendingPayoutFor(
  admin: AdminClient,
  input: { cleanerId: string; periodEnd: string; periodStart: string },
) {
  const find = () =>
    admin
      .from("payouts")
      .select("id")
      .eq("cleaner_id", input.cleanerId)
      .eq("period_start", input.periodStart)
      .eq("period_end", input.periodEnd)
      .eq("status", "pending")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
  const { data: existing } = await find();
  if (existing) return { created: false, id: existing.id as string };
  const { data: created, error } = await admin
    .from("payouts")
    .insert({
      cleaner_id: input.cleanerId,
      gross_amount: 0,
      net_amount: 0,
      period_end: input.periodEnd,
      period_start: input.periodStart,
      status: "pending",
      total_jobs: 0,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { created: true, id: created.id as string };
}

/** True when this cleaner already has this kind of line for the booking. */
export async function payoutLineExists(
  admin: AdminClient,
  input: { bookingId: string; cleanerId: string; kind: string },
) {
  const { data } = await admin
    .from("payout_items")
    .select("id")
    .eq("booking_id", input.bookingId)
    .eq("cleaner_id", input.cleanerId)
    .eq("kind", input.kind)
    .limit(1);
  return Boolean(data?.length);
}

/** Insert lines; a line that already exists is left alone. Returns kinds added. */
export async function addPayoutLines(
  admin: AdminClient,
  lines: Array<Record<string, unknown> & { kind: string }>,
) {
  const added: string[] = [];
  for (const line of lines) {
    const { error } = await admin.from("payout_items").insert(line);
    if (!error) {
      added.push(line.kind);
      continue;
    }
    if (error.code !== "23505") throw new Error(error.message);
  }
  return added;
}

/** Re-total a pending payout from its lines; gross grows only by new work. */
export async function refreshPayoutTotals(
  admin: AdminClient,
  payoutId: string,
  grossIncreasePence = 0,
) {
  const [{ data: payout }, { data: lines }, { data: debits }] = await Promise.all([
    admin.from("payouts").select("id,gross_amount,status").eq("id", payoutId).maybeSingle(),
    admin.from("payout_items").select("amount,booking_id,kind").eq("payout_id", payoutId),
    admin
      .from("cleaner_ledger_entries")
      .select("amount_pence")
      .eq("payout_id", payoutId)
      .eq("status", "applied")
      .lt("amount_pence", 0),
  ]);
  if (!payout || payout.status !== "pending") return null;
  const totals = payoutTotalsFromLines(
    (lines ?? []) as PayoutLine[],
    (debits ?? []).map((row) => Number(row.amount_pence)),
  );
  await admin
    .from("payouts")
    .update({
      gross_amount: Number(payout.gross_amount ?? 0) + grossIncreasePence,
      net_amount: totals.netAmount,
      total_jobs: totals.totalJobs,
    })
    .eq("id", payoutId)
    .eq("status", "pending");
  return totals;
}

/** Remove a payout this run just made when nothing ended up on it. */
export async function dropEmptyNewPayout(admin: AdminClient, payoutId: string) {
  const { data: lines } = await admin
    .from("payout_items")
    .select("id")
    .eq("payout_id", payoutId)
    .limit(1);
  if (lines?.length) return;
  const { data: debits } = await admin
    .from("cleaner_ledger_entries")
    .select("id")
    .eq("payout_id", payoutId)
    .limit(1);
  if (debits?.length) return;
  await admin
    .from("payouts")
    .delete()
    .eq("id", payoutId)
    .eq("status", "pending")
    .eq("net_amount", 0);
}
