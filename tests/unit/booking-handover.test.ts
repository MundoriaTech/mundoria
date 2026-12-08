import assert from "node:assert/strict";
import { test } from "node:test";

import { bookingDurationSchema, BOOKING_DURATION_OPTIONS } from "../../lib/bookings/duration";
import { hoursFromNow } from "../../lib/bookings/lead-time";
import { bookingNoticeError, isPreparedScheduleForCustomer, preservePreparedSchedule, stampPreparedSchedule } from "../../lib/bookings/prepared-booking";
import { authRetryPath, authReturnDestination } from "../../lib/auth/retry-path";
import { safeRedirectPath } from "../../lib/auth/redirects";
import { bookingCheckoutReturnPath, bookingCheckoutSignInPath } from "../../lib/customer/booking-auth-return";
import { resolveFlowStepIndex } from "../../lib/customer/booking-flow";

const schedule = { scheduledDate: "2027-01-15", scheduledTime: "15:00" };
const now = new Date("2027-01-15T10:00:00Z");
const prepared = { prepared_by: "admin", user_id: "customer", completed_at: null, draft: stampPreparedSchedule(schedule) };
const token = "synthetic-booking-token-123456";
const returnPath = bookingCheckoutReturnPath(token);

test("ordinary customers cannot book today; admin-prepared customer can", () => {
  assert.match(bookingNoticeError(schedule, false, now)!, /48 hours/);
  assert.equal(bookingNoticeError(schedule, true, now), null);
});

test("48-hour boundary is inclusive and 47h59 is refused", () => {
  assert.equal(bookingNoticeError(schedule, false, new Date("2027-01-13T15:00:00Z")), null);
  assert.match(bookingNoticeError(schedule, false, new Date("2027-01-13T15:01:00Z"))!, /48 hours/);
});

test("even an admin-prepared booking cannot start now or in the past", () => {
  for (const at of ["2027-01-15T15:00:00Z", "2027-01-15T15:01:00Z"]) {
    assert.match(bookingNoticeError(schedule, true, new Date(at))!, /future/);
  }
});

test("notice uses UK summer time, independent of the host timezone", () => {
  assert.equal(hoursFromNow("2027-06-15", "09:00", new Date("2027-06-13T08:30:00Z")), 47.5);
});

test("only the owning customer's unchanged admin-approved slot is exempt", () => {
  assert.equal(isPreparedScheduleForCustomer(prepared, "customer", schedule), true);
  assert.equal(isPreparedScheduleForCustomer(prepared, "another-customer", schedule), false);
  assert.equal(isPreparedScheduleForCustomer({ ...prepared, prepared_by: null }, "customer", schedule), false);
  assert.equal(isPreparedScheduleForCustomer({ ...prepared, completed_at: "2027-01-15" }, "customer", schedule), false);
  assert.equal(isPreparedScheduleForCustomer(prepared, "customer", { ...schedule, scheduledTime: "16:00" }), false);
});

test("browser autosave cannot invent or change an admin approval", () => {
  const forged = stampPreparedSchedule({ ...schedule, scheduledTime: "16:00" });
  assert.equal("adminApprovedSchedule" in preservePreparedSchedule(forged), false);
  const saved = preservePreparedSchedule(forged, prepared);
  assert.deepEqual(saved.adminApprovedSchedule, schedule);
  assert.equal(isPreparedScheduleForCustomer({ ...prepared, draft: saved }, "customer", forged), false);
});

test("legacy prepared drafts preserve their approved slot on first autosave", () => {
  const legacy = { ...prepared, draft: schedule };
  const saved = preservePreparedSchedule({ ...schedule, scheduledTime: "16:00" }, legacy);
  assert.deepEqual(saved.adminApprovedSchedule, schedule);
});

test("duration choices all pass checkout and 13 hours is refused", () => {
  assert.equal(BOOKING_DURATION_OPTIONS.at(-1), 12);
  for (const hours of BOOKING_DURATION_OPTIONS) assert.equal(bookingDurationSchema.safeParse(hours).success, true);
  for (const hours of [0, 12.5, 13, 16]) assert.equal(bookingDurationSchema.safeParse(hours).success, false);
});

test("password sign-in / OAuth return retains the continuation token", () => {
  const signIn = new URL(bookingCheckoutSignInPath(returnPath)!, "https://mundoria.invalid");
  assert.equal(signIn.searchParams.get("draft"), token);
  assert.equal(signIn.searchParams.get("step"), "auth");
  assert.equal(new URL(returnPath, signIn).searchParams.get("step"), "checkout");
  assert.equal(resolveFlowStepIndex(["address", "date", "auth"], "checkout"), 2);
  assert.equal(resolveFlowStepIndex(["address", "date", "checkout"], "auth"), 2);
});

test("expired / reused recovery links keep the booking on the fresh reset request", () => {
  const passwordPath = `/update-password?next=${encodeURIComponent(returnPath)}`;
  const retry = new URL(authRetryPath(passwordPath, { recovery: true, expired: true }), "https://mundoria.invalid");
  assert.equal(retry.pathname, "/forgot-password");
  assert.equal(retry.searchParams.get("redirectTo"), returnPath);
  assert.equal(authReturnDestination(passwordPath), returnPath);
});

test("failed login shows its explanation inside the resumed booking", () => {
  const retry = new URL(authRetryPath(returnPath, { expired: true }), "https://mundoria.invalid");
  const signIn = new URL(bookingCheckoutSignInPath(retry.searchParams.get("redirectTo"), { error: retry.searchParams.get("error")! })!, retry);
  assert.equal(signIn.searchParams.get("draft"), token);
  assert.match(signIn.searchParams.get("error")!, /expired/);
});

test("auth recovery rejects external, backslash and control-character destinations", () => {
  for (const value of ["https://qa.invalid", "//qa.invalid", "/\\qa.invalid", "/\n/qa.invalid"]) {
    assert.equal(safeRedirectPath(value, "/dashboard"), "/dashboard");
    assert.equal(new URL(authRetryPath(value), "https://mundoria.invalid").searchParams.has("redirectTo"), false);
  }
});
