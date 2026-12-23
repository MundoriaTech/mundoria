// Audit M06: who may take a secondary place on a multi-cleaner job. Every
// check here must pass; the database repeats the safety and capacity parts.

export const TEAM_CLAIM_STATES = ["matched", "awaiting_payment", "confirmed"];
export const APPROVED_CLEANER_STATES = ["certified", "active"];

export interface TeamClaimFacts {
  alreadyOnTeam: boolean;
  booking: {
    allocated_cleaners: number | null;
    cleaner_id: string | null;
    matching_paused_at: string | null;
    status: string;
  } | null;
  cleaner: {
    dbs_verified: boolean | null;
    role: string | null;
    status: string | null;
  } | null;
  cleanerId: string;
  /** The matching engine finds them eligible for this visit right now. */
  eligibleNow: boolean;
  /** They were invited to a place on this job. */
  invited: boolean;
  secondaryCount: number;
}

/** The reason the claim is refused, or null when it may go ahead. */
export function teamClaimBlock(facts: TeamClaimFacts): string | null {
  const { booking, cleaner } = facts;
  if (
    !cleaner ||
    cleaner.role !== "cleaner" ||
    !APPROVED_CLEANER_STATES.includes(String(cleaner.status)) ||
    !cleaner.dbs_verified
  ) {
    return "Only approved cleaners can join a team.";
  }
  if (!booking) return "Booking not found.";
  if (!booking.cleaner_id) return "Primary cleaner is not assigned yet.";
  if (booking.cleaner_id === facts.cleanerId) return "You are already the primary cleaner.";
  if (!TEAM_CLAIM_STATES.includes(booking.status) || booking.matching_paused_at) {
    return "This job is no longer available.";
  }
  const openSlots = Math.max(0, Number(booking.allocated_cleaners ?? 1) - 1);
  if (openSlots <= 0) return "This job does not need a team.";
  if (facts.alreadyOnTeam) return "You are already on this team.";
  if (!facts.invited) return "This team place wasn't offered to you.";
  if (facts.secondaryCount >= openSlots) return "All team slots are already filled.";
  if (!facts.eligibleNow) {
    return "You can't take this job right now. Check your availability, working area and documents.";
  }
  return null;
}
