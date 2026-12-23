import { logAdminAction } from "@/lib/admin/auth";
import { loadCronHealth } from "@/lib/admin/system-health";
import { checkoutDeadlines } from "@/lib/bookings/checkout-timing";
import { dbsRenewalDate } from "@/lib/cleaner/document-due";
import { callsConfigured } from "@/lib/outreach/config";
import { voiceHealth } from "@/lib/outreach/voice";
import {
  HOLD_ALERT_AFTER_DAYS,
  isHoldNearingExpiry,
} from "@/lib/payments/hold-guard";
import { VISIT_DELIVERED_STATUSES } from "@/lib/payments/capture-gate";
import { createAdminClient } from "@/lib/supabase/admin";
import { zohoSyncBacklog } from "@/lib/zoho/sync-jobs";

/**
 * Action items (ADM-02.01): the data model behind the admin action
 * centre. Producers report signals; each signal carries a dedupe key,
 * so a repeat signal updates the same open item instead of duplicating
 * it, and a signal that returns after resolution reopens the item with
 * an incremented occurrence count.
 *
 * Two producer styles feed the same upsert:
 * - Signal sites raise an item the moment something happens (for
 *   example, a cleaner no-show).
 * - The sweep (runActionItemSweep, on the action-items cron) scans
 *   current state for every known signal, upserts what it finds, and
 *   auto-resolves open items whose condition has cleared.
 */

export const ACTION_ITEM_TYPES = [
  "preauth_failed",
  "capture_failed",
  "hold_expiring",
  "hold_expired",
  "checkout_overdue",
  "payout_failed",
  "no_cleaner",
  "cleaner_no_show",
  "document_expiring",
  "dispute_opened",
  "chargeback_opened",
  "delivery_failed",
  "cron_stale",
  "integration_degraded",
] as const;

export type ActionItemType = (typeof ACTION_ITEM_TYPES)[number];
export type ActionItemPriority = "urgent" | "high" | "normal";

export interface ActionItemSignal {
  bookingId?: string | null;
  cleanerId?: string | null;
  customerId?: string | null;
  dedupeKey: string;
  detail?: string | null;
  dueAt?: string | null;
  payoutId?: string | null;
  priority: ActionItemPriority;
  title: string;
  type: ActionItemType;
}

type UpsertOutcome = "created" | "reopened" | "touched";

export async function upsertActionItem(
  signal: ActionItemSignal,
): Promise<UpsertOutcome> {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { data: existing } = await admin
    .from("action_items")
    .select("id, status, occurrence_count")
    .eq("dedupe_key", signal.dedupeKey)
    .maybeSingle();

  if (!existing) {
    const { error } = await admin.from("action_items").insert({
      booking_id: signal.bookingId ?? null,
      cleaner_id: signal.cleanerId ?? null,
      customer_id: signal.customerId ?? null,
      dedupe_key: signal.dedupeKey,
      detail: signal.detail ?? null,
      due_at: signal.dueAt ?? null,
      payout_id: signal.payoutId ?? null,
      priority: signal.priority,
      title: signal.title,
      type: signal.type,
    });
    if (error) throw new Error(error.message);
    return "created";
  }

  const reopening =
    existing.status === "resolved" || existing.status === "dismissed";
  const { error } = await admin
    .from("action_items")
    .update({
      detail: signal.detail ?? null,
      due_at: signal.dueAt ?? null,
      last_seen_at: now,
      occurrence_count: reopening
        ? Number(existing.occurrence_count ?? 1) + 1
        : existing.occurrence_count,
      priority: signal.priority,
      resolution: reopening ? null : undefined,
      resolved_at: reopening ? null : undefined,
      resolved_by: reopening ? null : undefined,
      status: reopening ? "open" : existing.status,
      title: signal.title,
      updated_at: now,
    })
    .eq("id", existing.id);
  if (error) throw new Error(error.message);
  return reopening ? "reopened" : "touched";
}

