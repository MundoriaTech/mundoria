import { listExpiringDocuments } from "@/lib/cleaner/document-expiry";
import { londonDate } from "@/lib/finance-docs/settings";
import { createAdminClient } from "@/lib/supabase/admin";

/** Shift a London calendar date by whole days. */
export function shiftLondonDate(isoDate: string, days: number): string {
  const base = new Date(`${isoDate}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return londonDate(base);
}

export type DashboardFilters = {
  from: string;
  service?: string;
  status?: string;
  to: string;
  zone?: string;
};

export type DashboardMetrics = {
  activeJobs: number;
  bookingValuePence: number;
  cleanersToReview: number;
  expiringCompliance: number;
  filters: DashboardFilters;
  openActionItems: number;
  paymentFailures: number;
  payoutFailures: number;
  platformRevenuePence: number;
  todayCount: number;
  tomorrowCount: number;
  unassigned: number;
  upcomingCount: number;
  updatedAt: string;
};

/**
 * Ops/finance headline counts for the admin dashboard (ADM-01.01).
 * Counts use head queries where possible; money sums load the filter window.
 */
export async function loadDashboardMetrics(
  filters?: Partial<DashboardFilters>,
): Promise<DashboardMetrics> {
  const admin = createAdminClient();
  const today = londonDate();
  const tomorrow = shiftLondonDate(today, 1);
  const upcomingEnd = shiftLondonDate(today, 7);
  const from = filters?.from && /^\d{4}-\d{2}-\d{2}$/.test(filters.from)
    ? filters.from
    : today;
  const to = filters?.to && /^\d{4}-\d{2}-\d{2}$/.test(filters.to)
    ? filters.to
    : today;
  const service = filters?.service?.trim() || undefined;
  const status = filters?.status?.trim() || undefined;
  const zone = filters?.zone?.trim().toUpperCase() || undefined;

  const moneyQuery = () => {
    let query = admin
      .from("bookings")
      .select("amount_total,amount_platform,payment_status,scheduled_date,address:addresses(postcode)")
      .gte("scheduled_date", from)
      .lte("scheduled_date", to)
      .limit(5000);
    if (service) query = query.eq("service_type", service);
    if (status) query = query.eq("status", status);
    return query;
  };

  const [
    todayCount,
    tomorrowCount,
    upcomingCount,
    { count: unassigned },
    { count: activeJobs },
    { count: openActionItems },
    { count: paymentFailures },
    { count: payoutFailures },
    { count: cleanersToReview },
    { data: moneyRows },
    expiringDocs,
  ] = await Promise.all([
    countBookings(admin, {
      date: today,
      service,
      status,
      zone,
    }),
    countBookings(admin, {
      date: tomorrow,
      service,
      status,
      zone,
    }),
    countBookings(admin, {
      from: tomorrow,
      service,
      status,
      to: upcomingEnd,
      zone,
    }),
    admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending_match", "no_show"])
      .then((result) => result),
    admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .in("status", ["cleaner_en_route", "in_progress"]),
    admin
      .from("action_items")
      .select("id", { count: "exact", head: true })
      .in("status", ["open", "acknowledged"]),
    admin
      .from("action_items")
      .select("id", { count: "exact", head: true })
      .in("status", ["open", "acknowledged", "snoozed"])
      .in("type", ["preauth_failed", "capture_failed"]),
    admin
      .from("payouts")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed"),
    admin
      .from("cleaner_profiles")
      .select("id", { count: "exact", head: true })
      .in("status", ["pending", "in_training"])
      .eq("onboarding_complete", true),
    moneyQuery(),
    listExpiringDocuments().catch(() => []),
  ]);

  let bookingValuePence = 0;
  let platformRevenuePence = 0;
  for (const row of moneyRows ?? []) {
    const postcode =
      (row.address as { postcode?: string | null } | null)?.postcode ?? "";
    if (zone && !postcode.toUpperCase().startsWith(zone)) continue;
    bookingValuePence += Math.round(Number(row.amount_total ?? 0));
    if (row.payment_status === "released") {
      platformRevenuePence += Math.round(Number(row.amount_platform ?? 0));
    }
  }

  return {
    activeJobs: activeJobs ?? 0,
    bookingValuePence,
    cleanersToReview: cleanersToReview ?? 0,
    expiringCompliance: Array.isArray(expiringDocs) ? expiringDocs.length : 0,
    filters: { from, service, status, to, zone },
    openActionItems: openActionItems ?? 0,
    paymentFailures: paymentFailures ?? 0,
    payoutFailures: payoutFailures ?? 0,
    platformRevenuePence,
    todayCount,
    tomorrowCount,
    unassigned: unassigned ?? 0,
    upcomingCount,
    updatedAt: new Date().toISOString(),
  };
}

async function countBookings(
  admin: ReturnType<typeof createAdminClient>,
  input: {
    date?: string;
    from?: string;
    service?: string;
    status?: string;
    to?: string;
    zone?: string;
  },
) {
  if (input.zone) {
    let query = admin
      .from("bookings")
      .select("id,address:addresses(postcode)")
      .limit(5000);
    if (input.date) query = query.eq("scheduled_date", input.date);
    if (input.from) query = query.gte("scheduled_date", input.from);
    if (input.to) query = query.lte("scheduled_date", input.to);
    if (input.service) query = query.eq("service_type", input.service);
    if (input.status) query = query.eq("status", input.status);
    const { data } = await query;
    const zone = input.zone;
    return (
      data?.filter((row) => {
        const postcode =
          (row.address as { postcode?: string | null } | null)?.postcode ?? "";
        return postcode.toUpperCase().startsWith(zone);
      }).length ?? 0
    );
  }

  let query = admin.from("bookings").select("id", { count: "exact", head: true });
  if (input.date) query = query.eq("scheduled_date", input.date);
  if (input.from) query = query.gte("scheduled_date", input.from);
  if (input.to) query = query.lte("scheduled_date", input.to);
  if (input.service) query = query.eq("service_type", input.service);
  if (input.status) query = query.eq("status", input.status);
  const { count } = await query;
  return count ?? 0;
}
