import type Stripe from "stripe";

import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type FinancePeriod = "this_month" | "last_month" | "this_year" | "last_30";

export const FINANCE_PERIODS: Array<{ key: FinancePeriod; label: string }> = [
  { key: "this_month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "last_30", label: "Last 30 days" },
  { key: "this_year", label: "This year" },
];

export function financeRange(period: FinancePeriod) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  if (period === "last_month") return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 1)) };
  if (period === "this_year") return { from: new Date(Date.UTC(y, 0, 1)), to: now };
  if (period === "last_30") return { from: new Date(now.getTime() - 30 * 864e5), to: now };
  return { from: new Date(Date.UTC(y, m, 1)), to: now };
}

const CHARGE_TYPES = new Set(["charge", "payment"]);
const REFUND_TYPES = new Set(["refund", "payment_refund", "payment_failure_refund"]);
const TRANSFER_TYPES = new Set(["transfer", "transfer_cancel", "transfer_refund", "transfer_failure"]);

/**
 * The period just before, the same length, for comparison: last month up to
 * the same day for "this month", last year to date for "this year".
 */
export function previousRange(period: FinancePeriod) {
  const { from, to } = financeRange(period);
  if (period === "this_month" || period === "last_month") {
    const prevFrom = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 1, 1));
    const monthEnd = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
    const span = to.getTime() - from.getTime();
    const prevTo = new Date(Math.min(prevFrom.getTime() + span, monthEnd.getTime()));
    return { from: prevFrom, to: period === "last_month" ? monthEnd : prevTo };
  }
  if (period === "this_year") {
    const shift = (date: Date) => new Date(Date.UTC(date.getUTCFullYear() - 1, date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes()));
    return { from: shift(from), to: shift(to) };
  }
  const span = to.getTime() - from.getTime();
  return { from: new Date(from.getTime() - span), to: from };
}

/** Money that actually moved through Mundoria's Stripe account in a range. */
export async function stripeTotals(from: Date, to: Date) {
  const stripe = getStripe();
  let charged = 0;
  let refunded = 0;
  let fees = 0;
  let toCleaners = 0;
  let toBank = 0;
  let other = 0;
  let count = 0;
  let truncated = false;
  for await (const txn of stripe.balanceTransactions.list({
    created: { gte: Math.floor(from.getTime() / 1000), lt: Math.floor(to.getTime() / 1000) },
    limit: 100,
  }) as AsyncIterable<Stripe.BalanceTransaction>) {
    count += 1;
    if (count > 5000) {
      truncated = true;
      break;
    }
    fees += txn.fee;
    if (CHARGE_TYPES.has(txn.type)) charged += txn.amount;
    else if (REFUND_TYPES.has(txn.type)) refunded += -txn.amount;
    else if (TRANSFER_TYPES.has(txn.type)) toCleaners += -txn.amount;
    else if (txn.type === "payout" || txn.type === "payout_cancel" || txn.type === "payout_failure") toBank += -txn.amount;
    else if (txn.type === "stripe_fee") fees += -txn.amount;
    else other += txn.amount;
  }
  // Stripe fees on their own line (stripe_fee rows carry the cost in amount).
  const keeps = charged - refunded - toCleaners - fees + other;
  return { charged, count, fees, keeps, other, refunded, toBank, toCleaners, truncated };
}

/**
 * Money that actually moved through Mundoria's Stripe account in a period
 * (Stripe is the source of truth), the period before for comparison, plus
 * what's still owed or held.
 */
export async function financeSummary(period: FinancePeriod) {
  const { from, to } = financeRange(period);
  const previous = previousRange(period);
  const [current, before] = await Promise.all([stripeTotals(from, to), stripeTotals(previous.from, previous.to)]);
  const { charged, fees, keeps, other, refunded, toBank, toCleaners, truncated } = current;

  const admin = createAdminClient();
  const [{ data: pendingPayouts }, { data: held }, { data: discounted }] = await Promise.all([
    admin.from("payouts").select("net_amount,status").in("status", ["pending", "processing", "failed"]),
    admin.from("bookings").select("amount_total").eq("payment_status", "held"),
    admin
      .from("bookings")
      .select("discount_pence")
      .gt("discount_pence", 0)
      .gte("created_at", from.toISOString())
      .lt("created_at", to.toISOString()),
  ]);
  const owedToCleaners = (pendingPayouts ?? []).reduce((sum, row) => sum + Number(row.net_amount ?? 0), 0);
  const failedPayouts = (pendingPayouts ?? []).filter((row) => row.status === "failed").length;
  const holds = (held ?? []).reduce((sum, row) => sum + Number(row.amount_total ?? 0), 0);
  const discounts = (discounted ?? []).reduce((sum, row) => sum + Number(row.discount_pence ?? 0), 0);

  return {
    charged,
    discounts,
    failedPayouts,
    fees,
    from,
    heldCount: (held ?? []).length,
    holds,
    keeps,
    other,
    owedToCleaners,
    previous: { ...before, from: previous.from, to: previous.to },
    refunded,
    to,
    toBank,
    toCleaners,
    truncated,
  };
}
