import { resetAddressSetup } from "@/lib/bookings/setup-fee";
import { ukTodayIso } from "@/lib/cleaner/diary-dates";
import {
  cancellationWriteFields,
  freeCancellationSnapshot,
} from "@/lib/bookings/cancel-booking";
import {
  ensureFollowOnForParent,
  SKIPPED_VISIT_REASON,
} from "@/lib/bookings/recurring";
import { alertAdmins } from "@/lib/notifications/admin";
import { refundBookingPayment } from "@/lib/payments/service";
import { runMatchingEngine } from "@/lib/matching/engine";
import { sendPushNotification } from "@/lib/notifications/send";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

type Admin = ReturnType<typeof createAdminClient>;

const OPEN_STATUSES = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
];

/** Customer owns the booking, or an admin acts without the ownership check. */
type SeriesActor = {
  adminId?: string;
  customerId?: string;
};

function actorFields(actor: SeriesActor) {
  const actorId = actor.adminId ?? actor.customerId;
  if (!actorId) throw new Error("Missing actor for series action.");
  return {
    actorId,
    initiator: (actor.adminId ? "admin" : "customer") as "admin" | "customer",
  };
}

async function loadOwnedBooking<T extends string>(
  admin: Admin,
  bookingId: string,
  columns: T,
  actor: SeriesActor,
) {
  let query = admin.from("bookings").select(columns).eq("id", bookingId);
  if (!actor.adminId) {
    if (!actor.customerId) throw new Error("Booking not found.");
    query = query.eq("customer_id", actor.customerId);
  }
  const { data: booking } = await query.maybeSingle();
  if (!booking) throw new Error("Booking not found.");
  return booking as unknown as Record<string, unknown> & { id: string };
}

export async function seriesRootId(admin: Admin, booking: {
  id: string;
  parent_booking_id?: string | null;
}) {
  return booking.parent_booking_id ?? booking.id;
}

