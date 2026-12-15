import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanerSettlementSnapshot } from "../../lib/finance-docs/cleaner-view";

const base = {
  details: [["Statement date", "11 December 2026"], ["Booking reference", "MUN-X"], ["Customer invoice", "INV-26-000002"]] as Array<[string, string]>,
  meta: { kind: "settlement" as const, supplyModel: "agent" as const, vatActive: false, vatRatePercent: 20 },
  notes: [],
  parties: [],
  title: "Settlement statement",
  totals: [{ amountPence: 11700, label: "Your earnings for this booking", strong: true }],
};

test("older statements lose the customer price and commission", () => {
  const view = cleanerSettlementSnapshot({
    ...base,
    lines: [
      { amountPence: 24994, label: "Customer paid for this booking" },
      { amountPence: -13294, label: "Mundoria commission (PLT-26-000001)" },
    ],
  }, 11700);
  assert.deepEqual(view.lines, [{ amountPence: 11700, label: "Your pay for this booking" }]);
  assert.equal(view.details.some(([label]) => label === "Customer invoice"), false);
  assert.equal(JSON.stringify(view).includes("24994"), false);
  assert.equal(/commission/i.test(JSON.stringify(view)), false);
});

test("pay-only statements are left as they are", () => {
  const lines = [{ amountPence: 2600, label: "Your pay for the visit" }];
  assert.deepEqual(cleanerSettlementSnapshot({ ...base, lines }, 2600).lines, lines);
});
