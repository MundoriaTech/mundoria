import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { requireAdmin } from "@/lib/admin/auth";
import { humanize, ukDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/admin/permissions";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function ChargebackDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const auth = await requirePermission("finance:view");
  if (!auth) {
    const admin = await requireAdmin();
    if (!admin) redirect("/admin/login");
    redirect("/admin");
  }

  const { data: row } = await createAdminClient()
    .from("stripe_chargebacks")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (!row) notFound();

  const pack = (row.evidence_pack ?? {}) as Record<string, unknown>;

  return (
    <div className="space-y-4">
      <div>
        <Link
          className="text-sm text-[#524096] hover:underline"
          href="/admin/chargebacks"
        >
          ← Chargebacks
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          Chargeback {row.stripe_dispute_id}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {humanize(row.status)}
          {row.reason ? ` · ${humanize(row.reason)}` : ""}
          {" · "}£{(Number(row.amount_pence) / 100).toFixed(2)}
        </p>
      </div>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Case</h2>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Opened</dt>
            <dd>{ukDateTime(row.created_at)}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Evidence due</dt>
            <dd>
              {row.evidence_due_by ? ukDateTime(row.evidence_due_by) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Stripe fee</dt>
            <dd>
              {row.fee_pence != null
                ? `£${(Number(row.fee_pence) / 100).toFixed(2)}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Booking</dt>
            <dd>
              {row.booking_id ? (
                <Link
                  className="text-[#524096] hover:underline"
                  href={`/admin/booking/${row.booking_id}`}
                >
                  Open booking
                </Link>
              ) : (
                "Not linked"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Payment intent</dt>
            <dd className="break-all font-mono text-xs">
              {row.stripe_payment_intent_id ?? "—"}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Charge</dt>
            <dd className="break-all font-mono text-xs">
              {row.stripe_charge_id ?? "—"}
            </dd>
          </div>
        </dl>
      </section>

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Evidence pack</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Assembled from the booking when the chargeback was synced. Submit
          evidence in the Stripe Dashboard for now — clawback lands with the
          payout ledger.
        </p>
        <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
          {(
            [
              ["Visit status", pack.status],
              [
                "Scheduled",
                `${String(pack.scheduledDate ?? "—")} ${String(pack.scheduledStartTime ?? "")}`,
              ],
              ["Arrived", pack.arrivedAt],
              ["Started", pack.actualStartTime],
              ["Finished", pack.actualEndTime],
              ["Check-in verified", pack.checkinVerified ? "Yes" : "No"],
              ["Messages", pack.messageCount],
              [
                "Amount",
                pack.amountTotalPence != null
                  ? `£${(Number(pack.amountTotalPence) / 100).toFixed(2)}`
                  : null,
              ],
            ] as Array<[string, unknown]>
          ).map(([label, value]) => {
            const display =
              value == null || value === ""
                ? "—"
                : typeof value === "string" && value.includes("T")
                  ? ukDateTime(value)
                  : String(value);
            return (
              <div key={label}>
                <dt className="text-muted-foreground">{label}</dt>
                <dd>{display}</dd>
              </div>
            );
          })}
        </dl>
      </section>
    </div>
  );
}
