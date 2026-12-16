import assert from "node:assert/strict";
import test from "node:test";

import { groupCleaners } from "../../lib/admin/cleaner-filters";
import type { AdminCleaner } from "../../types/admin";
import type { CleanerStatus } from "../../types/cleaner";

function cleaner(
  id: string,
  status: CleanerStatus,
  submitted = true,
  passed = false,
): AdminCleaner {
  return {
    id,
    full_name: id,
    email: id + "@example.invalid",
    avatar_url: null,
    phone: null,
    created_at: "2026-10-01T00:00:00Z",
    cleaner_profiles: {
      status,
      onboarding_complete: submitted,
      skills_exam_passed: passed,
      total_jobs: 0,
      rating: 0,
    },
  };
}

test("All includes every account and Approved includes both generations of approvals", () => {
  const rows = [
    cleaner("old", "active"),
    cleaner("live", "certified"),
    cleaner("hold", "in_training"),
    cleaner("paused", "suspended"),
    cleaner("banned", "removed"),
    { ...cleaner("missing", "pending"), cleaner_profiles: null },
  ];
  const groups = groupCleaners(rows, new Set());
  assert.deepEqual(groups.all, rows);
  assert.deepEqual(groups.approved, rows.slice(0, 2));
  assert.deepEqual(groups.in_training, [rows[2]]);
  assert.deepEqual(groups.suspended, [rows[3]]);
  assert.deepEqual(groups.removed, [rows[4]]);
  assert.equal(groups.pending.length, 0);
});

test("dormant applicants stay separate and quiz passes overlap application statuses", () => {
  const rows = [
    cleaner("draft", "pending", false, true),
    cleaner("ready", "pending", true, true),
    cleaner("old draft", "pending", false),
    cleaner("live", "certified", true, true),
  ];
  const groups = groupCleaners(rows, new Set(["old draft"]));
  assert.deepEqual(groups.all, rows);
  assert.deepEqual(groups.incomplete, [rows[0]]);
  assert.deepEqual(groups.pending, [rows[1]]);
  assert.deepEqual(groups.dormant, [rows[2]]);
  assert.deepEqual(groups.quiz_passed, [rows[0], rows[1], rows[3]]);
});

test("counts include all matching rows across pages, including empty results", () => {
  const rows = Array.from({ length: 42 }, (_, i) =>
    cleaner(String(i), "pending", false),
  );
  assert.equal(groupCleaners(rows, new Set()).incomplete.length, 42);
  assert.ok(
    Object.values(groupCleaners([], new Set())).every(
      (group) => group.length === 0,
    ),
  );
});
