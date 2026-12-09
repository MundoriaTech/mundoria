import { NO_CLEANER_REASON } from "@/lib/bookings/no-cleaner";
import { SKIPPED_VISIT_REASON } from "@/lib/bookings/recurring";
import { bookingServiceName } from "@/lib/customer/services";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { offerAdminAssignedJob } from "@/lib/matching/admin-offer";
import { checkManualAssignment } from "@/lib/matching/assignment-checks";
import { runMatchingEngine } from "@/lib/matching/engine";
import { filterCleanersForBooking } from "@/lib/matching/seed-accounts";
import { createInAppNotification } from "@/lib/notifications/send";
import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import type { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

export const REINSTATE_SELECT =
  "id,customer_id,cleaner_id,status,payment_status,scheduled_date,scheduled_start_time,estimated_duration_hours,is_recurring,parent_booking_id,cancellation_reason,cancelled_at,cancelled_by,stripe_payment_method_id,payment_preauth_failed_at,service_type";

export type ReinstateCandidate = {
  cancellation_reason: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cleaner_id: string | null;
  customer_id: string;
  estimated_duration_hours: number | null;
  id: string;
  is_recurring: boolean | null;
  parent_booking_id: string | null;
  payment_preauth_failed_at: string | null;
  payment_status: string;
  scheduled_date: string;
  scheduled_start_time: string;
  service_type: string;
  status: string;
  stripe_payment_method_id: string | null;
};

/**
 * Cancellation reasons written by series tools, not by a cancellation of the
 * booking itself. A skipped or paused visit stays as it is; a "change pro"
 * cancellation is replaced by follow-on visits, so resurrecting the old rows
 * would duplicate the series.
 */
const INTERNAL_REASONS = new Set([
  SKIPPED_VISIT_REASON,
  "Holiday pause",
  "Change pro",
  "Routine frequency changed",
]);

export type ReinstateAssessment = {
  eligible: boolean;
  /** The visit date has passed; it can only come back on a new date. */
  needsNewDate: boolean;
  reason: string | null;
  warning: string | null;
};

/** Pure eligibility check, shared by the API and (indirectly) the UI copy. */
export function assessReinstate(
  booking: Pick<
    ReinstateCandidate,
    | "cancellation_reason"
    | "payment_preauth_failed_at"
    | "payment_status"
    | "scheduled_date"
    | "scheduled_start_time"
    | "status"
    | "stripe_payment_method_id"
  >,
  now: Date = new Date(),
  /** A fresh hold (or a replacement card) is already secured by the payment retry. */
  options: { paymentSecured?: boolean } = {},
): ReinstateAssessment {
  const base = { needsNewDate: false, warning: null as string | null };
  if (booking.status !== "cancelled") {
    return { ...base, eligible: false, reason: "Only a cancelled booking can be reinstated." };
  }
  if (booking.cancellation_reason && INTERNAL_REASONS.has(booking.cancellation_reason)) {
    return {
      ...base,
      eligible: false,
      reason: `This visit was marked “${booking.cancellation_reason}” by the series tools, not cancelled outright. It can't be reinstated here.`,
    };
  }
  if (booking.payment_preauth_failed_at && !options.paymentSecured) {
    return {
      ...base,
      eligible: false,
      reason:
        "This booking was cancelled because the payment hold failed. The customer needs to update their card first, then book again.",
    };
  }
  if (booking.payment_status === "refunded") {
    return {
      ...base,
      eligible: false,
      reason:
        "The payment for this booking was refunded, so it can't be reinstated. Book a new visit instead.",
    };
  }
  if (booking.payment_status === "released") {
    return {
      ...base,
      eligible: false,
      reason:
        "Money was already taken for this booking (for example a cancellation fee), so it can't be reinstated. Finance needs to settle it, then book a new visit.",
    };
  }
  if (booking.payment_status === "held") {
    return {
      ...base,
      eligible: false,
      reason:
        "A card hold is still active on this cancelled booking. Resolve the payment first (it should normally have been released on cancellation).",
    };
  }
  if (booking.payment_status !== "unpaid" && !options.paymentSecured) {
    return {
      ...base,
      eligible: false,
      reason: `Bookings with payment status “${booking.payment_status}” can't be reinstated.`,
    };
  }
  if (!booking.stripe_payment_method_id && !options.paymentSecured) {
    return {
      ...base,
      eligible: false,
      reason: "There's no saved card for this booking, so it can't go back into matching.",
    };
  }
  const start = bookingStartUtc(booking.scheduled_date, String(booking.scheduled_start_time));
  const needsNewDate = !start || start.getTime() <= now.getTime();
  return {
    eligible: true,
    needsNewDate,
    reason: null,
    warning:
      booking.cancellation_reason === NO_CLEANER_REASON
        ? "This visit was already cancelled once because no cleaner accepted. Assign a cleaner if you can, rather than sending it back to matching."
        : null,
  };
}

export type ReinstateResult = {
  assignedCleanerId: string | null;
  previousReason: string | null;
  reinstated: Array<{ date: string; id: string }>;
  skipped: Array<{ date: string; reason: string }>;
};

/**
 * Bring cancelled visit(s) back to life. The anchor visit is reinstated
 * always; with scope "series" every later visit cancelled in the same action
 * (same cancelled_at) comes back too, except ones whose date has passed or
 * which fail the eligibility check — those are reported as skipped.
 *
 * Reinstated visits go back to matching with no cleaner, unless an admin
 * picks a cleaner, in which case each visit is offered to them to accept.
 * Cancellation fields are cleared; the original reason survives in the
 * admin audit log written by the caller.
 */
export async function reinstateCancelledBooking({
  admin,
  assignCleanerId,
  bookingId,
  newDate,
  newTime,
  payment,
  scope,
}: {
  admin: Admin;
  assignCleanerId?: string | null;
  bookingId: string;
  newDate?: string | null;
  newTime?: string | null;
  /**
   * Set by the payment retry: a hold already placed on this card (held), or a
   * replacement card for the normal hold schedule (not held). This visit only.
   */
  payment?: { held: boolean; intentId: string | null; paymentMethodId: string };
  scope: "series" | "visit";
}): Promise<ReinstateResult> {
  const { data: anchorRow } = await admin
    .from("bookings")
    .select(REINSTATE_SELECT)
    .eq("id", bookingId)
    .maybeSingle();
  const anchor = anchorRow as ReinstateCandidate | null;
  if (!anchor) throw new Error("Booking not found.");

  const paymentOptions = { paymentSecured: Boolean(payment) };
  const assessment = assessReinstate(anchor, new Date(), paymentOptions);
  if (!assessment.eligible) throw new Error(assessment.reason ?? "This booking can't be reinstated.");
  if (assessment.needsNewDate && !newDate) {
    throw new Error("This visit's date has passed. Choose a new date and time to reinstate it.");
  }
  if (newDate) {
    const start = bookingStartUtc(newDate, newTime ?? String(anchor.scheduled_start_time));
    if (!start || start.getTime() <= Date.now()) {
      throw new Error("The new date and time must be in the future.");
    }
  }

  if (assignCleanerId) {
    const allowed = await filterCleanersForBooking(admin, bookingId, [assignCleanerId]);
    if (!allowed.length) {
      throw new Error("That cleaner can't be assigned to this booking.");
    }
    // The hand-picked cleaner must pass the matching engine's mandatory
    // checks. Any block on the anchor visit stops the reinstate; in the
    // series loop below, date-specific blocks skip just that visit.
    const check = await checkManualAssignment(
      admin,
      {
        estimated_duration_hours: anchor.estimated_duration_hours,
        id: anchor.id,
        scheduled_date: newDate ?? anchor.scheduled_date,
        scheduled_start_time: newTime ? `${newTime}:00` : String(anchor.scheduled_start_time),
        service_type: anchor.service_type,
      },
      assignCleanerId,
    );
    if (check.blockers.length) {
      throw new Error(
        `${check.cleanerName ?? "That cleaner"} can't be assigned: ${check.blockers.map((blocker) => blocker.message).join("; ")}`,
      );
    }
  }

  // Series targets: this visit and later ones cancelled in the same action.
  let targets: ReinstateCandidate[] = [anchor];
  if (scope === "series" && anchor.is_recurring && !payment) {
    const rootId = anchor.parent_booking_id ?? anchor.id;
    const { data: siblings } = await admin
      .from("bookings")
      .select(REINSTATE_SELECT)
      .or(`id.eq.${rootId},parent_booking_id.eq.${rootId}`)
      .eq("status", "cancelled")
      .gte("scheduled_date", anchor.scheduled_date)
      .order("scheduled_date", { ascending: true });
    const sameBatch = ((siblings ?? []) as ReinstateCandidate[]).filter(
      (row) =>
        row.id === anchor.id ||
        (anchor.cancelled_at
          ? row.cancelled_at === anchor.cancelled_at
          : row.cancellation_reason === anchor.cancellation_reason),
    );
    if (sameBatch.length) targets = sameBatch;
  }

  const nowIso = new Date().toISOString();
  const reinstated: ReinstateResult["reinstated"] = [];
  const skipped: ReinstateResult["skipped"] = [];

  for (const target of targets) {
    const isAnchor = target.id === anchor.id;
    const check = assessReinstate(target, new Date(), isAnchor ? paymentOptions : {});
    if (!check.eligible) {
      skipped.push({ date: target.scheduled_date, reason: check.reason ?? "Not eligible." });
      continue;
    }
    if (check.needsNewDate && !isAnchor) {
      skipped.push({ date: target.scheduled_date, reason: "The date has passed." });
      continue;
    }
    if (assignCleanerId && !isAnchor) {
      const assignment = await checkManualAssignment(
        admin,
        {
          estimated_duration_hours: target.estimated_duration_hours,
          id: target.id,
          scheduled_date: target.scheduled_date,
          scheduled_start_time: String(target.scheduled_start_time),
          service_type: target.service_type,
        },
        assignCleanerId,
      );
      const visitBlockers = assignment.blockers.filter((blocker) => blocker.scope === "visit");
      if (visitBlockers.length) {
        skipped.push({
          date: target.scheduled_date,
          reason: `${assignment.cleanerName ?? "The cleaner"} ${visitBlockers.map((blocker) => blocker.message).join("; ")}.`,
        });
        continue;
      }
    }
    const { data: updated, error } = await admin
      .from("bookings")
      .update({
        cancellation_reason: null,
        cancelled_at: null,
        cancelled_by: null,
        cleaner_id: assignCleanerId ?? null,
        // Fresh matching gets the short-notice cutoff treatment, as with an
        // admin moving a booking (matchCutoffAt reads schedule_changed_at).
        confirmation_due_at: null,
        confirmation_gate: "none",
        confirmation_responded_at: null,
        no_show_cleaner_id: null,
        no_show_recorded_at: null,
        payment_preauth_failure_reason: null,
        previous_cleaner_id: null,
        replacement_deadline: null,
        schedule_changed_at: nowIso,
        ...(isAnchor && newDate
          ? {
              scheduled_date: newDate,
              scheduled_start_time: `${(newTime ?? String(target.scheduled_start_time).slice(0, 5)).slice(0, 5)}:00`,
            }
          : {}),
        status: assignCleanerId ? "matched" : "pending_match",
        ...(isAnchor && payment ? paymentFields(payment, nowIso) : {}),
      })
      .eq("id", target.id)
      .eq("status", "cancelled")
      .eq("payment_status", "unpaid")
      .select("id,scheduled_date")
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!updated) {
      skipped.push({ date: target.scheduled_date, reason: "It changed while reinstating." });
      continue;
    }
    reinstated.push({ date: String(updated.scheduled_date), id: target.id });
    // Any team split and open offers belonged to the cancelled visit.
    await admin.from("booking_team_members").delete().eq("booking_id", target.id);
    await admin
      .from("cleaner_job_responses")
      .update({ responded_at: nowIso })
      .eq("booking_id", target.id)
      .is("responded_at", null);
  }

  if (!reinstated.length) {
    throw new Error("Nothing could be reinstated. " + (skipped[0]?.reason ?? ""));
  }

  // Find cleaners, soonest visit first. A hand-picked cleaner is offered
  // each visit to accept; matching runs visit by visit otherwise.
  for (const visit of reinstated) {
    if (assignCleanerId) {
      await offerAdminAssignedJob(visit.id, assignCleanerId).catch(() => undefined);
    } else {
      await runMatchingEngine(visit.id).catch(() => undefined);
    }
  }

  await notifyCustomerReinstated(
    admin,
    anchor,
    reinstated,
    assignCleanerId ?? null,
    Boolean(payment?.held),
  ).catch(() => undefined);

  return {
    assignedCleanerId: assignCleanerId ?? null,
    previousReason: anchor.cancellation_reason,
    reinstated,
    skipped,
  };
}

