import assert from "node:assert/strict";
import test from "node:test";

import {
  availabilityIssue,
  availabilityRows,
  availabilityTimeOptions,
} from "../../lib/cleaner/availability-hours";

const week = (overrides: Record<number, Partial<{ start_time: string; end_time: string; is_available: boolean }>> = {}) =>
  Array.from({ length: 7 }, (_, day) => ({
    day_of_week: day,
    end_time: "17:00",
    is_available: day >= 1 && day <= 5,
    start_time: "09:00",
    ...overrides[day],
  }));

test("offers 30-minute steps from 06:00 to 23:00", () => {
  const options = availabilityTimeOptions();
  assert.equal(options[0], "06:00");
  assert.equal(options[1], "06:30");
  assert.equal(options.at(-1), "23:00");
});

test("accepts a normal week and stored HH:MM:SS times", () => {
  assert.equal(availabilityIssue(week()), null);
  assert.equal(availabilityIssue(week({ 1: { start_time: "07:00:00", end_time: "23:00:00" } })), null);
});

test("rejects a working day shorter than two hours or ending before it starts", () => {
  assert.match(availabilityIssue(week({ 2: { start_time: "10:00", end_time: "11:30" } })) ?? "", /Tuesday: finish at least 2 hours/);
  assert.match(availabilityIssue(week({ 3: { start_time: "15:00", end_time: "09:00" } })) ?? "", /Wednesday/);
});

test("ignores the hours on days the cleaner isn't working", () => {
  assert.equal(availabilityIssue(week({ 0: { is_available: false, start_time: "15:00", end_time: "09:00" } })), null);
});

test("rejects times outside the day and duplicate days", () => {
  assert.match(availabilityIssue(week({ 4: { start_time: "05:00" } })) ?? "", /between 06:00 and 23:00/);
  const dup = week();
  dup[6] = { ...dup[6]!, day_of_week: 1 };
  assert.match(availabilityIssue(dup) ?? "", /one set of hours/);
});

test("saves times as HH:MM:00 for the cleaner", () => {
  const [monday] = availabilityRows("c1", [{ day_of_week: 1, end_time: "17:30:00", is_available: true, start_time: "08:00" }]);
  assert.deepEqual(monday, { cleaner_id: "c1", day_of_week: 1, end_time: "17:30:00", is_available: true, start_time: "08:00:00" });
});
