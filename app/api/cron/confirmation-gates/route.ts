import { bookingStartUtc } from "@/lib/payments/uk-schedule";
import { addDays, format } from "date-fns";

import { checkoutDeadlines } from "@/lib/bookings/checkout-timing";
import { runCronJob } from "@/lib/cron/record-run";
import {
  closeEmergencyList,
  nextConfirmationGate,
  pruneEmergencyListConflicts,
} from "@/lib/matching/emergency-list";
import { alertAdmins } from "@/lib/notifications/admin";
import { notifyCleanerDayOf } from "@/lib/notifications/cleaner-day-of";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * T−24h / T−6h / T−1h confirmation gates + reserve prune + close at job start.
 */
export async function GET(request: Request) {
  return runCronJob(request, "confirmation-gates", async () => {
  const admin = createAdminClient();
  const now = new Date();
  const today = format(now, "yyyy-MM-dd");
  // T−24 opens at most 25 hours ahead, which can fall on the day after tomorrow.
  const horizon = format(addDays(now, 2), "yyyy-MM-dd");

  const { data: active } = await admin
    .from("bookings")
    .select(
      "id,cleaner_id,customer_id,scheduled_date,scheduled_start_time,status,confirmation_gate,confirmation_due_at,confirmation_responded_at,booking_protected",
    )
    .in("status", ["matched", "confirmed", "cleaner_en_route"])
    .gte("scheduled_date", today)
    .lte("scheduled_date", horizon);

  const opened: string[] = [];
  const failed: string[] = [];
  const pruned: string[] = [];
  const closed: string[] = [];

  for (const booking of active ?? []) {
    const start = bookingStartUtc(
      booking.scheduled_date,
      String(booking.scheduled_start_time).slice(0, 5),
    );
    if (!start) continue;

    if (start.getTime() <= now.getTime()) {
      if (booking.booking_protected) {
        await closeEmergencyList(booking.id);
        closed.push(booking.id);
      }
      continue;
    }

    const pruneResult = await pruneEmergencyListConflicts(booking.id);
    if (pruneResult.removed.length) pruned.push(booking.id);

    if (
      booking.confirmation_due_at &&
      booking.confirmation_gate &&
      booking.confirmation_gate !== "none" &&
      !booking.confirmation_responded_at &&
      new Date(booking.confirmation_due_at).getTime() <= now.getTime()
    ) {
      // A missed check no longer removes the cleaner: they keep the job,
      // admins are alerted to follow up, and the cleaner is reminded.
      // Clearing the due time stops this alert repeating on the next run;
      // the gate stays recorded, so the same check isn't reopened.
      await admin
        .from("bookings")
        .update({ confirmation_due_at: null })
        .eq("id", booking.id);
      const { data: cleaner } = booking.cleaner_id
        ? await admin.from("profiles").select("full_name,phone").eq("id", booking.cleaner_id).maybeSingle()
        : { data: null };
      const when = `${booking.scheduled_date} at ${String(booking.scheduled_start_time).slice(0, 5)}`;
      const gateLabel =
        booking.confirmation_gate === "t1"
          ? "1 hour"
          : booking.confirmation_gate === "t6"
            ? "6 hour"
            : "24 hour";
      await alertAdmins(
        "cleaner_missed_confirmation",
        "Cleaner hasn't confirmed a visit",
        `${cleaner?.full_name ?? "The assigned cleaner"} didn't answer the ${gateLabel} check for the visit on ${when}. They're still assigned. Contact them${cleaner?.phone ? ` (${cleaner.phone})` : ""} and reassign from Matching only if they can't make it.`,
        { booking_id: booking.id, cleaner_id: booking.cleaner_id, gate: booking.confirmation_gate },
      ).catch(() => undefined);
      if (booking.cleaner_id) {
        await notifyCleanerDayOf({
          body: `You didn't confirm your visit on ${when}. Open the job and confirm, or message Mundoria if you can't make it.`,
          bookingId: booking.id,
          cleanerId: booking.cleaner_id,
          title: "Please confirm your visit",
        });
      }
      failed.push(booking.id);
      continue;
    }

    const next = nextConfirmationGate(start, now);
    if (
      next &&
      booking.cleaner_id &&
      booking.status === "confirmed" &&
      booking.confirmation_gate !== next.gate
    ) {
      await admin
        .from("bookings")
        .update({
          confirmation_due_at: next.dueAt.toISOString(),
          confirmation_gate: next.gate,
          confirmation_responded_at: null,
        })
        .eq("id", booking.id);

      const visitAt = `${booking.scheduled_date} at ${String(booking.scheduled_start_time).slice(0, 5)}`;
      await notifyCleanerDayOf({
        body:
          next.gate === "t24"
            ? `Please confirm within 2 hours that you can still do your visit on ${visitAt}.`
            : next.gate === "t6"
              ? `Your visit on ${visitAt} is coming up. Please reconfirm you're still coming.`
              : `Your visit at ${String(booking.scheduled_start_time).slice(0, 5)} starts in about an hour. Open the job and tap Confirm, then I'm on my way when you set off.`,
        bookingId: booking.id,
        cleanerId: booking.cleaner_id,
        title: next.gate === "t1" ? "Your visit starts in an hour" : "Please confirm your visit",
      });
      opened.push(booking.id);
    }
  }

  const checkout = await chaseMissingCheckouts(admin, now);

  return {
    checkoutAlerts: checkout.alerted,
    checkoutReminders: checkout.reminded,
    closed: closed.length,
    failed: failed.length,
    opened: opened.length,
    pruned: pruned.length,
  };
  });
}

