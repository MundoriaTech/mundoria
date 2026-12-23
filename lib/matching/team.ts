import { alertAdmins } from "@/lib/notifications/admin";
import {
  createInAppNotification,
  sendPushNotification,
} from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatMoney } from "@/lib/customer/services";
import { teamClaimBlock, type TeamClaimFacts } from "@/lib/matching/team-claim";

/** After primary match, persist primary on the team and invite secondaries. */
export async function offerTeamSlots({
  allocatedCleaners,
  bookingId,
  primaryCleanerId,
  rankedCleanerIds,
  sharePence,
}: {
  allocatedCleaners: number;
  bookingId: string;
  primaryCleanerId: string;
  rankedCleanerIds: string[];
  sharePence: number;
}) {
  const openSlots = Math.max(0, allocatedCleaners - 1);
  if (openSlots <= 0) return { offered: 0, openSlots: 0 };

  const admin = createAdminClient();

  await admin.from("booking_team_members").upsert(
    {
      booking_id: bookingId,
      cleaner_id: primaryCleanerId,
      role: "primary",
    },
    { onConflict: "booking_id,cleaner_id" },
  );

  const { count: filled } = await admin
    .from("booking_team_members")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .eq("role", "secondary");

  const stillOpen = Math.max(0, openSlots - (filled ?? 0));
  if (stillOpen <= 0) return { offered: 0, openSlots: 0 };

  const inviteCount = Math.min(stillOpen * 3, 8);
  const candidates = rankedCleanerIds
    .filter((id) => id !== primaryCleanerId)
    .slice(0, inviteCount);

  for (const cleanerId of candidates) {
    await admin.from("matching_decisions").insert({
      booking_id: bookingId,
      cleaner_id: cleanerId,
      decision: "team_offered",
      reasons: {
        offer_type: "secondary",
        open_slots: stillOpen,
        share_pence: sharePence,
      },
      score: sharePence,
    });

    await createInAppNotification(
      cleanerId,
      "job",
      "Team office job available",
      `Claim a secondary slot · about ${formatMoney(sharePence)} share.`,
      { booking_id: bookingId, offer_type: "secondary" },
    );
    await sendPushNotification(
      cleanerId,
      "Team office job",
      `Secondary slot open, about ${formatMoney(sharePence)}.`,
      { booking_id: bookingId },
    );
  }

  await alertAdmins(
    "multi_cleaner_job",
    "An office job still needs more cleaners",
    `The first cleaner is assigned. This visit still needs ${stillOpen} more cleaner${stillOpen === 1 ? "" : "s"}.`,
    {
      booking_id: bookingId,
      "Still needed": stillOpen,
    },
  );

  return { offered: candidates.length, openSlots: stillOpen };
}

export async function claimTeamSlot({
  bookingId,
  cleanerId,
}: {
  bookingId: string;
  cleanerId: string;
}) {
  const admin = createAdminClient();
  const [
    { data: booking },
    { data: profile },
    { data: existing },
    { count: secondaryCount },
    { data: invites },
  ] = await Promise.all([
    admin
      .from("bookings")
      .select("id,cleaner_id,allocated_cleaners,amount_cleaner,status,matching_paused_at")
      .eq("id", bookingId)
      .maybeSingle(),
    admin
      .from("profiles")
      .select("role,cleaner_profiles!cleaner_profiles_id_fkey(status,dbs_verified)")
      .eq("id", cleanerId)
      .maybeSingle(),
    admin
      .from("booking_team_members")
      .select("id")
      .eq("booking_id", bookingId)
      .eq("cleaner_id", cleanerId)
      .maybeSingle(),
    admin
      .from("booking_team_members")
      .select("id", { count: "exact", head: true })
      .eq("booking_id", bookingId)
      .eq("role", "secondary"),
    admin
      .from("matching_decisions")
      .select("id")
      .eq("booking_id", bookingId)
      .eq("cleaner_id", cleanerId)
      .eq("decision", "team_offered")
      .limit(1),
  ]);
  const cleanerRow = Array.isArray(profile?.cleaner_profiles)
    ? profile?.cleaner_profiles[0]
    : profile?.cleaner_profiles;
  const facts: TeamClaimFacts = {
    alreadyOnTeam: Boolean(existing),
    booking: booking
      ? {
          allocated_cleaners: booking.allocated_cleaners as number | null,
          cleaner_id: booking.cleaner_id as string | null,
          matching_paused_at: booking.matching_paused_at as string | null,
          status: String(booking.status),
        }
      : null,
    cleaner: profile
      ? {
          dbs_verified: (cleanerRow as { dbs_verified?: boolean } | null)?.dbs_verified ?? null,
          role: profile.role as string | null,
          status: (cleanerRow as { status?: string } | null)?.status ?? null,
        }
      : null,
    cleanerId,
    // Checked last (it is the slow part) and only once the rest pass.
    eligibleNow: true,
    invited: Boolean(invites?.length),
    secondaryCount: secondaryCount ?? 0,
  };
  const early = teamClaimBlock(facts);
  if (early) throw new Error(early);

  // The same eligibility the matching engine uses for any offer: blocked
  // pairs, absence, clashes and travel time, availability, documents, area.
  const { runMatchingEngine } = await import("@/lib/matching/engine");
  const check = await runMatchingEngine(bookingId, { dryRun: true });
  const eligibleNow = (check.considered ?? []).some(
    (row) => row.cleanerId === cleanerId && row.eligible,
  );
  const blocked = teamClaimBlock({ ...facts, eligibleNow });
  if (blocked) throw new Error(blocked);

  // Ensure primary row exists
  await admin.from("booking_team_members").upsert(
    {
      booking_id: bookingId,
      cleaner_id: booking!.cleaner_id,
      role: "primary",
    },
    { onConflict: "booking_id,cleaner_id" },
  );

  // The database locks the booking and refuses the insert if the last place
  // was just taken, so two claims at once can't both get in.
  const { error } = await admin.from("booking_team_members").insert({
    booking_id: bookingId,
    cleaner_id: cleanerId,
    role: "secondary",
  });
  if (error) {
    if (error.code === "23505") throw new Error("You are already on this team.");
    throw new Error(error.message);
  }

  await admin.from("matching_decisions").insert({
    booking_id: bookingId,
    cleaner_id: cleanerId,
    decision: "team_claimed",
    reasons: { offer_type: "secondary" },
  });

  const { count: teamCount } = await admin
    .from("booking_team_members")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId);
  const share = Math.floor(
    Number(booking!.amount_cleaner ?? 0) / Math.max(1, teamCount ?? 2),
  );

  return { role: "secondary" as const, sharePence: share, success: true };
}

export async function openTeamSlotCount(bookingId: string): Promise<number> {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("allocated_cleaners")
    .eq("id", bookingId)
    .single();
  const allocated = Number(booking?.allocated_cleaners ?? 1);
  if (allocated <= 1) return 0;
  const { count } = await admin
    .from("booking_team_members")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .eq("role", "secondary");
  return Math.max(0, allocated - 1 - (count ?? 0));
}
