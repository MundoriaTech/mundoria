import { hoursFromNow, BOOKING_MIN_LEAD_HOURS } from "@/lib/bookings/lead-time";
import { runMatchingEngine } from "@/lib/matching/engine";
import {
  createInAppNotification,
  sendPushNotification,
} from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";

/** Bookings still looking for a cleaner, where a new time can be suggested. */
const UNMATCHED = ["pending_match", "matched"];

function firstName(full: string | null | undefined) {
  return full?.trim().split(/\s+/)[0] || "Your cleaner";
}

/**
 * A cleaner offered this job can't make the requested time and suggests
 * another. Their offer for the original time counts as declined.
 */
export async function proposeTime({
  bookingId,
  cleanerId,
  date,
  note,
  time,
}: {
  bookingId: string;
  cleanerId: string;
  date: string;
  note?: string;
  time: string;
}) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,cleaner_id,status,scheduled_date,scheduled_start_time")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking || !UNMATCHED.includes(booking.status)) {
    throw new Error("This job is no longer looking for a cleaner.");
  }
  if (booking.cleaner_id && booking.cleaner_id !== cleanerId) {
    throw new Error("This job is no longer available.");
  }
  const { data: offer } = await admin
    .from("cleaner_job_responses")
    .select("booking_id,responded_at")
    .eq("booking_id", bookingId)
    .eq("cleaner_id", cleanerId)
    .maybeSingle();
  if (!offer) throw new Error("You can only suggest a time for a job offered to you.");
  if (hoursFromNow(date, time) < BOOKING_MIN_LEAD_HOURS) {
    throw new Error(`Suggest a time at least ${BOOKING_MIN_LEAD_HOURS} hours from now.`);
  }
  if (date === booking.scheduled_date && time === String(booking.scheduled_start_time).slice(0, 5)) {
    throw new Error("That's the time the customer asked for.");
  }

  await admin
    .from("booking_time_proposals")
    .update({ responded_at: new Date().toISOString(), status: "withdrawn" })
    .eq("booking_id", bookingId)
    .eq("status", "pending");
  const { data: proposal, error } = await admin
    .from("booking_time_proposals")
    .insert({
      booking_id: bookingId,
      cleaner_id: cleanerId,
      note: note?.trim() || null,
      proposed_date: date,
      proposed_start_time: time,
    })
    .select("id")
    .single();
  if (error || !proposal) throw new Error(error?.message ?? "Unable to suggest a time.");

  await admin.from("cleaner_job_responses").upsert(
    {
      booking_id: bookingId,
      cleaner_id: cleanerId,
      responded_at: new Date().toISOString(),
      response: "declined",
    },
    { onConflict: "booking_id,cleaner_id" },
  );
  if (booking.cleaner_id === cleanerId) {
    await admin
      .from("bookings")
      .update({ cleaner_id: null })
      .eq("id", bookingId)
      .eq("cleaner_id", cleanerId);
  }

  const { data: cleaner } = await admin
    .from("profiles")
    .select("full_name")
    .eq("id", cleanerId)
    .maybeSingle();
  const title = "Another time is available";
  const body = `${firstName(cleaner?.full_name)} can't make your requested time but can come on ${date} at ${time}. Open the app to accept or keep looking.`;
  await createInAppNotification(booking.customer_id, "time_proposal", title, body, {
    booking_id: bookingId,
    proposal_id: proposal.id,
  }).catch(() => undefined);
  await sendPushNotification(booking.customer_id, title, body, {
    booking_id: bookingId,
  }).catch(() => undefined);
  return { proposalId: proposal.id };
}

/** The pending suggestion on a customer's booking, if any. */
export async function pendingProposal(bookingId: string, customerId: string) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,status,scheduled_date,scheduled_start_time")
    .eq("id", bookingId)
    .maybeSingle();
  if (!booking || booking.customer_id !== customerId) return null;
  const { data: proposal } = await admin
    .from("booking_time_proposals")
    .select("id,cleaner_id,proposed_date,proposed_start_time,note,created_at")
    .eq("booking_id", bookingId)
    .eq("status", "pending")
    .maybeSingle();
  if (!proposal) return null;
  const [{ data: cleaner }, { data: stats }] = await Promise.all([
    admin.from("profiles").select("full_name,avatar_url").eq("id", proposal.cleaner_id).maybeSingle(),
    admin.from("cleaner_profiles").select("rating").eq("id", proposal.cleaner_id).maybeSingle(),
  ]);
  return {
    cleaner: {
      avatarUrl: cleaner?.avatar_url ?? null,
      id: proposal.cleaner_id,
      name: firstName(cleaner?.full_name),
      rating: stats?.rating == null ? null : Number(stats.rating),
    },
    id: proposal.id,
    note: proposal.note,
    original: {
      date: booking.scheduled_date,
      time: String(booking.scheduled_start_time).slice(0, 5),
    },
    proposed: {
      date: proposal.proposed_date,
      time: String(proposal.proposed_start_time).slice(0, 5),
    },
    stillOpen: UNMATCHED.includes(booking.status),
  };
}

/**
 * Accept: the booking moves to the suggested time and is offered to that
 * cleaner first. Decline: matching carries on for the original time.
 */
export async function decideProposal({
  bookingId,
  customerId,
  decision,
}: {
  bookingId: string;
  customerId: string;
  decision: "accept" | "decline";
}) {
  const admin = createAdminClient();
  const pending = await pendingProposal(bookingId, customerId);
  if (!pending) throw new Error("There's no suggested time waiting.");
  const now = new Date().toISOString();
  if (!pending.stillOpen) {
    await admin
      .from("booking_time_proposals")
      .update({ responded_at: now, status: "withdrawn" })
      .eq("id", pending.id);
    throw new Error("Another cleaner has already accepted your original time.");
  }

  await admin
    .from("booking_time_proposals")
    .update({ responded_at: now, status: decision === "accept" ? "accepted" : "declined" })
    .eq("id", pending.id);

  if (decision === "decline") {
    await createInAppNotification(
      pending.cleaner.id,
      "time_proposal",
      "Suggested time declined",
      `The customer kept their original time for ${pending.original.date}.`,
      { booking_id: bookingId },
    ).catch(() => undefined);
    return { accepted: false };
  }

  const { error } = await admin
    .from("bookings")
    .update({
      cleaner_id: null,
      preferred_cleaner_id: pending.cleaner.id,
      schedule_changed_at: now,
      scheduled_date: pending.proposed.date,
      scheduled_start_time: pending.proposed.time,
      status: "pending_match",
    })
    .eq("id", bookingId)
    .eq("customer_id", customerId);
  if (error) throw new Error(error.message);
  // The charge date and card hold follow the new visit date (audit F02).
  const { applyReschedulePayment } = await import("@/lib/payments/reschedule-payment");
  await applyReschedulePayment(bookingId, admin).catch(() => undefined);
  // Re-open the offer for the cleaner who suggested the time.
  await admin
    .from("cleaner_job_responses")
    .delete()
    .eq("booking_id", bookingId)
    .eq("cleaner_id", pending.cleaner.id);
  await sendPushNotification(
    pending.cleaner.id,
    "Your suggested time was accepted",
    `The customer moved their clean to ${pending.proposed.date} at ${pending.proposed.time}. Accept the job to confirm.`,
    { booking_id: bookingId },
  ).catch(() => undefined);
  await runMatchingEngine(bookingId).catch(() => undefined);
  return { accepted: true, date: pending.proposed.date, time: pending.proposed.time };
}
