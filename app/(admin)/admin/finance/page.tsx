import Link from "next/link";

import { financeSummary, FINANCE_PERIODS, type FinancePeriod } from "@/lib/admin/finance-summary";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";

export const dynamic = "force-dynamic";

/** Internal finance: only admins granted the finance area (Maritha, Bosoye Fadiora). */
export default async function AdminFinancePage({ searchParams }: { searchParams: { period?: string } }) {
  await requireAdminArea("finance");
  const period = (FINANCE_PERIODS.find((item) => item.key === searchParams.period)?.key ?? "this_month") as FinancePeriod;
  let summary: Awaited<ReturnType<typeof financeSummary>> | null = null;
  let error = "";
  try {
    summary = await financeSummary(period);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "Couldn't load figures from Stripe.";
  }
  const day = (date: Date) => date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Europe/London", year: "numeric" });
  const card = "rounded-xl border bg-card p-4 sm:p-5";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2">
        {FINANCE_PERIODS.map((item) => (
          <Link
            className={`rounded-full border px-3 py-1 text-sm font-medium ${
              item.key === period ? "border-primary bg-primary text-primary-foreground" : "bg-card"
            }`}
            href={`/admin/finance?period=${item.key}`}
            key={item.key}
          >
            {item.label}
          </Link>
        ))}
      </div>

      {error || !summary ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>
      ) : (
        <>
          <section className={card}>
            <h2 className="font-semibold">Money through Stripe</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              What actually moved through Mundoria&apos;s Stripe account from {day(summary.from)} to {day(summary.to)}.
            </p>
            <table className="mt-4 w-full max-w-xl text-sm">
              <tbody>
                <Line label="Charged to customers" value={summary.charged} />
                <Line label="Refunded to customers" value={-summary.refunded} />
                <Line label="Stripe fees" value={-summary.fees} />
                <Line label="Sent to cleaners (payouts)" value={-summary.toCleaners} />
                {summary.other ? <Line label="Other (adjustments, disputes)" value={summary.other} /> : null}
                <tr className="border-t-2">
                  <td className="py-2 font-semibold">Mundoria keeps</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatMoney(summary.keeps)}</td>
                </tr>
                <tr>
                  <td className="py-2 text-muted-foreground">Paid out to Mundoria&apos;s bank in this period</td>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{formatMoney(summary.toBank)}</td>
                </tr>
              </tbody>
            </table>
            {summary.truncated ? (
              <p className="mt-2 text-xs text-amber-800">Over 5,000 Stripe records in this period: figures are partial.</p>
            ) : null}
          </section>

          <section className={card}>
            <h2 className="font-semibold">Owed and held right now</h2>
            <table className="mt-4 w-full max-w-xl text-sm">
              <tbody>
                <tr className="border-t first:border-t-0">
                  <td className="py-2">
                    Owed to cleaners (pending payouts)
                    {summary.failedPayouts ? (
                      <span className="ml-2 text-xs text-amber-800">{summary.failedPayouts} failed</span>
                    ) : null}
                  </td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(summary.owedToCleaners)}</td>
                </tr>
                <tr className="border-t">
                  <td className="py-2">Holds on customers&apos; cards ({summary.heldCount} bookings, not charged yet)</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(summary.holds)}</td>
                </tr>
                <tr className="border-t">
                  <td className="py-2">Discounts Mundoria funded (bookings made in this period)</td>
                  <td className="py-2 text-right tabular-nums">{formatMoney(summary.discounts)}</td>
                </tr>
              </tbody>
            </table>
            <p className="mt-3 text-sm">
              <Link className="font-medium text-primary hover:underline" href="/admin/payouts">
                Open Payouts
              </Link>
            </p>
          </section>

          <section className={card}>
            <h2 className="font-semibold">Not here yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Customer invoices, cleaner settlement statements, commission invoices and credit notes are waiting on the
              accountant&apos;s answer on VAT (agent or principal). Stripe&apos;s own reports, in the Stripe dashboard, remain
              the record for the accountant.
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Line({ label, value }: { label: string; value: number }) {
  return (
    <tr className="border-t first:border-t-0">
      <td className="py-2">{label}</td>
      <td className="py-2 text-right tabular-nums">{formatMoney(value)}</td>
    </tr>
  );
}
