"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { PagedList, PagedTable } from "@/components/shared/paged-list";
import { formatMoney } from "@/lib/customer/services";

export type AdminDocumentRow = {
  booking_id: string | null;
  cleaner_id: string | null;
  customer_id: string | null;
  doc_type: "invoice" | "settlement" | "commission" | "credit_note";
  id: string;
  issued_at: string;
  number: string;
  party: string | null;
  total_pence: number;
  vat_pence: number;
};

const TYPES = [
  { key: "all", label: "All" },
  { key: "invoice", label: "Customer invoices" },
  { key: "credit_note", label: "Credit notes" },
  { key: "settlement", label: "Settlement statements" },
  { key: "commission", label: "Commission invoices" },
] as const;

const TYPE_LABEL: Record<string, string> = {
  commission: "Commission invoice",
  credit_note: "Credit note",
  invoice: "Customer invoice",
  settlement: "Settlement statement",
};

const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London", year: "numeric" });

export function DocumentsTable({ docs }: { docs: AdminDocumentRow[] }) {
  const [type, setType] = useState<(typeof TYPES)[number]["key"]>("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const doc of docs) map.set(doc.doc_type, (map.get(doc.doc_type) ?? 0) + 1);
    return map;
  }, [docs]);
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return docs.filter(
      (doc) =>
        (type === "all" || doc.doc_type === type) &&
        (!needle ||
          doc.number.toLowerCase().includes(needle) ||
          (doc.party ?? "").toLowerCase().includes(needle) ||
          (doc.booking_id ?? "").toLowerCase().startsWith(needle)),
    );
  }, [docs, query, type]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          {TYPES.filter((item) => item.key === "all" || counts.get(item.key)).map((item) => (
            <button
              className={`rounded-full border px-3 py-1 text-sm ${
                type === item.key ? "border-[#1E1848] bg-[#1E1848] text-white" : "bg-white text-[#1E1848]"
              }`}
              key={item.key}
              onClick={() => setType(item.key)}
              type="button"
            >
              {item.label} <span className="opacity-70">{item.key === "all" ? docs.length : counts.get(item.key)}</span>
            </button>
          ))}
        </div>
        <input
          aria-label="Search documents"
          className="h-9 w-full rounded-md border bg-white px-3 text-sm lg:w-72"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search number, name or booking ref"
          value={query}
        />
      </div>

      <PagedList
        className="md:hidden"
        empty={<Empty />}
        items={shown}
        listClassName="space-y-3"
        renderItem={(doc) => (
          <div className="rounded-[1.25rem] border border-[#e8e0f4] bg-white p-4" key={doc.id}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-sm font-semibold">{doc.number}</p>
                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                  {TYPE_LABEL[doc.doc_type]} · {day(doc.issued_at)}
                  {doc.party ? ` · ${doc.party}` : ""}
                </p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums">{formatMoney(doc.total_pence)}</span>
            </div>
            <div className="mt-2 flex gap-4 text-sm">
              <a className="font-medium text-primary hover:underline" href={`/api/documents/${doc.id}?view=1`} rel="noreferrer" target="_blank">
                View PDF
              </a>
              {doc.booking_id ? (
                <Link className="font-medium text-primary hover:underline" href={`/admin/booking/${doc.booking_id}`}>
                  Booking {doc.booking_id.slice(0, 8).toUpperCase()}
                </Link>
              ) : null}
            </div>
          </div>
        )}
        resetKey={`${type}|${query}`}
      />

      <PagedTable
        className="hidden md:block"
        empty={<Empty />}
        headers={["Number", "Type", "Issued", "Customer or cleaner", "Booking", "Total", "VAT", ""]}
        items={shown}
        minWidthClassName="min-w-[860px]"
        renderRow={(doc) => (
          <tr className="border-t" key={doc.id}>
            <td className="p-3 font-mono text-xs font-semibold">{doc.number}</td>
            <td className="p-2">{TYPE_LABEL[doc.doc_type]}</td>
            <td className="whitespace-nowrap p-2">{day(doc.issued_at)}</td>
            <td className="p-2">{doc.party ?? "-"}</td>
            <td className="p-2">
              {doc.booking_id ? (
                <Link className="font-medium text-primary hover:underline" href={`/admin/booking/${doc.booking_id}`}>
                  {doc.booking_id.slice(0, 8).toUpperCase()}
                </Link>
              ) : (
                "-"
              )}
            </td>
            <td className="p-2 text-right tabular-nums">{formatMoney(doc.total_pence)}</td>
            <td className="p-2 text-right tabular-nums text-muted-foreground">{doc.vat_pence ? formatMoney(doc.vat_pence) : "-"}</td>
            <td className="p-2 text-right">
              <a className="text-sm font-medium text-primary hover:underline" href={`/api/documents/${doc.id}?view=1`} rel="noreferrer" target="_blank">
                PDF
              </a>
            </td>
          </tr>
        )}
        resetKey={`${type}|${query}`}
        tableClassName="rounded-[1.25rem] border border-[#e8e0f4] bg-white shadow-[0_8px_20px_rgba(49,44,121,0.04)]"
      />
    </div>
  );
}

function Empty() {
  return (
    <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
      No documents yet. They&apos;re issued when a payment is taken or refunded.
    </p>
  );
}
