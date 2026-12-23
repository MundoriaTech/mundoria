import assert from "node:assert/strict";
import test from "node:test";

import {
  assignmentSafetyBlock,
  visitFitsAvailability,
  type AssignmentBooking,
  type AssignmentContext,
} from "../../lib/matching/assignment-check";

const ctx = (over: Partial<AssignmentContext> = {}): AssignmentContext => ({
  absences: [],
  blockedCustomerIds: new Set(),
  cleaner: {
    dbs_verified: true,
    right_to_work_expires_on: null,
    right_to_work_status: "verified",
    status: "active",
  },
  jobs: [],
  today: "2026-12-23",
  travelBufferMinutes: 30,
  ...over,
});

const job: AssignmentBooking = {
  customer_id: "cust",
  estimated_duration_hours: 3,
  id: "new",
  scheduled_date: "2026-12-27",
  scheduled_start_time: "10:00",
  service_type: "regular",
};

test("M07: an approved cleaner with a clear day can take the job", () => {
  assert.equal(assignmentSafetyBlock(ctx(), job), null);
});

test("M07: unapproved, un-checked or out-of-date right to work is refused", () => {
  assert.match(String(assignmentSafetyBlock(ctx({ cleaner: { ...ctx().cleaner!, status: "suspended" } }), job)), /approved/);
  assert.match(String(assignmentSafetyBlock(ctx({ cleaner: { ...ctx().cleaner!, dbs_verified: false } }), job)), /DBS/);
  assert.match(String(assignmentSafetyBlock(ctx({ cleaner: { ...ctx().cleaner!, right_to_work_expires_on: "2026-12-01" } }), job)), /right to work/);
  assert.match(String(assignmentSafetyBlock(ctx({ cleaner: null }), job)), /approved/);
});

test("M07: a customer who blocked the cleaner, or an away day, refuses it", () => {
  assert.ok(assignmentSafetyBlock(ctx({ blockedCustomerIds: new Set(["cust"]) }), job));
  assert.match(
    String(assignmentSafetyBlock(ctx({ absences: [{ ends_on: "2026-12-28", starts_on: "2026-12-26" }] }), job)),
    /away/,
  );
});

test("M07: overlapping jobs or too little travel time refuse it; the same booking never clashes with itself", () => {
  const other = { estimated_duration_hours: 2, id: "other", scheduled_date: "2026-12-27" };
  assert.match(String(assignmentSafetyBlock(ctx({ jobs: [{ ...other, scheduled_start_time: "12:00" }] }), job)), /already have/);
  assert.match(String(assignmentSafetyBlock(ctx({ jobs: [{ ...other, scheduled_start_time: "13:15" }] }), job)), /travel/);
  assert.equal(assignmentSafetyBlock(ctx({ jobs: [{ ...other, scheduled_start_time: "13:30" }] }), job), null);
  assert.equal(assignmentSafetyBlock(ctx({ jobs: [{ ...job }] }), job), null);
});

test("M07: the whole visit, not just its start, must fit the cleaner's hours", () => {
  // 27 Dec 2026 is a Sunday (day 0).
  const slots = [{ day_of_week: 0, end_time: "12:00:00", start_time: "09:00:00" }];
  assert.equal(visitFitsAvailability({ ...job, estimated_duration_hours: 2 }, slots), true);
  assert.equal(visitFitsAvailability(job, slots), false); // 10:00 + 3h ends at 13:00
  assert.equal(visitFitsAvailability(job, [{ ...slots[0]!, day_of_week: 1 }]), false);
});
