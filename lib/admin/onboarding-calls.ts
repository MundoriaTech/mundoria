import { ADMIN_INTERVIEW_STATUS_LABEL } from "@/lib/admin/cleaner-status";
import { ukDateTime } from "@/lib/admin/format";
import { INTERVIEW_DURATION_MINUTES } from "@/lib/cleaner/interview-slots";
import type { InterviewStatus } from "@/types/cleaner";

type CallFields = {
  interview_scheduled_at?: string | null;
  interview_status?: InterviewStatus | null;
  onboarding_complete?: boolean | null;
};

export function onboardingCall(row?: CallFields | null) {
  const startsAt = row?.interview_scheduled_at;
  if (!startsAt || !Number.isFinite(Date.parse(startsAt))) return null;
  const status = row.interview_status ?? "not_started";
  const draft = !row.onboarding_complete && status === "not_started";
  const label = draft
    ? "Draft choice"
    : status === "awaiting"
      ? "Booked"
      : ADMIN_INTERVIEW_STATUS_LABEL[status];
  return { startsAt, status, draft, label, when: ukDateTime(startsAt) + " UK" };
}

export type OnboardingCall = NonNullable<ReturnType<typeof onboardingCall>>;

export const CALL_GROUPS = {
  upcoming: "Upcoming and in progress",
  awaiting: "Awaiting an outcome",
  draft: "Draft choices",
  past: "Recorded outcomes",
};

export function groupCalls<T extends { call: OnboardingCall }>(
  rows: T[],
  now = Date.now(),
) {
  const groups: Record<keyof typeof CALL_GROUPS, T[]> = {
    upcoming: [],
    awaiting: [],
    draft: [],
    past: [],
  };
  for (const row of rows) {
    const { status, draft, startsAt } = row.call;
    if (draft) groups.draft.push(row);
    else if (status === "completed" || status === "failed")
      groups.past.push(row);
    else if (Date.parse(startsAt) + INTERVIEW_DURATION_MINUTES * 60_000 <= now)
      groups.awaiting.push(row);
    else groups.upcoming.push(row);
  }
  const byTime = (a: T, b: T) =>
    Date.parse(a.call.startsAt) - Date.parse(b.call.startsAt);
  groups.upcoming.sort(byTime);
  groups.awaiting.sort(byTime).reverse();
  groups.past.sort(byTime).reverse();
  groups.draft.sort(byTime);
  return groups;
}
