/**
 * Pure timing rules for the scheduled lifecycle emails (approved 14 Dec 2026).
 * No database or network access here, so every rule is unit-tested.
 *
 * Each window is a few days wide, not "older than N days": an email that
 * misses its window (cron down, switched on later) is never sent late, and
 * switching a message on never mails the whole historic backlog.
 */

export const DAY_MS = 24 * 60 * 60 * 1000;

export type CustomerBooking = {
  created_at: string;
  id: string;
  is_recurring: boolean | null;
  scheduled_date: string;
  status: string;
};

export type CustomerMessage = "customer.21" | "customer.22" | "customer.24";

/** Whole UK calendar days from `from` (YYYY-MM-DD) to `today` (YYYY-MM-DD). */
export function daysBetween(from: string, today: string) {
  return Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / DAY_MS);
}

export function ukToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { day: "2-digit", month: "2-digit", timeZone: "Europe/London", year: "numeric" }).format(now);
}

const latest = (rows: CustomerBooking[]) =>
  [...rows].sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date) || b.created_at.localeCompare(a.created_at))[0];

/**
 * Which re-engagement email (if any) a customer is due today, anchored on
 * their most recent completed clean. Any other live booking on or after that
 * clean (upcoming, in progress or completed) means they have rebooked.
 */
export function customerMessageDue(bookings: CustomerBooking[], today: string): { anchorId: string; id: CustomerMessage } | null {
  const completed = bookings.filter((b) => b.status === "completed");
  const anchor = latest(completed);
  if (!anchor) return null;
  const rebooked = bookings.some(
    (b) => b.id !== anchor.id && b.status !== "cancelled" && b.scheduled_date >= anchor.scheduled_date,
  );
  if (rebooked) return null;
  const age = daysBetween(anchor.scheduled_date, today);
  const everRegular = bookings.some((b) => b.is_recurring && b.status !== "cancelled");
  // 22 before 21 before 24; the windows never overlap.
  if (!anchor.is_recurring && !everRegular && age >= 14 && age <= 20) return { anchorId: anchor.id, id: "customer.22" };
  if (age >= 30 && age <= 36) return { anchorId: anchor.id, id: "customer.21" };
  if (age >= 90 && age <= 96) return { anchorId: anchor.id, id: "customer.24" };
  return null;
}

export type CleanerState = {
  /** When the latest approval happened (in-app "approved" notification), if known. */
  approvedAt: string | null;
  createdAt: string;
  hasActiveService: boolean;
  hasHeadshot: boolean;
  hasWorkingArea: boolean;
  /** Last sign-in to the account, if known. */
  lastSignInAt: string | null;
  /** Latest accepted job offer or assigned visit, if any. */
  lastJobAt: string | null;
  needsSpecialistAssessment: boolean;
  status: string;
  submitted: boolean;
};

export type CleanerAction =
  | { id: "cleaner.03"; key: string }
  | { id: "cleaner.05"; key: string }
  | { id: "recruitment.alert"; key: string }
  | { id: "cleaner.04"; key: string }
  | { id: "cleaner.11"; key: string }
  | { id: "cleaner.22"; key: string };

/**
 * What a cleaner is due now. `sent` maps a delivery key to when it was sent,
 * so reminders count from the earlier email rather than from sign-up.
 */
export function cleanerActionsDue(cleanerId: string, state: CleanerState, sent: Map<string, string>, now = new Date()): CleanerAction[] {
  const age = (iso: string) => (now.getTime() - Date.parse(iso)) / DAY_MS;
  const k = (id: string, suffix: string) => `lifecycle:${id}:${cleanerId}:${suffix}`;
  const live = state.status === "certified" || state.status === "active";

  if (!state.submitted) {
    if (state.status !== "pending") return [];
    const started = age(state.createdAt);
    if (started >= 1 && started < 4) return [{ id: "cleaner.03", key: k("cleaner.03", "1") }];
    if (started >= 4 && started < 10) return [{ id: "cleaner.05", key: k("cleaner.05", "1") }];
    if (started >= 10 && started < 17) return [{ id: "recruitment.alert", key: k("recruitment.alert", "1") }];
    return [];
  }
  if (!live) return [];

  const due: CleanerAction[] = [];
  const twoStep = (id: "cleaner.04" | "cleaner.11", firstAfter: number, firstFrom: string | null, gap: number) => {
    const first = sent.get(k(id, "1"));
    if (!first) {
      if (!firstFrom) return;
      const since = age(firstFrom);
      if (since >= firstAfter && since < firstAfter + 7) due.push({ id, key: k(id, "1") });
      return;
    }
    if (sent.has(k(id, "2"))) return;
    const since = age(first);
    if (since >= gap && since < gap + 7) due.push({ id, key: k(id, "2") });
  };

  const profileIncomplete = !state.hasHeadshot || !state.hasActiveService || !state.hasWorkingArea;
  if (profileIncomplete) twoStep("cleaner.04", 3, state.approvedAt, 7);
  // Training: straight away once the need is detected, one reminder 3 days later.
  if (state.needsSpecialistAssessment) twoStep("cleaner.11", 0, now.toISOString(), 3);

  // Inactive: no sign-in and no job for 30 days; once, then not for 60 days.
  const quietSince = [state.lastSignInAt, state.lastJobAt, state.approvedAt, state.createdAt]
    .filter((v): v is string => Boolean(v))
    .sort()
    .at(-1)!;
  const previous = Array.from(sent.entries())
    .filter(([key]) => key.startsWith(`lifecycle:cleaner.22:${cleanerId}:`))
    .map(([, at]) => at)
    .sort()
    .at(-1);
  if (age(quietSince) >= 30 && (!previous || age(previous) >= 60)) {
    due.push({ id: "cleaner.22", key: k("cleaner.22", now.toISOString().slice(0, 10)) });
  }
  return due;
}

/** Server-known steps still open for an unsubmitted application (email 05). */
export function outstandingSteps(input: { examPassed: boolean }) {
  const steps = [];
  if (!input.examPassed) steps.push("• Complete the Getting started guide and pass its quiz.");
  steps.push("• Finish any remaining steps, such as your profile photo, identity and right-to-work checks, DBS check and final agreements.");
  steps.push("• Press Submit at the end of your checklist.");
  return steps.join("\n");
}

/** Comma-separated LIFECYCLE_EMAILS lists the messages allowed to send. */
export function lifecycleEmailEnabled(id: string, env: Record<string, string | undefined> = process.env) {
  if (env.VERCEL_ENV !== "production") return false;
  return (env.LIFECYCLE_EMAILS ?? "").split(",").map((v) => v.trim()).includes(id);
}
