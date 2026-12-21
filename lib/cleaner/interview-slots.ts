export const INTERVIEW_TIME_ZONE = "Europe/London";
export const INTERVIEW_DURATION_MINUTES = 30;
export const INTERVIEW_HOURS = [9, 11, 13, 14, 15] as const;
/** Onboarding calls need this much notice before the slot start. */
export const INTERVIEW_MIN_LEAD_HOURS = 48;
export const INTERVIEW_WINDOW_DAYS = 30;

// One-off office closures, keyed by calendar date in Europe/London.
const INTERVIEW_CLOSURES = new Set([
  "2026-12-23",
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  "2026-12-31",
  "2027-01-01",
  "2027-01-02",
]);

function openInterviewDate({ year, month, day }: ReturnType<typeof londonDateParts>) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) return null;
  const key = date.toISOString().slice(0, 10);
  return INTERVIEW_CLOSURES.has(key) ? null : key;
}

export function interviewEarliestStartsAt(now = new Date()) {
  return new Date(
    now.getTime() + INTERVIEW_MIN_LEAD_HOURS * 60 * 60 * 1000,
  );
}

export type InterviewSlot = {
  label: string;
  startsAt: string;
};

export type InterviewDay = {
  date: string;
  label: string;
  slots: InterviewSlot[];
  sublabel: string;
};

const weekdayFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: INTERVIEW_TIME_ZONE,
  weekday: "long",
});

const sublabelFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: INTERVIEW_TIME_ZONE,
  weekday: "short",
});

const timeFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  hourCycle: "h23",
  minute: "2-digit",
  timeZone: INTERVIEW_TIME_ZONE,
});

export function formatInterviewSlot(startsAt: string) {
  const date = new Date(startsAt);
  if (Number.isNaN(date.getTime())) return startsAt;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "long",
    timeZone: INTERVIEW_TIME_ZONE,
    weekday: "long",
  }).format(date);
}

export function upcomingInterviewDays(
  now = new Date(),
  taken: string[] = [],
  dayCount = 8,
): InterviewDay[] {
  const takenMinutes = new Set(
    taken
      .map((value) => new Date(value).getTime())
      .filter((value) => Number.isFinite(value))
      .map((value) => Math.floor(value / 60_000)),
  );
  const start = londonDateParts(now);
  const earliest = interviewEarliestStartsAt(now).getTime();
  const days: InterviewDay[] = [];
  for (let offset = 0; days.length < dayCount && offset < INTERVIEW_WINDOW_DAYS; offset += 1) {
    const date = addCalendarDays(start, offset);
    const openDate = openInterviewDate(date);
    if (!openDate) continue;
    const slots = INTERVIEW_HOURS.flatMap((hour) => {
      const startsAt = londonLocalToUtc(
        date.year,
        date.month,
        date.day,
        hour,
        0,
      );
      if (startsAt.getTime() <= earliest) return [];
      if (takenMinutes.has(Math.floor(startsAt.getTime() / 60_000))) return [];
      return [
        {
          label: timeFormat.format(startsAt),
          startsAt: startsAt.toISOString(),
        },
      ];
    });
    if (slots.length === 0) continue;
    const sample = new Date(slots[0].startsAt);
    days.push({
      date: openDate,
      label: weekdayFormat.format(sample),
      slots,
      sublabel: sublabelFormat.format(sample),
    });
  }
  return days;
}

export function isBookableInterviewSlot(
  startsAt: string,
  taken: string[] = [],
  now = new Date(),
) {
  const date = new Date(startsAt);
  const timestamp = date.getTime();
  if (!Number.isFinite(timestamp) || timestamp <= interviewEarliestStartsAt(now).getTime()) return false;

  const start = londonDateParts(now);
  const end = addCalendarDays(start, INTERVIEW_WINDOW_DAYS);
  if (timestamp >= londonLocalToUtc(end.year, end.month, end.day, 0, 0).getTime()) return false;

  if (!openInterviewDate(londonDateParts(date))) return false;
  const [hour, minuteOfHour] = timeFormat.format(date).split(":").map(Number);
  if (minuteOfHour !== 0 || !INTERVIEW_HOURS.some((startHour) => startHour === hour)) return false;

  const minute = Math.floor(timestamp / 60_000);
  return !taken.some(
    (value) => Math.floor(new Date(value).getTime() / 60_000) === minute,
  );
}

function londonDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "2-digit",
    timeZone: INTERVIEW_TIME_ZONE,
    year: "numeric",
  }).formatToParts(date);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  return { day: value("day"), month: value("month"), year: value("year") };
}

function addCalendarDays(
  date: { day: number; month: number; year: number },
  days: number,
) {
  const next = new Date(Date.UTC(date.year, date.month - 1, date.day + days));
  return {
    day: next.getUTCDate(),
    month: next.getUTCMonth() + 1,
    year: next.getUTCFullYear(),
  };
}

function londonLocalToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
) {
  const utcGuess = new Date(Date.UTC(year, month - 1, day, hour, minute));
  const parts = new Intl.DateTimeFormat("en-US", {
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
    minute: "2-digit",
    month: "2-digit",
    second: "2-digit",
    timeZone: INTERVIEW_TIME_ZONE,
    year: "numeric",
  }).formatToParts(utcGuess);
  const value = (type: string) =>
    Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(
    value("year"),
    value("month") - 1,
    value("day"),
    value("hour") % 24,
    value("minute"),
    value("second"),
  );
  return new Date(utcGuess.getTime() - (asUtc - utcGuess.getTime()));
}
