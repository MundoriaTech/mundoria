import Link from "next/link";

import { AccountantPackDownload } from "@/components/admin/accountant-pack-download";
import { FinanceNav, PeriodChips, StatCard } from "@/components/admin/finance-nav";
import { packMonths } from "@/lib/admin/accountant-pack";
import { financeSummary, FINANCE_PERIODS, type FinancePeriod } from "@/lib/admin/finance-summary";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";

export const dynamic = "force-dynamic";

/** Internal finance: only admins granted the finance area. */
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
  const card = "rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5";

  return (
    <div className="min-w-0 space-y-5">
      <FinanceNav active="overview" />
      <PeriodChips basePath="/admin/finance" current={period} periods={FINANCE_PERIODS} />

      {error || !summary ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
            <StatCard
              label="Charged to customers"
              value={formatMoney(summary.charged)}
              {...moneyChange(summary.charged, summary.previous.charged)}
            />
            <StatCard
              label="Mundoria keeps"
              value={formatMoney(summary.keeps)}
              {...moneyChange(summary.keeps, summary.previous.keeps)}
            />
            <StatCard
              label="Take rate"
              value={rate(summary.keeps, summary.charged)}
              {...pointsChange(summary.keeps, summary.charged, summary.previous.keeps, summary.previous.charged)}
            />
            <StatCard
              hint={summary.failedPayouts ? `${summary.failedPayouts} failed payout${summary.failedPayouts === 1 ? "" : "s"}` : "Pending payouts"}
              label="Owed to cleaners"
              tone={summary.failedPayouts ? "warn" : "neutral"}
              value={formatMoney(summary.owedToCleaners)}
            />
          </div>
          <p className="text-xs text-[#6f6a82]">
            {day(summary.from)} to {day(summary.to)}, compared with {day(summary.previous.from)} to {day(summary.previous.to)}.
            Take rate is what Mundoria keeps as a share of what customers were charged.
          </p>

          <section className={card}>
            <h2 className="font-semibold text-[#1E1848]">Money through Stripe</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              What actually moved through Mundoria&apos;s Stripe account in this period.
            </p>
            <table className="mt-4 w-full max-w-2xl text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
                  <th className="pb-2 font-medium" />
                  <th className="pb-2 text-right font-medium">This period</th>
                  <th className="hidden pb-2 text-right font-medium sm:table-cell">Previous</th>
                </tr>
              </thead>
              <tbody>
                <Line label="Charged to customers" previous={summary.previous.charged} value={summary.charged} />
                <Line label="Refunded to customers" previous={-summary.previous.refunded} value={-summary.refunded} />
                <Line label="Stripe fees" previous={-summary.previous.fees} value={-summary.fees} />
                <Line label="Sent to cleaners (payouts)" previous={-summary.previous.toCleaners} value={-summary.toCleaners} />
                {summary.other || summary.previous.other ? (
                  <Line label="Other (adjustments, disputes)" previous={summary.previous.other} value={summary.other} />
                ) : null}
                <tr className="border-t-2">
                  <td className="py-2 font-semibold">Mundoria keeps</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatMoney(summary.keeps)}</td>
                  <td className="hidden py-2 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {formatMoney(summary.previous.keeps)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2 text-muted-foreground">Paid out to Mundoria&apos;s bank</td>
                  <td className="py-2 text-right tabular-nums text-muted-foreground">{formatMoney(summary.toBank)}</td>
                  <td className="hidden py-2 text-right tabular-nums text-muted-foreground sm:table-cell">
                    {formatMoney(summary.previous.toBank)}
                  </td>
                </tr>
              </tbody>
            </table>
            {summary.truncated ? (
              <p className="mt-2 text-xs text-amber-800">Over 5,000 Stripe records in this period: figures are partial.</p>
            ) : null}
            <p className="mt-3 text-sm">
              <Link className="font-medium text-primary hover:underline" href={`/admin/finance/transactions?period=${period}`}>
                See every transaction
              </Link>
            </p>
          </section>

          <section className={card}>
            <h2 className="font-semibold text-[#1E1848]">Owed and held right now</h2>
            <table className="mt-4 w-full max-w-2xl text-sm">
              <tbody>
                <tr className="border-t first:border-t-0">
                  <td className="py-2">
                    Owed to cleaners (pending payouts)
                    {summary.failedPayouts ? (
                      <Link className="ml-2 text-xs font-medium text-amber-800 hover:underline" href="/admin/payouts?status=failed">
                        {summary.failedPayouts} failed
                      </Link>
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
            <h2 className="font-semibold text-[#1E1848]">Monthly accountant pack</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              One zip for the month: a summary, every Stripe transaction, each visit with cleaner pay and margin,
              cleaner payouts and their booking lines, and a README explaining each file.
            </p>
            <div className="mt-4">
              <AccountantPackDownload months={packMonths()} />
            </div>
          </section>

          <section className={card}>
            <h2 className="font-semibold text-[#1E1848]">Invoices and statements</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Customer invoices, cleaner settlement statements, commission invoices and credit notes are issued
              automatically when a visit is charged. The monthly accountant pack above is still the quickest way
              to send a whole month to the accountant.
            </p>
            <p className="mt-3 text-sm">
              <Link className="font-medium text-primary hover:underline" href="/admin/finance/documents">
                Open financial documents
              </Link>
            </p>
          </section>
        </>
      )}
    </div>
  );
}

function Line({ label, previous, value }: { label: string; previous: number; value: number }) {
  return (
    <tr className="border-t">
      <td className="py-2">{label}</td>
      <td className="py-2 text-right tabular-nums">{formatMoney(value)}</td>
      <td className="hidden py-2 text-right tabular-nums text-muted-foreground sm:table-cell">{formatMoney(previous)}</td>
    </tr>
  );
}

function rate(part: number, whole: number) {
  return whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "-";
}

function moneyChange(now: number, before: number): { change: string; tone: "up" | "down" | "neutral" } {
  if (!before) return { change: now ? "No figures for the previous period" : "No change", tone: "neutral" };
  const pct = ((now - before) / Math.abs(before)) * 100;
  if (Math.abs(pct) < 0.5) return { change: "Same as previous period", tone: "neutral" };
  return {
    change: `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}% on previous period`,
    tone: pct > 0 ? "up" : "down",
  };
}

function pointsChange(keeps: number, charged: number, prevKeeps: number, prevCharged: number) {
  if (!charged || !prevCharged) return { change: "No previous period to compare", tone: "neutral" as const };
  const diff = (keeps / charged - prevKeeps / prevCharged) * 100;
  if (Math.abs(diff) < 0.05) return { change: "Same as previous period", tone: "neutral" as const };
  return {
    change: `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff).toFixed(1)} points on previous period`,
    tone: diff > 0 ? ("up" as const) : ("down" as const),
  };
}
