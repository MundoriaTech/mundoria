import Link from "next/link";

import { ukDate } from "@/lib/admin/format";
import { EXPIRING_LABELS, EXPIRING_SOON_DAYS } from "@/lib/cleaner/document-due";
import type { ExpiringItem } from "@/lib/cleaner/document-expiry";
import { cn } from "@/lib/utils";

function dueLabel(item: ExpiringItem) {
  if (item.status === "expired" || item.daysLeft < 0) return "Expired";
  if (item.daysLeft === 0) return "Today";
  return `In ${item.daysLeft} day${item.daysLeft === 1 ? "" : "s"}`;
}

/** Insurance, right to work and DBS renewals due soon or already passed. */
export function ExpiringDocuments({ items }: { items: ExpiringItem[] }) {
  return (
    <section className="rounded-xl border bg-card">
      <div className="border-b px-4 py-3">
        <h2 className="font-semibold">Expiring soon</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Insurance, right to work and DBS checks (renewed every 3 years) due in the next{" "}
          {EXPIRING_SOON_DAYS} days. Cleaners are reminded automatically and taken off new jobs
          once a document runs out.
        </p>
      </div>
      {items.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs uppercase tracking-wide text-muted-foreground">
              <tr className="border-b">
                <th className="px-4 py-2 font-medium">Cleaner</th>
                <th className="px-4 py-2 font-medium">Document</th>
                <th className="px-4 py-2 font-medium">Due</th>
                <th className="px-4 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const expired = item.status === "expired" || item.daysLeft < 0;
                return (
                  <tr className="border-b last:border-0" key={`${item.cleanerId}-${item.kind}`}>
                    <td className="px-4 py-3">
                      <Link
                        className="font-medium text-primary underline-offset-2 hover:underline"
                        href={`/admin/cleaners/${item.cleanerId}`}
                      >
                        {item.name}
                      </Link>
                      {item.email ? (
                        <p className="text-xs text-muted-foreground">{item.email}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">{EXPIRING_LABELS[item.kind]}</td>
                    <td className="whitespace-nowrap px-4 py-3">{ukDate(item.due)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-semibold",
                          expired
                            ? "bg-red-100 text-red-800"
                            : item.daysLeft <= 14
                              ? "bg-amber-100 text-amber-900"
                              : "bg-muted text-muted-foreground",
                        )}
                      >
                        {dueLabel(item)}
                      </span>
                      {item.status === "pending" && !expired ? (
                        <span className="ml-2 text-xs text-muted-foreground">New one sent for review</span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 py-6 text-sm text-muted-foreground">Nothing due in the next {EXPIRING_SOON_DAYS} days.</p>
      )}
    </section>
  );
}
