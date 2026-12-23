// Ranking shared by the live matcher and the replace-cleaner panel.
//
// Audit M02: a cleaner the customer asked for on this booking
// (bookings.preferred_cleaner_id) outranks a cleaner who is only one of their
// saved favourites. Favourites still outrank everyone else.

export interface RankableCandidate {
  /** The customer asked for this cleaner on this booking. */
  requested?: boolean;
  /** Requested on this booking or one of the customer's favourites. */
  preferred: boolean;
  reliability: number;
  rankPenalty: number;
  routeMinutes?: number | null;
  distance: number;
}

/** 2 = asked for on this booking, 1 = favourite, 0 = neither. */
export function preferenceRank(candidate: Pick<RankableCandidate, "requested" | "preferred">) {
  if (candidate.requested) return 2;
  return candidate.preferred ? 1 : 0;
}

export function compareCandidates(left: RankableCandidate, right: RankableCandidate) {
  return (
    preferenceRank(right) - preferenceRank(left) ||
    right.reliability - right.rankPenalty - (left.reliability - left.rankPenalty) ||
    (left.routeMinutes ?? Number.POSITIVE_INFINITY) -
      (right.routeMinutes ?? Number.POSITIVE_INFINITY) ||
    left.distance - right.distance
  );
}

/** The score recorded in matching_decisions and shown in the admin panel. */
export function candidateScore(candidate: RankableCandidate) {
  return (
    preferenceRank(candidate) * 10_000 +
    candidate.reliability * 10 -
    candidate.rankPenalty * 10 -
    (Number.isFinite(candidate.distance) ? candidate.distance / 100 : 10_000)
  );
}
