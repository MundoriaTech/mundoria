import { addMinutes } from "date-fns";
import type { SupabaseClient } from "@supabase/supabase-js";

import { bookingServiceName } from "@/lib/customer/services";
import {
  loadMatchingTravelBufferMinutes,
  scheduleClash,
} from "@/lib/matching/schedule-conflict";

/**
 * Mandatory eligibility for a hand-picked (admin) assignment.
 *
 * runMatchingEngine quietly drops ineligible cleaners, but the admin Assign
 * action used to trust the picker — so a suspended cleaner, or one with an
 * expired DBS, insurance or right-to-work, could be assigned by hand. This
 * check mirrors the engine's hard rules (lib/matching/engine.ts) for one
 * cleaner and one booking, and explains every block in plain language.
 *
 * Ranking factors (distance, reliability score, transport/equipment) are
 * deliberately NOT checked: an admin may judge a longer trip acceptable, and
 * the cleaner still has to accept the offer. Keep the gates below in step
 * with the engine.
 */

const TIER_RANK: Record<string, number> = {
  bronze: 0,
  elite: 3,
  gold: 2,
  rose_gold: 3,
  silver: 1,
};

// Minimum cleaner tier per service, as gated in the matching engine.
const SERVICE_TIER_GATES: Record<string, string> = {
  airbnb_turnover: "silver",
  bereavement_support: "silver",
  communal_area: "silver",
  deep_clean: "silver",
  educational_facility: "silver",
  end_of_tenancy: "gold",
  holiday_let: "silver",
  hospital_discharge: "gold",
  illness_recovery: "gold",
  move_in: "gold",
  move_out: "gold",
  post_construction: "gold",
  post_injury: "gold",
  postpartum: "gold",
  pregnancy_support: "silver",
  same_day: "silver",
  serviced_accommodation: "silver",
};

// Specialist work needs an approved skills assessment when ops flagged the
// cleaner for specialist review. Same list as the matching engine.
const SPECIALIST_SERVICE_TYPES = new Set([
  "end_of_tenancy",
  "move_in",
  "move_out",
  "hospital_discharge",
  "illness_recovery",
  "post_injury",
  "postpartum",
  "bereavement_support",
  "post_construction",
]);

export type AssignmentBlocker = {
  message: string;
  /**
   * "always" — no booking can take this cleaner right now (compliance).
   * "visit" — this date/time specifically doesn't work.
   */
  scope: "always" | "visit";
};

export type AssignmentCheck = {
  blockers: AssignmentBlocker[];
  cleanerName: string | null;
};

type BookingSlot = {
  estimated_duration_hours?: number | null;
  id: string;
  scheduled_date: string;
  scheduled_start_time: string;
  service_type: string;
};

const ACTIVE_STATUSES = new Set(["certified", "active"]);

function tierLabel(tier: string) {
  return tier.replace("_", " ");
}

