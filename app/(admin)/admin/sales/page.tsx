import Link from "next/link";

import { SalesAttributeButton } from "@/components/admin/sales-attribute-button";
import { currentAdminAccess } from "@/lib/admin/page-access";
import { ukDate } from "@/lib/admin/format";
import { bookingServiceName, formatMoney } from "@/lib/customer/services";
import { SALES_CREDIT_DAYS, SALES_REASON_LABELS, type SalesReason } from "@/lib/sales/attribution";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ServiceType } from "@/types/customer";

export const dynamic = "force-dynamic";

const PERIODS = [
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "last_month", label: "Last month" },
  { key: "all", label: "All time" },
] as const;
type PeriodKey = (typeof PERIODS)[number]["key"];

function periodRange(key: PeriodKey) {
  const now = new Date();
  if (key === "all") return { from: null, to: null };
  if (key === "week") {
    const day = (now.getUTCDay() + 6) % 7; // Monday = 0
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - day));
    return { from: from.toISOString(), to: null };
  }
  if (key === "month") {
    return { from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(), to: null };
  }
  return {
    from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString(),
    to: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString(),
  };
}

type Row = {
  amount_total: number | null;
  created_at: string;
  customer_id: string;
  id: string;
  is_recurring: boolean | null;
  parent_booking_id: string | null;
  sales_channel: string | null;
  sales_reason: string | null;
  sales_rep_id: string | null;
  scheduled_date: string;
  service_type: ServiceType;
  status: string;
};

/**
 * Bookings won by reps versus self-serve, by rep. Repeat visits take the
 * credit of the first booking in their series.
 */
