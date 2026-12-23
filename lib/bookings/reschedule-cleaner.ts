import { offerAdminAssignedJob } from "@/lib/matching/admin-offer";
import { runMatchingEngine } from "@/lib/matching/engine";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// When a customer moves a visit, the cleaner they already have keeps it if
// they can still do the new time. They get the same answer window as an admin
// assignment (up to 12 hours, ending an hour before the visit) instead of the
// 30 minutes a brand-new job gets. Only if they can't make it, decline, or let
// it lapse does the booking go to someone else.

export interface KeepCleanerInput {
  /** Cleaners the engine finds eligible for the booking at its new time. */
  eligibleCleanerIds: string[];
  previousCleanerId: string | null;
}

export function shouldKeepCleaner(input: KeepCleanerInput) {
  return Boolean(
    input.previousCleanerId &&
      input.eligibleCleanerIds.includes(input.previousCleanerId),
  );
}

/**
 * Called after the booking has its new date and time (status pending_match,
 * no cleaner). Returns true when the previous cleaner was kept and asked to
 * confirm; false when the caller should run normal matching.
 */
export async function keepCleanerAfterReschedule(
  admin: AdminClient,
  input: { bookingId: string; previousCleanerId: string | null; when: string },
) {
  if (!input.previousCleanerId) return false;
  const check = await runMatchingEngine(input.bookingId, { dryRun: true }).catch(
    () => null,
  );
  const eligibleCleanerIds = (check?.considered ?? [])
    .filter((row) => row.eligible)
    .map((row) => row.cleanerId);
  if (!shouldKeepCleaner({ eligibleCleanerIds, previousCleanerId: input.previousCleanerId })) {
    return false;
  }
  const { data: kept } = await admin
    .from("bookings")
    .update({ cleaner_id: input.previousCleanerId, status: "matched" })
    .eq("id", input.bookingId)
    .eq("status", "pending_match")
    .is("cleaner_id", null)
    .select("id")
    .maybeSingle();
  if (!kept) return false;
  await offerAdminAssignedJob(input.bookingId, input.previousCleanerId, {
    notice: {
      body: `Your customer moved their clean to ${input.when}. Please accept the new time in the app.`,
      title: "Please confirm a new time",
    },
  });
  return true;
}
