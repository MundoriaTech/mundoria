import { stripeTotals } from "@/lib/admin/finance-summary";
import { listFinanceTransactions, pounds, toCsv, transactionsCsv } from "@/lib/admin/finance-transactions";
import { buildZip } from "@/lib/files/zip";
import { createAdminClient } from "@/lib/supabase/admin";

/** Midnight in London on the first of a month, as a UTC instant. */
function londonMonthStart(year: number, monthIndex: number) {
  const guess = new Date(Date.UTC(year, monthIndex, 1));
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    hourCycle: "h23",
    timeZone: "Europe/London",
  }).formatToParts(guess);
  const hour = Number(parts.find((part) => part.type === "hour")?.value ?? 0);
  // London is UTC or UTC+1, so midnight London is 00:00 or 23:00 UTC the day before.
  return new Date(guess.getTime() - hour * 3600_000);
}

export function packMonthRange(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return null;
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  if (index < 0 || index > 11 || year < 2025) return null;
  const from = londonMonthStart(year, index);
  const to = londonMonthStart(year, index + 1);
  if (from.getTime() > Date.now()) return null;
  const lastDay = new Date(Date.UTC(year, index + 1, 0)).getUTCDate();
  return {
    firstDate: `${match[1]}-${match[2]}-01`,
    from,
    label: new Date(Date.UTC(year, index, 15)).toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    lastDate: `${match[1]}-${match[2]}-${String(lastDay).padStart(2, "0")}`,
    partial: to.getTime() > Date.now(),
    to: to.getTime() > Date.now() ? new Date() : to,
  };
}

/** The last 12 months, newest first, for the picker. */
export function packMonths() {
  const now = new Date();
  const months: Array<{ key: string; label: string }> = [];
  for (let back = 0; back < 12; back += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 15));
    if (date.getUTCFullYear() < 2025) break;
    months.push({
      key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      label:
        date.toLocaleDateString("en-GB", { month: "long", year: "numeric" }) + (back === 0 ? " (so far)" : ""),
    });
  }
  return months;
}

const london = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-GB", { timeZone: "Europe/London" }) : "";
const nameOf = (value: unknown) =>
  ((Array.isArray(value) ? value[0] : value) as { full_name?: string | null } | null)?.full_name ?? "";
const ref = (id: string | null | undefined) => (id ? id.slice(0, 8).toUpperCase() : "");

/**
 * Everything the accountant needs for one month, as a zip of CSVs:
 * summary, every Stripe transaction, the month's visits with cleaner pay
 * and margin, and cleaner payouts with their booking lines.
 */
