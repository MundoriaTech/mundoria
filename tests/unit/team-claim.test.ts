import assert from "node:assert/strict";
import test from "node:test";

import { teamClaimBlock, type TeamClaimFacts } from "../../lib/matching/team-claim";

const ok = (over: Partial<TeamClaimFacts> = {}): TeamClaimFacts => ({
  alreadyOnTeam: false,
  booking: { allocated_cleaners: 2, cleaner_id: "primary", matching_paused_at: null, status: "confirmed" },
  cleaner: { dbs_verified: true, role: "cleaner", status: "active" },
  cleanerId: "me",
  eligibleNow: true,
  invited: true,
  secondaryCount: 0,
  ...over,
});

test("M06: an invited, approved, eligible cleaner can take an open place", () => {
  assert.equal(teamClaimBlock(ok()), null);
});

test("M06: customers, unapproved or un-checked cleaners are refused", () => {
  assert.match(String(teamClaimBlock(ok({ cleaner: { dbs_verified: true, role: "customer", status: null } }))), /approved/);
  assert.match(String(teamClaimBlock(ok({ cleaner: { dbs_verified: true, role: "cleaner", status: "applicant" } }))), /approved/);
  assert.match(String(teamClaimBlock(ok({ cleaner: { dbs_verified: false, role: "cleaner", status: "active" } }))), /approved/);
  assert.match(String(teamClaimBlock(ok({ cleaner: null }))), /approved/);
});

test("M06: a place must have been offered to you", () => {
  assert.match(String(teamClaimBlock(ok({ invited: false }))), /offered/);
});

test("M06: clashes, blocks, absence or documents (engine says not eligible) refuse the claim", () => {
  assert.match(String(teamClaimBlock(ok({ eligibleNow: false }))), /can't take/);
});

test("M06: full, paused, cancelled or finished jobs take no one", () => {
  assert.match(String(teamClaimBlock(ok({ secondaryCount: 1 }))), /filled/);
  for (const status of ["cancelled", "completed", "in_progress", "pending_match", "no_show"]) {
    assert.match(String(teamClaimBlock(ok({ booking: { ...ok().booking!, status } }))), /no longer/);
  }
  assert.match(
    String(teamClaimBlock(ok({ booking: { ...ok().booking!, matching_paused_at: "2026-12-23T10:00:00Z" } }))),
    /no longer/,
  );
});

test("M06: the primary, existing members and single-cleaner jobs are refused", () => {
  assert.match(String(teamClaimBlock(ok({ cleanerId: "primary" }))), /primary/);
  assert.match(String(teamClaimBlock(ok({ alreadyOnTeam: true }))), /already on/);
  assert.match(String(teamClaimBlock(ok({ booking: { ...ok().booking!, allocated_cleaners: 1 } }))), /does not need/);
});