/** Resolve one item by hand (ADM-02.02 UI); system auto-resolve uses the sweep. */
export async function resolveActionItem(
  id: string,
  resolvedBy: string,
  resolution: string,
) {
  const admin = createAdminClient();
  const now = new Date().toISOString();
  const { error } = await admin
    .from("action_items")
    .update({
      resolution,
      resolved_at: now,
      resolved_by: resolvedBy,
      status: "resolved",
      updated_at: now,
    })
    .eq("id", id)
    .in("status", ["open", "acknowledged", "snoozed"]);
  if (error) throw new Error(error.message);
}

function visitStart(date: unknown, time: unknown): Date | null {
  if (!date) return null;
  const parsed = new Date(`${String(date)}T${String(time ?? "00:00:00")}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const UK_DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  timeZone: "Europe/London",
  weekday: "short",
});

function visitLabel(date: unknown, time: unknown) {
  const start = visitStart(date, time);
  return start ? UK_DATE_TIME.format(start) : "an unknown time";
}

function friendlyDateTime(value: unknown) {
  if (!value) return "an unknown time";
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime())
    ? "an unknown time"
    : UK_DATE_TIME.format(parsed);
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

async function preauthFailedSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, cleaner_id, scheduled_date, scheduled_start_time",
    )
    .not("payment_preauth_failed_at", "is", null)
    .not("status", "in", "(cancelled,completed)")
    .limit(500);
  const now = Date.now();
  return (data ?? []).map((booking) => {
    const start = visitStart(booking.scheduled_date, booking.scheduled_start_time);
    return {
      bookingId: booking.id,
      cleanerId: booking.cleaner_id,
      customerId: booking.customer_id,
      dedupeKey: `preauth_failed:${booking.id}`,
      detail: `The card authorisation failed for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)}. The customer needs a working card before the visit.`,
      dueAt: start?.toISOString() ?? null,
      priority:
        start && start.getTime() - now <= 48 * HOUR_MS ? "urgent" : "high",
      title: "Card authorisation failed",
      type: "preauth_failed",
    } satisfies ActionItemSignal;
  });
}

async function captureFailedSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  // Only after three daily retries are exhausted (no further schedule) and
  // the amount has not been written off (ADM-11.02).
  // Hold-expired bookings use their own type so wording stays accurate.
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, cleaner_id, scheduled_date, scheduled_start_time, payment_capture_attempt_count, payment_capture_failure_reason",
    )
    .not("payment_capture_failed_at", "is", null)
    .is("payment_capture_scheduled_for", null)
    .is("payment_write_off_at", null)
    .gte("payment_capture_attempt_count", 3)
    .neq("payment_status", "released")
    .neq("status", "cancelled")
    .limit(500);
  const failed = (data ?? [])
    .filter(
      (booking) =>
        !String(booking.payment_capture_failure_reason ?? "").includes(
          "Card hold expired",
        ),
    )
    .map((booking) => ({
      bookingId: booking.id,
      cleanerId: booking.cleaner_id,
      customerId: booking.customer_id,
      dedupeKey: `capture_failed:${booking.id}`,
      detail: `Capturing the payment failed three times after the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)}. The clean is done but Mundoria has not been paid. Send a payment link or write the amount off.`,
      dueAt: null,
      priority: "high",
      title: "Payment capture failed",
      type: "capture_failed",
    } satisfies ActionItemSignal));
  // F01: a held payment whose charge time has come, but the visit was never
  // checked out or completed. The automatic charge refuses these, so the
  // customer isn't charged for a visit that may not have happened; Operations
  // decide (complete the visit so it charges, capture by hand, or release).
  const { data: waiting } = await admin
    .from("bookings")
    .select("id, customer_id, cleaner_id, scheduled_date, scheduled_start_time, status, amount_total")
    .eq("payment_status", "held")
    .not("payment_capture_scheduled_for", "is", null)
    .lte("payment_capture_scheduled_for", new Date().toISOString())
    .is("payment_capture_paused_at", null)
    .is("payment_write_off_at", null)
    .not("status", "in", `(${["cancelled", ...VISIT_DELIVERED_STATUSES].join(",")})`)
    .limit(500);
  const blocked = (waiting ?? []).map<ActionItemSignal>((booking) => ({
    bookingId: booking.id,
    cleanerId: booking.cleaner_id,
    customerId: booking.customer_id,
    dedupeKey: `capture_blocked:${booking.id}`,
    detail: `The £${(Number(booking.amount_total ?? 0) / 100).toFixed(2)} charge for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)} is due, but the visit is still “${String(booking.status).replaceAll("_", " ")}” with no cleaner checkout, so the card has not been charged. Check what happened: if the clean was done, complete the visit and the charge will run; if not, release the hold. Card holds expire after about 7 days.`,
    dueAt: null,
    priority: "urgent",
    title: "Charge held back: visit not completed",
    type: "capture_failed",
  }));
  return [...failed, ...blocked];
}

async function holdExpiringSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, cleaner_id, scheduled_date, scheduled_start_time, payment_authorized_at, payment_capture_scheduled_for, amount_total",
    )
    .eq("payment_status", "held")
    .is("payment_capture_scheduled_for", null)
    .not("payment_authorized_at", "is", null)
    .not("status", "in", "(cancelled,completed)")
    .limit(500);
  const now = Date.now();
  return (data ?? [])
    .filter((booking) =>
      isHoldNearingExpiry({
        authorizedAt: booking.payment_authorized_at,
        captureScheduledFor: booking.payment_capture_scheduled_for,
        now,
      }),
    )
    .map((booking) => {
      const authorizedAt = Date.parse(String(booking.payment_authorized_at));
      const expiresAt = Number.isFinite(authorizedAt)
        ? new Date(authorizedAt + 7 * DAY_MS)
        : null;
      return {
        bookingId: booking.id,
        cleanerId: booking.cleaner_id,
        customerId: booking.customer_id,
        dedupeKey: `hold_expiring:${booking.id}`,
        detail: `A £${(Number(booking.amount_total ?? 0) / 100).toFixed(2)} card hold for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)} is ${HOLD_ALERT_AFTER_DAYS}+ days old and capture has not been scheduled yet. If Stripe’s hold expires, the money goes back to the customer automatically.`,
        dueAt: expiresAt?.toISOString() ?? null,
        priority: "urgent",
        title: "Card hold nearing Stripe expiry",
        type: "hold_expiring",
      } satisfies ActionItemSignal;
    });
}

async function holdExpiredSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, cleaner_id, scheduled_date, scheduled_start_time, amount_total, payment_capture_failure_reason",
    )
    .eq("payment_status", "unpaid")
    .not("payment_capture_failed_at", "is", null)
    .is("payment_write_off_at", null)
    .neq("status", "cancelled")
    .limit(500);
  return (data ?? [])
    .filter((booking) =>
      String(booking.payment_capture_failure_reason ?? "").includes(
        "Card hold expired",
      ),
    )
    .map((booking) => ({
      bookingId: booking.id,
      cleanerId: booking.cleaner_id,
      customerId: booking.customer_id,
      dedupeKey: `hold_expired:${booking.id}`,
      detail: `The £${(Number(booking.amount_total ?? 0) / 100).toFixed(2)} card hold for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)} was released by Stripe before Mundoria charged it. Confirm whether the clean happened, then send a payment link or write the amount off.`,
      dueAt: null,
      priority: "urgent",
      title: "Card hold expired. Money returned to customer",
      type: "hold_expired",
    }));
}

async function checkoutOverdueSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 2 * DAY_MS).toISOString().slice(0, 10);
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, cleaner_id, scheduled_date, scheduled_start_time, actual_start_time, actual_end_time, estimated_duration_hours, cleaner_marked_complete_at",
    )
    .eq("payment_status", "held")
    .in("status", [
      "confirmed",
      "cleaner_en_route",
      "in_progress",
      "awaiting_customer_confirmation",
    ])
    .is("actual_end_time", null)
    .is("cleaner_marked_complete_at", null)
    .gte("scheduled_date", from)
    .lte("scheduled_date", today)
    .limit(500);
  const now = Date.now();
  return (data ?? []).flatMap<ActionItemSignal>((booking) => {
    const deadlines = checkoutDeadlines(booking);
    if (!deadlines || now < deadlines.overdueAt) return [];
    return [
      {
        bookingId: booking.id,
        cleanerId: booking.cleaner_id,
        customerId: booking.customer_id,
        dedupeKey: `checkout_overdue:${booking.id}`,
        detail: `The visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)} still has no cleaner checkout two hours after its expected finish.`,
        dueAt: new Date(deadlines.overdueAt).toISOString(),
        priority: "high",
        title: "Cleaner checkout overdue",
        type: "checkout_overdue",
      },
    ];
  });
}

async function payoutFailedSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("payouts")
    .select("id, cleaner_id, failure_reason, period_end")
    .eq("status", "failed")
    .limit(500);
  return (data ?? []).map((payout) => ({
    cleanerId: payout.cleaner_id,
    dedupeKey: `payout_failed:${payout.id}`,
    detail: `A cleaner payout failed${payout.failure_reason ? `: ${String(payout.failure_reason)}` : "."} Check the cleaner's payout details before retrying.`,
    dueAt: null,
    payoutId: payout.id,
    priority: "high",
    title: "Cleaner payout failed",
    type: "payout_failed",
  }));
}

