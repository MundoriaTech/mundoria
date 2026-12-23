import { addMinutes } from "date-fns";

import { requiresSpecialistAssessment } from "@/lib/matching/specialist-assessment";
import {
  loadMatchingTravelBufferMinutes,
  scheduleClash,
} from "@/lib/matching/schedule-conflict";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

// Audit M07: one set of rules for a cleaner taking a job, whichever way it
// reaches them (an offer from matching, an admin assignment, the open job
// board). Safety rules always apply, admin assignments included. A job taken
// straight from the board must also pass full matching (availability for the
// whole visit, working area, reliability).

export const APPROVED_CLEANER_STATES = ["certified", "active"];

export interface AssignmentCleaner {
  dbs_verified: boolean | null;
  right_to_work_expires_on: string | null;
  right_to_work_status: string | null;
  skills_assessment_status?: string | null;
  specialist_review_required?: boolean | null;
  status: string | null;
}

export interface AssignmentJob {
  estimated_duration_hours: number | string | null;
  id: string;
  scheduled_date: string;
  scheduled_start_time: string;
}

export interface AssignmentContext {
  absences: Array<{ ends_on: string; starts_on: string }>;
  blockedCustomerIds: Set<string>;
  cleaner: AssignmentCleaner | null;
  /** Their other live jobs (lead or team), today onwards. */
  jobs: AssignmentJob[];
  today: string;
  travelBufferMinutes: number;
}

export interface AssignmentBooking extends AssignmentJob {
  customer_id: string | null;
  service_type: string;
}

function interval(job: AssignmentJob) {
  const start = new Date(`${job.scheduled_date}T${String(job.scheduled_start_time).slice(0, 5)}:00`);
  return {
    end: addMinutes(start, Number(job.estimated_duration_hours ?? 2) * 60),
    start,
  };
}

/** The safety reason this cleaner can't take this job, or null. */
export function assignmentSafetyBlock(
  ctx: AssignmentContext,
  booking: AssignmentBooking,
): string | null {
  const cleaner = ctx.cleaner;
  if (
    !cleaner ||
    !APPROVED_CLEANER_STATES.includes(String(cleaner.status)) ||
    !cleaner.dbs_verified
  ) {
    return "Only approved, DBS-checked cleaners can take jobs.";
  }
  if (
    cleaner.right_to_work_status === "expired" ||
    (cleaner.right_to_work_expires_on && cleaner.right_to_work_expires_on < ctx.today)
  ) {
    return "Your right to work needs updating before you can take jobs.";
  }
  if (booking.customer_id && ctx.blockedCustomerIds.has(booking.customer_id)) {
    return "This job is no longer available.";
  }
  if (
    requiresSpecialistAssessment(booking.service_type, {
      skills_assessment_status: cleaner.skills_assessment_status ?? null,
      specialist_review_required: cleaner.specialist_review_required ?? null,
    })
  ) {
    return "This job needs a specialist assessment first.";
  }
  if (
    ctx.absences.some(
      (absence) =>
        absence.starts_on <= booking.scheduled_date && absence.ends_on >= booking.scheduled_date,
    )
  ) {
    return "You're marked as away on that day.";
  }
  const wanted = interval(booking);
  for (const job of ctx.jobs) {
    if (job.id === booking.id || job.scheduled_date !== booking.scheduled_date) continue;
    const clash = scheduleClash(wanted, interval(job), ctx.travelBufferMinutes);
    if (clash) {
      return clash.kind === "overlap"
        ? "You already have a job at that time."
        : "There isn't enough travel time between this and another of your jobs.";
    }
  }
  return null;
}

/** True when the whole visit, start to finish, sits inside one free slot. */
export function visitFitsAvailability(
  booking: AssignmentJob,
  slots: Array<{ day_of_week: number; end_time: string; start_time: string }>,
) {
  const day = new Date(`${booking.scheduled_date}T12:00:00`).getDay();
  const { end, start } = interval(booking);
  return slots.some((slot) => {
    if (slot.day_of_week !== day) return false;
    const slotStart = new Date(`${booking.scheduled_date}T${slot.start_time}`);
    const slotEnd = new Date(`${booking.scheduled_date}T${slot.end_time}`);
    return start >= slotStart && end <= slotEnd;
  });
}

const LIVE_JOB_EXCLUDED = '("cancelled","no_show","completed")';

/** Everything the safety rules need about one cleaner, loaded once. */
export async function loadAssignmentContext(
  admin: AdminClient,
  cleanerId: string,
): Promise<AssignmentContext> {
  const today = new Date().toISOString().slice(0, 10);
  const [cleaner, blocked, absences, ownJobs, teamRows, travelBufferMinutes] =
    await Promise.all([
      admin
        .from("cleaner_profiles")
        .select(
          "status,dbs_verified,right_to_work_status,right_to_work_expires_on,skills_assessment_status,specialist_review_required",
        )
        .eq("id", cleanerId)
        .maybeSingle(),
      admin.from("blocked_pairs").select("customer_id").eq("cleaner_id", cleanerId),
      admin
        .from("cleaner_absences")
        .select("starts_on,ends_on")
        .eq("cleaner_id", cleanerId)
        .gte("ends_on", today),
      admin
        .from("bookings")
        .select("id,scheduled_date,scheduled_start_time,estimated_duration_hours")
        .eq("cleaner_id", cleanerId)
        .gte("scheduled_date", today)
        .not("status", "in", LIVE_JOB_EXCLUDED),
      admin.from("booking_team_members").select("booking_id").eq("cleaner_id", cleanerId),
      loadMatchingTravelBufferMinutes(admin),
    ]);
  const teamIds = (teamRows.data ?? []).map((row) => row.booking_id as string);
  const teamJobs = teamIds.length
    ? (
        await admin
          .from("bookings")
          .select("id,scheduled_date,scheduled_start_time,estimated_duration_hours")
          .in("id", teamIds)
          .gte("scheduled_date", today)
          .not("status", "in", LIVE_JOB_EXCLUDED)
      ).data ?? []
    : [];
  const seen = new Set<string>();
  const jobs = [...(ownJobs.data ?? []), ...teamJobs].filter((job) => {
    if (seen.has(job.id as string)) return false;
    seen.add(job.id as string);
    return true;
  }) as AssignmentJob[];
  return {
    absences: (absences.data ?? []) as AssignmentContext["absences"],
    blockedCustomerIds: new Set(
      (blocked.data ?? []).map((row) => row.customer_id as string),
    ),
    cleaner: (cleaner.data as AssignmentCleaner | null) ?? null,
    jobs,
    today,
    travelBufferMinutes,
  };
}
