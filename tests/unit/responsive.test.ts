import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasSoftKeyboard,
  pointInTriangle,
} from "../../lib/ui/viewport";
import { paymentRequestKey } from "../../lib/payments/request-key";

test("keyboard detection requires editing and distinguishes pinch zoom", () => {
  assert.equal(hasSoftKeyboard(844, 420, 1, true), true);
  assert.equal(hasSoftKeyboard(844, 422, 2, true), false);
  assert.equal(hasSoftKeyboard(844, 420, 1, false), false);
  assert.equal(hasSoftKeyboard(844, 780, 1, true), false);
});

test("safe triangle includes the diagonal route but rejects an unrelated pointer", () => {
  const origin = { x: 10, y: 20 },
    left = { x: 100, y: 80 },
    right = { x: 250, y: 80 };
  assert.equal(pointInTriangle({ x: 100, y: 60 }, origin, left, right), true);
  assert.equal(pointInTriangle({ x: 5, y: 80 }, origin, left, right), false);
  assert.equal(pointInTriangle(origin, origin, origin, origin), false);
});

test("payment retries have stable, bounded, private keys regardless of object key order", () => {
  const first = paymentRequestKey("setup", {
    user: "test-user",
    metadata: { amount: 1000, service: "home" },
  });
  assert.equal(
    first,
    paymentRequestKey("setup", {
      metadata: { service: "home", amount: 1000 },
      user: "test-user",
    }),
  );
  assert.ok(first.length < 255);
  assert.ok(!first.includes("test-user"));
});

test("a different amount, card, account, or late payload field cannot collide by truncation", () => {
  const base = {
    user: "test-user",
    amount: 1000,
    card: "pm_test",
    description: "x".repeat(500),
    tail: "a",
  };
  const key = paymentRequestKey("setup", base);
  for (const change of [
    { amount: 1001 },
    { card: "pm_other" },
    { user: "other" },
    { tail: "b" },
  ]) {
    assert.notEqual(key, paymentRequestKey("setup", { ...base, ...change }));
  }
  assert.notEqual(key, paymentRequestKey("refund", base));
});
