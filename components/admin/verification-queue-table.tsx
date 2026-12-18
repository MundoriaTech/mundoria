"use client";

import Link from "next/link";

import { PagedTable } from "@/components/shared/paged-list";
import { ukDate } from "@/lib/admin/format";
import { PAGE_SIZES } from "@/lib/pagination";
import { readInfoRequest } from "@/lib/cleaner/info-request";
import { cn } from "@/lib/utils";

// Flags the detail page handles separately; not real warnings.
const HIDDEN_FLAGS = new Set([
  "document_reviews",
  "info_request",
  "unreadable_doc_hint",
  "unreadable_doc_kind",
]);

const CHECKS = [
  { column: "id_document_status", label: "ID" },
  { column: "right_to_work_status", label: "Right to work" },
  { column: "headshot_status", label: "Headshot" },
  { column: "utr_document_status", label: "Tax reference" },
  { column: "dbs_document_status", label: "DBS" },
] as const;

export type VerificationQueueRow = {
  dbs_document_status: string | null;
  headshot_status: string | null;
  id: string;
  id_document_status: string | null;
  right_to_work_status: string | null;
  profile:
    | { email: string | null; full_name: string | null }
    | { email: string | null; full_name: string | null }[]
    | null;
  status: string;
  updated_at: string | null;
  utr_document_status: string | null;
  verification_flags: Record<string, unknown> | null;
};

export function VerificationQueueTable({
  rows,
}: {
  rows: VerificationQueueRow[];
}) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <PagedTable
        empty="Nothing waiting for verification."
        headers={["Cleaner", ...CHECKS.map((check) => check.label), "Flags", "Updated"]}
        items={rows}
        minWidthClassName="min-w-[960px]"
        pageSize={PAGE_SIZES.admin}
        renderRow={(row) => {
          const profile = Array.isArray(row.profile)
            ? row.profile[0]
            : row.profile;
          const request = readInfoRequest(row.verification_flags);
          const flags = Object.entries(row.verification_flags ?? {})
            .filter(([flag, on]) => Boolean(on) && !HIDDEN_FLAGS.has(flag))
            .map(([flag]) => flag.replaceAll("_", " "));
          return (
            <tr className="border-b last:border-0" key={row.id}>
              <td className="px-4 py-3">
                <Link
                  className="font-medium text-primary underline-offset-2 hover:underline"
                  href={`/admin/cleaners/${row.id}`}
                >
                  {profile?.full_name ?? "Cleaner"}
                </Link>
                <p className="text-xs text-muted-foreground">{profile?.email}</p>
                {request ? (
                  <span
                    className={cn(
                      "mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-semibold",
                      request.responded_at
                        ? "bg-emerald-100 text-emerald-900"
                        : "bg-amber-100 text-amber-900",
                    )}
                    title={request.note}
                  >
                    {request.responded_at ? "Cleaner replied" : "Waiting on cleaner"}
                  </span>
                ) : null}
              </td>
              {CHECKS.map((check) => {
                const value = String(row[check.column] ?? "missing");
                return (
                  <td className="px-4 py-3" key={check.column}>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold capitalize",
                        value === "pending" && "bg-amber-100 text-amber-900",
                        (value === "verified" || value === "NI on file") &&
                          "bg-emerald-100 text-emerald-900",
                        (value === "rejected" || value === "expired") &&
                          "bg-red-100 text-red-800",
                        value === "missing" &&
                          "bg-muted text-muted-foreground",
                      )}
                    >
                      {value}
                    </span>
                    {check.column === "utr_document_status" && (
                      <Link
                        className="mt-1 block text-xs font-medium text-primary underline underline-offset-2"
                        href={`/admin/cleaners/${row.id}#tax-reference`}
                        prefetch={false}
                      >
                        View tax reference
                      </Link>
                    )}
                  </td>
                );
              })}
              <td className="px-4 py-3 text-xs capitalize text-red-800">
                {flags.length ? (
                  flags.join(", ")
                ) : (
                  <span className="text-muted-foreground"> - </span>
                )}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                {row.updated_at ? ukDate(row.updated_at) : "-"}
              </td>
            </tr>
          );
        }}
      />
    </div>
  );
}
