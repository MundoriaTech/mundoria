import Link from "next/link";

import { listRecurringPlans } from "@/lib/admin/recurring-plans";
import { bookingServiceName } from "@/lib/customer/services";

export const dynamic = "force-dynamic";

const dateOnly = (value: string | null) =>
  value
    ? new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

export default async function AdminRecurringPlansPage({
  searchParams,
}: {
  searchParams: { pattern?: string; q?: string; status?: string };
}) {
  const status =
    searchParams.status === "active" ||
    searchParams.status === "paused" ||
    searchParams.status === "ended"
      ? searchParams.status
      : "all";
  const plans = await listRecurringPlans({
    pattern: searchParams.pattern || undefined,
    q: searchParams.q,
    status,
  });

  return (
    <div className="min-w-0 space-y-5">
      <p className="max-w-2xl text-sm leading-6 text-[#5a5470]">
        Recurring cleans grouped by plan. Open a plan to pause, skip, cancel remaining
        visits, or change frequency and preferred cleaner.
      </p>

      <form className="flex flex-wrap gap-3" method="get">
        <input
          className="h-10 min-w-[12rem] flex-1 rounded-md border border-input bg-background px-3 text-sm"
          defaultValue={searchParams.q ?? ""}
          name="q"
          placeholder="Search customer or plan id"
        />
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          defaultValue={status}
          name="status"
        >
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="ended">Ended</option>
        </select>
        <select
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          defaultValue={searchParams.pattern ?? ""}
          name="pattern"
        >
          <option value="">All frequencies</option>
          <option value="weekly">Weekly</option>
          <option value="fortnightly">Fortnightly</option>
          <option value="monthly">Monthly</option>
          <option value="custom">Custom dates</option>
        </select>
        <button
          className="h-10 rounded-md bg-[#524096] px-4 text-sm font-medium text-white"
          type="submit"
        >
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-[1.25rem] border border-[#EDEAF5] bg-white shadow-[0_4px_12px_rgba(82,64,150,0.05)]">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
              <th className="px-4 py-3 font-medium">Customer</th>
              <th className="px-4 py-3 font-medium">Service</th>
              <th className="px-4 py-3 font-medium">Frequency</th>
              <th className="px-4 py-3 font-medium">Next visit</th>
              <th className="px-4 py-3 font-medium">Open</th>
              <th className="px-4 py-3 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((plan) => (
              <tr className="border-b border-[#EDEAF5]/60" key={plan.id}>
                <td className="px-4 py-3">
                  <Link
                    className="font-medium text-[#524096] hover:underline"
                    href={`/admin/recurring/${plan.id}`}
                  >
                    {plan.customerName ?? "Customer"}
                  </Link>
                  <p className="text-xs text-[#6f6a82]">{plan.customerEmail}</p>
                </td>
                <td className="px-4 py-3">
                  {bookingServiceName({ service_type: plan.serviceType })}
                </td>
                <td className="px-4 py-3 capitalize">
                  {plan.pattern?.replaceAll("_", " ") ?? "—"}
                </td>
                <td className="px-4 py-3">{dateOnly(plan.nextVisitDate)}</td>
                <td className="px-4 py-3 tabular-nums">{plan.openVisitCount}</td>
                <td className="px-4 py-3 capitalize">{plan.status}</td>
              </tr>
            ))}
            {!plans.length ? (
              <tr>
                <td className="px-4 py-8 text-[#5a5470]" colSpan={6}>
                  No recurring plans match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}
