import assert from "node:assert/strict";
import test from "node:test";

import {
  adminBookingClassification,
  BOOKING_TEST_MARKED,
  BOOKING_TEST_REMOVED,
  markedTestBookings,
} from "../../lib/admin/booking-classification";
import {
  dormantApplicantCutoff,
  isDormantApplicantCandidate,
  loadDormantApplicants,
} from "../../lib/admin/dormant-cleaners";

const pending = { status: "pending", onboarding_complete: false };
const oldApplicant = { id: "old", created_at: "2026-01-01T00:00:00Z", cleaner_profiles: pending };

test("old applicants with a recent onboarding milestone or evidence stay in the regular list", () => {
  const cutoff = dormantApplicantCutoff(Date.parse("2026-12-14T00:00:00Z"));
  assert.equal(cutoff, Date.parse("2026-10-15T00:00:00Z"));
  assert.equal(isDormantApplicantCandidate(oldApplicant, cutoff), true);
  assert.equal(isDormantApplicantCandidate({ ...oldApplicant, created_at: "2026-10-15T00:00:01Z" }, cutoff), false);
  for (const profile of [
    { ...pending, skills_exam_passed: true },
    { ...pending, skills_exam_completed_at: "2026-12-01T00:00:00Z" },
    { ...pending, interview_scheduled_at: "2026-12-20T00:00:00Z" },
    { ...pending, status: "certified" },
    { ...pending, onboarding_complete: true, updated_at: "2026-12-01T00:00:00Z" },
    { ...pending, insurance_certificate_url: '["","insurance.pdf"]' },
    { ...pending, right_to_work_document_url: "right-to-work.pdf" },
  ]) {
    assert.equal(isDormantApplicantCandidate({ ...oldApplicant, cleaner_profiles: profile }, cutoff), false);
  }
});

test("draft uploads, saved passes, and recent attempts prevent dormant classification", async () => {
  const applicants = ["dormant", "document", "headshot", "passed", "recent"].map((id) => ({ ...oldApplicant, id }));
  let attemptsFilter = "";
  const examQuery = {
    select: () => examQuery,
    in: (_column: string, ids: string[]) => {
      assert.deepEqual(ids, ["dormant", "headshot", "passed", "recent"]);
      return examQuery;
    },
    or: (filter: string) => {
      attemptsFilter = filter;
      return examQuery;
    },
    order: () => examQuery,
    range: () => Promise.resolve({ data: [{ cleaner_id: "passed" }, { cleaner_id: "recent" }], error: null }),
  };
  const admin = {
    from: (table: string) => {
      assert.equal(table, "skills_exam_attempts");
      return examQuery;
    },
    storage: {
      from: (bucket: string) => ({
        list: (prefix: string) => Promise.resolve({
          data: bucket === "cleaner-documents"
            ? [{ id: null, name: "document" }]
            : prefix === ""
              ? [{ id: null, name: "headshot" }]
              : [{ id: "file", name: "headshot-draft.jpg" }],
          error: null,
        }),
      }),
    },
  } as unknown as Parameters<typeof loadDormantApplicants>[0];
  assert.deepEqual(await loadDormantApplicants(admin, applicants), ["dormant"]);
  assert.match(attemptsFilter, /^passed\.eq\.true,created_at\.gt\./);
});

test("staff, seed and manually marked bookings stay distinguishable", () => {
  const staffBooking = {
    customerId: "5af11b68-8ae3-4a5f-ab2f-2bc476e5a4ae",
    email: "staff@example.test",
    paymentStatus: "released",
  };
  assert.equal(adminBookingClassification(staffBooking.customerId, staffBooking.email), "staff");
  assert.equal(adminBookingClassification("other-account", "qa@seed.mundoria.local"), "test");
  assert.equal(adminBookingClassification("other-account", "test-customer@example.test"), "customer");
  const marks = markedTestBookings([
    { action: BOOKING_TEST_REMOVED, entity_id: "removed" },
    { action: BOOKING_TEST_MARKED, entity_id: "other" },
    { action: BOOKING_TEST_MARKED, entity_id: "removed" },
  ]);
  assert.equal(adminBookingClassification("other-account", undefined, marks.get("other")), "test");
  assert.equal(adminBookingClassification("other-account", undefined, marks.get("removed")), "customer");
});
