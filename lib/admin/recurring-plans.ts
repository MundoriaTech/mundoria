import { createAdminClient } from "@/lib/supabase/admin";

export type RecurringPlanSummary = {
  customerEmail: string | null;
  customerId: string;
  customerName: string | null;
  id: string;
  nextVisitDate: string | null;
  openVisitCount: number;
  pauseEndsOn: string | null;
  pauseStartsOn: string | null;
  pattern: string | null;
  preferSameCleaner: boolean;
  preferredCleanerId: string | null;
  preferredCleanerName: string | null;
  serviceType: string;
  status: "active" | "paused" | "ended";
};

export type RecurringPlanVisit = {
  cleanerName: string | null;
  id: string;
  isRoot: boolean;
  paymentStatus: string;
  scheduledDate: string;
  scheduledStartTime: string | null;
  status: string;
};

const OPEN = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
  "in_progress",
];

function londonToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/London",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function planStatus(input: {
  openVisitCount: number;
  pauseEndsOn: string | null;
  pauseStartsOn: string | null;
  seriesEndedAt?: string | null;
}): RecurringPlanSummary["status"] {
  // Ended by the customer or an admin: no new visits are ever booked.
  if (input.seriesEndedAt) return "ended";
  const today = londonToday();
  if (
    input.pauseStartsOn &&
    input.pauseEndsOn &&
    input.pauseStartsOn <= today &&
    input.pauseEndsOn >= today
  ) {
    return "paused";
  }
  if (input.openVisitCount === 0) return "ended";
  return "active";
}

