import Link from "next/link";
import { notFound } from "next/navigation";

import { FinanceNav } from "@/components/admin/finance-nav";
import { StatusBadge } from "@/components/admin/payouts-table";
import { RetryPayoutButton } from "@/components/admin/retry-payout-button";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";
import { listLedgerEntriesForPayout } from "@/lib/payments/ledger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const KIND_LABELS: Record<string, string> = {
  cancellation_compensation: "Cancellation compensation",
  extra_time: "Extra time",
  tip: "Tip",
  visit: "Visit",
  waiting_charge: "Waiting charge",
};

const LEDGER_LABELS: Record<string, string> = {
  chargeback_clawback: "Chargeback clawback",
  dispute_deduct: "Dispute deduction",
  hold: "Hold",
  hold_release: "Hold released",
  manual_credit: "Manual credit",
  manual_debit: "Manual debit",
  refund_clawback: "Refund clawback",
};

const dateTime = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString("en-GB", {
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        month: "short",
        timeZone: "Europe/London",
        year: "numeric",
      })
    : "-";
const dateOnly = (value: string | null | undefined) =>
  value
    ? new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "-";

export default async function AdminPayoutPage({ params }: { params: { id: string } }) {
  await requireAdminArea("finance");
  const admin = createAdminClient();
  const { data: payout } = await admin
    .from("payouts")
    .select("*,cleaner:profiles!payouts_cleaner_id_fkey(id,full_name,email)")
    .eq("id", params.id)
    .maybeSingle();
  if (!payout) notFound();
  const [{ data: items }, { data: cleanerProfile }, ledger] = await Promise.all([
    admin
      .from("payout_items")
      .select("id,kind,amount,stripe_charge_id,stripe_transfer_id,transferred_at,booking:bookings(id,scheduled_date,service_type)")
      .eq("payout_id", payout.id)
      .order("created_at"),
    admin.from("cleaner_profiles").select("stripe_onboarding_complete").eq("id", payout.cleaner_id).maybeSingle(),
    listLedgerEntriesForPayout(payout.id),
  ]);
  const cleaner = (Array.isArray(payout.cleaner) ? payout.cleaner[0] : payout.cleaner) as
    | { full_name: string | null; id: string }
    | null;
  const rows = (items ?? []).map((item) => ({
    ...item,
    booking: (Array.isArray(item.booking) ? item.booking[0] : item.booking) as
      | { id: string; scheduled_date: string | null; service_type: string | null }
      | null,
  }));
  const itemsTotal = rows.reduce((sum, item) => sum + Number(item.amount ?? 0), 0);
  const deductions = Number(payout.gross_amount ?? 0) - Number(payout.net_amount ?? 0);
  const card = "rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5";

  return (
    <div className="min-w-0 space-y-5">
      <FinanceNav active="payouts" />
      <Link className="text-sm font-medium text-primary hover:underline" href="/admin/payouts">
        ← All payouts
      </Link>

      <section className={card}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">Payout to</p>
            <h2 className="mt-1 text-xl font-semibold text-[#1E1848]">
              {cleaner ? (
                <Link className="hover:underline" href={`/admin/cleaners/${cleaner.id}`}>
                  {cleaner.full_name ?? "Cleaner"}
                </Link>
              ) : (
                "Cleaner"
              )}
            </h2>
            <p className="mt-1 text-sm text-[#5a5470]">
              {dateOnly(payout.period_start)} to {dateOnly(payout.period_end)} · {payout.total_jobs} job
              {payout.total_jobs === 1 ? "" : "s"}
            </p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <StatusBadge status={payout.status} />
            <p className="text-2xl font-semibold tabular-nums text-[#1E1848]">{formatMoney(payout.net_amount)}</p>
          </div>
        </div>

        <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact label="Gross" value={formatMoney(payout.gross_amount)} />
          <Fact label="Deductions" value={deductions ? `-${formatMoney(deductions)}` : "None"} />
          <Fact label="Created" value={dateTime(payout.created_at)} />
          <Fact label="Sent" value={dateTime(payout.processed_at)} />
          <Fact
            label="Stripe payouts"
            value={cleanerProfile?.stripe_onboarding_complete ? "Set up" : "Not set up yet"}
          />
          {payout.stripe_transfer_id ? <Fact label="First transfer" mono value={payout.stripe_transfer_id} /> : null}
        </dl>

        {payout.status === "failed" ? (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm font-semibold text-red-900">This payout didn&apos;t go through</p>
            <p className="mt-1 text-sm text-red-800">
              {payout.failure_reason ?? "No reason was recorded (it failed before reasons were saved). Retrying will show it if it fails again."}
            </p>
            {payout.failed_at ? <p className="mt-1 text-xs text-red-700">Failed {dateTime(payout.failed_at)}</p> : null}
            <div className="mt-3">
              <RetryPayoutButton payoutId={payout.id} />
            </div>
            <p className="mt-2 text-xs text-red-700">
              Bookings already sent are skipped, so a retry never pays the same booking twice.
            </p>
          </div>
        ) : null}
        {payout.status === "pending" && !cleanerProfile?.stripe_onboarding_complete ? (
          <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            Waiting for the cleaner to finish Stripe payout setup. It goes out on the next run after that.
          </p>
        ) : null}
      </section>

      <section className={card}>
        <h2 className="font-semibold text-[#1E1848]">What&apos;s in this payout</h2>
        {rows.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
                  <th className="pb-2 font-medium">Booking</th>
                  <th className="pb-2 font-medium">Visit date</th>
                  <th className="pb-2 font-medium">For</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                  <th className="pb-2 pl-4 font-medium">Transfer</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => (
                  <tr className="border-t" key={item.id}>
                    <td className="py-2">
                      {item.booking ? (
                        <Link className="font-medium text-primary hover:underline" href={`/admin/booking/${item.booking.id}`}>
                          {item.booking.id.slice(0, 8).toUpperCase()}
                        </Link>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="py-2">{dateOnly(item.booking?.scheduled_date)}</td>
                    <td className="py-2">{KIND_LABELS[item.kind as string] ?? item.kind}</td>
                    <td className="py-2 text-right tabular-nums">{formatMoney(item.amount)}</td>
                    <td className="py-2 pl-4 text-xs">
                      {item.stripe_transfer_id ? (
                        <span className="font-mono text-muted-foreground" title={dateTime(item.transferred_at)}>
                          {item.stripe_transfer_id}
                        </span>
                      ) : (
                        <span className="text-amber-800">Not sent yet</span>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2">
                  <td className="py-2 font-semibold" colSpan={3}>
                    Total of bookings
                  </td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatMoney(itemsTotal)}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            This payout is from before bookings were recorded per payout, so there&apos;s no breakdown. It was sent as one transfer.
          </p>
        )}
      </section>

      {ledger.length ? (
        <section className={card}>
          <h2 className="font-semibold text-[#1E1848]">Ledger adjustments</h2>
          <p className="mt-1 text-sm text-[#5a5470]">
            Clawbacks and dispute deductions applied against this payout (ADM-12.01).
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
                  <th className="pb-2 font-medium">When</th>
                  <th className="pb-2 font-medium">Type</th>
                  <th className="pb-2 font-medium">Reason</th>
                  <th className="pb-2 text-right font-medium">Amount</th>
                  <th className="pb-2 pl-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr className="border-t" key={entry.id}>
                    <td className="py-2">{dateTime(entry.created_at)}</td>
                    <td className="py-2">
                      {LEDGER_LABELS[entry.entry_type] ?? entry.entry_type}
                    </td>
                    <td className="py-2 text-[#5a5470]">{entry.reason}</td>
                    <td className="py-2 text-right tabular-nums">
                      {entry.amount_pence === 0
                        ? "—"
                        : entry.amount_pence < 0
                          ? `-${formatMoney(Math.abs(entry.amount_pence))}`
                          : formatMoney(entry.amount_pence)}
                    </td>
                    <td className="py-2 pl-4 capitalize text-[#5a5470]">
                      {entry.status.replaceAll("_", " ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function Fact({ label, mono, value }: { label: string; mono?: boolean; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[#6f6a82]">{label}</dt>
      <dd className={`mt-0.5 truncate font-medium text-[#1E1848] ${mono ? "font-mono text-xs" : ""}`}>{value}</dd>
    </div>
  );
}
