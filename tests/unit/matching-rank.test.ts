import assert from "node:assert/strict";
import test from "node:test";

import { candidateScore, compareCandidates, preferenceRank } from "../../lib/matching/rank";

const base = { distance: 1000, preferred: false, rankPenalty: 0, reliability: 100, routeMinutes: 10 };

test("M02: the cleaner asked for on the booking beats a favourite", () => {
  const favourite = { ...base, distance: 200, preferred: true, routeMinutes: 2 };
  const requested = { ...base, distance: 9000, preferred: true, reliability: 50, requested: true, routeMinutes: 40 };
  const ranked = [favourite, requested].sort(compareCandidates);
  assert.equal(ranked[0], requested);
  assert.ok(candidateScore(requested) > candidateScore(favourite));
});

test("M02: favourites still beat everyone else, and ties fall back to reliability then travel", () => {
  const stranger = { ...base, distance: 100, reliability: 100 };
  const favourite = { ...base, preferred: true, reliability: 60 };
  assert.equal([stranger, favourite].sort(compareCandidates)[0], favourite);
  assert.equal(preferenceRank(stranger), 0);
  assert.equal(preferenceRank(favourite), 1);
  assert.equal(preferenceRank({ preferred: true, requested: true }), 2);

  const near = { ...base, routeMinutes: 5 };
  const far = { ...base, routeMinutes: 25 };
  assert.equal([far, near].sort(compareCandidates)[0], near);
});
