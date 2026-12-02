"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { PagedList, PagedTable } from "@/components/shared/paged-list";
import { formatMoney } from "@/lib/customer/services";
import type { FinanceTransaction, TransactionCategory } from "@/lib/admin/finance-transactions";

const FILTERS: Array<{ key: TransactionCategory | "all"; label: string }> = [
  { key: "all", label: "All" },
  { key: "charge", label: "Customer payments" },
  { key: "refund", label: "Refunds" },
  { key: "cleaner", label: "Paid to cleaners" },
  { key: "bank", label: "To bank" },
  { key: "fee", label: "Stripe fees" },
  { key: "other", label: "Other" },
];

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "Europe/London",
  });

export function TransactionsTable({ rows }: { rows: FinanceTransaction[] }) {
  const [filter, setFilter] = useState<TransactionCategory | "all">("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.category, (map.get(row.category) ?? 0) + 1);
    return map;
  }, [rows]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return rows.filter((row) => {
      if (filter !== "all" && row.category !== filter) return false;
      if (!needle) return true;
      return [row.party, row.description, row.bookingId, row.payoutId, row.stripeId]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle));
    });
  }, [filter, query, rows]);
  const totals = useMemo(
    () => shown.reduce((sum, row) => ({ amount: sum.amount + row.amount, fee: sum.fee + row.fee, net: sum.net + row.net }), { amount: 0, fee: 0, net: 0 }),
    [shown],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {FILTERS.filter((item) => item.key === "all" || counts.get(item.key)).map((item) => (
            <button
              className={`rounded-full border px-3 py-1 text-sm ${
                filter === item.key ? "border-[#1E1848] bg-[#1E1848] text-white" : "bg-white text-[#1E1848]"
              }`}
              key={item.key}
              onClick={() => setFilter(item.key)}
              type="button"
            >
              {item.label} <span className="opacity-70">{item.key === "all" ? rows.length : counts.get(item.key)}</span>
            </button>
          ))}
        </div>
        <input
          aria-label="Search transactions"
          className="h-9 w-full rounded-md border bg-white px-3 text-sm lg:w-72"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search name, booking or Stripe ID"
          value={query}
        />
      </div>

      <p className="text-sm text-[#5a5470]">
        {shown.length} transaction{shown.length === 1 ? "" : "s"} · amount {formatMoney(totals.amount)} · fees{" "}
        {formatMoney(totals.fee)} · net {formatMoney(totals.net)}
      </p>

      <PagedList
        className="md:hidden"
        empty={<p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No transactions match.</p>}
        items={shown}
        listClassName="space-y-3"
        renderItem={(row) => (
          <div className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4" key={row.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{row.description}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {when(row.created)}
                  {row.party ? ` · ${row.party}` : ""}
                </p>
              </div>
              <Amount pence={row.amount} />
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              {row.fee ? <span>Fee {formatMoney(row.fee)}</span> : null}
              <Ref row={row} />
            </div>
          </div>
        )}
        resetKey={`${filter}|${query}`}
      />

      <PagedTable
        className="hidden md:block"
        empty="No transactions match."
        headers={["Date", "Type", "Customer or cleaner", "Amount", "Fee", "Net", "Link"]}
        items={shown}
        minWidthClassName="min-w-[820px]"
        renderRow={(row) => (
          <tr className="border-t" key={row.id}>
            <td className="whitespace-nowrap p-3">{when(row.created)}</td>
            <td className="p-2">{row.description}</td>
            <td className="p-2">{row.party ?? "-"}</td>
            <td className="p-2 text-right">
              <Amount pence={row.amount} />
            </td>
            <td className="p-2 text-right tabular-nums text-muted-foreground">{row.fee ? formatMoney(row.fee) : "-"}</td>
            <td className="p-2 text-right tabular-nums">{formatMoney(row.net)}</td>
            <td className="p-2 text-xs">
              <Ref row={row} />
            </td>
          </tr>
        )}
        resetKey={`${filter}|${query}`}
        tableClassName="rounded-[1.25rem] border border-[#e8e0f4] bg-white shadow-[0_8px_20px_rgba(49,44,121,0.04)]"
      />
    </div>
  );
}

function Amount({ pence }: { pence: number }) {
  return (
    <span className={`shrink-0 font-semibold tabular-nums ${pence < 0 ? "text-[#5a5470]" : "text-emerald-700"}`}>
      {pence > 0 ? "+" : ""}
      {formatMoney(pence)}
    </span>
  );
}

function Ref({ row }: { row: FinanceTransaction }) {
  if (row.payoutId) {
    return (
      <Link className="font-medium text-primary hover:underline" href={`/admin/payouts/${row.payoutId}`}>
        Payout
      </Link>
    );
  }
  if (row.bookingId) {
    return (
      <Link className="font-medium text-primary hover:underline" href={`/admin/booking/${row.bookingId}`}>
        Booking {row.bookingId.slice(0, 8).toUpperCase()}
      </Link>
    );
  }
  return <span className="font-mono text-muted-foreground">{row.stripeId.slice(0, 18)}</span>;
}