export async function pauseRegularClean({
  bookingId,
  customerId,
  adminId,
  endsOn,
  startsOn,
}: {
  adminId?: string;
  bookingId: string;
  customerId?: string;
  endsOn: string;
  startsOn: string;
}) {
  if (endsOn < startsOn) {
    throw new Error("The pause end date has to be on or after the start date.");
  }
  const admin = createAdminClient();
  const { actorId, initiator } = actorFields({ adminId, customerId });
  const booking = await loadOwnedBooking(
    admin,
    bookingId,
    "id,parent_booking_id,is_recurring,customer_id",
    { adminId, customerId },
  );
  if (!booking.is_recurring) {
    throw new Error("Only a regular clean can be paused.");
  }
  const rootId = await seriesRootId(admin, {
    id: booking.id,
    parent_booking_id: booking.parent_booking_id as string | null,
  });
  const { error } = await admin
    .from("bookings")
    .update({ pause_ends_on: endsOn, pause_starts_on: startsOn })
    .eq("id", rootId);
  if (error) throw new Error(error.message);

  const { data: visits } = await admin
    .from("bookings")
    .select("id,payment_status,stripe_payment_intent_id,status")
    .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`)
    .gte("scheduled_date", startsOn)
    .lte("scheduled_date", endsOn)
    .in("status", OPEN_STATUSES);

  for (const visit of visits ?? []) {
    if (visit.stripe_payment_intent_id && visit.payment_status === "held") {
      try {
        await refundBookingPayment(visit.id);
      } catch {
        // The visit is still skipped if the refund needs a manual follow-up.
      }
    }
    await admin
      .from("bookings")
      .update({
        ...cancellationWriteFields({
          cancelledBy: actorId,
          initiator,
          reasonNote: "Holiday pause",
          snapshot: freeCancellationSnapshot(),
          type: "holiday_pause",
        }),
        payment_status:
          visit.payment_status === "held" ? "refunded" : visit.payment_status,
      })
      .eq("id", visit.id);
  }

  await noteBookingInZoho(
    bookingId,
    "Regular clean paused",
    `Holiday pause from ${startsOn} to ${endsOn}: ${(visits ?? []).length} visit(s) skipped.`,
  );
  return { paused: (visits ?? []).length };
}

export async function changePro({
  bookingId,
  customerId,
}: {
  bookingId: string;
  customerId: string;
}) {
  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("*")
    .eq("id", bookingId)
    .eq("customer_id", customerId)
    .single();
  if (!booking) throw new Error("Booking not found.");
  // Once a cleaner has accepted, the customer can't swap them; support can.
  const notAcceptedYet = ["pending_match", "matched"].includes(booking.status);
  let accepted = false;
  if (booking.cleaner_id) {
    const { data: response } = await admin
      .from("cleaner_job_responses")
      .select("response")
      .eq("booking_id", bookingId)
      .eq("cleaner_id", booking.cleaner_id)
      .maybeSingle();
    accepted = response?.response === "accepted";
  }
  if (!notAcceptedYet || accepted) {
    throw new Error(
      "Your cleaner has already accepted this visit. To change cleaner, contact us through Help.",
    );
  }
  if (booking.is_recurring && !booking.parent_booking_id) {
    throw new Error("Change pro is available from the second visit onward.");
  }

  const previousCleanerId = booking.cleaner_id as string | null;
  if (booking.is_recurring) {
    const rootId = booking.parent_booking_id as string;
    const { data: rest } = await admin
      .from("bookings")
      .select("id")
      .eq("parent_booking_id", rootId)
      .neq("id", booking.id)
      .gte("scheduled_date", booking.scheduled_date)
      .in("status", OPEN_STATUSES);
    if (rest?.length) {
      await admin
        .from("bookings")
        .update(
          cancellationWriteFields({
            cancelledBy: customerId,
            initiator: "customer",
            reasonNote: "Change pro",
            snapshot: freeCancellationSnapshot(),
            type: "customer_request",
          }),
        )
        .in(
          "id",
          rest.map((row) => row.id),
        );
    }
  }

  const { error } = await admin
    .from("bookings")
    .update({
      cleaner_id: null,
      previous_cleaner_id: previousCleanerId,
      preferred_cleaner_id: null,
      status: "pending_match",
    })
    .eq("id", booking.id);
  if (error) throw new Error(error.message);

  if (previousCleanerId) {
    // Close their offer and tell them it has gone.
    await admin
      .from("cleaner_job_responses")
      .update({ responded_at: new Date().toISOString() })
      .eq("booking_id", booking.id)
      .eq("cleaner_id", previousCleanerId)
      .is("responded_at", null);
    await sendPushNotification(
      previousCleanerId,
      "Job offer withdrawn",
      `The customer asked for a different cleaner for the visit on ${booking.scheduled_date}. It is no longer offered to you.`,
      { booking_id: booking.id },
    ).catch(() => undefined);
  }

  await runMatchingEngine(booking.id, {
    excludeCleanerIds: previousCleanerId ? [previousCleanerId] : [],
  });
  await noteBookingInZoho(booking.id, "Cleaner change requested", "The customer asked for a different cleaner; Mundoria is matching a new one.");
  return { success: true };
}

export async function cancelSeriesVisits({
  bookingId,
  customerId,
  adminId,
  reason,
}: {
  adminId?: string;
  bookingId: string;
  customerId?: string;
  reason: string;
}) {
  const admin = createAdminClient();
  const { actorId, initiator } = actorFields({ adminId, customerId });
  const booking = await loadOwnedBooking(
    admin,
    bookingId,
    "id,parent_booking_id,scheduled_date,is_recurring",
    { adminId, customerId },
  );
  const rootId = (booking.parent_booking_id as string | null) ?? booking.id;
  // Ending the regular clean: every upcoming visit goes, whichever visit
  // the customer opened, and the plan is marked ended so the rolling job
  // never books another (series_ended_at).
  const { data: root } = await admin
    .from("bookings")
    .select("id,series_ended_at")
    .eq("id", rootId)
    .maybeSingle();
  const { data: visits } = await admin
    .from("bookings")
    .select("id")
    .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`)
    .gte("scheduled_date", ukTodayIso())
    .in("status", OPEN_STATUSES);
  const ids = (visits ?? []).map((visit) => visit.id);
  if (!ids.length && root?.series_ended_at) {
    throw new Error("This regular clean has already ended.");
  }
  // Stop the plan first, so the rolling job can't add a visit meanwhile.
  await admin
    .from("bookings")
    .update({ series_ended_at: new Date().toISOString() })
    .eq("id", rootId)
    .is("series_ended_at", null);
  if (!ids.length) {
    await noteBookingInZoho(bookingId, "Regular clean ended", `No upcoming visits were booked. Reason: ${reason}`);
    return { cancelled: 0 };
  }
  const { data: payable } = await admin
    .from("bookings")
    .select("id,payment_status,stripe_payment_intent_id")
    .in("id", ids);
  for (const visit of payable ?? []) {
    if (visit.stripe_payment_intent_id && visit.payment_status === "held") {
      try {
        await refundBookingPayment(visit.id);
      } catch {
        // The visit is still cancelled if the refund needs a manual follow-up.
      }
    }
  }
  const { error } = await admin
    .from("bookings")
    .update(
      cancellationWriteFields({
        cancelledBy: actorId,
        initiator,
        reasonNote: reason,
        snapshot: freeCancellationSnapshot(),
        type: "customer_series",
      }),
    )
    .in("id", ids);
  if (error) throw new Error(error.message);
  // Ending a regular clean: the next booking at this address pays setup again.
  try {
    await resetAddressSetup(admin, rootId);
  } catch {
    // Never block the cancellation.
  }
  await noteBookingInZoho(
    bookingId,
    "Regular clean cancelled",
    `${ids.length} upcoming visit(s) cancelled. Reason: ${reason}`,
  );
  return { cancelled: ids.length };
}