export async function checkManualAssignment(
  admin: SupabaseClient,
  booking: BookingSlot,
  cleanerId: string,
): Promise<AssignmentCheck> {
  const blockers: AssignmentBlocker[] = [];
  const today = new Date().toISOString().slice(0, 10);

  const { data: profile } = await admin
    .from("profiles")
    .select(
      "id,full_name,role,cleaner_profiles!cleaner_profiles_id_fkey!inner(status,dbs_verified,insurance_status,insurance_expiry_date,right_to_work_status,right_to_work_expires_on,specialist_review_required,skills_assessment_status,tier)",
    )
    .eq("id", cleanerId)
    .maybeSingle();

  const cleanerProfile = Array.isArray(profile?.cleaner_profiles)
    ? profile.cleaner_profiles[0]
    : profile?.cleaner_profiles;

  if (!profile || profile.role !== "cleaner" || !cleanerProfile) {
    return {
      blockers: [{ message: "isn't a cleaner account", scope: "always" }],
      cleanerName: (profile?.full_name as string | null) ?? null,
    };
  }
  const cleanerName = (profile.full_name as string | null) ?? null;

  // Blocked pairs can never be assigned by hand either (ADM-06.02).
  const { data: bookingRow } = await admin
    .from("bookings")
    .select("customer_id")
    .eq("id", booking.id)
    .maybeSingle();
  if (bookingRow?.customer_id) {
    const { data: blocked } = await admin
      .from("blocked_pairs")
      .select("customer_id")
      .eq("customer_id", bookingRow.customer_id)
      .eq("cleaner_id", cleanerId)
      .maybeSingle();
    if (blocked) {
      blockers.push({
        message: "is blocked for this customer",
        scope: "always",
      });
    }
  }

  const status = String(cleanerProfile.status ?? "");
  if (!ACTIVE_STATUSES.has(status)) {
    blockers.push({
      message:
        status === "suspended"
          ? "is suspended"
          : status === "removed"
            ? "has been removed from the platform"
            : `isn't approved for work yet (currently “${status.replaceAll("_", " ")}”)`,
      scope: "always",
    });
  }
  if (!cleanerProfile.dbs_verified) {
    blockers.push({ message: "DBS check isn't verified", scope: "always" });
  }
  if (
    cleanerProfile.insurance_status === "expired" ||
    (cleanerProfile.insurance_expiry_date &&
      String(cleanerProfile.insurance_expiry_date) < today)
  ) {
    blockers.push({ message: "insurance has expired", scope: "always" });
  } else if (
    cleanerProfile.insurance_expiry_date &&
    String(cleanerProfile.insurance_expiry_date) < booking.scheduled_date
  ) {
    blockers.push({
      message: `insurance expires on ${cleanerProfile.insurance_expiry_date}, before this visit`,
      scope: "visit",
    });
  }
  if (
    cleanerProfile.right_to_work_status === "expired" ||
    (cleanerProfile.right_to_work_expires_on &&
      String(cleanerProfile.right_to_work_expires_on) < today)
  ) {
    blockers.push({ message: "right-to-work evidence has expired", scope: "always" });
  } else if (
    cleanerProfile.right_to_work_expires_on &&
    String(cleanerProfile.right_to_work_expires_on) < booking.scheduled_date
  ) {
    blockers.push({
      message: `right-to-work expires on ${cleanerProfile.right_to_work_expires_on}, before this visit`,
      scope: "visit",
    });
  }

  const gate = SERVICE_TIER_GATES[booking.service_type];
  const tier = String(cleanerProfile.tier ?? "bronze");
  if (gate && (TIER_RANK[tier] ?? 0) < (TIER_RANK[gate] ?? 0)) {
    blockers.push({
      message: `this service needs a ${tierLabel(gate)} tier cleaner or above (currently ${tierLabel(tier)})`,
      scope: "always",
    });
  }
  if (
    SPECIALIST_SERVICE_TYPES.has(booking.service_type) &&
    cleanerProfile.specialist_review_required === true &&
    cleanerProfile.skills_assessment_status !== "approved"
  ) {
    blockers.push({
      message: "hasn't passed the skills assessment for this specialist service",
      scope: "always",
    });
  }

  const [
    { data: services },
    { data: absences },
    { data: availability },
    { data: dayBookings },
    travelBufferMinutes,
  ] = await Promise.all([
    admin
      .from("cleaner_services")
      .select("id")
      .eq("cleaner_id", cleanerId)
      .eq("service_type", booking.service_type)
      .eq("is_active", true)
      .limit(1),
    admin
      .from("cleaner_absences")
      .select("id")
      .eq("cleaner_id", cleanerId)
      .lte("starts_on", booking.scheduled_date)
      .gte("ends_on", booking.scheduled_date)
      .limit(1),
    admin
      .from("cleaner_availability")
      .select("start_time,end_time")
      .eq("cleaner_id", cleanerId)
      .eq("day_of_week", new Date(`${booking.scheduled_date}T12:00:00`).getDay())
      .eq("is_available", true),
    admin
      .from("bookings")
      .select("scheduled_date,scheduled_start_time,estimated_duration_hours")
      .eq("scheduled_date", booking.scheduled_date)
      .eq("cleaner_id", cleanerId)
      .neq("id", booking.id)
      .not("status", "in", '("cancelled","no_show")'),
    loadMatchingTravelBufferMinutes(admin),
  ]);

  if (!(services ?? []).length) {
    blockers.push({
      message: `doesn't offer ${bookingServiceName({ service_type: booking.service_type }).toLowerCase()}`,
      scope: "always",
    });
  }
  if ((absences ?? []).length) {
    blockers.push({ message: "is on leave on this date", scope: "visit" });
  }

  const bookingStart = new Date(`${booking.scheduled_date}T${booking.scheduled_start_time}`);
  const bookingEnd = addMinutes(bookingStart, Number(booking.estimated_duration_hours ?? 2) * 60);
  const slotAvailable = (availability ?? []).some((slot) => {
    const slotStart = new Date(`${booking.scheduled_date}T${slot.start_time}`);
    const slotEnd = new Date(`${booking.scheduled_date}T${slot.end_time}`);
    return bookingStart >= slotStart && bookingEnd <= slotEnd;
  });
  if (!slotAvailable) {
    blockers.push({
      message: "isn't available at this time — it's outside their working hours",
      scope: "visit",
    });
  }
  let conflictKind: "buffer" | "overlap" | null = null;
  let conflictGapMinutes: number | null = null;
  for (const existing of dayBookings ?? []) {
    const start = new Date(
      `${existing.scheduled_date}T${existing.scheduled_start_time}`,
    );
    const end = addMinutes(
      start,
      Number(existing.estimated_duration_hours ?? 2) * 60,
    );
    const clash = scheduleClash(
      { end: bookingEnd, start: bookingStart },
      { end, start },
      travelBufferMinutes,
    );
    if (!clash) continue;
    conflictKind = clash.kind;
    conflictGapMinutes = clash.kind === "buffer" ? clash.minutesApart : null;
    break;
  }
  if (conflictKind === "overlap") {
    blockers.push({
      message: "already has a booking that overlaps this time",
      scope: "visit",
    });
  } else if (conflictKind === "buffer") {
    blockers.push({
      message: `needs at least ${travelBufferMinutes} minutes between jobs (only ${conflictGapMinutes ?? 0} minutes free)`,
      scope: "visit",
    });
  }

  return { blockers, cleanerName };
}
