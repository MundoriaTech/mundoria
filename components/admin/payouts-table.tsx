"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { PagedList, PagedTable } from "@/components/shared/paged-list";
import { formatMoney } from "@/lib/customer/services";
import { PAGE_SIZES } from "@/lib/pagination";

export type AdminPayoutRow = {
  cleaner: { full_name: string | null } | null;
  created_at: string;
  failure_reason?: string | null;
  gross_amount: number;
  id: string;
  net_amount: number;
  period_end: string;
  period_start: string;
  processed_at?: string | null;
  status: string;
  stripe_transfer_id: string | null;
  total_jobs: number;
};

const STATUSES = ["all", "pending", "processing", "failed", "paid"] as const;
type StatusFilter = (typeof STATUSES)[number];

export const PAYOUT_STATUS_STYLE: Record<string, string> = {
  failed: "bg-red-50 text-red-800",
  paid: "bg-emerald-50 text-emerald-800",
  pending: "bg-amber-50 text-amber-800",
  processing: "bg-sky-50 text-sky-800",
};

const short = (date: string) =>
  new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function PayoutsTable({
  initialStatus = "all",
  payouts,
}: {
  initialStatus?: string;
  payouts: AdminPayoutRow[];
}) {
  const router = useRouter();
  const [status, setStatus] = useState<StatusFilter>(
    (STATUSES as readonly string[]).includes(initialStatus) ? (initialStatus as StatusFilter) : "all",
  );
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of payouts) map.set(row.status, (map.get(row.status) ?? 0) + 1);
    return map;
  }, [payouts]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return payouts.filter(
      (row) =>
        (status === "all" || row.status === status) &&
        (!needle ||
          (row.cleaner?.full_name ?? "").toLowerCase().includes(needle) ||
          (row.stripe_transfer_id ?? "").toLowerCase().includes(needle)),
    );
  }, [payouts, query, status]);
  const total = shown.reduce((sum, row) => sum + Number(row.net_amount ?? 0), 0);
  const href = (row: AdminPayoutRow) => `/admin/payouts/${row.id}`;

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {STATUSES.filter((key) => key === "all" || counts.get(key)).map((key) => (
            <button
              className={`rounded-full border px-3 py-1 text-sm capitalize ${
                status === key ? "border-[#1E1848] bg-[#1E1848] text-white" : "bg-white text-[#1E1848]"
              }`}
              key={key}
              onClick={() => {
                setStatus(key);
                const params = new URLSearchParams(
                  typeof window !== "undefined" ? window.location.search : "",
                );
                if (key === "all") params.delete("status");
                else params.set("status", key);
                const query = params.toString();
                router.replace(query ? `/admin/payouts?${query}` : "/admin/payouts");
              }}
              type="button"
            >
              {key} <span className="opacity-70">{key === "all" ? payouts.length : counts.get(key)}</span>
            </button>
          ))}
        </div>
        <input
          aria-label="Search payouts"
          className="h-9 w-full rounded-md border bg-white px-3 text-sm lg:w-64"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search cleaner or transfer ID"
          value={query}
        />
      </div>
      <p className="text-sm text-[#5a5470]">
        {shown.length} payout{shown.length === 1 ? "" : "s"} · {formatMoney(total)} net
      </p>

      <PagedList
        className="md:hidden"
        empty={
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">No payouts match.</p>
        }
        items={shown}
        listClassName="space-y-3"
        pageSize={PAGE_SIZES.admin}
        renderItem={(item) => (
          <Link
            className="block rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4 shadow-[0_8px_20px_rgba(49,44,121,0.04)]"
            href={href(item)}
            key={item.id}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{item.cleaner?.full_name ?? "Cleaner"}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {short(item.period_start)} to {short(item.period_end)} · {item.total_jobs} jobs
                </p>
              </div>
              <StatusBadge status={item.status} />
            </div>
            <p className="mt-3 font-semibold tabular-nums">{formatMoney(item.net_amount)}</p>
            {item.status === "failed" && item.failure_reason ? (
              <p className="mt-2 line-clamp-2 text-xs text-red-800">{item.failure_reason}</p>
            ) : null}
          </Link>
        )}
        resetKey={`${status}|${query}`}
      />

      <PagedTable
        className="hidden md:block"
        empty="No payouts match."
        headers={["Cleaner", "Period", "Jobs", "Gross", "Net", "Status", ""]}
        items={shown}
        minWidthClassName="min-w-[760px]"
        pageSize={PAGE_SIZES.admin}
        renderRow={(item) => (
          <tr
            className="cursor-pointer border-t hover:bg-[#faf9fd]"
            key={item.id}
            onClick={() => router.push(href(item))}
          >
            <td className="p-3 font-medium">
              <Link className="hover:underline" href={href(item)}>
                {item.cleaner?.full_name ?? "Cleaner"}
              </Link>
            </td>
            <td className="whitespace-nowrap p-2">
              {short(item.period_start)} to {short(item.period_end)}
            </td>
            <td className="p-2">{item.total_jobs}</td>
            <td className="p-2 tabular-nums">{formatMoney(item.gross_amount)}</td>
            <td className="p-2 font-semibold tabular-nums">{formatMoney(item.net_amount)}</td>
            <td className="p-2">
              <StatusBadge status={item.status} />
              {item.status === "failed" && item.failure_reason ? (
                <p className="mt-1 max-w-[220px] truncate text-xs text-red-800" title={item.failure_reason}>
                  {item.failure_reason}
                </p>
              ) : null}
            </td>
            <td className="p-2 text-right text-sm font-medium text-primary">Open</td>
          </tr>
        )}
        resetKey={`${status}|${query}`}
        tableClassName="rounded-[1.25rem] border border-[#e8e0f4] bg-white shadow-[0_8px_20px_rgba(49,44,121,0.04)]"
      />
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`inline-block shrink-0 rounded-md px-2 py-1 text-xs font-medium capitalize ${PAYOUT_STATUS_STYLE[status] ?? "bg-muted"}`}>
      {status}
    </span>
  );
}