async function noCleanerSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, scheduled_date, scheduled_start_time",
    )
    .eq("status", "pending_match")
    .limit(500);
  const now = Date.now();
  return (data ?? [])
    .map((booking) => ({
      booking,
      start: visitStart(booking.scheduled_date, booking.scheduled_start_time),
    }))
    .filter(({ start }) => start !== null && start.getTime() - now <= 4 * HOUR_MS)
    .map(({ booking, start }) => ({
      bookingId: booking.id,
      customerId: booking.customer_id,
      dedupeKey: `no_cleaner:${booking.id}`,
      detail: `No cleaner has been found for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)} and the start is close. Assign a cleaner manually or tell the customer.`,
      dueAt: start?.toISOString() ?? null,
      priority:
        start && start.getTime() - now <= 2 * HOUR_MS ? "urgent" : "high",
      title: "No cleaner yet for a visit starting soon",
      type: "no_cleaner",
    }));
}

async function noShowSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("bookings")
    .select(
      "id, customer_id, no_show_cleaner_id, replacement_deadline, scheduled_date, scheduled_start_time",
    )
    .eq("status", "no_show")
    .limit(500);
  return (data ?? []).map((booking) => ({
    bookingId: booking.id,
    cleanerId: booking.no_show_cleaner_id,
    customerId: booking.customer_id,
    dedupeKey: `cleaner_no_show:${booking.id}`,
    detail: `The cleaner did not arrive for the visit on ${visitLabel(booking.scheduled_date, booking.scheduled_start_time)}. A replacement is needed.`,
    dueAt: booking.replacement_deadline ?? null,
    priority: "high",
    title: "Cleaner no-show. Replacement needed",
    type: "cleaner_no_show",
  }));
}

