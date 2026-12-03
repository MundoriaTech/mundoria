import type Stripe from "stripe";

import { getStripe } from "@/lib/stripe/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type TransactionCategory = "charge" | "refund" | "cleaner" | "bank" | "fee" | "other";

export const TRANSACTION_CATEGORIES: Array<{ key: TransactionCategory; label: string }> = [
  { key: "charge", label: "Customer payments" },
  { key: "refund", label: "Refunds" },
  { key: "cleaner", label: "Paid to cleaners" },
  { key: "bank", label: "To Mundoria's bank" },
  { key: "fee", label: "Stripe fees" },
  { key: "other", label: "Other" },
];

export type FinanceTransaction = {
  amount: number;
  bookingId: string | null;
  category: TransactionCategory;
  created: string;
  description: string;
  fee: number;
  id: string;
  net: number;
  party: string | null;
  payoutId: string | null;
  stripeId: string;
};

const CHARGE_KINDS: Record<string, string> = {
  extra_time: "Extra time",
  tip: "Tip",
  waiting_charge: "Waiting charge",
};

function categoryFor(type: string): TransactionCategory {
  if (type === "charge" || type === "payment") return "charge";
  if (type === "refund" || type === "payment_refund" || type === "payment_failure_refund") return "refund";
  if (type.startsWith("transfer")) return "cleaner";
  if (type.startsWith("payout")) return "bank";
  if (type === "stripe_fee" || type === "application_fee") return "fee";
  return "other";
}

function sourceId(source: Stripe.BalanceTransaction["source"]) {
  if (!source) return "";
  return typeof source === "string" ? source : source.id;
}

/**
 * Every money movement on Mundoria's Stripe balance in a period, one row
 * each, linked to its booking (charges and refunds) or payout (transfers).
 */
export async function listFinanceTransactions(from: Date, to: Date, cap = 5000) {
  const stripe = getStripe();
  const rows: FinanceTransaction[] = [];
  const refundIntents = new Map<string, string>();
  let truncated = false;
  for await (const txn of stripe.balanceTransactions.list({
    created: { gte: Math.floor(from.getTime() / 1000), lt: Math.floor(to.getTime() / 1000) },
    expand: ["data.source"],
    limit: 100,
  }) as AsyncIterable<Stripe.BalanceTransaction>) {
    if (rows.length >= cap) {
      truncated = true;
      break;
    }
    const category = categoryFor(txn.type);
    const source = (typeof txn.source === "object" ? txn.source : null) as
      | (Stripe.Charge | Stripe.Refund | Stripe.Transfer | Stripe.Payout)
      | null;
    const metadata = ((source as { metadata?: Record<string, string> } | null)?.metadata ?? {}) as Record<string, string>;
    let description = txn.description ?? "";
    if (category === "charge") {
      const kind = metadata.cancellation_fee === "true" ? "Cancellation fee" : CHARGE_KINDS[metadata.kind ?? ""];
      description = kind ?? "Booking payment";
    } else if (category === "refund") {
      description = "Refund";
      const intent = (source as Stripe.Refund | null)?.payment_intent;
      if (intent) refundIntents.set(txn.id, typeof intent === "string" ? intent : intent.id);
    } else if (category === "cleaner") {
      description = txn.type === "transfer" ? "Cleaner payout" : "Cleaner payout reversed";
    } else if (category === "bank") {
      description = txn.type === "payout" ? "Paid out to Mundoria's bank" : "Bank payout returned";
    } else if (category === "fee") {
      description = description || "Stripe fee";
    }
    rows.push({
      amount: txn.amount,
      bookingId: metadata.booking_id || null,
      category,
      created: new Date(txn.created * 1000).toISOString(),
      description,
      fee: txn.fee,
      id: txn.id,
      net: txn.net,
      party: null,
      payoutId: metadata.payout_id || null,
      stripeId: sourceId(txn.source) || txn.id,
    });
  }

  const admin = createAdminClient();

  // Refunds don't carry the booking: match their payment intent to a
  // booking, or ask Stripe for the intent's metadata.
  if (refundIntents.size) {
    const intents = Array.from(new Set(refundIntents.values()));
    const { data: matched } = await admin
      .from("bookings")
      .select("id,stripe_payment_intent_id")
      .in("stripe_payment_intent_id", intents);
    const byIntent = new Map((matched ?? []).map((row) => [row.stripe_payment_intent_id as string, row.id as string]));
    for (const intent of intents.filter((id) => !byIntent.has(id)).slice(0, 50)) {
      const found = await stripe.paymentIntents.retrieve(intent).catch(() => null);
      if (found?.metadata?.booking_id) byIntent.set(intent, found.metadata.booking_id);
    }
    for (const row of rows) {
      const intent = refundIntents.get(row.id);
      if (intent && !row.bookingId) row.bookingId = byIntent.get(intent) ?? null;
    }
  }

  // Names: the customer on each booking, the cleaner on each payout.
  const bookingIds = Array.from(new Set(rows.map((row) => row.bookingId).filter(Boolean))) as string[];
  const payoutIds = Array.from(new Set(rows.map((row) => row.payoutId).filter(Boolean))) as string[];
  const [bookings, payouts] = await Promise.all([
    inChunks(bookingIds, (ids) =>
      admin.from("bookings").select("id,customer:profiles!bookings_customer_id_fkey(full_name)").in("id", ids),
    ),
    inChunks(payoutIds, (ids) =>
      admin.from("payouts").select("id,cleaner:profiles!payouts_cleaner_id_fkey(full_name)").in("id", ids),
    ),
  ]);
  const customerName = new Map(bookings.map((row) => [row.id as string, nameOf(row.customer)]));
  const cleanerName = new Map(payouts.map((row) => [row.id as string, nameOf(row.cleaner)]));
  for (const row of rows) {
    row.party = (row.payoutId && cleanerName.get(row.payoutId)) || (row.bookingId && customerName.get(row.bookingId)) || null;
  }
  return { rows, truncated };
}

