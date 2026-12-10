import Link from "next/link";

import { LeadSourcesDashboard } from "@/components/admin/lead-sources-dashboard";
import {
  buildLeadSourcesSnapshot,
  type LeadSourceRow,
} from "@/lib/admin/lead-sources";
import { requireAdminArea } from "@/lib/admin/page-access";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";
import { cn } from "@/lib/utils";

export const metadata = { title: "Lead sources" };
export const dynamic = "force-dynamic";

const RANGES = [
  { days: 30, label: "30 days", value: "30" },
  { days: 90, label: "90 days", value: "90" },
  { days: null, label: "All time", value: "all" },
] as const;

export default async function AdminLeadSourcesPage({
  searchParams,
}: {
  searchParams: { range?: string };
}) {
  const access = await requireAdminArea("leads");
  const range =
    RANGES.find((item) => item.value === searchParams.range) ?? RANGES[1];

  const since =
    range.days == null
      ? null
      : (() => {
          const from = new Date();
          from.setDate(from.getDate() - range.days);
          return from.toISOString();
        })();

  const { data, error } = await fetchAllRows((from, to) => {
    let query = createAdminClient()
      .from("leads")
      .select(
        "id,source,utm_source,utm_medium,utm_campaign,created_at,booked_at",
      )
      .order("created_at", { ascending: false });
    if (since) query = query.gte("created_at", since);
    return query.range(from, to);
  });

  const snapshot = buildLeadSourcesSnapshot((data ?? []) as LeadSourceRow[], {
    includeMeta: access.meta_leads,
  });

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Where incoming leads are coming from — Google, Meta, promo pages,
          referrals and more — plus which offer type brought them in.
          {!access.meta_leads
            ? " Meta 20% leads are hidden on your account."
            : null}
        </p>
        <div className="flex flex-wrap gap-2">
          {RANGES.map((item) => (
            <Link
              className={cn(
                "rounded-full px-3.5 py-1.5 text-sm font-semibold transition",
                item.value === range.value
                  ? "bg-[#524096] text-white"
                  : "bg-[#efe9f8] text-[#524096] hover:bg-[#e4daf5]",
              )}
              href={
                item.value === "90"
                  ? "/admin/lead-sources"
                  : `/admin/lead-sources?range=${item.value}`
              }
              key={item.value}
            >
              {item.label}
            </Link>
          ))}
        </div>
      </div>

      {error ? (
        <p className="text-sm text-[#9a3412]">
          Lead sources could not be loaded. Refresh the page.
        </p>
      ) : (
        <LeadSourcesDashboard rangeLabel={range.label} snapshot={snapshot} />
      )}
    </div>
  );
}