async function documentSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("cleaner_profiles")
    .select("id, right_to_work_expires_on, dbs_issued_on")
    .in("status", ["certified", "active"])
    .limit(1000);
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const signals: ActionItemSignal[] = [];
  const cleanerIdsNeedingOps: string[] = [];

  for (const cleaner of data ?? []) {
    const documents: Array<{ expires: string | null; kind: string; label: string }> = [
      {
        expires: cleaner.right_to_work_expires_on
          ? String(cleaner.right_to_work_expires_on).slice(0, 10)
          : null,
        kind: "right_to_work",
        label: "Right to work",
      },
      {
        expires: dbsRenewalDate(cleaner.dbs_issued_on as string | null),
        kind: "dbs",
        label: "DBS",
      },
    ];
    let needsOps = false;
    for (const document of documents) {
      if (!document.expires) continue;
      const expiry = new Date(`${document.expires}T12:00:00Z`);
      if (Number.isNaN(expiry.getTime())) continue;
      const daysLeft = Math.floor((expiry.getTime() - now) / DAY_MS);
      if (daysLeft > 30) continue;
      if (daysLeft <= 7) needsOps = true;
      signals.push({
        cleanerId: cleaner.id,
        dedupeKey: `document_expiring:${cleaner.id}:${document.kind}`,
        detail:
          daysLeft < 0
            ? `${document.label} expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} ago. The cleaner should not be assigned until it is renewed.`
            : `${document.label} expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}. Ask the cleaner to renew it in time.`,
        dueAt: expiry.toISOString(),
        priority: daysLeft <= 1 ? "urgent" : daysLeft <= 7 || daysLeft < 0 ? "high" : "normal",
        title:
          daysLeft < 0
            ? `${document.label} document expired`
            : `${document.label} document expiring soon`,
        type: "document_expiring",
      });
    }
    if (needsOps) cleanerIdsNeedingOps.push(cleaner.id);
  }

  // Flag future visits whose assigned cleaner’s document expires before the day (ADM-09.01).
  if (cleanerIdsNeedingOps.length) {
    const { data: bookings } = await admin
      .from("bookings")
      .select(
        "id,customer_id,cleaner_id,scheduled_date,scheduled_start_time,status",
      )
      .in("cleaner_id", cleanerIdsNeedingOps)
      .gte("scheduled_date", today)
      .in("status", [
        "matched",
        "confirmed",
        "cleaner_en_route",
        "awaiting_payment",
        "pending_match",
      ])
      .limit(1000);
    const cleanerById = new Map((data ?? []).map((row) => [row.id as string, row]));
    for (const booking of bookings ?? []) {
      const cleaner = cleanerById.get(booking.cleaner_id as string);
      if (!cleaner) continue;
      const visitDay = String(booking.scheduled_date).slice(0, 10);
      const docs: Array<{ expires: string | null; label: string }> = [
        {
          expires: cleaner.right_to_work_expires_on
            ? String(cleaner.right_to_work_expires_on).slice(0, 10)
            : null,
          label: "Right to work",
        },
        {
          expires: dbsRenewalDate(cleaner.dbs_issued_on as string | null),
          label: "DBS",
        },
      ];
      const hitting = docs.filter(
        (doc) => doc.expires && doc.expires < visitDay,
      );
      if (!hitting.length) continue;
      signals.push({
        bookingId: booking.id as string,
        cleanerId: booking.cleaner_id as string,
        customerId: booking.customer_id as string,
        dedupeKey: `document_expiring:booking:${booking.id}`,
        detail: `${hitting.map((doc) => doc.label).join(", ")} expires before the visit on ${visitDay}. Reassign or get a renewal before then.`,
        dueAt: new Date(`${visitDay}T09:00:00Z`).toISOString(),
        priority: "high",
        title: "Assigned cleaner document expires before visit",
        type: "document_expiring",
      });
    }
  }

  return signals;
}

