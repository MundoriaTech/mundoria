import assert from "node:assert/strict";
import test from "node:test";

import { shouldKeepCleaner } from "../../lib/bookings/reschedule-cleaner";

test("a customer moving their visit keeps their cleaner when the cleaner is free then", () => {
  assert.equal(
    shouldKeepCleaner({ eligibleCleanerIds: ["lucy", "sam"], previousCleanerId: "lucy" }),
    true,
  );
});

test("a cleaner who can't do the new time is not kept", () => {
  assert.equal(
    shouldKeepCleaner({ eligibleCleanerIds: ["sam"], previousCleanerId: "lucy" }),
    false,
  );
});

test("a visit with no cleaner yet goes to normal matching", () => {
  assert.equal(shouldKeepCleaner({ eligibleCleanerIds: ["sam"], previousCleanerId: null }), false);
});
