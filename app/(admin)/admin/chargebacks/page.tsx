import Link from "next/link";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/admin/auth";
import { humanize, ukDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/admin/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ChargebacksPage() {
  const auth = await requirePermission("finance:view");
  if (!auth) {
    const admin = await requireAdmin();
    if (!admin) redirect("/admin/login");
    redirect("/admin");
  }

  const { data } = await createAdminClient()
    .from("stripe_chargebacks")
    .select(
      "id,booking_id,amount_pence,status,reason,evidence_due_by,stripe_dispute_id,created_at,closed_at",
    )
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Chargebacks</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Stripe payment disputes linked to bookings, with evidence due dates.
        </p>
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-3 font-medium">Opened</th>
              <th className="px-4 py-3 font-medium">Amount</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Reason</th>
              <th className="px-4 py-3 font-medium">Evidence due</th>
              <th className="px-4 py-3 font-medium">Booking</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {(data ?? []).length === 0 ? (
              <tr>
                <td
                  className="px-4 py-8 text-center text-muted-foreground"
                  colSpan={6}
                >
                  No Stripe chargebacks yet.
                </td>
              </tr>
            ) : (
              (data ?? []).map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <Link
                      className="font-medium text-[#524096] hover:underline"
                      href={`/admin/chargebacks/${row.id}`}
                    >
                      {ukDateTime(row.created_at)}
                    </Link>
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    £{(Number(row.amount_pence) / 100).toFixed(2)}
                  </td>
                  <td className="px-4 py-3">{humanize(row.status)}</td>
                  <td className="px-4 py-3">
                    {row.reason ? humanize(row.reason) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {row.evidence_due_by
                      ? ukDateTime(row.evidence_due_by)
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    {row.booking_id ? (
                      <Link
                        className="text-[#524096] hover:underline"
                        href={`/admin/booking/${row.booking_id}`}
                      >
                        Open booking
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
