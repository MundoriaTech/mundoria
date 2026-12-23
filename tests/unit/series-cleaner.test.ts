import assert from "node:assert/strict";
import test from "node:test";

import { pinSeriesCleanerOnAccept, shouldPinSeriesCleaner } from "../../lib/bookings/series-cleaner";

const firstVisit = { is_recurring: true, parent_booking_id: null, prefer_same_cleaner: true, preferred_cleaner_id: null };

test("M03: only the first visit of a same-cleaner plan with no chosen cleaner pins the plan", () => {
  assert.equal(shouldPinSeriesCleaner(firstVisit), true);
  assert.equal(shouldPinSeriesCleaner({ ...firstVisit, parent_booking_id: "parent" }), false, "a later visit covered by someone else");
  assert.equal(shouldPinSeriesCleaner({ ...firstVisit, prefer_same_cleaner: false }), false);
  assert.equal(shouldPinSeriesCleaner({ ...firstVisit, preferred_cleaner_id: "chosen" }), false, "the customer's own choice stays");
  assert.equal(shouldPinSeriesCleaner({ ...firstVisit, is_recurring: false }), false);
  assert.equal(shouldPinSeriesCleaner(null), false);
});

type Row = Record<string, unknown>;

/** Just enough of the Supabase query builder for this flow. */
function fakeAdmin(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let op: { kind: "select" | "update" | "delete"; values?: Row } = { kind: "select" };
    const rows = () => (tables[table] ?? []).filter((row) => filters.every((f) => f(row)));
    const run = () => {
      const hit = rows();
      if (op.kind === "update") hit.forEach((row) => Object.assign(row, op.values));
      if (op.kind === "delete") tables[table] = (tables[table] ?? []).filter((row) => !hit.includes(row));
      return hit.map((row) => ({ ...row })); // Copies, like a real response.
    };
    const builder = {
      select: () => builder,
      update: (values: Row) => ((op = { kind: "update", values }), builder),
      delete: () => ((op = { kind: "delete" }), builder),
      eq: (key: string, value: unknown) => (filters.push((row) => row[key] === value), builder),
      is: (key: string, value: unknown) => (filters.push((row) => (row[key] ?? null) === value), builder),
      in: (key: string, values: unknown[]) => (filters.push((row) => values.includes(row[key])), builder),
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (value: { data: Row[]; error: null }) => unknown) => resolve({ data: run(), error: null }),
    };
    return builder;
  };
  return { from } as never;
}

test("M03: accepting the first visit pins the plan and frees later visits offered to others", async () => {
  const tables: Record<string, Row[]> = {
    bookings: [
      { id: "p", ...firstVisit, cleaner_id: "anna", status: "confirmed" },
      { id: "c1", parent_booking_id: "p", preferred_cleaner_id: null, cleaner_id: "ben", status: "matched" },
      { id: "c2", parent_booking_id: "p", preferred_cleaner_id: null, cleaner_id: "cara", status: "confirmed" },
      { id: "c3", parent_booking_id: "p", preferred_cleaner_id: null, cleaner_id: "anna", status: "matched" },
    ],
    cleaner_job_responses: [
      { booking_id: "c1", cleaner_id: "ben", responded_at: null },
      { booking_id: "c3", cleaner_id: "anna", responded_at: null },
    ],
  };
  await pinSeriesCleanerOnAccept("p", "anna", fakeAdmin(tables));
  const byId = Object.fromEntries(tables.bookings.map((row) => [row.id, row]));

  assert.equal(byId.p.preferred_cleaner_id, "anna", "later visits the series adds copy the plan's cleaner");
  assert.equal(byId.c1.preferred_cleaner_id, "anna");
  assert.equal(byId.c1.cleaner_id, null, "Ben's unaccepted offer is withdrawn so Anna is offered it");
  assert.equal(byId.c1.status, "pending_match");
  assert.deepEqual(tables.cleaner_job_responses.map((row) => row.booking_id), ["c3"], "withdrawn offer never counts against Ben");
  assert.equal(byId.c2.cleaner_id, "cara", "a visit Cara already accepted is left alone");
  assert.equal(byId.c2.preferred_cleaner_id, null);
  assert.equal(byId.c3.cleaner_id, "anna");
});

test("M03: a cleaner covering a later visit never changes the plan", async () => {
  const tables: Record<string, Row[]> = {
    bookings: [
      { id: "c1", is_recurring: true, parent_booking_id: "p", prefer_same_cleaner: true, preferred_cleaner_id: null, status: "matched" },
      { id: "c2", parent_booking_id: "c1", preferred_cleaner_id: null, cleaner_id: null, status: "pending_match" },
    ],
  };
  assert.deepEqual(await pinSeriesCleanerOnAccept("c1", "dan", fakeAdmin(tables)), []);
  assert.equal(tables.bookings[0].preferred_cleaner_id, null);
});
