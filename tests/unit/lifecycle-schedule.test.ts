import assert from "node:assert/strict";
import test from "node:test";

import {
  cleanerActionsDue,
  customerMessageDue,
  lifecycleEmailEnabled,
  outstandingSteps,
  type CleanerState,
  type CustomerBooking,
} from "../../lib/email/lifecycle-rules";
import { JOURNEYS } from "../../lib/outreach/journeys";

const visit = (id: string, scheduled_date: string, extra: Partial<CustomerBooking> = {}): CustomerBooking => ({
  created_at: `${scheduled_date}T09:00:00Z`, id, is_recurring: false, scheduled_date, status: "completed", ...extra,
});

test("one-off customer: regular-cleaning at 14 days, another clean at 30, inactive at 90", () => {
  const one = [visit("a", "2026-11-01")];
  assert.equal(customerMessageDue(one, "2026-11-14"), null);
  assert.deepEqual(customerMessageDue(one, "2026-11-15"), { anchorId: "a", id: "customer.22" });
  assert.deepEqual(customerMessageDue(one, "2026-11-21"), { anchorId: "a", id: "customer.22" });
  assert.equal(customerMessageDue(one, "2026-11-22"), null);
  assert.deepEqual(customerMessageDue(one, "2026-12-01"), { anchorId: "a", id: "customer.21" });
  assert.deepEqual(customerMessageDue(one, "2027-01-30"), { anchorId: "a", id: "customer.24" });
  assert.equal(customerMessageDue(one, "2027-02-06"), null, "never sent late");
});

test("any live later booking stops every re-engagement email; a cancelled one does not", () => {
  assert.equal(customerMessageDue([visit("a", "2026-11-01"), visit("b", "2026-12-20", { status: "confirmed" })], "2026-12-01"), null);
  assert.equal(customerMessageDue([visit("a", "2026-11-01"), visit("b", "2026-11-03", { status: "pending_match" })], "2026-12-01"), null);
  assert.deepEqual(
    customerMessageDue([visit("a", "2026-11-01"), visit("b", "2026-11-20", { status: "cancelled" })], "2026-12-01"),
    { anchorId: "a", id: "customer.21" },
  );
});

test("regular customers never get the try-regular-cleaning email", () => {
  assert.equal(customerMessageDue([visit("a", "2026-11-01", { is_recurring: true })], "2026-11-15"), null);
  assert.equal(customerMessageDue([visit("r", "2026-09-01", { is_recurring: true }), visit("a", "2026-11-01")], "2026-11-15"), null);
  assert.deepEqual(customerMessageDue([visit("a", "2026-11-01", { is_recurring: true })], "2026-12-01"), { anchorId: "a", id: "customer.21" });
});

const base: CleanerState = {
  approvedAt: null, createdAt: "2026-12-01T10:00:00Z", hasActiveService: true, hasHeadshot: true, hasWorkingArea: true,
  lastJobAt: null, lastSignInAt: null, needsSpecialistAssessment: false, status: "pending", submitted: false,
};
const at = (iso: string) => new Date(iso);
const ids = (actions: { id: string }[]) => actions.map((a) => a.id);

test("unfinished application: day 1 nudge, day 4 checklist, day 10 recruitment alert, then nothing", () => {
  const due = (when: string) => ids(cleanerActionsDue("c1", base, new Map(), at(when)));
  assert.deepEqual(due("2026-12-01T20:00:00Z"), []);
  assert.deepEqual(due("2026-12-02T11:00:00Z"), ["cleaner.03"]);
  assert.deepEqual(due("2026-12-05T11:00:00Z"), ["cleaner.05"]);
  assert.deepEqual(due("2026-12-11T11:00:00Z"), ["recruitment.alert"]);
  assert.deepEqual(due("2026-12-20T11:00:00Z"), []);
  assert.deepEqual(ids(cleanerActionsDue("c1", { ...base, submitted: true }, new Map(), at("2026-12-02T11:00:00Z"))), []);
});