/** Send checkout reminders and escalations from one cron. */
async function chaseMissingCheckouts(
  admin: ReturnType<typeof createAdminClient>,
  now: Date,
) {
  const result = { alerted: 0, reminded: 0 };
  const since = addDays(now, -1).toISOString().slice(0, 10);
  const today = now.toISOString().slice(0, 10);
  const { data: bookings, error } = await admin
    .from("bookings")
    .select("id,cleaner_id,status,scheduled_date,scheduled_start_time,estimated_duration_hours,actual_start_time,actual_end_time,cleaner_marked_complete_at")
    .or(`status.eq.in_progress,and(status.in.(confirmed,cleaner_en_route,awaiting_customer_confirmation),payment_status.eq.held,scheduled_date.gte.${since},scheduled_date.lte.${today})`)
    .is("actual_end_time", null)
    .is("cleaner_marked_complete_at", null)
    .limit(240);
  if (error) throw new Error("Could not check bookings for missing checkout");

  for (const booking of bookings ?? []) {
    const deadlines = checkoutDeadlines(booking);
    if (!deadlines) continue;
    const overdue = now.getTime() >= deadlines.overdueAt;
    const shouldRemind = now.getTime() >= deadlines.remindAt &&
      (booking.status === "in_progress" || overdue);
    if (!shouldRemind) continue;

    const { data: sent, error: historyError } = await admin
      .from("matching_decisions")
      .select("decision,created_at")
      .eq("booking_id", booking.id)
      .in("decision", ["checkout_reminder", "checkout_overdue_alert"]);
    if (historyError) throw new Error("Could not load checkout notification history");

    // Old alerts sent before the actual deadline must not suppress a later, valid alert.
    const sentSince = (decision: string, deadline: number) =>
      (sent ?? []).some((row) => row.decision === decision && Date.parse(row.created_at) >= deadline);
    if (!sentSince("checkout_reminder", deadlines.remindAt) && booking.cleaner_id) {
      await notifyCleanerDayOf({
        body: "Your booked cleaning time has ended. If you’ve finished the visit, check out in the app.",
        bookingId: booking.id,
        cleanerId: booking.cleaner_id,
        title: "Don't forget to check out",
      });
      await admin.from("matching_decisions").insert({
        booking_id: booking.id,
        cleaner_id: booking.cleaner_id,
        decision: "checkout_reminder",
        reasons: { checkout_due_at: new Date(deadlines.remindAt).toISOString() },
      });
      result.reminded += 1;
    }

    if (overdue && !sentSince("checkout_overdue_alert", deadlines.overdueAt)) {
      await alertAdmins(
        "checkout_overdue",
        "Cleaner checkout overdue",
        `The visit on ${booking.scheduled_date} at ${String(booking.scheduled_start_time).slice(0, 5)} still has no checkout two hours after its expected finish.`,
        { booking_id: booking.id },
      );
      await admin.from("matching_decisions").insert({
        booking_id: booking.id,
        cleaner_id: booking.cleaner_id,
        decision: "checkout_overdue_alert",
        reasons: { checkout_due_at: new Date(deadlines.overdueAt).toISOString() },
      });
      result.alerted += 1;
    }
  }
  return result;
}
