import assert from "node:assert/strict";
import { test } from "node:test";

import {
  isAdultDateOfBirth,
  isPlausibleDateOfBirth,
  rightToWorkIssue,
} from "../../lib/cleaner/right-to-work";

const now = new Date("2026-12-10T12:00:00Z");

test("people born before 1990 can register", () => {
  assert.equal(isAdultDateOfBirth("1975-06-14", now), true);
  assert.equal(isAdultDateOfBirth("1950-01-01", now), true);
  assert.equal(
    rightToWorkIssue({
      date_of_birth: "1968-03-02",
      right_to_work_expires_on: "",
      right_to_work_route: "british_irish",
      right_to_work_share_code: "",
    }),
    null,
  );
});

test("under 18, impossible and far-past dates are refused", () => {
  assert.equal(isAdultDateOfBirth("2010-01-01", now), false);
  assert.equal(isPlausibleDateOfBirth("1990-02-31", now), false);
  assert.equal(isPlausibleDateOfBirth("1890-05-05", now), false);
  assert.equal(isPlausibleDateOfBirth("2030-01-01", now), false);
  assert.equal(isPlausibleDateOfBirth("1926-12-10", now), true);
});