function nameOf(value: unknown) {
  const profile = (Array.isArray(value) ? value[0] : value) as { full_name?: string | null } | null;
  return profile?.full_name ?? null;
}

async function inChunks(
  ids: string[],
  query: (ids: string[]) => PromiseLike<{ data: Array<Record<string, unknown>> | null }>,
) {
  const out: Array<Record<string, unknown>> = [];
  for (let index = 0; index < ids.length; index += 200) {
    const { data } = await query(ids.slice(index, index + 200));
    out.push(...(data ?? []));
  }
  return out;
}

const CSV_HEADERS = [
  "Date",
  "Type",
  "Description",
  "Customer or cleaner",
  "Amount (GBP)",
  "Stripe fee (GBP)",
  "Net (GBP)",
  "Booking ref",
  "Booking ID",
  "Payout ID",
  "Stripe ID",
];

/** CSV text with spreadsheet-formula injection guarded. */
export function toCsv(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  const cell = (raw: string | number | null | undefined) => {
    const value = raw === null || raw === undefined ? "" : String(raw);
    const safe = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return [headers, ...rows].map((row) => row.map(cell).join(",")).join("\r\n");
}

export const pounds = (pence: number | null | undefined) => (Number(pence ?? 0) / 100).toFixed(2);

export function transactionsCsv(rows: FinanceTransaction[]) {
  const label = new Map(TRANSACTION_CATEGORIES.map((item) => [item.key, item.label]));
  return toCsv(
    CSV_HEADERS,
    rows.map((row) => [
      new Date(row.created).toLocaleString("en-GB", { timeZone: "Europe/London" }),
      label.get(row.category) ?? row.category,
      row.description,
      row.party ?? "",
      pounds(row.amount),
      pounds(row.fee),
      pounds(row.net),
      row.bookingId ? row.bookingId.slice(0, 8).toUpperCase() : "",
      row.bookingId ?? "",
      row.payoutId ?? "",
      row.stripeId,
    ]),
  );
}