/**
 * Skips one visit of a regular clean. The routine carries on afterwards and
 * the date is never re-created by the follow-on cron.
 */
export async function skipVisit({
  bookingId,
  customerId,
  adminId,
}: {
  adminId?: string;
  bookingId: string;
  customerId?: string;
}) {
  const admin = createAdminClient();
  const { actorId, initiator } = actorFields({ adminId, customerId });
  const visit = await loadOwnedBooking(
    admin,
    bookingId,
    "id,parent_booking_id,is_recurring,status,payment_status,stripe_payment_intent_id,scheduled_date,cleaner_id",
    { adminId, customerId },
  );
  if (!visit.is_recurring) {
    throw new Error("Only a visit in a regular routine can be skipped.");
  }
  if (
    !OPEN_STATUSES.includes(visit.status as string) ||
    visit.status === "cleaner_en_route"
  ) {
    throw new Error("This visit can no longer be skipped.");
  }
  if (visit.stripe_payment_intent_id && visit.payment_status === "held") {
    try {
      await refundBookingPayment(visit.id);
    } catch {
      // The visit is still skipped if the refund needs a manual follow-up.
    }
  }
  const { error } = await admin
    .from("bookings")
    .update({
      ...cancellationWriteFields({
        cancelledBy: actorId,
        initiator,
        reasonNote: SKIPPED_VISIT_REASON,
        snapshot: freeCancellationSnapshot(),
        type: "skipped_visit",
      }),
      payment_status:
        visit.payment_status === "held" ? "refunded" : visit.payment_status,
    })
    .eq("id", visit.id);
  if (error) throw new Error(error.message);

  if (visit.cleaner_id) {
    await sendPushNotification(
      visit.cleaner_id as string,
      "Visit skipped",
      `The customer skipped their clean on ${visit.scheduled_date}. The rest of the routine is unchanged.`,
      { booking_id: visit.id },
    ).catch(() => undefined);
  }

  await ensureFollowOnForParent(
    admin,
    (visit.parent_booking_id as string | null) ?? visit.id,
  ).catch(() => undefined);
  return { skipped: visit.id };
}

/**
 * Moves a regular clean to a new frequency. Visits nobody has accepted or
 * paid for yet are dropped and re-planned on the new rhythm; visits a
 * cleaner already accepted stay as they are.
 */
