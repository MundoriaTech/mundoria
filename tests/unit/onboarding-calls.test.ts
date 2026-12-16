import assert from "node:assert/strict";
import test from "node:test";
import { groupCalls, onboardingCall } from "../../lib/admin/onboarding-calls";
import { buildCleanerSnapshot } from "../../lib/zoho/cleaner-snapshot";
import type { InterviewStatus } from "../../types/cleaner";

function slot(startsAt: string, status: InterviewStatus = "awaiting") {
  return {
    interview_scheduled_at: startsAt,
    interview_status: status,
    onboarding_complete: status !== "not_started",
  };
}

test("show the chosen London time all year and retain the date after the call", () => {
  assert.equal(onboardingCall(null), null);
  assert.equal(onboardingCall(slot("invalid")), null);
  const summer = onboardingCall(slot("2026-07-01T08:00:00Z"))!;
  assert.equal(summer.when, "1 Jul 2026, 09:00 UK");
  const winter = onboardingCall(
    slot("2026-12-14T15:00:00+00:00", "completed"),
  )!;
  assert.equal(winter.when, "14 Dec 2026, 15:00 UK");
  assert.equal(winter.label, "Completed");
});

test("the schedule separates draft, live, overdue and recorded calls regardless of document stage", () => {
  const rows = [
    slot("2026-12-21T14:00:00Z"),
    slot("2026-12-16T11:00:00Z"),
    slot("2026-12-17T14:00:00Z", "not_started"),
    slot("2026-12-14T09:00:00Z", "completed"),
    slot("2026-12-15T14:00:00Z", "failed"),
    slot("2026-12-16T09:00:00Z"),
  ].map((row) => ({ call: onboardingCall(row)! }));
  const groups = groupCalls(rows, Date.parse("2026-12-16T11:15:00Z"));
  assert.deepEqual(groups.upcoming, [rows[1], rows[0]]);
  assert.deepEqual(groups.awaiting, [rows[5]]);
  assert.deepEqual(groups.draft, [rows[2]]);
  assert.deepEqual(groups.past, [rows[4], rows[3]]);
  assert.equal(
    groupCalls(rows, Date.parse("2026-12-16T11:30:00Z")).awaiting[0],
    rows[1],
  );
});

test("only a submitted choice is reported to Recruit as scheduled", () => {
  const at = "2026-12-18T14:00:00Z";
  const snapshot = (status: InterviewStatus) =>
    buildCleanerSnapshot({
      cleaner: slot(at, status),
      services: [],
      areas: [],
      availability: [],
    });
  assert.equal(snapshot("not_started").Onboarding_Call_Status, "Not Scheduled");
  assert.equal(snapshot("not_started").Onboarding_Call_At, undefined);
  assert.equal(snapshot("awaiting").Onboarding_Call_Status, "Scheduled");
  assert.ok(snapshot("awaiting").Onboarding_Call_At);
});
