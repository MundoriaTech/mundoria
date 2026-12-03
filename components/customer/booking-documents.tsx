"use client";

import { useEffect, useState } from "react";

type Row = { doc_type: string; id: string; issued_at: string; number: string; total_pence: number; url: string };

const LABEL: Record<string, string> = { credit_note: "Credit note", invoice: "Invoice" };
const money = (pence: number) => `${pence < 0 ? "-" : ""}£${(Math.abs(pence) / 100).toFixed(2)}`;

/** Invoices and credit notes for one booking (refunds, cancellation fees). */
export function BookingDocuments({ bookingId }: { bookingId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  useEffect(() => {
    let live = true;
    fetch(`/api/documents?booking=${bookingId}`)
      .then((response) => (response.ok ? response.json() : { documents: [] }))
      .then((result: { documents?: Row[] }) => {
        if (live) setRows((result.documents ?? []).filter((row) => row.doc_type === "invoice" || row.doc_type === "credit_note"));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [bookingId]);
  if (!rows.length) return null;
  return (
    <div className="rounded-2xl border border-[#EDEAF5] bg-white p-4">
      <p className="text-sm font-semibold text-[#1E1848]">Invoices and credit notes</p>
      <ul className="mt-2 divide-y divide-[#F0EEF5]">
        {rows.map((row) => (
          <li key={row.id}>
            <a className="flex items-center justify-between gap-3 py-2 text-sm" download href={row.url}>
              <span>
                {LABEL[row.doc_type] ?? "Document"} <span className="text-xs text-[#6B6B70]">{row.number}</span>
              </span>
              <span className="font-medium tabular-nums text-[#6a45b8]">{money(row.total_pence)} · Download</span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