async function disputeSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("disputes")
    .select("id, booking_id, raised_by, type, created_at")
    .in("status", ["open", "under_review"])
    .limit(500);
  return (data ?? []).map((dispute) => ({
    bookingId: dispute.booking_id,
    customerId: dispute.raised_by,
    dedupeKey: `dispute_opened:${dispute.id}`,
    detail: `A ${String(dispute.type).replaceAll("_", " ")} dispute was opened on ${friendlyDateTime(dispute.created_at)}. Review the booking and respond to the customer.`,
    dueAt: null,
    priority: "high",
    title: "Customer dispute opened",
    type: "dispute_opened",
  }));
}

async function chargebackSignals(): Promise<ActionItemSignal[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("stripe_chargebacks")
    .select("id,booking_id,amount_pence,evidence_due_by,stripe_dispute_id,status")
    .in("status", [
      "needs_response",
      "warning_needs_response",
      "under_review",
      "warning_under_review",
    ])
    .limit(500);
  return (data ?? []).map((row) => ({
    bookingId: row.booking_id,
    dedupeKey: `chargeback_opened:${row.stripe_dispute_id}`,
    detail: `A Stripe chargeback of £${(Number(row.amount_pence) / 100).toFixed(2)} is ${String(row.status).replaceAll("_", " ")}. Open the chargeback case to assemble evidence.`,
    dueAt: row.evidence_due_by,
    priority: "urgent" as const,
    title: "Stripe chargeback opened",
    type: "chargeback_opened" as const,
  }));
}

