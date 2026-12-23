import { areIntervalsOverlapping, differenceInMinutes } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";

export type TimeInterval = { end: Date; start: Date };

export type ScheduleClash =
  | { kind: "buffer"; minutesApart: number }
  | { kind: "overlap" }
  | null;

export const DEFAULT_TRAVEL_BUFFER_MINUTES = 30;

/**
 * Two visits clash if they overlap, or if the gap between them is shorter
 * than the travel buffer (ADM-06.03). Default buffer is 30 minutes.
 */
export function scheduleClash(
  left: TimeInterval,
  right: TimeInterval,
  bufferMinutes = DEFAULT_TRAVEL_BUFFER_MINUTES,
): ScheduleClash {
  if (areIntervalsOverlapping(left, right)) return { kind: "overlap" };
  const buffer = Math.max(0, Math.round(bufferMinutes));
  if (buffer <= 0) return null;

  const earlierEndsFirst = left.end <= right.start;
  const gap = earlierEndsFirst
    ? differenceInMinutes(right.start, left.end)
    : differenceInMinutes(left.start, right.end);
  if (gap < buffer) {
    return { kind: "buffer", minutesApart: Math.max(0, gap) };
  }
  return null;
}

export function intervalsClashWithTravelBuffer(
  left: TimeInterval,
  right: TimeInterval,
  bufferMinutes = DEFAULT_TRAVEL_BUFFER_MINUTES,
) {
  return scheduleClash(left, right, bufferMinutes) != null;
}

export async function loadMatchingTravelBufferMinutes(
  admin: SupabaseClient,
): Promise<number> {
  const { data } = await admin
    .from("platform_settings")
    .select("matching_travel_buffer_minutes")
    .eq("id", true)
    .maybeSingle();
  const raw = Number(
    (data as { matching_travel_buffer_minutes?: number } | null)
      ?.matching_travel_buffer_minutes ?? DEFAULT_TRAVEL_BUFFER_MINUTES,
  );
  if (!Number.isFinite(raw)) return DEFAULT_TRAVEL_BUFFER_MINUTES;
  return Math.min(180, Math.max(0, Math.round(raw)));
}

/**
 * Other jobs already on cleaners' diaries that day, which a new offer must
 * not clash with. Audit M04: the booking being matched is never its own
 * clash, or a rematch rules out the cleaner already on it.
 */
export function loadSameDayJobs(
  admin: SupabaseClient,
  booking: { id: string; scheduled_date: string },
) {
  return admin
    .from("bookings")
    .select("cleaner_id,scheduled_date,scheduled_start_time,estimated_duration_hours")
    .eq("scheduled_date", booking.scheduled_date)
    .not("cleaner_id", "is", null)
    .neq("id", booking.id)
    .not("status", "in", '("cancelled","no_show")');
}
