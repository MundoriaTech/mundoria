import { LeadSourcesDashboard } from "@/components/admin/lead-sources-dashboard";
import { LeadSourcesRangeFilter } from "@/components/admin/lead-sources-range-filter";
import {
  buildLeadSourcesSnapshot,
  type LeadSourceRow,
} from "@/lib/admin/lead-sources";
import { requireAdminArea } from "@/lib/admin/page-access";
import { fetchAllRows } from "@/lib/supabase/fetch-all";
import { createAdminClient } from "@/lib/supabase/admin";

export const metadata = { title: "Lead sources" };
export const dynamic = "force-dynamic";

const RANGES = [
  { days: 7, label: "7 days", value: "7" },
  { days: 30, label: "30 days", value: "30" },
  { days: 90, label: "90 days", value: "90" },
  { days: null, label: "All time", value: "all" },
] as const;

function resolveRange(raw: string | string[] | undefined) {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return RANGES.find((item) => item.value === value) ?? RANGES[1];
}

function sinceIso(days: number) {
  const from = new Date();
  from.setUTCHours(0, 0, 0, 0);
  from.setUTCDate(from.getUTCDate() - days);
  return from.toISOString();
}

export default async function AdminLeadSourcesPage({
  searchParams,
}: {
  searchParams: { range?: string | string[] };
}) {
  const access = await requireAdminArea("leads");
  const range = resolveRange(searchParams.range);

  const since = range.days == null ? null : sinceIso(range.days);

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

  const rows = (data ?? []) as LeadSourceRow[];
  const snapshot = buildLeadSourcesSnapshot(rows, {
    includeMeta: access.meta_leads,
  });

  const windowLabel =
    range.days == null
      ? "All time"
      : `${range.label} · since ${new Date(since!).toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Europe/London",
        })}`;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <p className="max-w-2xl text-sm leading-6 text-muted-foreground">
          A lead is anyone who left contact details (signup, callback, offer
          page, Mag, or an unfinished booking). The date chips filter when the
          lead was created. Channel is how they found us. Promo is the offer
          attached, if any. Each lead record appears once in each breakdown.
          {!access.meta_leads
            ? " Meta 20% leads are hidden on your account."
            : null}
        </p>
        <LeadSourcesRangeFilter
          options={RANGES.map((item) => ({
            label: item.label,
            value: item.value,
          }))}
          value={range.value}
        />
      </div>

      {error ? (
        <p className="text-sm text-[#9a3412]">
          Lead sources could not be loaded. Refresh the page.
        </p>
      ) : (
        <LeadSourcesDashboard
          key={range.value}
          rangeLabel={windowLabel}
          snapshot={snapshot}
        />
      )}
    </div>
  );
}
