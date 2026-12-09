import { sendPushNotification } from "@/lib/notifications/send";
import {
  CLEANER_HOURLY_RATE_PENCE,
  cleanerRatePence,
  splitBookingAmount,
} from "@/lib/payments/cleaner-pay";
import { formatMoney } from "@/lib/customer/services";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

/** Custom rates admins may set, in pence per hour. */
export const CLEANER_RATE_MIN_PENCE = 100;
export const CLEANER_RATE_MAX_PENCE = 10000;

/** Upcoming visits whose pay can still follow a series-wide change. */
const FUTURE_OPEN_STATUSES = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
];

const RATE_COLUMNS =
  "id,status,cleaner_id,parent_booking_id,is_recurring,scheduled_date,amount_total,amount_cleaner,allocated_cleaners,cleaner_hours,estimated_duration_hours,cleaner_hourly_rate_pence";

type RateBooking = {
  allocated_cleaners: number | null;
  amount_cleaner: number | null;
  amount_total: number | null;
  cleaner_hourly_rate_pence: number | null;
  cleaner_hours: number | null;
  cleaner_id: string | null;
  estimated_duration_hours: number | null;
  id: string;
  is_recurring: boolean | null;
  parent_booking_id: string | null;
  scheduled_date: string;
  status: string;
};

export type CleanerRateScope = "visit" | "future";

export type CleanerRateResult = {
  /** Visits whose pay was updated. */
  updated: Array<{ id: string; from: number; to: number; scheduledDate: string }>;
  /** Future visits left alone because the cleaner has already been paid. */
  skippedPaid: number;
  ratePence: number;
  standard: boolean;
};

/** Cleaner pay already scheduled or sent for this visit (tips aside). */
async function payoutStarted(admin: AdminClient, bookingId: string) {
  const { count } = await admin
    .from("payout_items")
    .select("id", { count: "exact", head: true })
    .eq("booking_id", bookingId)
    .neq("kind", "tip");
  return (count ?? 0) > 0;
}

function payFor(booking: RateBooking, ratePence: number | null) {
  return splitBookingAmount(Number(booking.amount_total ?? 0), {
    allocatedCleaners: booking.allocated_cleaners,
    cleanerHours: booking.cleaner_hours,
    estimatedDurationHours: booking.estimated_duration_hours,
    hourlyRatePence: ratePence,
  });
}

/**
 * Set (or, with `ratePence: null`, reset to standard) what the cleaner earns
 * per hour on a booking. `future` also applies it to the series' upcoming
 * visits and to visits the series creates later.
 */
export async function setCleanerHourlyRate({
  admin,
  bookingId,
  ratePence,
  scope,
}: {
  admin: AdminClient;
  bookingId: string;
  ratePence: number | null;
  scope: CleanerRateScope;
}): Promise<CleanerRateResult> {
  if (
    ratePence != null &&
    (!Number.isInteger(ratePence) ||
      ratePence < CLEANER_RATE_MIN_PENCE ||
      ratePence > CLEANER_RATE_MAX_PENCE)
  ) {
    throw new Error("Enter an hourly rate between £1 and £100.");
  }
  // Setting the standard rate is the same as having no custom rate.
  const stored = ratePence === CLEANER_HOURLY_RATE_PENCE ? null : ratePence;

  const { data: target } = await admin
    .from("bookings")
    .select(RATE_COLUMNS)
    .eq("id", bookingId)
    .maybeSingle();
  if (!target) throw new Error("Booking not found.");
  const booking = target as unknown as RateBooking;
  if (booking.status === "cancelled") {
    throw new Error("This booking is cancelled. Reinstate it before changing the cleaner's pay.");
  }
  if (await payoutStarted(admin, booking.id)) {
    throw new Error(
      "The cleaner's pay for this visit has already gone into a payout, so it can't be changed here.",
    );
  }

  const visits: RateBooking[] = [booking];
  let skippedPaid = 0;
  const rootId = booking.parent_booking_id ?? booking.id;
  const inSeries = Boolean(booking.is_recurring);

  if (scope === "future" && inSeries) {
    const { data: rest } = await admin
      .from("bookings")
      .select(RATE_COLUMNS)
      .or(`parent_booking_id.eq.${rootId},id.eq.${rootId}`)
      .neq("id", booking.id)
      .gt("scheduled_date", booking.scheduled_date)
      .in("status", FUTURE_OPEN_STATUSES);
    for (const row of (rest ?? []) as unknown as RateBooking[]) {
      if (await payoutStarted(admin, row.id)) {
        skippedPaid += 1;
        continue;
      }
      visits.push(row);
    }
  }

  const updated: CleanerRateResult["updated"] = [];
  for (const visit of visits) {
    const split = payFor(visit, stored);
    const { error } = await admin
      .from("bookings")
      .update({ ...split, cleaner_hourly_rate_pence: stored })
      .eq("id", visit.id);
    if (error) throw new Error(error.message);
    updated.push({
      from: Number(visit.amount_cleaner ?? 0),
      id: visit.id,
      scheduledDate: visit.scheduled_date,
      to: split.amount_cleaner,
    });
  }

  if (scope === "future" && inSeries) {
    // Visits the series creates from now on start at this rate.
    const { error } = await admin
      .from("bookings")
      .update({ series_cleaner_hourly_rate_pence: stored })
      .eq("id", rootId);
    if (error) throw new Error(error.message);
  }

  await notifyCleaners(updated, visits);

  return {
    ratePence: cleanerRatePence(stored),
    skippedPaid,
    standard: stored == null,
    updated,
  };
}

async function notifyCleaners(
  updated: CleanerRateResult["updated"],
  visits: RateBooking[],
) {
  const byId = new Map(visits.map((visit) => [visit.id, visit]));
  const perCleaner = new Map<string, CleanerRateResult["updated"]>();
  for (const change of updated) {
    const cleanerId = byId.get(change.id)?.cleaner_id;
    if (!cleanerId || change.from === change.to) continue;
    perCleaner.set(cleanerId, [...(perCleaner.get(cleanerId) ?? []), change]);
  }
  for (const [cleanerId, changes] of Array.from(perCleaner.entries())) {
    const first = changes[0];
    const team = Math.max(1, Number(byId.get(first.id)?.allocated_cleaners ?? 1) || 1);
    const body =
      changes.length === 1
        ? `Your pay for the visit on ${first.scheduledDate} is now ${formatMoney(Math.floor(first.to / team))}.`
        : `Your pay has been updated for ${changes.length} upcoming visits, starting ${first.scheduledDate}.`;
    await sendPushNotification(cleanerId, "Job pay updated", body, {
      booking_id: first.id,
    }).catch(() => undefined);
  }
}
