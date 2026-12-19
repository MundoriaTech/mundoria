import assert from "node:assert/strict";
import test from "node:test";

import {
  bookedHoursFor,
  customerLengthChanges,
  freeHoursOf,
  onSiteHoursFor,
} from "../../lib/bookings/booked-hours";

test("2 booked hours with the free hour is 3 h on site, and shows as 2 booked", () => {
  const free = freeHoursOf(1);
  assert.equal(onSiteHoursFor(2, free), 3);
  assert.equal(bookedHoursFor(3, free), 2);
});

test("keeping 2 booked hours on a free-hour visit changes nothing (19 Dec bug)", () => {
  const stored = 3;
  const free = freeHoursOf(1);
  assert.equal(onSiteHoursFor(bookedHoursFor(stored, free), free), stored);
});

test("visits without the free hour are unchanged", () => {
  assert.equal(freeHoursOf(0), 0);
  assert.equal(freeHoursOf(null), 0);
  assert.equal(bookedHoursFor(2.5, 0), 2.5);
  assert.equal(onSiteHoursFor(2.5, 0), 2.5);
});

test("customers see a length change in booked hours", () => {
  const rows = [
    { field: "Length", from: "3 h", to: "4.5 h" },
    { field: "Price", from: "£46.25", to: "£75.00" },
  ];
  assert.deepEqual(customerLengthChanges(rows, 1), [
    { field: "Hours booked", from: "2 h", to: "3.5 h" },
    { field: "Price", from: "£46.25", to: "£75.00" },
  ]);
  assert.deepEqual(customerLengthChanges(rows, 0), rows);
});