export async function changeFrequency({
  bookingId,
  customerId,
  adminId,
  pattern,
}: {
  adminId?: string;
  bookingId: string;
  customerId?: string;
  pattern: "weekly" | "fortnightly" | "monthly";
}) {
  const admin = createAdminClient();
  const { actorId, initiator } = actorFields({ adminId, customerId });
  const visit = await loadOwnedBooking(
    admin,
    bookingId,
    "id,parent_booking_id,is_recurring,recurrence_pattern",
    { adminId, customerId },
  );
  if (!visit.is_recurring) {
    throw new Error("Only a regular clean has a frequency.");
  }
  const rootId = (visit.parent_booking_id as string | null) ?? visit.id;
  const { data: root } = await admin
    .from("bookings")
    .select("id,recurrence_pattern")
    .eq("id", rootId)
    .single();
  if (!root) throw new Error("Booking not found.");
  if (root.recurrence_pattern === "custom") {
    throw new Error(
      "A routine on chosen dates can't change frequency. Contact us through Help.",
    );
  }
  if (root.recurrence_pattern === pattern) {
    throw new Error("Your routine already uses that frequency.");
  }
  const { error } = await admin
    .from("bookings")
    .update({ recurrence_pattern: pattern })
    .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`);
  if (error) throw new Error(error.message);

  const today = new Date().toISOString().slice(0, 10);
  const { data: queued } = await admin
    .from("bookings")
    .select("id")
    .eq("parent_booking_id", rootId)
    .eq("recurrence_pattern", pattern)
    .gt("scheduled_date", today)
    .in("status", ["pending_match", "matched", "awaiting_payment"])
    .eq("payment_status", "unpaid");
  const ids = (queued ?? []).map((row) => row.id as string);
  if (ids.length) {
    const { data: cancelled } = await admin
      .from("bookings")
      .update({
        ...cancellationWriteFields({
          cancelledBy: actorId,
          initiator,
          reasonNote: "Routine frequency changed",
          snapshot: freeCancellationSnapshot(),
          type: "frequency_change",
        }),
      })
      .in("id", ids)
      .eq("recurrence_pattern", pattern)
      .select("id");
    if (cancelled?.length) {
      await admin
        .from("cleaner_job_responses")
        .update({ responded_at: new Date().toISOString() })
        .in("booking_id", cancelled.map(row => row.id))
        .is("responded_at", null);
    }
  }
  await ensureFollowOnForParent(admin, rootId).catch(() => undefined);
  return { pattern, replanned: ids.length };
}

/** Ends a holiday pause early so the routine restarts from the next date. */
export async function endPause({
  bookingId,
  customerId,
  adminId,
}: {
  adminId?: string;
  bookingId: string;
  customerId?: string;
}) {
  const admin = createAdminClient();
  actorFields({ adminId, customerId });
  const booking = await loadOwnedBooking(
    admin,
    bookingId,
    "id,parent_booking_id,is_recurring",
    { adminId, customerId },
  );
  if (!booking.is_recurring) throw new Error("Only a regular clean can be paused.");
  const rootId = (booking.parent_booking_id as string | null) ?? booking.id;
  const { error } = await admin
    .from("bookings")
    .update({ pause_ends_on: null, pause_starts_on: null })
    .eq("id", rootId);
  if (error) throw new Error(error.message);
  await ensureFollowOnForParent(admin, rootId).catch(() => undefined);
  return { restarted: true };
}

/**
 * The customer wants a different cleaner. Before the cleaner accepts, the
 * switch happens straight away; afterwards it becomes a request for support.
 */
export async function requestCleanerChange({
  bookingId,
  customerId,
  note,
  reasons,
  scope,
}: {
  bookingId: string;
  customerId: string;
  note?: string;
  reasons: string[];
  scope: "visit" | "series";
}) {
  try {
    await changePro({ bookingId, customerId });
    return { requested: false, switched: true };
  } catch (error) {
    const admin = createAdminClient();
    const { data: booking } = await admin
      .from("bookings")
      .select("id,scheduled_date")
      .eq("id", bookingId)
      .eq("customer_id", customerId)
      .maybeSingle();
    if (!booking) throw error;
    const { error: insertError } = await admin.from("booking_change_requests").insert({
      booking_id: bookingId,
      customer_id: customerId,
      kind: "cleaner",
      note: note?.trim() || null,
      reasons,
      scope,
    });
    if (insertError) throw new Error(insertError.message);
    await alertAdmins(
      "cleaner_change_requested",
      "Cleaner change requested",
      `A customer asked for a different cleaner (${scope === "series" ? "all upcoming visits" : "one visit"} from ${booking.scheduled_date}). Reasons: ${reasons.join(", ") || "none given"}.${note?.trim() ? ` Note: ${note.trim()}` : ""}`,
      { booking_id: bookingId },
    ).catch(() => undefined);
    return { requested: true, switched: false };
  }
}