/** Parent bookings that are recurring series roots (ADM-07.01). */
export async function listRecurringPlans(options: {
  pattern?: string;
  q?: string;
  status?: "active" | "paused" | "ended" | "all";
} = {}): Promise<RecurringPlanSummary[]> {
  const admin = createAdminClient();
  const { data: parents } = await admin
    .from("bookings")
    .select(
      "id,customer_id,service_type,recurrence_pattern,pause_starts_on,pause_ends_on,prefer_same_cleaner,preferred_cleaner_id,series_ended_at,customer:profiles!bookings_customer_id_fkey(full_name,email)",
    )
    .eq("is_recurring", true)
    .is("parent_booking_id", null)
    .order("created_at", { ascending: false })
    .limit(300);

  const roots = parents ?? [];
  if (!roots.length) return [];

  const rootIds = roots.map((row) => row.id as string);
  const { data: children } = await admin
    .from("bookings")
    .select("id,parent_booking_id,scheduled_date,status")
    .in("parent_booking_id", rootIds)
    .in("status", OPEN)
    .order("scheduled_date", { ascending: true });

  const { data: rootOpen } = await admin
    .from("bookings")
    .select("id,scheduled_date,status")
    .in("id", rootIds)
    .in("status", OPEN);

  const nextByRoot = new Map<string, string>();
  const openCount = new Map<string, number>();
  for (const row of rootOpen ?? []) {
    openCount.set(row.id as string, (openCount.get(row.id as string) ?? 0) + 1);
    const date = row.scheduled_date as string;
    const current = nextByRoot.get(row.id as string);
    if (!current || date < current) nextByRoot.set(row.id as string, date);
  }
  for (const row of children ?? []) {
    const rootId = row.parent_booking_id as string;
    openCount.set(rootId, (openCount.get(rootId) ?? 0) + 1);
    const date = row.scheduled_date as string;
    const current = nextByRoot.get(rootId);
    if (!current || date < current) nextByRoot.set(rootId, date);
  }

  const preferredIds = Array.from(
    new Set(
      roots
        .map((row) => row.preferred_cleaner_id as string | null)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const preferredNames = new Map<string, string | null>();
  if (preferredIds.length) {
    const { data: preferredRows } = await admin
      .from("profiles")
      .select("id,full_name")
      .in("id", preferredIds);
    for (const row of preferredRows ?? []) {
      preferredNames.set(row.id as string, (row.full_name as string | null) ?? null);
    }
  }

  const q = options.q?.trim().toLowerCase() ?? "";
  const statusFilter = options.status ?? "all";
  const patternFilter = options.pattern ?? "";

  return roots
    .map((row) => {
      const customer = Array.isArray(row.customer) ? row.customer[0] : row.customer;
      const preferredId = (row.preferred_cleaner_id as string | null) ?? null;
      const openVisitCount = openCount.get(row.id as string) ?? 0;
      const status = planStatus({
        openVisitCount,
        pauseEndsOn: (row.pause_ends_on as string | null) ?? null,
        pauseStartsOn: (row.pause_starts_on as string | null) ?? null,
        seriesEndedAt: (row.series_ended_at as string | null) ?? null,
      });
      return {
        customerEmail: (customer?.email as string | null) ?? null,
        customerId: row.customer_id as string,
        customerName: (customer?.full_name as string | null) ?? null,
        id: row.id as string,
        nextVisitDate: nextByRoot.get(row.id as string) ?? null,
        openVisitCount,
        pauseEndsOn: (row.pause_ends_on as string | null) ?? null,
        pauseStartsOn: (row.pause_starts_on as string | null) ?? null,
        pattern: (row.recurrence_pattern as string | null) ?? null,
        preferSameCleaner: Boolean(row.prefer_same_cleaner),
        preferredCleanerId: preferredId,
        preferredCleanerName: preferredId
          ? preferredNames.get(preferredId) ?? null
          : null,
        serviceType: row.service_type as string,
        status,
      } satisfies RecurringPlanSummary;
    })
    .filter((plan) => {
      if (statusFilter !== "all" && plan.status !== statusFilter) return false;
      if (patternFilter && plan.pattern !== patternFilter) return false;
      if (!q) return true;
      return (
        plan.customerName?.toLowerCase().includes(q) ||
        plan.customerEmail?.toLowerCase().includes(q) ||
        plan.id.toLowerCase().includes(q)
      );
    });
}

export async function getRecurringPlan(rootId: string) {
  const admin = createAdminClient();
  const { data: root } = await admin
    .from("bookings")
    .select(
      "id,customer_id,service_type,recurrence_pattern,pause_starts_on,pause_ends_on,prefer_same_cleaner,preferred_cleaner_id,series_ended_at,scheduled_date,scheduled_start_time,status,payment_status,is_recurring,parent_booking_id,address:addresses(address_line_1,postcode,city),customer:profiles!bookings_customer_id_fkey(id,full_name,email)",
    )
    .eq("id", rootId)
    .maybeSingle();
  if (!root || !root.is_recurring || root.parent_booking_id) {
    return null;
  }
  let preferredCleanerName: string | null = null;
  if (root.preferred_cleaner_id) {
    const { data: preferred } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", root.preferred_cleaner_id)
      .maybeSingle();
    preferredCleanerName = (preferred?.full_name as string | null) ?? null;
  }

  const { data: children } = await admin
    .from("bookings")
    .select(
      "id,scheduled_date,scheduled_start_time,status,payment_status,cleaner:profiles!bookings_cleaner_id_fkey(full_name)",
    )
    .eq("parent_booking_id", rootId)
    .order("scheduled_date", { ascending: true });

  const rootCleaner = await admin
    .from("bookings")
    .select("cleaner:profiles!bookings_cleaner_id_fkey(full_name)")
    .eq("id", rootId)
    .maybeSingle();

  const visits: RecurringPlanVisit[] = [
    {
      cleanerName:
        (
          (Array.isArray(rootCleaner.data?.cleaner)
            ? rootCleaner.data?.cleaner[0]
            : rootCleaner.data?.cleaner) as { full_name?: string | null } | null
        )?.full_name ?? null,
      id: root.id as string,
      isRoot: true,
      paymentStatus: root.payment_status as string,
      scheduledDate: root.scheduled_date as string,
      scheduledStartTime: (root.scheduled_start_time as string | null) ?? null,
      status: root.status as string,
    },
    ...(children ?? []).map((row) => {
      const cleaner = Array.isArray(row.cleaner) ? row.cleaner[0] : row.cleaner;
      return {
        cleanerName: (cleaner?.full_name as string | null) ?? null,
        id: row.id as string,
        isRoot: false,
        paymentStatus: row.payment_status as string,
        scheduledDate: row.scheduled_date as string,
        scheduledStartTime: (row.scheduled_start_time as string | null) ?? null,
        status: row.status as string,
      };
    }),
  ].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));

  const openVisitCount = visits.filter((visit) => OPEN.includes(visit.status)).length;
  const customer = Array.isArray(root.customer) ? root.customer[0] : root.customer;
  const address = Array.isArray(root.address) ? root.address[0] : root.address;

  return {
    addressLine: [address?.address_line_1, address?.city, address?.postcode]
      .filter(Boolean)
      .join(", "),
    customerEmail: (customer?.email as string | null) ?? null,
    customerId: root.customer_id as string,
    customerName: (customer?.full_name as string | null) ?? null,
    id: root.id as string,
    openVisitCount,
    pauseEndsOn: (root.pause_ends_on as string | null) ?? null,
    pauseStartsOn: (root.pause_starts_on as string | null) ?? null,
    pattern: (root.recurrence_pattern as string | null) ?? null,
    preferSameCleaner: Boolean(root.prefer_same_cleaner),
    preferredCleanerId: (root.preferred_cleaner_id as string | null) ?? null,
    preferredCleanerName,
    serviceType: root.service_type as string,
    status: planStatus({
      openVisitCount,
      pauseEndsOn: (root.pause_ends_on as string | null) ?? null,
      pauseStartsOn: (root.pause_starts_on as string | null) ?? null,
      seriesEndedAt: (root.series_ended_at as string | null) ?? null,
    }),
    visits,
  };
}

/** Stamp preferred cleaner on the root and open future visits. */
export async function setSeriesCleanerPreference(input: {
  preferSameCleaner: boolean;
  preferredCleanerId: string | null;
  rootId: string;
}) {
  const admin = createAdminClient();
  const { data: root } = await admin
    .from("bookings")
    .select("id,is_recurring,parent_booking_id")
    .eq("id", input.rootId)
    .maybeSingle();
  if (!root?.is_recurring || root.parent_booking_id) {
    throw new Error("Not a recurring plan root.");
  }
  const patch = {
    prefer_same_cleaner: input.preferSameCleaner,
    preferred_cleaner_id: input.preferredCleanerId,
  };
  const { error: rootError } = await admin
    .from("bookings")
    .update(patch)
    .eq("id", input.rootId);
  if (rootError) throw new Error(rootError.message);

  const today = londonToday();
  const { data: future } = await admin
    .from("bookings")
    .select("id")
    .eq("parent_booking_id", input.rootId)
    .gte("scheduled_date", today)
    .in("status", OPEN);
  const ids = (future ?? []).map((row) => row.id as string);
  if (ids.length) {
    const { error } = await admin.from("bookings").update(patch).in("id", ids);
    if (error) throw new Error(error.message);
  }
  return { updated: 1 + ids.length };
}
