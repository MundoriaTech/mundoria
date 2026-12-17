import assert from "node:assert/strict";
import test from "node:test";

import {
  accountDeletionCheck,
  deleteOwnCustomerAccount,
  type AccountDeletionDeps,
} from "../../lib/customer/delete-account";

const ID = "11111111-1111-4111-8111-111111111111";

type Profile = { role: string; closed_at: string | null; stripe_customer_id?: string | null };

/** Just enough of the Supabase query builder for this feature. */
function fakeAdmin(profile: Profile | null, unpaidCompleted = 0) {
  const calls: Array<{ table: string; op: string; value?: unknown }> = [];
  const from = (table: string) => {
    let op = "select";
    let value: unknown;
    const chain: Record<string, unknown> = {};
    for (const name of ["select", "eq", "in"]) chain[name] = () => chain;
    chain.delete = () => { op = "delete"; calls.push({ table, op }); return chain; };
    chain.insert = (row: unknown) => { op = "insert"; value = row; calls.push({ table, op, value }); return chain; };
    chain.maybeSingle = async () => ({ data: table === "profiles" ? profile : null, error: null });
    chain.then = (resolve: (v: unknown) => void) =>
      resolve({ data: null, count: table === "bookings" ? unpaidCompleted : 0, error: null, op, value });
    return chain;
  };
  return { admin: { from } as unknown as NonNullable<AccountDeletionDeps["admin"]>, calls };
}

function deps(profile: Profile | null, options: { live?: number; unpaid?: number } = {}) {
  const fake = fakeAdmin(profile, options.unpaid ?? 0);
  const anonymised: string[] = [];
  const stripeDeleted: string[] = [];
  const value: AccountDeletionDeps = {
    admin: fake.admin,
    anonymise: (async (input: { customerId: string }) => {
      anonymised.push(input.customerId);
      return { closedAt: "2026-12-17T20:00:00.000Z", previousEmail: "x", previousName: "y" };
    }) as unknown as AccountDeletionDeps["anonymise"],
    countLive: async () => options.live ?? 0,
    deleteStripeCustomer: async (id) => { stripeDeleted.push(id); },
  };
  return { anonymised, calls: fake.calls, stripeDeleted, value };
}

test("a customer with no open bookings or debts can delete their account", async () => {
  const d = deps({ role: "customer", closed_at: null, stripe_customer_id: "cus_123" });
  assert.deepEqual(await accountDeletionCheck(ID, d.value), { allowed: true });
  const result = await deleteOwnCustomerAccount(ID, d.value);
  assert.equal(result.closedAt, "2026-12-17T20:00:00.000Z");
  assert.deepEqual(d.anonymised, [ID]);
  assert.deepEqual(d.stripeDeleted, ["cus_123"]);
  assert.ok(d.calls.some((c) => c.table === "booking_drafts" && c.op === "delete"));
  assert.ok(d.calls.some((c) => c.table === "notifications" && c.op === "delete"));
});

test("upcoming or open bookings block deletion", async () => {
  const d = deps({ role: "customer", closed_at: null }, { live: 2 });
  const check = await accountDeletionCheck(ID, d.value);
  assert.equal(check.allowed, false);
  assert.match(check.allowed ? "" : check.reason, /2 upcoming or open bookings/);
  await assert.rejects(deleteOwnCustomerAccount(ID, d.value), /upcoming or open/);
  assert.deepEqual(d.anonymised, []);
});

test("a finished clean that is not paid yet blocks deletion", async () => {
  const d = deps({ role: "customer", closed_at: null }, { unpaid: 1 });
  const check = await accountDeletionCheck(ID, d.value);
  assert.equal(check.allowed, false);
  assert.match(check.allowed ? "" : check.reason, /waiting for payment/);
  assert.deepEqual(d.anonymised, []);
});

test("cleaners, admins and already-deleted accounts cannot use self-deletion", async () => {
  for (const profile of [
    { role: "cleaner", closed_at: null },
    { role: "admin", closed_at: null },
    { role: "customer", closed_at: "2026-12-01T00:00:00Z" },
    null,
  ]) {
    const d = deps(profile);
    assert.equal((await accountDeletionCheck(ID, d.value)).allowed, false);
    await assert.rejects(deleteOwnCustomerAccount(ID, d.value));
    assert.deepEqual(d.anonymised, []);
  }
});

test("a Stripe failure does not undo the deletion", async () => {
  const d = deps({ role: "customer", closed_at: null, stripe_customer_id: "cus_gone" });
  d.value.deleteStripeCustomer = async () => { throw new Error("No such customer"); };
  const result = await deleteOwnCustomerAccount(ID, d.value);
  assert.ok(result.closedAt);
  assert.deepEqual(d.anonymised, [ID]);
});