async function cronStaleSignals(): Promise<ActionItemSignal[]> {
  const rows = await loadCronHealth();
  return rows
    .filter((row) => row.stale)
    .map((row) => ({
      dedupeKey: `cron_stale:${row.id}`,
      detail: row.lastSuccessAt
        ? `${row.title} last succeeded at ${friendlyDateTime(row.lastSuccessAt)} (schedule ${row.schedule}). Check cron-job.org and /admin/system-health.`
        : `${row.title} has no successful heartbeat yet (schedule ${row.schedule}). Confirm the cron-job.org job is posting with CRON_SECRET.`,
      dueAt: null,
      priority: "high" as const,
      title: `Cron overdue: ${row.title}`,
      type: "cron_stale" as const,
    }));
}

async function integrationDegradedSignals(): Promise<ActionItemSignal[]> {
  const signals: ActionItemSignal[] = [];
  // A blocked team inbox silently drops every internal alert emailed to it.
  const { teamInboxBlockedSignals } = await import("@/lib/email/team-inbox");
  signals.push(...(await teamInboxBlockedSignals().catch(() => [])));
  // Signed-out journeys (sign-in, booking links) broken on the live site.
  const { journeyHealthSignals } = await import("@/lib/health/journey-monitor");
  signals.push(...(await journeyHealthSignals().catch(() => [])));
  const zoho = await zohoSyncBacklog().catch(() => null);
  if (
    zoho &&
    (zoho.failedLastDay > 0 ||
      (zoho.oldestPendingAt &&
        Date.now() - Date.parse(zoho.oldestPendingAt) >= 60 * 60_000))
  ) {
    signals.push({
      dedupeKey: "integration_degraded:zoho_sync",
      detail: `${zoho.failedLastDay} Zoho change(s) refused in the last day; ${zoho.pending} waiting${
        zoho.oldestPendingAt
          ? `, oldest since ${friendlyDateTime(zoho.oldestPendingAt)}`
          : ""
      }. Open System health or Voice for the queue.`,
      dueAt: null,
      priority: zoho.failedLastDay > 0 ? "high" : "normal",
      title: "Zoho sync queue is unhealthy",
      type: "integration_degraded",
    });
  }

  if (callsConfigured()) {
    const health = await voiceHealth().catch(() => ({
      configured: false,
      latencyMs: 0,
      ok: false,
    }));
    if (!health.ok) {
      signals.push({
        dedupeKey: "integration_degraded:voice",
        detail:
          "The voice server did not answer its health check. Open System health or Voice to investigate.",
        dueAt: null,
        priority: "high",
        title: "Voice integration degraded",
        type: "integration_degraded",
      });
    }
  }

  return signals;
}

const PRODUCERS: Array<{
  run: () => Promise<ActionItemSignal[]>;
  type: ActionItemType;
}> = [
  { run: preauthFailedSignals, type: "preauth_failed" },
  { run: captureFailedSignals, type: "capture_failed" },
  { run: holdExpiringSignals, type: "hold_expiring" },
  { run: holdExpiredSignals, type: "hold_expired" },
  { run: checkoutOverdueSignals, type: "checkout_overdue" },
  { run: payoutFailedSignals, type: "payout_failed" },
  { run: noCleanerSignals, type: "no_cleaner" },
  { run: noShowSignals, type: "cleaner_no_show" },
  { run: documentSignals, type: "document_expiring" },
  { run: disputeSignals, type: "dispute_opened" },
  { run: chargebackSignals, type: "chargeback_opened" },
  { run: cronStaleSignals, type: "cron_stale" },
  { run: integrationDegradedSignals, type: "integration_degraded" },
];

