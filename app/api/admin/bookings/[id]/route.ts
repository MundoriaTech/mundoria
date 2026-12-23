import { NextResponse } from "next/server";
import { z } from "zod";

import {
  createApprovalRequest,
  getApprovalThresholds,
} from "@/lib/admin/approvals";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  adminRolesOf,
  hasPermission,
} from "@/lib/admin/permissions";
import {
  executeAdminCancellation,
  previewAdminCancellation,
} from "@/lib/bookings/admin-cancel";
import {
  ensureCaptureScheduled,
  recordArrival,
  recordCheckout,
} from "@/lib/bookings/geofence";
import { handleNoShow } from "@/lib/bookings/no-show";
import { evaluateBookingTransition } from "@/lib/bookings/transitions";
import { reinstateCancelledBooking } from "@/lib/bookings/reinstate";
import { adminRetryPayment, sendRestoreLink } from "@/lib/bookings/payment-retry";
import { setCleanerHourlyRate } from "@/lib/bookings/cleaner-rate";
import { offerAdminAssignedJob } from "@/lib/matching/admin-offer";
import { checkManualAssignment } from "@/lib/matching/assignment-checks";
import { runMatchingEngine } from "@/lib/matching/engine";
import { filterCleanersForBooking } from "@/lib/matching/seed-accounts";
import { CLEANER_RATE_MAX_PENCE, CLEANER_RATE_MIN_PENCE } from "@/lib/payments/cleaner-pay";
import { maybeAuthorizeBookingIfDue } from "@/lib/payments/lifecycle";
import { noteBookingInZoho } from "@/lib/zoho/booking-notes";

const schema = z.object({
  action: z.enum([
    "reassign",
    "status",
    "rematch",
    "assignTeam",
    "approve_checkin",
    "approve_checkout",
    "reinstate",
    "retry_payment",
    "send_restore_link",
    "set_cleaner_rate",
  ]),
  /** Custom cleaner £/h in pence (set_cleaner_rate); null resets to standard. */
  cleanerRatePence: z.number().int().min(CLEANER_RATE_MIN_PENCE).max(CLEANER_RATE_MAX_PENCE).nullable().optional(),
  /** set_cleaner_rate: this visit only, or this and the series' future visits. */
  rateScope: z.enum(["visit", "future"]).optional(),
  /** Saved card to retry the hold on (retry_payment). */
  paymentMethodId: z.string().startsWith("pm_").max(255).optional(),
  /** Cleaner to offer a reinstated booking to; null sends it to matching. */
  assignCleanerId: z.string().uuid().nullable().optional(),
  /** New date/time when reinstating a visit whose date has passed. */
  newDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  newTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable()
    .optional(),
  /** Reinstate this visit only, or the rest of its cancelled series too. */
  scope: z.enum(["visit", "series"]).optional(),
  cleanerId: z.string().uuid().nullable().optional(),
  cleanerIds: z.array(z.string().uuid()).max(8).optional(),
  note: z.string().trim().min(3),
  /** Management override of a transition evidence guard (ADM-04.02). */
  override: z.boolean().optional(),
  /** Preview money impact of an admin cancel without writing (ADM-13.02). */
  preview: z.boolean().optional(),
  status: z
    .enum([
      "pending_match",
      "matched",
      "confirmed",
      "cleaner_en_route",
      "in_progress",
      "awaiting_customer_confirmation",
      "completed",
      "cancelled",
      "disputed",
      "no_show",
    ])
    .optional(),
  /** Finance may waive the late-cancellation fee (ADM-13.02). */
  waiveFee: z.boolean().optional(),
});

const REMATCHABLE_PAYMENTS = new Set(["unpaid", "held", "released"]);