test("approved cleaner with an incomplete profile: 3 days after approval, one reminder a week later, then stop", () => {
  const state = { ...base, approvedAt: "2026-12-01T10:00:00Z", hasHeadshot: false, lastSignInAt: "2026-12-10T10:00:00Z", status: "certified", submitted: true };
  assert.deepEqual(ids(cleanerActionsDue("c2", state, new Map(), at("2026-12-03T10:00:00Z"))), []);
  const first = cleanerActionsDue("c2", state, new Map(), at("2026-12-04T11:00:00Z"));
  assert.deepEqual(ids(first), ["cleaner.04"]);
  const sent = new Map([[first[0].key, "2026-12-04T11:00:00Z"]]);
  assert.deepEqual(ids(cleanerActionsDue("c2", state, sent, at("2026-12-08T11:00:00Z"))), []);
  const second = cleanerActionsDue("c2", state, sent, at("2026-12-11T12:00:00Z"));
  assert.deepEqual(ids(second), ["cleaner.04"]);
  assert.notEqual(second[0].key, first[0].key);
  sent.set(second[0].key, "2026-12-11T12:00:00Z");
  assert.deepEqual(ids(cleanerActionsDue("c2", state, sent, at("2026-12-19T12:00:00Z"))), []);
});

test("specialist training: straight away, then one reminder after 3 days", () => {
  const state = { ...base, approvedAt: "2026-12-01T10:00:00Z", lastSignInAt: "2026-12-10T10:00:00Z", needsSpecialistAssessment: true, status: "certified", submitted: true };
  const first = cleanerActionsDue("c3", state, new Map(), at("2026-12-10T11:00:00Z"));
  assert.deepEqual(ids(first), ["cleaner.11"]);
  const sent = new Map([[first[0].key, "2026-12-10T11:00:00Z"]]);
  assert.deepEqual(ids(cleanerActionsDue("c3", state, sent, at("2026-12-12T11:00:00Z"))), []);
  assert.deepEqual(ids(cleanerActionsDue("c3", state, sent, at("2026-12-13T12:00:00Z"))), ["cleaner.11"]);
});

test("inactive cleaner: 30 quiet days, then not again for 60 days", () => {
  const state = { ...base, approvedAt: "2026-10-01T10:00:00Z", createdAt: "2026-09-01T10:00:00Z", lastSignInAt: "2026-11-01T10:00:00Z", status: "certified", submitted: true };
  assert.deepEqual(ids(cleanerActionsDue("c4", state, new Map(), at("2026-11-20T10:00:00Z"))), []);
  const first = cleanerActionsDue("c4", state, new Map(), at("2026-12-02T11:00:00Z"));
  assert.deepEqual(ids(first), ["cleaner.22"]);
  const sent = new Map([[first[0].key, "2026-12-02T11:00:00Z"]]);
  assert.deepEqual(ids(cleanerActionsDue("c4", state, sent, at("2027-01-20T11:00:00Z"))), []);
  assert.deepEqual(ids(cleanerActionsDue("c4", state, sent, at("2027-02-01T12:00:00Z"))), ["cleaner.22"]);
  assert.deepEqual(ids(cleanerActionsDue("c4", { ...state, lastJobAt: "2026-11-25T10:00:00Z" }, new Map(), at("2026-12-02T11:00:00Z"))), []);
});

test("checklist lists only what the server knows is still open", () => {
  assert.match(outstandingSteps({ examPassed: false }), /Getting started guide/);
  assert.doesNotMatch(outstandingSteps({ examPassed: true }), /Getting started guide|payout/);
});

test("nothing sends unless listed and on production; email 19 is the third sign-up step", () => {
  assert.equal(lifecycleEmailEnabled("customer.21", { LIFECYCLE_EMAILS: "customer.21", VERCEL_ENV: "preview" }), false);
  assert.equal(lifecycleEmailEnabled("customer.21", { LIFECYCLE_EMAILS: "", VERCEL_ENV: "production" }), false);
  assert.equal(lifecycleEmailEnabled("customer.21", { LIFECYCLE_EMAILS: "cleaner.03, customer.21", VERCEL_ENV: "production" }), true);
  const steps = JOURNEYS.signup_no_booking.steps;
  assert.equal(steps.length, 3);
  assert.equal(steps[2].delayMinutes, 4 * 24 * 60);
  assert.equal("when" in steps[2] && steps[2].when?.({}), false, "skipped while switched off");
});