export interface SweepSummary {
  autoResolved: number;
  byType: Record<string, { created: number; reopened: number; seen: number }>;
  created: number;
  reopened: number;
  touched: number;
  unsnoozed: number;
}

/**
 * Reconcile action items with current state: upsert every live signal,
 * then auto-resolve open items of each swept type whose condition has
 * cleared. Safe to run repeatedly (and on the cron schedule).
 */
export async function runActionItemSweep(): Promise<SweepSummary> {
  const admin = createAdminClient();
  const summary: SweepSummary = {
    autoResolved: 0,
    byType: {},
    created: 0,
    reopened: 0,
    touched: 0,
    unsnoozed: 0,
  };

  // Expired snoozes come back to the open queue (ADM-02.02).
  const { data: woken, error: wakeError } = await admin
    .from("action_items")
    .update({ snoozed_until: null, status: "open", updated_at: new Date().toISOString() })
    .eq("status", "snoozed")
    .lte("snoozed_until", new Date().toISOString())
    .select("id");
  if (!wakeError) summary.unsnoozed = woken?.length ?? 0;

  for (const producer of PRODUCERS) {
    const signals = await producer.run();
    summary.byType[producer.type] = { created: 0, reopened: 0, seen: signals.length };
    for (const signal of signals) {
      const outcome = await upsertActionItem(signal);
      summary[outcome] += 1;
      if (outcome !== "touched") summary.byType[producer.type][outcome] += 1;
    }

    const liveKeys = signals.map((signal) => signal.dedupeKey);
    const { data: openItems } = await admin
      .from("action_items")
      .select("id, dedupe_key")
      .eq("type", producer.type)
      .in("status", ["open", "acknowledged", "snoozed"])
      .limit(1000);
    const stale = (openItems ?? []).filter(
      (item) => !liveKeys.includes(item.dedupe_key),
    );
    if (stale.length) {
      const now = new Date().toISOString();
      const { error } = await admin
        .from("action_items")
        .update({
          resolution: "Condition cleared",
          resolved_at: now,
          status: "resolved",
          updated_at: now,
        })
        .in(
          "id",
          stale.map((item) => item.id),
        );
      if (!error) summary.autoResolved += stale.length;
    }
  }

  return summary;
}

/**
 * Record a sweep run in the audit trail as a system actor (ADM-25.01).
 * The entry doubles as the throttle stamp for opportunistic sweeps.
 */
export async function recordActionItemSweep(
  summary: SweepSummary,
  source: "cron" | "system",
): Promise<void> {
  await logAdminAction({
    action: "action_items_sweep",
    adminId: null,
    entityType: "action_item",
    metadata: {
      autoResolved: summary.autoResolved,
      created: summary.created,
      reopened: summary.reopened,
      touched: summary.touched,
      unsnoozed: summary.unsnoozed,
    },
    reason: "Action centre sweep",
    source,
  }).catch(() => undefined);
}

const SWEEP_THROTTLE_MS = 10 * 60 * 1000;

/**
 * Run the sweep if it has not run in the last few minutes (ADM-02.01).
 * Called when the action centre is opened, so the queue a human sees is
 * never stale even before an external cron schedule exists. The sweep is
 * idempotent, so overlapping runs are harmless.
 */
export async function maybeRunActionItemSweep(): Promise<boolean> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("admin_action_logs")
    .select("created_at")
    .eq("action", "action_items_sweep")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const last = data?.created_at ? new Date(data.created_at as string).getTime() : 0;
  if (Date.now() - last < SWEEP_THROTTLE_MS) return false;
  const summary = await runActionItemSweep();
  await recordActionItemSweep(summary, "system");
  return true;
}
