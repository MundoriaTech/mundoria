import { shiftLondonDate } from "@/lib/admin/dashboard-metrics";
import { londonDate } from "@/lib/finance-docs/settings";
import { isSeedEmail } from "@/lib/matching/seed-accounts";
import { createAdminClient } from "@/lib/supabase/admin";

export type DispatchVisit = {
  area: string | null;
  cleanerId: string | null;
  cleanerName: string | null;
  customerName: string | null;
  durationHours: number;
  id: string;
  scheduledDate: string;
  scheduledStartTime: string;
  serviceType: string;
  status: string;
};

export type DispatchLane = {
  cleanerId: string | null;
  cleanerName: string;
  visits: DispatchVisit[];
};

export type DispatchBoardData = {
  from: string;
  lanes: DispatchLane[];
  to: string;
  totalVisits: number;
  unassignedCount: number;
};

const EXCLUDED = ["cancelled"];

/** Monday (inclusive) of the London week containing `isoDate`. */
export function londonWeekStart(isoDate: string): string {
  const day = new Date(`${isoDate}T12:00:00Z`).getUTCDay(); // 0 Sun … 6 Sat
  const mondayOffset = day === 0 ? -6 : 1 - day;
  return shiftLondonDate(isoDate, mondayOffset);
}

export function londonWeekEnd(isoDate: string): string {
  return shiftLondonDate(londonWeekStart(isoDate), 6);
}

export function daysInRange(from: string, to: string): string[] {
  const days: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    days.push(cursor);
    cursor = shiftLondonDate(cursor, 1);
  }
  return days;
}

/**
 * Visits for the admin dispatch calendar (ADM-05.01), grouped by cleaner
 * with an Unassigned lane first.
 */
export async function loadDispatchBoard(input: {
  from?: string;
  service?: string;
  status?: string;
  to?: string;
  unassignedOnly?: boolean;
  zone?: string;
}): Promise<DispatchBoardData> {
  const admin = createAdminClient();
  const today = londonDate();
  const from =
    input.from && /^\d{4}-\d{2}-\d{2}$/.test(input.from) ? input.from : today;
  const to = input.to && /^\d{4}-\d{2}-\d{2}$/.test(input.to) ? input.to : from;
  const service = input.service?.trim() || undefined;
  const status = input.status?.trim() || undefined;
  const zone = input.zone?.trim().toUpperCase() || undefined;

  let query = admin
    .from("bookings")
    .select(
      "id,status,service_type,scheduled_date,scheduled_start_time,estimated_duration_hours,cleaner_id,customer:profiles!bookings_customer_id_fkey(full_name,email),cleaner:profiles!bookings_cleaner_id_fkey(full_name,email),address:addresses(postcode,city)",
    )
    .gte("scheduled_date", from)
    .lte("scheduled_date", to)
    .not("status", "in", `(${EXCLUDED.join(",")})`)
    .order("scheduled_date", { ascending: true })
    .order("scheduled_start_time", { ascending: true })
    .limit(2000);

  if (service) query = query.eq("service_type", service);
  if (status) query = query.eq("status", status);
  if (input.unassignedOnly) query = query.is("cleaner_id", null);

  const { data } = await query;
  const visits: DispatchVisit[] = [];

  for (const row of data ?? []) {
    const customer = Array.isArray(row.customer) ? row.customer[0] : row.customer;
    const cleaner = Array.isArray(row.cleaner) ? row.cleaner[0] : row.cleaner;
    if (
      isSeedEmail(customer?.email as string | null | undefined) ||
      isSeedEmail(cleaner?.email as string | null | undefined)
    ) {
      continue;
    }
    const address = Array.isArray(row.address) ? row.address[0] : row.address;
    const postcode = (address?.postcode as string | null) ?? null;
    if (zone && !(postcode ?? "").toUpperCase().startsWith(zone)) continue;

    visits.push({
      area: postcode
        ? postcode.split(/\s+/)[0]?.toUpperCase() ?? null
        : ((address?.city as string | null) ?? null),
      cleanerId: (row.cleaner_id as string | null) ?? null,
      cleanerName: (cleaner?.full_name as string | null) ?? null,
      customerName: (customer?.full_name as string | null) ?? null,
      durationHours: Number(row.estimated_duration_hours ?? 2) || 2,
      id: row.id as string,
      scheduledDate: row.scheduled_date as string,
      scheduledStartTime: String(row.scheduled_start_time ?? "09:00").slice(0, 5),
      serviceType: row.service_type as string,
      status: row.status as string,
    });
  }

  const byCleaner = new Map<string, DispatchLane>();
  const unassigned: DispatchLane = {
    cleanerId: null,
    cleanerName: "Unassigned",
    visits: [],
  };

  for (const visit of visits) {
    if (!visit.cleanerId) {
      unassigned.visits.push(visit);
      continue;
    }
    const key = visit.cleanerId;
    const existing = byCleaner.get(key);
    if (existing) {
      existing.visits.push(visit);
    } else {
      byCleaner.set(key, {
        cleanerId: visit.cleanerId,
        cleanerName: visit.cleanerName ?? "Cleaner",
        visits: [visit],
      });
    }
  }

  const lanes = [
    ...(unassigned.visits.length || input.unassignedOnly ? [unassigned] : []),
    ...Array.from(byCleaner.values()).sort((a, b) =>
      a.cleanerName.localeCompare(b.cleanerName),
    ),
  ];

  return {
    from,
    lanes,
    to,
    totalVisits: visits.length,
    unassignedCount: unassigned.visits.length,
  };
}