const CLEAR_CONFIRMATION_GATE = {
  confirmation_due_at: null,
  confirmation_gate: "none",
  confirmation_responded_at: null,
  // A cleaner is on the job again, so any earlier no-show is over. A leftover
  // replacement deadline would otherwise let the expired-replacement clean-up
  // cancel the booking later if it ever went back to matching.
  no_show_cleaner_id: null,
  no_show_recorded_at: null,
  replacement_deadline: null,
} as const;

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  const {
    action,
    cleanerRatePence,
    rateScope,
    assignCleanerId,
    cleanerId,
    cleanerIds,
    newDate,
    newTime,
    note,
    override,
    paymentMethodId,
    preview,
    scope,
    status,
    waiveFee,
  } = parsed.data;

  const { data: booking } = await auth.admin
    .from("bookings")
    .select(
      "id,status,payment_status,cleaner_id,allocated_cleaners,checkin_verified,actual_start_time,actual_end_time,arrived_at,stripe_payment_method_id,stripe_payment_intent_id,scheduled_date,scheduled_start_time,estimated_duration_hours,service_type,amount_total",
    )
    .eq("id", params.id)
    .maybeSingle();

  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  if (action === "set_cleaner_rate") {
    if (!hasPermission(adminRolesOf(auth.profile), "payouts:execute")) {
      return NextResponse.json(
        { error: "Only finance or management can change a cleaner's pay." },
        { status: 403 },
      );
    }
    if (cleanerRatePence === undefined) {
      return NextResponse.json({ error: "Enter an hourly rate." }, { status: 400 });
    }
    try {
      const result = await setCleanerHourlyRate({
        admin: auth.admin,
        bookingId: params.id,
        ratePence: cleanerRatePence,
        scope: rateScope ?? "visit",
      });
      await logAdminAction({
        action,
        adminId: auth.user.id,
        entityId: params.id,
        entityType: "booking",
        metadata: { ...result, rateScope: rateScope ?? "visit" },
        reason: note,
      });
      await noteBookingInZoho(
        params.id,
        "Cleaner pay changed",
        `Cleaner pay set to ${result.standard ? "the standard base rate" : "a custom base rate"} of £${(result.ratePence / 100).toFixed(2)}/h${rateScope === "future" ? " for this and future visits" : " for this visit"}. Reason: ${note}`,
      ).catch(() => undefined);
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Unable to change the cleaner's pay." },
        { status: 400 },
      );
    }
  }

  if (action === "retry_payment") {
    if (!paymentMethodId) {
      return NextResponse.json({ error: "Choose a card to retry." }, { status: 400 });
    }
    try {
      const result = await adminRetryPayment({
        adminId: auth.user.id,
        assignCleanerId: assignCleanerId ?? null,
        bookingId: params.id,
        newDate: newDate ?? null,
        newTime: newTime ?? null,
        note,
        paymentMethodId,
      });
      await logAdminAction({
        action,
        adminId: auth.user.id,
        entityId: params.id,
        entityType: "booking",
        metadata: { ...result, paymentMethodId },
        reason: note,
      });
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Unable to retry payment." },
        { status: 400 },
      );
    }
  }

  if (action === "send_restore_link") {
    try {
      const result = await sendRestoreLink({ adminId: auth.user.id, bookingId: params.id });
      await logAdminAction({
        action,
        adminId: auth.user.id,
        entityId: params.id,
        entityType: "booking",
        metadata: result,
        reason: note,
      });
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "Unable to send the restore link." },
        { status: 400 },
      );
    }
  }

  if (action === "reinstate") {
    try {
      const result = await reinstateCancelledBooking({
        admin: auth.admin,
        assignCleanerId: assignCleanerId ?? null,
        bookingId: params.id,
        newDate: newDate ?? null,
        newTime: newTime ?? null,
        scope: scope ?? "visit",
      });
      await logAdminAction({
        action,
        adminId: auth.user.id,
        entityId: params.id,
        entityType: "booking",
        metadata: {
          assignedCleanerId: result.assignedCleanerId,
          previousReason: result.previousReason,
          reinstated: result.reinstated,
          scope: scope ?? "visit",
          skipped: result.skipped,
        },
        reason: note,
      });
      return NextResponse.json({ success: true, ...result });
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error ? error.message : "Unable to reinstate this booking.",
        },
        { status: 400 },
      );
    }
  }

  if (action === "approve_checkin" || action === "approve_checkout") {
    const eventType = action === "approve_checkin" ? "checkin" : "checkout";
    if (!booking.cleaner_id) {
      return NextResponse.json({ error: "No cleaner on this booking." }, { status: 400 });
    }
    const allowed =
      eventType === "checkin"
        ? ["confirmed", "cleaner_en_route"].includes(booking.status) && !booking.arrived_at
        : booking.status === "in_progress";
    if (!allowed) {
      return NextResponse.json(
        {
          error:
            eventType === "checkin"
              ? "Arrival can be accepted only before the clean starts."
              : "Finish can be accepted only while the clean is in progress.",
        },
        { status: 400 },
      );
    }
    const { data: request } = await auth.admin
      .from("location_override_requests")
      .select("id,latitude,longitude")
      .eq("booking_id", params.id)
      .eq("event_type", eventType)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    // A request made without a location has none to record.
    const latitude = request?.latitude != null ? Number(request.latitude) : null;
    const longitude = request?.longitude != null ? Number(request.longitude) : null;
    if (eventType === "checkin") {
      if (booking.status === "confirmed") {
        // The cleaner app shows "Start cleaning" for en-route visits.
        await auth.admin
          .from("bookings")
          .update({ status: "cleaner_en_route" })
          .eq("id", params.id);
      }
      await recordArrival({ bookingId: params.id, latitude, longitude });
    } else {
      await recordCheckout({
        bookingId: params.id,
        cleanerId: booking.cleaner_id,
        latitude,
        longitude,
      });
    }
    await auth.admin
      .from("location_override_requests")
      .update({
        reviewed_at: new Date().toISOString(),
        reviewed_by: auth.user.id,
        status: "approved",
      })
      .eq("booking_id", params.id)
      .eq("event_type", eventType)
      .eq("status", "pending");
    await logAdminAction({
      action,
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "booking",
      metadata: { latitude, longitude },
      reason: note,
    });
    return NextResponse.json({ success: true });
  }

  let updates: Record<string, unknown> = {};
  let excludeCleanerIds: string[] = [];
  let guardOverride = false;
  let bypassedGuards: string[] = [];

  const requestedCleaners = Array.from(
    new Set([...(cleanerIds ?? []), ...(cleanerId ? [cleanerId] : [])]),
  );
  if (
    (action === "assignTeam" || action === "reassign") &&
    requestedCleaners.length
  ) {
    const allowed = await filterCleanersForBooking(
      auth.admin,
      params.id,
      requestedCleaners,
    );
    if (allowed.length !== requestedCleaners.length) {
      return NextResponse.json(
        {
          error:
            "Test (seed) cleaners can't be assigned to real bookings, and real cleaners can't be assigned to test bookings.",
        },
        { status: 400 },
      );
    }
    // A hand-picked cleaner must pass the same mandatory checks the matching
    // engine enforces (DBS, insurance, right-to-work, no clashes). Ranking
    // factors like distance stay the admin's judgement, and the cleaner
    // still has to accept the offer.
    const failures: string[] = [];
    for (const id of requestedCleaners) {
      const check = await checkManualAssignment(
        auth.admin,
        {
          estimated_duration_hours: booking.estimated_duration_hours,
          id: params.id,
          scheduled_date: String(booking.scheduled_date),
          scheduled_start_time: String(booking.scheduled_start_time),
          service_type: String(booking.service_type),
        },
        id,
      );
      if (check.blockers.length) {
        failures.push(
          `${check.cleanerName ?? "A cleaner"}: ${check.blockers.map((blocker) => blocker.message).join("; ")}`,
        );
      }
    }
    if (failures.length) {
      return NextResponse.json(
        { error: `Can't assign: ${failures.join(" · ")}` },
        { status: 400 },
      );
    }
    if (preview && action === "reassign") {
      const cleanerName =
        (
          await auth.admin
            .from("profiles")
            .select("full_name")
            .eq("id", cleanerId!)
            .maybeSingle()
        ).data?.full_name ?? "the selected cleaner";
      return NextResponse.json({
        preview: true,
        sideEffects: [
          `${cleanerName} will be assigned and must accept the offer.`,
          "Any previous confirmation gate on this booking is cleared.",
          booking.cleaner_id
            ? "The current cleaner is replaced on this visit."
            : "This booking moves to matched.",
        ],
      });
    }
  }

  if (action === "assignTeam") {
    const ids = Array.from(new Set(cleanerIds ?? []));
    const needed = Math.max(1, Number(booking.allocated_cleaners ?? 1));
    if (!ids.length) {
      return NextResponse.json({ error: "Choose at least one cleaner" }, { status: 400 });
    }
    if (ids.length > needed) {
      return NextResponse.json(
        { error: `This job only needs ${needed} cleaners.` },
        { status: 400 },
      );
    }
    const primary = booking.cleaner_id ?? ids[0]!;
    // The primary is always on the team, so it counts towards the places.
    if (ids.filter((id) => id !== primary).length > needed - 1) {
      return NextResponse.json(
        { error: `This job only needs ${needed} cleaners, including the current one.` },
        { status: 400 },
      );
    }
    const teamRows = ids.map((id) => ({
      booking_id: params.id,
      cleaner_id: id,
      role: id === primary ? "primary" : "secondary",
    }));
    const { data: previousTeam } = await auth.admin
      .from("booking_team_members")
      .select("booking_id,cleaner_id,role")
      .eq("booking_id", params.id);
    await auth.admin.from("booking_team_members").delete().eq("booking_id", params.id);
    const { error: teamError } = await auth.admin
      .from("booking_team_members")
      .insert(teamRows);
    if (teamError) {
      // The database refuses unapproved cleaners or too many places; put the
      // team back as it was.
      if (previousTeam?.length) {
        await auth.admin.from("booking_team_members").insert(previousTeam);
      }
      return NextResponse.json({ error: teamError.message }, { status: 400 });
    }
    if (!booking.cleaner_id) {
      updates = { cleaner_id: primary, status: "matched", ...CLEAR_CONFIRMATION_GATE };
    }
    await auth.admin.from("matching_decisions").insert({
      booking_id: params.id,
      cleaner_id: primary,
      decision: "admin_team_assignment",
      reasons: { note, team: ids },
    });
  } else if (action === "reassign") {
    if (!cleanerId) {
      return NextResponse.json({ error: "Choose a cleaner" }, { status: 400 });
    }
    // A fresh assignment starts with no confirmation check pending. Without
    // this, a check the previous cleaner missed stays failed and the next
    // confirmation-gates run removes the new cleaner straight away.
    updates = { cleaner_id: cleanerId, status: "matched", ...CLEAR_CONFIRMATION_GATE };
    await auth.admin.from("matching_decisions").insert({
      booking_id: params.id,
      cleaner_id: cleanerId,
      decision: "admin_override_assignment",
      reasons: { note },
    });
  } else if (action === "rematch") {
    const canRematch =
      REMATCHABLE_PAYMENTS.has(booking.payment_status) &&
      (booking.payment_status !== "unpaid" ||
        Boolean(booking.stripe_payment_method_id));
    if (!canRematch) {
      return NextResponse.json(
        {
          error:
            "Only bookings with a saved card or active payment can be rematched. Refunded bookings cannot re-enter matching.",
        },
        { status: 400 },
      );
    }
    if (booking.cleaner_id) {
      excludeCleanerIds = [booking.cleaner_id];
    }
    updates = {
      cleaner_id: null,
      status: "pending_match",
      checkin_override_requested: false,
      checkout_override_requested: false,
    };
    await auth.admin.from("matching_decisions").insert({
      booking_id: params.id,
      cleaner_id: null,
      decision: "replacement_requested",
      reasons: { note, previous_cleaner_id: booking.cleaner_id },
    });
  } else {
    if (!status) {
      return NextResponse.json({ error: "Choose a status" }, { status: 400 });
    }
    // ADM-04.02: every admin status change goes through the guarded
    // transition service. Illegal moves are always refused; a failed
    // evidence guard needs a management override, never a silent pass.
    const evaluation = evaluateBookingTransition(booking, status);
    if (evaluation.kind === "illegal") {
      return NextResponse.json({ error: evaluation.message }, { status: 400 });
    }
    if (preview && status !== "cancelled") {
      const sideEffects: string[] = [
        `Status will move from ${booking.status.replaceAll("_", " ")} to ${status.replaceAll("_", " ")}.`,
      ];
      if (evaluation.kind === "guarded") {
        sideEffects.push(
          `Override required: ${evaluation.failures.join(" ")}`,
        );
      }
      if (status === "completed") {
        sideEffects.push(
          "Completion may schedule card capture and can need a second approval when evidence is missing or the booking is high value.",
        );
      }
      if (status === "in_progress") {
        sideEffects.push("Arrival time is recorded if it is not already set.");
      }
      if (
        status === "awaiting_customer_confirmation" ||
        status === "completed"
      ) {
        sideEffects.push("Finish time is recorded if it is not already set.");
      }
      return NextResponse.json({
        failures: evaluation.kind === "guarded" ? evaluation.failures : [],
        preview: true,
        sideEffects,
      });
    }
    // Manual completion (ADM-24.02): finishing a visit without recorded
    // start evidence, or completing a high-value booking (completion
    // schedules the card capture), needs a second admin's approval
    // instead of executing straight away.
    if (status === "completed") {
      const thresholds = await getApprovalThresholds();
      const amountPence = Math.round(Number(booking.amount_total ?? 0));
      const missingStart = !(
        booking.actual_start_time ||
        booking.checkin_verified ||
        booking.arrived_at
      );
      if (missingStart || amountPence > thresholds.manual_completion_pence) {
        const { data: open } = await auth.admin
          .from("approval_requests")
          .select("id")
          .eq("action_type", "manual_completion")
          .eq("entity_id", params.id)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .maybeSingle();
        if (open) {
          return NextResponse.json(
            { error: "A completion for this booking is already waiting for approval." },
            { status: 409 },
          );
        }
        const approval = await createApprovalRequest({
          actionType: "manual_completion",
          amountPence,
          entityId: params.id,
          entityType: "booking",
          payload: { note },
          reason: note,
          requestedBy: auth.user.id,
        });
        await logAdminAction({
          action: "approval_requested",
          adminId: auth.user.id,
          approvalRequestId: approval.id,
          entityId: approval.id,
          entityType: "approval_request",
          metadata: {
            actionType: "manual_completion",
            amountPence,
            bookingId: params.id,
            missingStart,
          },
          reason: note,
        });
        return NextResponse.json(
          { approval_request_id: approval.id, status: "pending_approval" },
          { status: 202 },
        );
      }
    }
    if (evaluation.kind === "guarded") {
      if (!override) {
        return NextResponse.json(
          { error: evaluation.failures.join(" ") },
          { status: 400 },
        );
      }
      if (!adminRolesOf(auth.profile).includes("management")) {
        return NextResponse.json(
          { error: "Only management can override a status check." },
          { status: 403 },
        );
      }
      guardOverride = true;
      bypassedGuards = evaluation.failures;
    }
    if (status === "no_show") {
      // The no-show flow owns its side effects (cleaner record, customer
      // notice, replacement matching), so delegate rather than raw-write.
      try {
        await handleNoShow(params.id);
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Couldn't mark this as a no-show.",
          },
          { status: 400 },
        );
      }
      await logAdminAction({
        action,
        adminId: auth.user.id,
        entityId: params.id,
        entityType: "booking",
        metadata: { override: guardOverride, status },
        reason: note,
      });
      return NextResponse.json({ success: true });
    }
    updates = { status };
    const nowIso = new Date().toISOString();
    if (status === "in_progress" && !booking.actual_start_time) {
      updates.actual_start_time = nowIso;
      updates.checkin_verified = true;
    }
    if (
      (status === "awaiting_customer_confirmation" || status === "completed") &&
      !booking.actual_end_time
    ) {
      updates.actual_end_time = nowIso;
      updates.cleaner_marked_complete_at = nowIso;
    }
    if (status === "cancelled") {
      if (preview) {
        const impact = await previewAdminCancellation(params.id, {
          waiveFee: Boolean(waiveFee),
        });
        return NextResponse.json({ preview: true, ...impact });
      }
      if (waiveFee && !hasPermission(adminRolesOf(auth.profile), "refunds:execute")) {
        return NextResponse.json(
          { error: "Only finance can waive a cancellation fee." },
          { status: 403 },
        );
      }
      try {
        const impact = await executeAdminCancellation({
          actorId: auth.user.id,
          bookingId: params.id,
          reasonNote: note,
          waiveFee: Boolean(waiveFee),
        });
        await logAdminAction({
          action,
          adminId: auth.user.id,
          entityId: params.id,
          entityType: "booking",
          metadata: {
            cancellationFeePence: impact.feePence,
            cleanerCompensationPence: impact.cleanerCompensationPence,
            override: guardOverride,
            status,
            waiveFee: Boolean(waiveFee),
          },
          reason: note,
        });
        await noteBookingInZoho(
          params.id,
          "Cancelled by Mundoria",
          [
            `${auth.profile?.full_name ?? "Mundoria admin"} cancelled the booking.`,
            impact.feePence > 0
              ? `Cancellation fee £${(impact.feePence / 100).toFixed(2)}.`
              : waiveFee
                ? "Late-cancellation fee waived."
                : "No cancellation fee.",
            impact.cleanerCompensationPence > 0
              ? `Cleaner compensation £${(impact.cleanerCompensationPence / 100).toFixed(2)}.`
              : null,
            `Note: ${note}`,
          ]
            .filter(Boolean)
            .join(" "),
        ).catch(() => undefined);
        return NextResponse.json({
          cancellationFeePence: impact.feePence,
          cleanerCompensationPence: impact.cleanerCompensationPence,
          refundPence: impact.refundPence,
          success: true,
          waiveFee: Boolean(waiveFee),
        });
      } catch (error) {
        return NextResponse.json(
          {
            error:
              error instanceof Error
                ? error.message
                : "Couldn't cancel this booking.",
          },
          { status: 400 },
        );
      }
    }
    // Bringing a cancelled visit back: count it as just set, so the
    // no-cleaner cutoff gives it until 2 hours before if it's soon.
    if (booking.status === "cancelled" && (status === "pending_match" || status === "matched")) {
      updates.schedule_changed_at = nowIso;
    }
  }

  if (Object.keys(updates).length) {
    const { error } = await auth.admin
      .from("bookings")
      .update(updates)
      .eq("id", params.id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }

  if (
    action === "status" &&
    status &&
    ["confirmed", "cleaner_en_route", "in_progress"].includes(status)
  ) {
    await maybeAuthorizeBookingIfDue(params.id).catch(() => undefined);
  }

  // Payment follows the admin's status change.
  if (
    action === "status" &&
    (status === "awaiting_customer_confirmation" || status === "completed") &&
    booking.status !== "awaiting_customer_confirmation" &&
    booking.status !== "completed"
  ) {
    // Finished visits are charged next day, as with a normal check-out.
    await ensureCaptureScheduled(params.id, booking.payment_status);
  }
  // A hand-picked cleaner gets a live offer to accept, plus a push and email.
  if (action === "reassign" && cleanerId) {
    await offerAdminAssignedJob(params.id, cleanerId).catch(() => undefined);
  }
  if (action === "assignTeam" && !booking.cleaner_id && updates.cleaner_id) {
    await offerAdminAssignedJob(params.id, String(updates.cleaner_id)).catch(
      () => undefined,
    );
  }

  let matchResult: unknown = null;
  if (action === "rematch") {
    try {
      matchResult = await runMatchingEngine(params.id, { excludeCleanerIds });
    } catch (matchError) {
      return NextResponse.json(
        {
          error:
            matchError instanceof Error
              ? matchError.message
              : "Rematch saved, but matching failed to run.",
          rematched: true,
        },
        { status: 400 },
      );
    }
  }

  await logAdminAction({
    action,
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "booking",
    metadata: {
      bypassedGuards: bypassedGuards.length ? bypassedGuards : undefined,
      cleanerId,
      matchResult,
      override: guardOverride || undefined,
      status,
    },
    reason: note,
  });
  const adminName = auth.profile?.full_name ?? "Mundoria admin";
  await noteBookingInZoho(
    params.id,
    action === "status" && status === "cancelled"
      ? "Cancelled by Mundoria"
      : action === "status" && status === "completed"
        ? "Completed"
        : "Changed by Mundoria",
    [
      action === "status" && status ? `${adminName} set the status to ${status.replaceAll("_", " ")}.` : null,
      action === "reassign" ? `${adminName} ${cleanerId ? "assigned a new cleaner" : "removed the cleaner"}.` : null,
      action === "assignTeam" ? `${adminName} assigned the cleaning team.` : null,
      action === "rematch" ? `${adminName} started matching again.` : null,
      action === "status" && status === "cancelled" && booking.payment_status === "held" ? "The card hold was released." : null,
      guardOverride ? `Management override bypassed: ${bypassedGuards.join(" ")}` : null,
      `Note: ${note}`,
    ]
      .filter(Boolean)
      .join(" "),
  );
  return NextResponse.json({ success: true, matchResult });
}
