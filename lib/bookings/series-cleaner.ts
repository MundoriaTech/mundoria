import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// Audit M03: "same cleaner" plans follow the cleaner who ACCEPTED the first
// visit, not whoever was first offered it. The plan's own row keeps that
// cleaner as its preference, so visits the rolling series adds later inherit
// it too. A cleaner covering one later visit never changes the plan.

export interface SeriesPinBooking {
  is_recurring: boolean | null;
  parent_booking_id: string | null;
  prefer_same_cleaner: boolean | null;
  preferred_cleaner_id: string | null;
}

/** Only the first visit of a "same cleaner" plan with no cleaner chosen yet. */
export function shouldPinSeriesCleaner(booking: SeriesPinBooking | null) {
  return Boolean(
    booking &&
      booking.is_recurring &&
      !booking.parent_booking_id &&
      booking.prefer_same_cleaner &&
      !booking.preferred_cleaner_id,
  );
}

/** Later visits that haven't been accepted yet, and so can still move. */
const UNACCEPTED_STATUSES = ["pending_match", "matched"];

/**
 * Called when a cleaner accepts a visit. If it is the first visit of a
 * "same cleaner" plan, keep that cleaner for the plan and offer them the
 * later visits nobody has accepted yet. Returns the visits re-offered.
 */
export async function pinSeriesCleanerOnAccept(
  bookingId: string,
  cleanerId: string,
  admin: AdminClient = createAdminClient(),
) {
  const { data: booking } = await admin
    .from("bookings")
    .select("id,is_recurring,parent_booking_id,prefer_same_cleaner,preferred_cleaner_id")
    .eq("id", bookingId)
    .maybeSingle();
  if (!shouldPinSeriesCleaner(booking as SeriesPinBooking | null)) return [];

  await admin
    .from("bookings")
    .update({ preferred_cleaner_id: cleanerId })
    .eq("id", bookingId)
    .is("preferred_cleaner_id", null);

  const { data: later } = await admin
    .from("bookings")
    .select("id,cleaner_id,status,matching_paused_at")
    .eq("parent_booking_id", bookingId)
    .is("preferred_cleaner_id", null)
    .in("status", UNACCEPTED_STATUSES);
  const visits = later ?? [];
  if (!visits.length) return [];

  await admin
    .from("bookings")
    .update({ preferred_cleaner_id: cleanerId })
    .in(
      "id",
      visits.map((visit) => visit.id as string),
    );

  // Offered to someone else and not yet accepted: withdraw that offer and
  // match again, so the plan's cleaner is offered it first.
  const toRematch = visits.filter(
    (visit) => visit.cleaner_id !== cleanerId && !visit.matching_paused_at,
  );
  const { runMatchingEngine } = await import("@/lib/matching/engine");
  const rematched: string[] = [];
  for (const visit of toRematch) {
    const visitId = visit.id as string;
    if (visit.cleaner_id) {
      const { data: released } = await admin
        .from("bookings")
        .update({ cleaner_id: null, status: "pending_match" })
        .eq("id", visitId)
        .eq("status", "matched")
        .eq("cleaner_id", visit.cleaner_id as string)
        .select("id")
        .maybeSingle();
      if (!released) continue; // Accepted in the meantime: leave it alone.
      // Withdrawn by us, not missed by them: remove the offer so it
      // never counts against that cleaner's acceptance score.
      await admin
        .from("cleaner_job_responses")
        .delete()
        .eq("booking_id", visitId)
        .eq("cleaner_id", visit.cleaner_id as string)
        .is("responded_at", null);
    }
    try {
      await runMatchingEngine(visitId);
      rematched.push(visitId);
    } catch {
      // The visit stays in matching; the next run or an admin picks it up.
    }
  }
  return rematched;
}
