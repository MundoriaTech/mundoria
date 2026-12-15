import { createHash } from "node:crypto";

import * as Sentry from "@sentry/nextjs";

import { freeCancellationSnapshot } from "@/lib/bookings/cancel-booking";
import { isStandardVisitCadence } from "@/lib/bookings/custom-visit-dates";
import {
  addDaysIso,
  PARENT_BOOKING_COLUMNS,
  prepareRecurringFollowOns,
  type ParentBooking,
} from "@/lib/bookings/recurring";
import { runMatchingEngine } from "@/lib/matching/engine";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { createAdminClient } from "@/lib/supabase/admin";

type SeriesVisit = {
  actual_start_time: string | null;
  checkin_verified: boolean;
  cleaner_id: string | null;
  id: string;
  payment_status: string;
  scheduled_date: string;
  scheduled_start_time: string;
  status: string;
  stripe_payment_intent_id: string | null;
  updated_at: string;
};

export type CustomSeriesDates = {
  editableDates: string[];
  lockedDates: string[];
  minDate: string;
  pattern: string;
  pauseEndsOn: string | null;
  pauseStartsOn: string | null;
  revision: string;
  startTime: string;
};

export class SeriesDatesConflict extends Error {}

async function loadCustomSeriesDates(admin: ReturnType<typeof createAdminClient>, rootId: string) {
  const now = new Date();
  const today = now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const [rootResult, visitsResult] = await Promise.all([
    admin.from("bookings").select(`${PARENT_BOOKING_COLUMNS},is_recurring,parent_booking_id,updated_at`)
      .eq("id", rootId).maybeSingle(),
    admin.from("bookings")
      .select("id,scheduled_date,scheduled_start_time,status,payment_status,cleaner_id,stripe_payment_intent_id,actual_start_time,checkin_verified,updated_at")
      .eq("parent_booking_id", rootId).gte("scheduled_date", today).neq("status", "cancelled")
      .order("id"),
  ]);
  if (rootResult.error || visitsResult.error) throw new Error("Couldn’t load the series dates.");
  const root = rootResult.data as (ParentBooking & {
    is_recurring: boolean;
    parent_booking_id: string | null;
    updated_at: string;
  }) | null;
  const pattern = root?.recurrence_pattern;
  if (!root?.is_recurring || root.parent_booking_id || root.service_type !== "regular" ||
      (pattern !== "custom" && !isStandardVisitCadence(pattern))) {
    throw new Error("This calendar is available for recurring regular house cleans.");
  }

  const visits = visitsResult.data as SeriesVisit[];
  const floor = (bookingStartUtc(today, root.scheduled_start_time)?.getTime() ?? 0) > now.getTime()
    ? today : addDaysIso(today, 1);
  const minDate = floor > root.scheduled_date ? floor : addDaysIso(root.scheduled_date, 1);
  const grouped = new Map<string, SeriesVisit[]>();
  for (const visit of visits) {
    const group = grouped.get(visit.scheduled_date) ?? [];
    group.push(visit);
    grouped.set(visit.scheduled_date, group);
  }
  const editableVisits = visits.filter(visit =>
    visit.scheduled_date >= minDate &&
    grouped.get(visit.scheduled_date)?.length === 1 &&
    visit.status === "pending_match" &&
    visit.payment_status === "unpaid" &&
    !visit.cleaner_id &&
    !visit.stripe_payment_intent_id &&
    !visit.actual_start_time &&
    !visit.checkin_verified &&
    (bookingStartUtc(visit.scheduled_date, visit.scheduled_start_time)?.getTime() ?? 0) > now.getTime(),
  );
  const editableDates = editableVisits.map(visit => visit.scheduled_date).sort();
  const lockedDates = Array.from(grouped.keys()).filter(date => !editableDates.includes(date)).sort();
  const revision = createHash("sha256")
    .update(JSON.stringify([root.updated_at, visits.map(visit => [visit.id, visit.updated_at])]))
    .digest("hex");
  const state: CustomSeriesDates = {
    editableDates,
    lockedDates,
    minDate,
    pattern,
    pauseEndsOn: root.pause_ends_on ?? null,
    pauseStartsOn: root.pause_starts_on ?? null,
    revision,
    startTime: root.scheduled_start_time.slice(0, 5),
  };
  return { editableVisits, root, state, today, visits };
}

export async function getCustomSeriesDates(rootId: string) {
  return (await loadCustomSeriesDates(createAdminClient(), rootId)).state;
}

export async function saveCustomSeriesDates(input: {
  adminId: string;
  dates: string[];
  reason: string;
  revision: string;
  rootId: string;
}) {
  const admin = createAdminClient();
  const { editableVisits, root, state, today, visits } = await loadCustomSeriesDates(admin, input.rootId);
  if (state.revision !== input.revision) {
    throw new SeriesDatesConflict("These bookings changed while the calendar was open. Reopen it to see the latest dates.");
  }
  const dates = new Set(input.dates);
  if (dates.size !== input.dates.length) throw new Error("Choose different visit dates.");
  const added = input.dates.filter(date => !state.editableDates.includes(date)).sort();
  if (added.some(date => date < state.minDate || state.lockedDates.includes(date))) {
    throw new Error("Choose future dates that aren’t already booked in this series.");
  }
  if (added.some(date => state.pauseStartsOn && state.pauseEndsOn &&
    date >= state.pauseStartsOn && date <= state.pauseEndsOn)) {
    throw new Error("Choose dates outside the series’ pause window.");
  }
  const removed = editableVisits.filter(visit => !dates.has(visit.scheduled_date));
  const keptFutureVisit = visits.some(visit =>
    !removed.includes(visit) &&
    (bookingStartUtc(visit.scheduled_date, visit.scheduled_start_time)?.getTime() ?? 0) > Date.now(),
  );
  if (!dates.size && !keptFutureVisit) throw new Error("Keep or add at least one future visit.");
  if (!added.length && !removed.length && state.pattern === "custom") return;

  const prepared = added.length
    ? await prepareRecurringFollowOns(admin, root, added, "custom")
    : { addOns: [], rows: [] };
  const { data, error } = await admin.rpc("save_admin_custom_series_dates", {
    p_add_ons: prepared.addOns,
    p_admin_id: input.adminId,
    p_cancellation_snapshot: freeCancellationSnapshot(),
    p_expected_visits: visits.map(visit => `${visit.id}:${visit.scheduled_date}`),
    p_reason: input.reason,
    p_remove_ids: removed.map(visit => visit.id),
    p_root_id: root.id,
    p_root_updated_at: root.updated_at,
    p_today: today,
    p_visits: prepared.rows,
  });
  if (error?.code === "40001") throw new SeriesDatesConflict(error.message);
  if (error) throw new Error(error.message);

  for (const id of (data ?? []) as string[]) {
    try {
      await runMatchingEngine(id);
    } catch (matchError) {
      Sentry.captureException(matchError);
    }
  }
}
