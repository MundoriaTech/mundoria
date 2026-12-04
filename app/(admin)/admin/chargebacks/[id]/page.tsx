import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { requireAdmin } from "@/lib/admin/auth";
import { humanize, ukDateTime } from "@/lib/admin/format";
import { requirePermission } from "@/lib/admin/permissions";
import { formatMoney } from "@/lib/customer/services";
import { listLedgerEntriesForBooking } from "@/lib/payments/ledger";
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
  const ledger = row.booking_id
    ? await listLedgerEntriesForBooking(row.booking_id as string)
    : [];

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
          evidence in the Stripe Dashboard for now. Cleaner pay is held while
          open and clawed back automatically if the dispute is lost.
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

      {ledger.length ? (
        <section className="rounded-xl border bg-card p-4 sm:p-5">
          <h2 className="font-semibold">Cleaner ledger</h2>
          <ul className="mt-3 space-y-2 text-sm">
            {ledger.map((entry) => (
              <li
                className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border/60 py-2 last:border-0"
                key={entry.id}
              >
                <div>
                  <p className="font-medium capitalize">
                    {entry.entry_type.replaceAll("_", " ")} ·{" "}
                    {entry.status.replaceAll("_", " ")}
                  </p>
                  <p className="text-muted-foreground">{entry.reason}</p>
                </div>
                <p className="tabular-nums">
                  {entry.amount_pence === 0
                    ? "—"
                    : entry.amount_pence < 0
                      ? `-${formatMoney(Math.abs(entry.amount_pence))}`
                      : formatMoney(entry.amount_pence)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