/** Booking fields for a payment secured by the retry. */
function paymentFields(
  payment: { held: boolean; intentId: string | null; paymentMethodId: string },
  nowIso: string,
) {
  if (payment.held) {
    return {
      payment_authorized_at: nowIso,
      payment_auth_next_attempt_at: null,
      payment_auth_stop_retries: true,
      payment_preauth_failed_at: null,
      payment_status: "held",
      stripe_payment_intent_id: payment.intentId,
      stripe_payment_method_id: payment.paymentMethodId,
    };
  }
  // New card, hold later on the normal schedule (set up again when a
  // cleaner accepts).
  return {
    payment_auth_attempt_count: 0,
    payment_auth_deadline_at: null,
    payment_auth_next_attempt_at: null,
    payment_auth_stop_retries: false,
    payment_auth_window_opens_at: null,
    payment_preauth_failed_at: null,
    stripe_payment_intent_id: null,
    stripe_payment_method_id: payment.paymentMethodId,
  };
}

async function notifyCustomerReinstated(
  admin: Admin,
  anchor: ReinstateCandidate,
  reinstated: Array<{ date: string; id: string }>,
  assignCleanerId: string | null,
  paymentHeld = false,
) {
  const { data: customer } = await admin
    .from("profiles")
    .select("email,full_name,notification_preferences")
    .eq("id", anchor.customer_id)
    .maybeSingle();
  let cleanerName: string | null = null;
  if (assignCleanerId) {
    const { data: cleaner } = await admin
      .from("profiles")
      .select("full_name")
      .eq("id", assignCleanerId)
      .maybeSingle();
    cleanerName = (cleaner?.full_name as string | null) ?? null;
  }

  const first = reinstated[0]!;
  const { data: firstBooking } = await admin
    .from("bookings")
    .select("scheduled_date,scheduled_start_time,service_type")
    .eq("id", first.id)
    .maybeSingle();
  const serviceName = bookingServiceName({
    is_recurring: anchor.is_recurring,
    service_type: firstBooking?.service_type ?? anchor.service_type,
  });
  const when = `${first.date} at ${String(firstBooking?.scheduled_start_time ?? anchor.scheduled_start_time).slice(0, 5)}`;
  const seriesNote =
    reinstated.length > 1 ? ` and ${reinstated.length - 1} later visit${reinstated.length > 2 ? "s" : ""}` : "";

  await createInAppNotification(
    anchor.customer_id,
    "booking_reinstated",
    "Your booking is back on",
    `Good news — your ${serviceName.toLowerCase()} on ${when}${seriesNote} is back on. ${
      cleanerName
        ? `We've offered it to ${cleanerName}; we'll confirm as soon as they accept.`
        : "We're finding you a cleaner and will confirm as soon as one accepts."
    } ${paymentHeld ? "Your payment is held on your card and taken the day after your clean." : "Nothing has been charged."}`,
    { booking_id: first.id },
  );

  const prefs = customer?.notification_preferences as { email?: boolean } | null;
  if (customer?.email && prefs?.email !== false) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";
    await sendBrandedEmail({
      data: {
        appUrl,
        bookingId: first.id,
        bookingUrl: `${appUrl}/booking/${first.id}`,
        cleanerName: cleanerName ?? undefined,
        fullName: customer.full_name,
        paymentHeld,
        scheduledDate: first.date,
        scheduledTime: String(firstBooking?.scheduled_start_time ?? anchor.scheduled_start_time).slice(0, 5),
        serviceName,
        visitsCount: reinstated.length,
      },
      template: "customer.booking_reinstated",
      to: customer.email as string,
    });
  }
}
