import assert from "node:assert/strict";
import { test } from "node:test";

import { authErrorReason } from "../../lib/analytics/booking-auth-events";
import { summariseBookingAuth } from "../../lib/admin/booking-auth-funnel";

const row = (session_id: string, event: string, detail: Record<string, unknown> = {}) => ({ detail, event, session_id });

test("splits people at the sign-in step into left / tried and failed / got in", () => {
  const funnel = summariseBookingAuth(
    [
      row("aaaaaaaa1", "gate_view"),
      row("bbbbbbbb2", "gate_view"),
      row("bbbbbbbb2", "signin_submit"),
      row("bbbbbbbb2", "signin_error", { reason: "wrong_password" }),
      row("cccccccc3", "gate_view"),
      row("cccccccc3", "signup_submit"),
      row("cccccccc3", "signup_success"),
      row("dddddddd4", "checkout_return", { restored: "none" }),
    ],
    14,
  );
  assert.equal(funnel.reached, 3);
  assert.equal(funnel.leftWithoutTrying, 1);
  assert.equal(funnel.triedAndFailed, 1);
  assert.equal(funnel.succeeded, 1);
  assert.deepEqual(funnel.errors, [{ count: 1, reason: "wrong_password" }]);
  assert.deepEqual(funnel.returns, { full: 0, none: 1, partial: 0 });
});

test("error messages become short, non-identifying reasons", () => {
  assert.equal(authErrorReason("Invalid login credentials"), "wrong_password");
  assert.equal(authErrorReason("Email not confirmed"), "email_not_confirmed");
  assert.equal(authErrorReason("TypeError: Failed to fetch"), "network");
  assert.equal(authErrorReason("Something odd for jane@example.com"), "other");
});
