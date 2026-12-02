"use client";

import { PagedList } from "@/components/shared/paged-list";
import { formatMoney } from "@/lib/customer/services";

export type CleanerStatementRow = {
  booking_id: string | null;
  doc_type: "settlement" | "commission";
  id: string;
  issued_at: string;
  number: string;
  total_pence: number;
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London", year: "numeric" });

/** A cleaner's settlement statements and commission invoices, newest first. */
export function StatementsList({ rows }: { rows: CleanerStatementRow[] }) {
  return (
    <PagedList
      empty={
        <p className="m-0 text-[13px] leading-5 text-[#6B6B70]">
          A statement appears here for each job once the customer has paid, usually the day after the clean.
        </p>
      }
      items={rows}
      listClassName="divide-y divide-[#F0EEF5]"
      renderItem={(row) => (
        <a
          className="flex items-center justify-between gap-3 py-3 text-sm hover:bg-[#FAF9FD]"
          download
          href={`/api/documents/${row.id}`}
          key={row.id}
        >
          <span className="min-w-0">
            <span className="block truncate font-medium text-[#1E1848]">
              {row.doc_type === "settlement" ? "Settlement statement" : "Commission invoice"}
              {row.booking_id ? ` · job ${row.booking_id.slice(0, 8).toUpperCase()}` : ""}
            </span>
            <span className="block text-xs text-[#6B6B70]">
              {row.number} · {day(row.issued_at)}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <span className="block font-semibold tabular-nums text-[#523F97]">{formatMoney(row.total_pence)}</span>
            <span className="block text-xs font-medium text-[#6a45b8]">Download</span>
          </span>
        </a>
      )}
    />
  );
}
