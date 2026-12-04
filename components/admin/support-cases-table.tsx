"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import {
  ClientPagination,
  usePagedItems,
} from "@/components/shared/pagination-controls";
import { SimpleSelect } from "@/components/ui/select";
import { PAGE_SIZES } from "@/lib/pagination";
import { ukDateTime } from "@/lib/admin/format";

export type SupportCaseListRow = {
  category: string;
  created_at: string;
  customerEmail: string | null;
  customerName: string | null;
  first_responded_at: string | null;
  id: string;
  ownerName: string | null;
  priority: string;
  reference: string;
  sla_first_response_due_at: string | null;
  sla_resolve_due_at: string | null;
  status: string;
  subject: string;
};

function slaLabel(row: SupportCaseListRow) {
  const now = Date.now();
  if (!row.first_responded_at && row.sla_first_response_due_at) {
    const due = new Date(row.sla_first_response_due_at).getTime();
    if (due < now) return "First response overdue";
    return `First response by ${ukDateTime(row.sla_first_response_due_at)}`;
  }
  if (
    !["resolved", "closed"].includes(row.status) &&
    row.sla_resolve_due_at
  ) {
    const due = new Date(row.sla_resolve_due_at).getTime();
    if (due < now) return "Resolve overdue";
    return `Resolve by ${ukDateTime(row.sla_resolve_due_at)}`;
  }
  return "—";
}

function isOverdue(row: SupportCaseListRow) {
  const now = Date.now();
  if (
    !row.first_responded_at &&
    row.sla_first_response_due_at &&
    new Date(row.sla_first_response_due_at).getTime() < now
  ) {
    return true;
  }
  if (
    !["resolved", "closed"].includes(row.status) &&
    row.sla_resolve_due_at &&
    new Date(row.sla_resolve_due_at).getTime() < now
  ) {
    return true;
  }
  return false;
}

