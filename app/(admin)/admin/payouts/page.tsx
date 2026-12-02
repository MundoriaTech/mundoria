import { FinanceNav, StatCard } from "@/components/admin/finance-nav";
import { ProcessPayoutsButton } from "@/components/admin/process-payouts-button";
import { PayoutsTable, type AdminPayoutRow } from "@/components/admin/payouts-table";
import { requireAdminArea } from "@/lib/admin/page-access";
import { formatMoney } from "@/lib/customer/services";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchAllRows } from "@/lib/supabase/fetch-all";

export const dynamic = "force-dynamic";

export default async function AdminPayoutsPage({ searchParams }: { searchParams: { status?: string } }) {
  await requireAdminArea("finance");
  const { data } = await fetchAllRows((from, to) =>
    createAdminClient()
      .from("payouts")
      .select("*,cleaner:profiles!payouts_cleaner_id_fkey(full_name)")
      .order("created_at", { ascending: false })
      .range(from, to),
  );
  const payouts = (data ?? []) as AdminPayoutRow[];
  const now = new Date();
  const londonToday = now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const sum = (rows: AdminPayoutRow[]) => rows.reduce((total, item) => total + Number(item.net_amount ?? 0), 0);
  const pending = payouts.filter((item) => item.status === "pending");
  const dueNow = pending.filter((item) => item.period_end <= londonToday);
  const failed = payouts.filter((item) => item.status === "failed");
  const paidThisMonth = payouts.filter((item) => {
    if (item.status !== "paid") return false;
    const paid = new Date(item.processed_at ?? item.created_at);
    return paid.getFullYear() === now.getFullYear() && paid.getMonth() === now.getMonth();
  });

  return (
    <div className="min-w-0 space-y-5">
      <FinanceNav active="payouts" />
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-xl text-sm leading-6 text-[#5a5470] sm:text-base">
          Cleaner transfers. Pending payouts go out automatically every Monday; open one to see its bookings.
        </p>
        <div className="w-full sm:w-auto">
          <ProcessPayoutsButton />
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard hint={`${dueNow.length} payout${dueNow.length === 1 ? "" : "s"} past their period end`} label="Due now" value={formatMoney(sum(dueNow))} />
        <StatCard hint={`${pending.length} building up`} label="All pending" value={formatMoney(sum(pending))} />
        <StatCard
          hint={failed.length ? "Open each to see why and retry" : "Nothing failed"}
          label="Failed"
          tone={failed.length ? "warn" : "neutral"}
          value={failed.length ? `${failed.length} · ${formatMoney(sum(failed))}` : "0"}
        />
        <StatCard hint={`${paidThisMonth.length} sent`} label="Paid this month" value={formatMoney(sum(paidThisMonth))} />
      </div>

      <PayoutsTable initialStatus={searchParams.status} payouts={payouts} />
    </div>
  );
}
