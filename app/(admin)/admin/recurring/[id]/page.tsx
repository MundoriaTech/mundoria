import Link from "next/link";
import { notFound } from "next/navigation";

import { RecurringPlanActions } from "@/components/admin/recurring-plan-actions";
import { getRecurringPlan } from "@/lib/admin/recurring-plans";
import { isStandardVisitCadence } from "@/lib/bookings/custom-visit-dates";
import { bookingServiceName } from "@/lib/customer/services";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const dateOnly = (value: string | null) =>
  value
    ? new Date(`${value.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "—";

const OPEN = new Set([
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
  "in_progress",
]);

export default async function AdminRecurringPlanPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { edit?: string };
}) {
  const plan = await getRecurringPlan(params.id);
  if (!plan) notFound();

  const { data: cleaners } = await createAdminClient()
    .from("cleaner_profiles")
    .select("id,profile:profiles!cleaner_profiles_id_fkey(full_name)")
    .in("status", ["certified", "active"])
    .order("id")
    .limit(500);

  const cleanerOptions = (cleaners ?? [])
    .map((row) => {
      const profile = Array.isArray(row.profile) ? row.profile[0] : row.profile;
      return {
        id: row.id as string,
        name: (profile?.full_name as string | null) ?? "Cleaner",
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const openVisits = plan.visits
    .filter((visit) => OPEN.has(visit.status))
    .map((visit) => ({
      id: visit.id,
      label: `${dateOnly(visit.scheduledDate)}${
        visit.scheduledStartTime
          ? ` · ${String(visit.scheduledStartTime).slice(0, 5)}`
          : ""
      } · ${visit.status.replaceAll("_", " ")}`,
    }));

  return (
    <div className="min-w-0 space-y-5">
      <Link className="text-sm font-medium text-primary hover:underline" href="/admin/recurring">
        ← All recurring plans
      </Link>

      <section className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#6f6a82]">
              Recurring plan
            </p>
            <h2 className="mt-1 text-xl font-semibold text-[#1E1848]">
              <Link
                className="hover:underline"
                href={`/admin/customer/${plan.customerId}`}
              >
                {plan.customerName ?? "Customer"}
              </Link>
            </h2>
            <p className="mt-1 text-sm text-[#5a5470]">
              {bookingServiceName({ service_type: plan.serviceType })} ·{" "}
              <span className="capitalize">
                {plan.pattern?.replaceAll("_", " ") ?? "frequency unset"}
              </span>
            </p>
            {plan.addressLine ? (
              <p className="mt-1 text-sm text-[#5a5470]">{plan.addressLine}</p>
            ) : null}
          </div>
          <p className="rounded-full bg-[#F3F0FA] px-3 py-1 text-sm font-medium capitalize text-[#524096]">
            {plan.status}
          </p>
        </div>

        <dl className="mt-5 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact
            label="Pause window"
            value={
              plan.pauseStartsOn && plan.pauseEndsOn
                ? `${dateOnly(plan.pauseStartsOn)} – ${dateOnly(plan.pauseEndsOn)}`
                : "None"
            }
          />
          <Fact label="Open visits" value={String(plan.openVisitCount)} />
          <Fact
            label="Prefer same cleaner"
            value={plan.preferSameCleaner ? "Yes" : "No"}
          />
          <Fact
            label="Preferred cleaner"
            value={plan.preferredCleanerName ?? "None"}
          />
        </dl>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="rounded-[1.25rem] border border-[#EDEAF5] bg-white p-4 shadow-[0_4px_12px_rgba(82,64,150,0.05)] sm:p-5">
          <h2 className="font-semibold text-[#1E1848]">Visits</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-[0.1em] text-[#6f6a82]">
                  <th className="pb-2 font-medium">Date</th>
                  <th className="pb-2 font-medium">Status</th>
                  <th className="pb-2 font-medium">Payment</th>
                  <th className="pb-2 font-medium">Cleaner</th>
                  <th className="pb-2 font-medium">Booking</th>
                </tr>
              </thead>
              <tbody>
                {plan.visits.map((visit) => (
                  <tr className="border-t border-[#EDEAF5]/60" key={visit.id}>
                    <td className="py-2.5">
                      {dateOnly(visit.scheduledDate)}
                      {visit.scheduledStartTime
                        ? ` · ${String(visit.scheduledStartTime).slice(0, 5)}`
                        : ""}
                      {visit.isRoot ? (
                        <span className="ml-2 text-xs text-[#6f6a82]">root</span>
                      ) : null}
                    </td>
                    <td className="py-2.5 capitalize">
                      {visit.status.replaceAll("_", " ")}
                    </td>
                    <td className="py-2.5 capitalize">
                      {visit.paymentStatus.replaceAll("_", " ")}
                    </td>
                    <td className="py-2.5">{visit.cleanerName ?? "—"}</td>
                    <td className="py-2.5">
                      <Link
                        className="font-medium text-[#524096] hover:underline"
                        href={`/admin/booking/${visit.id}`}
                      >
                        {visit.id.slice(0, 8).toUpperCase()}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <RecurringPlanActions
          cleaners={cleanerOptions}
          editCustomDates={plan.serviceType === "regular" &&
            (plan.pattern === "custom" || isStandardVisitCadence(plan.pattern))
            ? { startOpen: searchParams.edit === "dates" } : undefined}
          openVisits={openVisits}
          pattern={plan.pattern}
          pauseEndsOn={plan.pauseEndsOn}
          pauseStartsOn={plan.pauseStartsOn}
          preferSameCleaner={plan.preferSameCleaner}
          preferredCleanerId={plan.preferredCleanerId}
          rootId={plan.id}
        />
      </div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-[#6f6a82]">{label}</dt>
      <dd className="mt-0.5 font-medium text-[#1E1848]">{value}</dd>
    </div>
  );
}
