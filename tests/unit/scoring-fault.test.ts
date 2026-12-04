import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  faultBucketForCancellation,
  isCleanerAttributedCancel,
  tallyFaultBreakdown,
} from "@/lib/scoring/fault";

describe("faultBucketForCancellation", () => {
  it("maps platform systemic cancels", () => {
    assert.equal(faultBucketForCancellation({ type: "no_cleaner" }), "platform");
    assert.equal(faultBucketForCancellation({ type: "payment_failure" }), "platform");
    assert.equal(faultBucketForCancellation({ type: "no_replacement" }), "platform");
  });

  it("maps customer-driven cancels", () => {
    assert.equal(
      faultBucketForCancellation({ type: "customer_request" }),
      "customer",
    );
    assert.equal(
      faultBucketForCancellation({ type: "holiday_pause" }),
      "customer",
    );
  });

  it("treats initiator cleaner as cleaner fault", () => {
    assert.equal(
      faultBucketForCancellation({
        initiator: "cleaner",
        type: "admin_cancel",
      }),
      "cleaner",
    );
    assert.equal(
      isCleanerAttributedCancel({ initiator: "cleaner", type: "customer_request" }),
      true,
    );
  });

  it("leaves admin/safety unspecified until ops sets fault", () => {
    assert.equal(faultBucketForCancellation({ type: "admin_cancel" }), "unspecified");
    assert.equal(faultBucketForCancellation({ type: "safety_cancel" }), "unspecified");
    assert.equal(isCleanerAttributedCancel({ type: "admin_cancel" }), false);
  });

  it("tallies breakdowns", () => {
    const tally = tallyFaultBreakdown([
      { cancellation_type: "no_cleaner" },
      { cancellation_type: "customer_request" },
      { cancellation_initiator: "cleaner", cancellation_type: "admin_cancel" },
      { cancellation_type: null },
    ]);
    assert.deepEqual(tally, {
      cleaner: 1,
      customer: 1,
      platform: 1,
      unspecified: 1,
    });
  });
});