export async function buildAccountantPack(month: string) {
  const range = packMonthRange(month);
  if (!range) throw new Error("Choose a month that has started.");
  const admin = createAdminClient();

  const [totals, { rows: transactions, truncated }, { data: visits }] = await Promise.all([
    stripeTotals(range.from, range.to),
    listFinanceTransactions(range.from, range.to, 20000),
    admin
      .from("bookings")
      .select(
        "id,scheduled_date,service_type,status,payment_status,amount_total,discount_pence,tip_pence,payment_captured_at,cancelled_at,customer:profiles!bookings_customer_id_fkey(full_name),cleaner:profiles!bookings_cleaner_id_fkey(full_name)",
      )
      .gte("scheduled_date", range.firstDate)
      .lte("scheduled_date", range.lastDate)
      .order("scheduled_date")
      .limit(20000),
  ]);

  // Payouts with money sent in the month (per booking line, or whole for
  // older payouts without lines), plus any not sent yet whose period touches it.
  const [{ data: sentLines }, { data: sentPayouts }, { data: openPayouts }] = await Promise.all([
    admin
      .from("payout_items")
      .select("payout_id")
      .gte("transferred_at", range.from.toISOString())
      .lt("transferred_at", range.to.toISOString()),
    admin
      .from("payouts")
      .select("*,cleaner:profiles!payouts_cleaner_id_fkey(full_name)")
      .gte("processed_at", range.from.toISOString())
      .lt("processed_at", range.to.toISOString()),
    admin
      .from("payouts")
      .select("*,cleaner:profiles!payouts_cleaner_id_fkey(full_name)")
      .neq("status", "paid")
      .lte("period_start", range.lastDate)
      .gte("period_end", range.firstDate),
  ]);
  const payoutMap = new Map<string, Record<string, unknown>>();
  for (const row of [...(sentPayouts ?? []), ...(openPayouts ?? [])]) payoutMap.set(row.id as string, row);
  const missing = Array.from(new Set((sentLines ?? []).map((line) => line.payout_id as string))).filter(
    (id) => !payoutMap.has(id),
  );
  for (const row of await chunked(missing, (ids) =>
    admin.from("payouts").select("*,cleaner:profiles!payouts_cleaner_id_fkey(full_name)").in("id", ids),
  )) {
    payoutMap.set(row.id as string, row);
  }
  const payouts = Array.from(payoutMap.values()).sort((a, b) =>
    String(a.period_start).localeCompare(String(b.period_start)),
  );

  // Cleaner pay per visit comes from payout lines, wherever they were paid.
  const visitIds = (visits ?? []).map((row) => row.id as string);
  const payoutIds = payouts.map((row) => row.id as string);
  const itemsByBooking = await chunked(visitIds, (ids) =>
    admin.from("payout_items").select("booking_id,amount").in("booking_id", ids),
  );
  const payoutLines = await chunked(payoutIds, (ids) =>
    admin
      .from("payout_items")
      .select("payout_id,booking_id,kind,amount,stripe_transfer_id,transferred_at")
      .in("payout_id", ids),
  );
  const cleanerPay = new Map<string, number>();
  for (const item of itemsByBooking) {
    cleanerPay.set(item.booking_id as string, (cleanerPay.get(item.booking_id as string) ?? 0) + Number(item.amount ?? 0));
  }

  let visitsCharged = 0;
  let visitsDiscount = 0;
  let visitsCleanerPay = 0;
  let completed = 0;
  let cancelled = 0;
  const visitRows = (visits ?? []).map((row) => {
    const charged =
      (row.payment_captured_at || row.payment_status === "released") && row.payment_status !== "refunded"
        ? Number(row.amount_total ?? 0)
        : 0;
    const pay = cleanerPay.get(row.id as string) ?? 0;
    visitsCharged += charged;
    visitsDiscount += Number(row.discount_pence ?? 0);
    visitsCleanerPay += pay;
    if (row.status === "completed") completed += 1;
    if (row.status === "cancelled") cancelled += 1;
    return [
      row.scheduled_date as string,
      ref(row.id as string),
      String(row.service_type ?? "").replace(/_/g, " "),
      row.status as string,
      row.payment_status as string,
      nameOf(row.customer),
      nameOf(row.cleaner),
      pounds(row.amount_total as number),
      pounds(row.discount_pence as number),
      pounds(charged),
      pounds(pay),
      pounds(charged - pay),
      pounds(row.tip_pence as number),
      london(row.payment_captured_at as string | null),
      row.id as string,
    ];
  });

  const payoutRows = payouts.map((row) => [
    nameOf(row.cleaner),
    row.period_start as string,
    row.period_end as string,
    Number(row.total_jobs ?? 0),
    pounds(row.gross_amount as number),
    pounds(Number(row.gross_amount ?? 0) - Number(row.net_amount ?? 0)),
    pounds(row.net_amount as number),
    row.status as string,
    london(row.processed_at as string | null),
    (row.failure_reason as string | null) ?? "",
    (row.stripe_transfer_id as string | null) ?? "",
    row.id as string,
  ]);
  const cleanerByPayout = new Map(payouts.map((row) => [row.id as string, nameOf(row.cleaner)]));
  const lineRows = payoutLines
    .sort((a, b) => String(a.payout_id).localeCompare(String(b.payout_id)))
    .map((line) => [
      cleanerByPayout.get(line.payout_id as string) ?? "",
      ref(line.booking_id as string),
      String(line.kind ?? "").replace(/_/g, " "),
      pounds(line.amount as number),
      (line.stripe_transfer_id as string | null) ?? "not sent",
      london(line.transferred_at as string | null),
      line.payout_id as string,
      line.booking_id as string,
    ]);

  const inMonth = (iso: unknown) => {
    const time = iso ? new Date(String(iso)).getTime() : NaN;
    return time >= range.from.getTime() && time < range.to.getTime();
  };
  const withLines = new Set(payoutLines.map((line) => line.payout_id as string));
  const sentTotal =
    payoutLines.filter((line) => inMonth(line.transferred_at)).reduce((sum, line) => sum + Number(line.amount ?? 0), 0) +
    payouts
      .filter((row) => !withLines.has(row.id as string) && row.status === "paid" && inMonth(row.processed_at))
      .reduce((sum, row) => sum + Number(row.net_amount ?? 0), 0);
  const unpaidTotal = payouts
    .filter((row) => row.status !== "paid")
    .reduce((sum, row) => sum + Number(row.net_amount ?? 0), 0);

  const summary: Array<[string, string, string]> = [
    ["Money through Stripe", "Charged to customers", pounds(totals.charged)],
    ["Money through Stripe", "Refunded to customers", pounds(-totals.refunded)],
    ["Money through Stripe", "Stripe fees", pounds(-totals.fees)],
    ["Money through Stripe", "Sent to cleaners", pounds(-totals.toCleaners)],
    ["Money through Stripe", "Other (adjustments, disputes)", pounds(totals.other)],
    ["Money through Stripe", "Mundoria keeps", pounds(totals.keeps)],
    ["Money through Stripe", "Paid out to Mundoria's bank", pounds(totals.toBank)],
    ["Visits this month", "Visits scheduled", String((visits ?? []).length)],
    ["Visits this month", "Completed", String(completed)],
    ["Visits this month", "Cancelled", String(cancelled)],
    ["Visits this month", "Charged for these visits", pounds(visitsCharged)],
    ["Visits this month", "Discounts Mundoria funded", pounds(visitsDiscount)],
    ["Visits this month", "Cleaner pay for these visits", pounds(visitsCleanerPay)],
    ["Visits this month", "Mundoria margin on these visits", pounds(visitsCharged - visitsCleanerPay)],
    ["Cleaner payouts", "Sent to cleaners this month", pounds(sentTotal)],
    ["Cleaner payouts", "Not sent yet (pending or failed)", pounds(unpaidTotal)],
  ];
  const summaryCsv = toCsv(["Section", "Line", "GBP or count"], summary);

  const generated = new Date();
  const readme = [
    `Mundoria accountant pack: ${range.label}${range.partial ? " (month not finished yet)" : ""}`,
    `Covers ${london(range.from.toISOString())} to ${london(range.to.toISOString())} (UK time).`,
    `Generated ${london(generated.toISOString())}.`,
    "",
    "Files",
    "  1-summary.csv           Totals for the month.",
    "  2-transactions.csv      Every movement on Mundoria's Stripe balance: customer payments, refunds,",
    "                          Stripe fees, transfers to cleaners and payouts to Mundoria's bank.",
    "  3-visits.csv            Every visit scheduled this month: price, discount, what was charged,",
    "                          cleaner pay and Mundoria's margin.",
    "  4-cleaner-payouts.csv   Cleaner payouts with money sent this month, and any still owed for it.",
    "  5-payout-lines.csv      The bookings inside each payout, with their Stripe transfer IDs. A payout",
    "                          can be sent over two days, so check \"Transferred at\" for the month.",
    "",
    "How to read it",
    "  - Amounts are in GBP. Negative amounts are money leaving Mundoria's Stripe balance.",
    "  - Stripe figures (1 and 2) count money when it moved. Visit figures (3) count visits by their",
    "    scheduled date, so the two can differ when a visit is charged in a different month.",
    "  - Discounts and promotions are funded by Mundoria; cleaner pay is never reduced by them.",
    "  - Tips, extra time and cancellation fees are separate customer payments in 2-transactions.csv.",
    "  - \"Charged\" in 3-visits.csv is the visit price taken, before any partial refund; partial",
    "    refunds are listed in 2-transactions.csv, which is the exact cash record.",
    "  - VAT treatment (agent or principal) is not applied here and is pending the accountant's advice.",
    truncated ? "  - WARNING: the month had over 20,000 Stripe records; 2-transactions.csv is partial." : "",
    totals.truncated ? "  - WARNING: Stripe totals in 1-summary.csv are partial (over 5,000 records)." : "",
  ]
    .filter((line) => line !== "")
    .join("\r\n");

  const bom = "﻿";
  const zip = buildZip(
    [
      { content: readme, name: "README.txt" },
      { content: bom + summaryCsv, name: "1-summary.csv" },
      { content: bom + transactionsCsv(transactions), name: "2-transactions.csv" },
      {
        content:
          bom +
          toCsv(
            [
              "Visit date",
              "Booking ref",
              "Service",
              "Status",
              "Payment",
              "Customer",
              "Cleaner",
              "Price (GBP)",
              "Discount (GBP)",
              "Charged (GBP)",
              "Cleaner pay (GBP)",
              "Mundoria margin (GBP)",
              "Tip (GBP)",
              "Charged at",
              "Booking ID",
            ],
            visitRows,
          ),
        name: "3-visits.csv",
      },
      {
        content:
          bom +
          toCsv(
            [
              "Cleaner",
              "Period start",
              "Period end",
              "Jobs",
              "Gross (GBP)",
              "Deductions (GBP)",
              "Net (GBP)",
              "Status",
              "Sent at",
              "Failure reason",
              "First transfer ID",
              "Payout ID",
            ],
            payoutRows,
          ),
        name: "4-cleaner-payouts.csv",
      },
      {
        content:
          bom +
          toCsv(
            ["Cleaner", "Booking ref", "For", "Amount (GBP)", "Transfer ID", "Transferred at", "Payout ID", "Booking ID"],
            lineRows,
          ),
        name: "5-payout-lines.csv",
      },
    ],
    generated,
  );
  return { filename: `mundoria-accountant-pack-${month}.zip`, zip };
}

async function chunked(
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