export default async function AdminSalesPage({ searchParams }: { searchParams: { period?: string } }) {
  const period = (PERIODS.find((item) => item.key === searchParams.period)?.key ?? "month") as PeriodKey;
  const range = periodRange(period);
  const admin = createAdminClient();
  // Revenue is internal finance: counts for everyone, money only for finance admins.
  const showMoney = (await currentAdminAccess()).finance;

  let query = admin
    .from("bookings")
    .select(
      "id,customer_id,created_at,status,amount_total,service_type,is_recurring,scheduled_date,parent_booking_id,sales_channel,sales_rep_id,sales_reason",
    )
    .order("created_at", { ascending: false })
    .limit(2000);
  if (range.from) query = query.gte("created_at", range.from);
  if (range.to) query = query.lt("created_at", range.to);
  const { data } = await query;
  const rows = (data ?? []) as Row[];

  // Repeat visits inherit the first booking's credit.
  const parentIds = Array.from(new Set(rows.map((row) => row.parent_booking_id).filter((id): id is string => Boolean(id))));
  const { data: parents } = parentIds.length
    ? await admin.from("bookings").select("id,sales_channel,sales_rep_id,sales_reason").in("id", parentIds)
    : { data: [] as Array<Pick<Row, "id" | "sales_channel" | "sales_rep_id" | "sales_reason">> };
  const parentById = new Map((parents ?? []).map((row) => [row.id as string, row]));
  const effective = rows.map((row) => {
    const source = row.parent_booking_id ? parentById.get(row.parent_booking_id) : row;
    return {
      ...row,
      channel: (source?.sales_channel ?? null) as string | null,
      reason: (source?.sales_reason ?? null) as string | null,
      repId: (source?.sales_rep_id ?? null) as string | null,
    };
  });

  const personIds = Array.from(
    new Set([...effective.map((row) => row.repId), ...effective.map((row) => row.customer_id)].filter(Boolean) as string[]),
  );
  const names = new Map<string, string>();
  for (let offset = 0; offset < personIds.length; offset += 100) {
    const { data: people } = await admin
      .from("profiles")
      .select("id,full_name")
      .in("id", personIds.slice(offset, offset + 100));
    for (const person of people ?? []) names.set(person.id as string, (person.full_name as string | null) ?? "Unknown");
  }

  const live = effective.filter((row) => row.status !== "cancelled");
  const sum = (list: typeof live) => list.reduce((total, row) => total + Number(row.amount_total ?? 0), 0);
  const channels = [
    { key: "rep_assisted", label: "Rep-assisted" },
    { key: "self_serve", label: "Self-serve" },
    { key: null, label: "Not worked out yet" },
  ].map((item) => {
    const list = live.filter((row) => row.channel === item.key);
    return { ...item, count: list.length, revenue: sum(list) };
  }).filter((item) => item.key !== null || item.count > 0);

  const byRep = new Map<string, { count: number; reasons: Record<string, number>; revenue: number }>();
  for (const row of live) {
    if (row.channel !== "rep_assisted" || !row.repId) continue;
    const entry = byRep.get(row.repId) ?? { count: 0, reasons: {}, revenue: 0 };
    entry.count += 1;
    entry.revenue += Number(row.amount_total ?? 0);
    if (row.reason) entry.reasons[row.reason] = (entry.reasons[row.reason] ?? 0) + 1;
    byRep.set(row.repId, entry);
  }
  const reps = Array.from(byRep.entries()).sort((a, b) => b[1].revenue - a[1].revenue);

  const { count: unattributed } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .is("sales_channel", null)
    .is("parent_booking_id", null);

  const card = "rounded-xl border bg-card p-4 sm:p-5";
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((item) => (
            <Link
              className={`rounded-full border px-3 py-1 text-sm font-medium ${
                item.key === period ? "border-primary bg-primary text-primary-foreground" : "bg-card"
              }`}
              href={`/admin/sales?period=${item.key}`}
              key={item.key}
            >
              {item.label}
            </Link>
          ))}
        </div>
        {unattributed ? <SalesAttributeButton count={unattributed} /> : null}
      </div>

      <section className={card}>
        <h2 className="font-semibold">Rep-assisted or self-serve</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Bookings made in this period, excluding cancelled ones. A rep gets credit when they prepared the booking,
          created the account, worked the lead or handled the call in the {SALES_CREDIT_DAYS} days before it was
          booked. Repeat visits count for whoever won the first booking.
        </p>
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-2">Channel</th>
              <th className="py-2 text-right">Bookings</th>
              {showMoney ? <th className="py-2 text-right">Revenue</th> : null}
            </tr>
          </thead>
          <tbody>
            {channels.map((item) => (
              <tr className="border-t" key={item.label}>
                <td className="py-2 font-medium">{item.label}</td>
                <td className="py-2 text-right tabular-nums">{item.count}</td>
                {showMoney ? <td className="py-2 text-right tabular-nums">{formatMoney(item.revenue)}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className={card}>
        <h2 className="font-semibold">By rep</h2>
        {reps.length ? (
          <table className="mt-4 w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-2">Rep</th>
                <th className="py-2 text-right">Bookings</th>
                {showMoney ? <th className="py-2 text-right">Revenue</th> : null}
                <th className="py-2 pl-4">How they won them</th>
              </tr>
            </thead>
            <tbody>
              {reps.map(([repId, entry]) => (
                <tr className="border-t align-top" key={repId}>
                  <td className="py-2 font-medium">{names.get(repId) ?? "Unknown"}</td>
                  <td className="py-2 text-right tabular-nums">{entry.count}</td>
                  {showMoney ? <td className="py-2 text-right tabular-nums">{formatMoney(entry.revenue)}</td> : null}
                  <td className="py-2 pl-4 text-muted-foreground">
                    {Object.entries(entry.reasons)
                      .map(([reason, n]) => `${SALES_REASON_LABELS[reason as SalesReason] ?? reason}: ${n}`)
                      .join(" · ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">No rep-assisted bookings in this period.</p>
        )}
      </section>

      <section className={card}>
        <h2 className="font-semibold">Bookings</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="text-left text-muted-foreground">
              <tr>
                <th className="py-2">Booked</th>
                <th className="py-2">Customer</th>
                <th className="py-2">Service</th>
                <th className="py-2">Visit</th>
                <th className="py-2">Status</th>
                {showMoney ? <th className="py-2 text-right">Amount</th> : null}
                <th className="py-2 pl-4">Channel</th>
                <th className="py-2">Credit</th>
              </tr>
            </thead>
            <tbody>
              {effective.map((row) => (
                <tr className="border-t" key={row.id}>
                  <td className="py-2 whitespace-nowrap">{ukDate(row.created_at)}</td>
                  <td className="py-2">
                    <Link className="text-primary hover:underline" href={`/admin/customer/${row.customer_id}`}>
                      {names.get(row.customer_id) ?? "Customer"}
                    </Link>
                  </td>
                  <td className="py-2">
                    <Link className="hover:underline" href={`/admin/booking/${row.id}`}>
                      {bookingServiceName(row)}
                    </Link>
                    {row.parent_booking_id ? <span className="ml-1 text-xs text-muted-foreground">(repeat)</span> : null}
                  </td>
                  <td className="py-2 whitespace-nowrap">{row.scheduled_date}</td>
                  <td className="py-2 capitalize">{row.status.replaceAll("_", " ")}</td>
                  {showMoney ? <td className="py-2 text-right tabular-nums">{formatMoney(row.amount_total)}</td> : null}
                  <td className="py-2 pl-4">
                    {row.channel === "rep_assisted" ? "Rep-assisted" : row.channel === "self_serve" ? "Self-serve" : "—"}
                  </td>
                  <td className="py-2 text-muted-foreground">
                    {row.repId
                      ? `${names.get(row.repId) ?? "Unknown"} · ${SALES_REASON_LABELS[row.reason as SalesReason] ?? ""}`
                      : ""}
                  </td>
                </tr>
              ))}
              {!effective.length ? (
                <tr>
                  <td className="py-4 text-muted-foreground" colSpan={showMoney ? 8 : 7}>
                    No bookings in this period.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