export function SupportCasesTable({
  cases,
  filters,
}: {
  cases: SupportCaseListRow[];
  filters: {
    category: string;
    owner: string;
    priority: string;
    q: string;
    status: string;
  };
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [q, setQ] = useState(filters.q);

  const rows = useMemo(
    () => (overdueOnly ? cases.filter(isOverdue) : cases),
    [cases, overdueOnly],
  );
  const filterKey = `${filters.status}|${filters.priority}|${filters.category}|${filters.owner}|${overdueOnly}|${filters.q}`;
  const { page, pageItems, setPage, totalItems } = usePagedItems(
    rows,
    PAGE_SIZES.admin,
    filterKey,
  );

  function pushFilters(next: Partial<typeof filters> & { overdue?: string }) {
    const params = new URLSearchParams();
    const merged = { ...filters, ...next };
    if (merged.status && merged.status !== "queue") {
      params.set("status", merged.status);
    }
    if (merged.priority && merged.priority !== "all") {
      params.set("priority", merged.priority);
    }
    if (merged.category && merged.category !== "all") {
      params.set("category", merged.category);
    }
    if (merged.owner && merged.owner !== "all") params.set("owner", merged.owner);
    if (merged.q) params.set("q", merged.q);
    const qs = params.toString();
    startTransition(() => {
      router.push(qs ? `/admin/cases?${qs}` : "/admin/cases");
    });
  }

  async function importQueues() {
    const res = await fetch("/api/admin/cases", {
      body: JSON.stringify({ action: "backfill" }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    });
    if (res.ok) router.refresh();
  }

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SimpleSelect
            aria-label="Case status"
            className="h-11 w-auto min-w-[9rem] rounded-md border-[#e8e8eb] capitalize"
            emptyLabel="Open queue"
            onChange={(status) =>
              pushFilters({ status: status || "queue" })
            }
            options={[
              "open",
              "pending_customer",
              "pending_internal",
              "resolved",
              "closed",
              "all",
            ].map((value) => ({
              label: value === "all" ? "All statuses" : value.replaceAll("_", " "),
              value,
            }))}
            value={filters.status === "queue" ? "" : filters.status}
          />
          <SimpleSelect
            aria-label="Priority"
            className="h-11 w-auto min-w-[9rem] rounded-md border-[#e8e8eb] capitalize"
            emptyLabel="All priorities"
            onChange={(priority) =>
              pushFilters({ priority: priority || "all" })
            }
            options={["urgent", "high", "normal"].map((value) => ({
              label: value,
              value,
            }))}
            value={filters.priority === "all" ? "" : filters.priority}
          />
          <SimpleSelect
            aria-label="Category"
            className="h-11 w-auto min-w-[9rem] rounded-md border-[#e8e8eb] capitalize"
            emptyLabel="All categories"
            onChange={(category) =>
              pushFilters({ category: category || "all" })
            }
            options={["dispute", "inbox", "safety", "incident", "other"].map(
              (value) => ({ label: value, value }),
            )}
            value={filters.category === "all" ? "" : filters.category}
          />
          <SimpleSelect
            aria-label="Owner"
            className="h-11 w-auto min-w-[9rem] rounded-md border-[#e8e8eb]"
            emptyLabel="Anyone"
            onChange={(owner) => pushFilters({ owner: owner || "all" })}
            options={[
              { label: "Mine", value: "mine" },
              { label: "Unassigned", value: "unassigned" },
            ]}
            value={filters.owner === "all" ? "" : filters.owner}
          />
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              pushFilters({ q: q.trim() });
            }}
          >
            <input
              aria-label="Search cases"
              className="h-11 w-full min-w-0 rounded-md border border-[#e8e8eb] px-3 text-sm"
              onChange={(event) => setQ(event.target.value)}
              placeholder="Search ref, subject…"
              value={q}
            />
          </form>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              checked={overdueOnly}
              onChange={(event) => setOverdueOnly(event.target.checked)}
              type="checkbox"
            />
            Overdue only
          </label>
          <button
            className="h-11 rounded-md border border-[#e8e8eb] px-3 text-sm font-medium text-[#1c133b] transition hover:bg-muted/40"
            onClick={() => void importQueues()}
            type="button"
          >
            Import open queues
          </button>
        </div>
      </div>

      {pending ? (
        <p className="mt-3 text-sm text-muted-foreground">Updating…</p>
      ) : null}

      <div className="mt-5 space-y-3 md:hidden">
        {pageItems.map((item) => (
          <Link
            className="block rounded-xl border border-border bg-card p-4 transition active:bg-muted/40"
            href={`/admin/cases/${item.id}`}
            key={item.id}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs text-muted-foreground">
                  {item.reference}
                </p>
                <p className="mt-1 font-semibold">{item.subject}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {item.customerName ?? item.customerEmail ?? "No customer"} ·{" "}
                  {ukDateTime(item.created_at)}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {slaLabel(item)}
                </p>
              </div>
              <div className="shrink-0 space-y-1 text-right">
                <span className="block rounded-md bg-muted px-2 py-1 text-xs capitalize">
                  {item.status.replaceAll("_", " ")}
                </span>
                <span className="block text-xs capitalize text-muted-foreground">
                  {item.priority} · {item.category}
                </span>
              </div>
            </div>
          </Link>
        ))}
        {!rows.length ? (
          <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            No cases match these filters.
          </p>
        ) : null}
      </div>

      <div className="mt-5 hidden overflow-x-auto rounded-xl border bg-card md:block">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="bg-muted/50 text-left">
              <th className="p-3">Case</th>
              <th className="p-3">Customer</th>
              <th className="p-3">Owner</th>
              <th className="p-3">Priority</th>
              <th className="p-3">Status</th>
              <th className="p-3">SLA</th>
            </tr>
          </thead>
          <tbody>
            {pageItems.map((item) => (
              <tr className="border-t" key={item.id}>
                <td className="p-3">
                  <Link
                    className="font-medium text-[#524096] hover:underline"
                    href={`/admin/cases/${item.id}`}
                  >
                    {item.subject}
                  </Link>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {item.reference} · {item.category}
                  </p>
                </td>
                <td className="p-3">
                  {item.customerName ?? item.customerEmail ?? "—"}
                </td>
                <td className="p-3">{item.ownerName ?? "Unassigned"}</td>
                <td className="p-3 capitalize">{item.priority}</td>
                <td className="p-3 capitalize">
                  {item.status.replaceAll("_", " ")}
                </td>
                <td className="p-3 text-muted-foreground">{slaLabel(item)}</td>
              </tr>
            ))}
            {!rows.length ? (
              <tr>
                <td
                  className="p-8 text-center text-muted-foreground"
                  colSpan={6}
                >
                  No cases match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <ClientPagination
        className="mt-4"
        onPageChange={setPage}
        page={page}
        pageSize={PAGE_SIZES.admin}
        totalItems={totalItems}
      />
    </div>
  );
}
