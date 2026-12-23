import assert from "node:assert/strict";
import test from "node:test";

import { loadSameDayJobs } from "../../lib/matching/schedule-conflict";

type Row = Record<string, unknown>;

/** Applies the filters the query builds to an in-memory bookings table. */
function fakeAdmin(rows: Row[]) {
  const filters: Array<(row: Row) => boolean> = [];
  const builder = {
    select: () => builder,
    eq: (key: string, value: unknown) => (filters.push((row) => row[key] === value), builder),
    neq: (key: string, value: unknown) => (filters.push((row) => row[key] !== value), builder),
    not: (key: string, op: string, value: unknown) => {
      if (op === "is") filters.push((row) => (row[key] ?? null) !== value);
      if (op === "in") {
        const list = String(value).replace(/[()"]/g, "").split(",");
        filters.push((row) => !list.includes(String(row[key])));
      }
      return builder;
    },
    then: (resolve: (value: { data: Row[] }) => unknown) =>
      resolve({ data: rows.filter((row) => filters.every((f) => f(row))) }),
  };
  return { from: () => builder } as never;
}

test("M04: the booking being matched is not counted as its cleaner's clash", async () => {
  const day = "2026-12-29";
  const rows: Row[] = [
    { id: "this", cleaner_id: "anna", scheduled_date: day, status: "matched" },
    { id: "other", cleaner_id: "anna", scheduled_date: day, status: "confirmed" },
    { id: "gone", cleaner_id: "anna", scheduled_date: day, status: "cancelled" },
    { id: "open", cleaner_id: null, scheduled_date: day, status: "pending_match" },
    { id: "later", cleaner_id: "anna", scheduled_date: "2026-12-30", status: "confirmed" },
  ];
  const { data } = await loadSameDayJobs(fakeAdmin(rows), { id: "this", scheduled_date: day });
  assert.deepEqual((data as Row[]).map((row) => row.id), ["other"]);
});
