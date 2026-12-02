import { FinanceNav, PeriodChips } from "@/components/admin/finance-nav";
import { TransactionsTable } from "@/components/admin/transactions-table";
import { financeRange, FINANCE_PERIODS, type FinancePeriod } from "@/lib/admin/finance-summary";
import { listFinanceTransactions } from "@/lib/admin/finance-transactions";
import { requireAdminArea } from "@/lib/admin/page-access";

export const dynamic = "force-dynamic";

export default async function AdminTransactionsPage({ searchParams }: { searchParams: { period?: string } }) {
  await requireAdminArea("finance");
  const period = (FINANCE_PERIODS.find((item) => item.key === searchParams.period)?.key ?? "this_month") as FinancePeriod;
  const { from, to } = financeRange(period);
  let result: Awaited<ReturnType<typeof listFinanceTransactions>> | null = null;
  let error = "";
  try {
    result = await listFinanceTransactions(from, to);
  } catch (caught) {
    error = caught instanceof Error ? caught.message : "Couldn't load transactions from Stripe.";
  }

  return (
    <div className="min-w-0 space-y-5">
      <FinanceNav active="transactions" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <PeriodChips basePath="/admin/finance/transactions" current={period} periods={FINANCE_PERIODS} />
        <a
          className="inline-flex h-9 items-center justify-center rounded-md border bg-white px-3 text-sm font-medium text-[#1E1848] hover:bg-muted"
          download
          href={`/api/admin/finance/transactions?period=${period}`}
        >
          Export CSV
        </a>
      </div>
      {error || !result ? (
        <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>
      ) : (
        <>
          {result.truncated ? (
            <p className="text-xs text-amber-800">Over 5,000 Stripe records in this period: only the newest are shown.</p>
          ) : null}
          <TransactionsTable rows={result.rows} />
        </>
      )}
    </div>
  );
}
