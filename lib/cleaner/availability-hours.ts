/**
 * Working hours a cleaner sets for each day. Matching only offers a job when
 * the whole visit fits inside the day's window, so a day must be at least as
 * long as the shortest clean.
 */
export const AVAILABILITY_EARLIEST = "06:00";
export const AVAILABILITY_LATEST = "23:00";
export const AVAILABILITY_STEP_MINUTES = 30;
export const AVAILABILITY_MIN_HOURS = 2;

export const AVAILABILITY_DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

export type AvailabilityDay = {
  day_of_week: number;
  end_time: string;
  is_available: boolean;
  start_time: string;
};

function minutes(value: string) {
  const match = /^(\d{2}):(\d{2})/.exec(value ?? "");
  if (!match) return NaN;
  return Number(match[1]) * 60 + Number(match[2]);
}

function label(total: number) {
  const h = String(Math.floor(total / 60)).padStart(2, "0");
  const m = String(total % 60).padStart(2, "0");
  return `${h}:${m}`;
}

/** "HH:MM" choices from earliest to latest in 30-minute steps. */
export function availabilityTimeOptions() {
  const out: string[] = [];
  for (
    let t = minutes(AVAILABILITY_EARLIEST);
    t <= minutes(AVAILABILITY_LATEST);
    t += AVAILABILITY_STEP_MINUTES
  ) {
    out.push(label(t));
  }
  return out;
}

/** "07:00:00" → "07:00". */
export function shortTime(value: string) {
  return String(value ?? "").slice(0, 5);
}

/** The problem with one day's hours, or null when they're fine. */
export function availabilityDayIssue(day: AvailabilityDay) {
  if (!day.is_available) return null;
  const start = minutes(day.start_time);
  const end = minutes(day.end_time);
  const name = AVAILABILITY_DAY_NAMES[day.day_of_week] ?? "That day";
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return `Choose a start and finish time for ${name}.`;
  }
  if (start < minutes(AVAILABILITY_EARLIEST) || end > minutes(AVAILABILITY_LATEST)) {
    return `${name}: choose times between ${AVAILABILITY_EARLIEST} and ${AVAILABILITY_LATEST}.`;
  }
  if (end - start < AVAILABILITY_MIN_HOURS * 60) {
    return `${name}: finish at least ${AVAILABILITY_MIN_HOURS} hours after you start.`;
  }
  return null;
}

/** First problem across the week, or null. */
export function availabilityIssue(days: AvailabilityDay[]) {
  const seen = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day.day_of_week) || day.day_of_week < 0 || day.day_of_week > 6) {
      return "Unknown day in your working hours.";
    }
    if (seen.has(day.day_of_week)) return "Each day can only have one set of hours.";
    seen.add(day.day_of_week);
    const issue = availabilityDayIssue(day);
    if (issue) return issue;
  }
  return null;
}

/** Rows ready to save, with times stored as HH:MM:00. */
export function availabilityRows(cleanerId: string, days: AvailabilityDay[]) {
  return days.map((day) => ({
    cleaner_id: cleanerId,
    day_of_week: day.day_of_week,
    end_time: `${shortTime(day.end_time)}:00`,
    is_available: day.is_available,
    start_time: `${shortTime(day.start_time)}:00`,
  }));
}
