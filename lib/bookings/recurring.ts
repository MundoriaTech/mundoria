import { addDays, addMonths, addWeeks, format, parseISO } from "date-fns";

import { deferredDiscountPence, parseDeferredOffer, type DeferredOffer } from "@/lib/bookings/deferred-offer";
import { loadServicePricing } from "@/lib/customer/pricing-config";
import { schedulePriceMultiplier } from "@/lib/customer/services";
import { bookedDurationHours, splitBookingAmount } from "@/lib/payments/cleaner-pay";
import type { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

export type ParentBooking = {
  address_id: string;
  allocated_cleaners: number | null;
  amount_cleaner: number | null;
  amount_platform: number | null;
  amount_total: number | null;
  cleaner_hours: number | null;
  cleaning_standard: string | null;
  discount_pence?: number | null;
  /** Address setup fee on the first visit only; never carried to repeats. */
  setup_fee_pence?: number | null;
  /** Admin-set cleaner rate for future visits in this series (null = standard). */
  series_cleaner_hourly_rate_pence?: number | null;
  /** Standard cleaner rate the series was booked at; repeats keep it. */
  cleaner_standard_rate_pence?: number | null;
  /** Promotion kept for the second visit (2-hour-or-less regular cleans). */
  deferred_offer?: unknown;
  commercial_spaces: unknown;
  customer_id: string;
  estimated_duration_hours: number | null;
  id: string;
  offer_free_hours?: number | null;
  pause_ends_on?: string | null;
  pause_starts_on?: string | null;
  prefer_same_cleaner: boolean | null;
  preferred_cleaner_id?: string | null;
  property_condition: string | null;
  recently_moved: boolean | null;
  recurrence_pattern: string | null;
  scheduled_date: string;
  scheduled_start_time: string;
  service_category: string | null;
  service_type: string;
  special_attention_areas: string[] | null;
  special_instructions: string | null;
  stripe_payment_method_id?: string | null;
};

/** How many unpaid future visits to keep queued ahead of the latest booking. */
const FOLLOW_ON_BUFFER = 1;

function nextDateAfter(
  startDate: string,
  pattern: "weekly" | "fortnightly" | "monthly" | "custom" | null,
  customDates: string[],
): string | null {
  if (pattern === "custom") {
    return customDates.find((date) => date > startDate) ?? null;
  }

  const start = parseISO(startDate);
  if (pattern === "monthly") {
    return format(addMonths(start, 1), "yyyy-MM-dd");
  }
  if (pattern === "fortnightly") {
    return format(addWeeks(start, 2), "yyyy-MM-dd");
  }
  // weekly (default for required recurring)
  return format(addWeeks(start, 1), "yyyy-MM-dd");
}

function followOnRow(
  parent: ParentBooking,
  scheduled_date: string,
  pattern: ParentBooking["recurrence_pattern"],
) {
  return {
    address_id: parent.address_id,
    allocated_cleaners: parent.allocated_cleaners ?? 1,
    cleaning_standard: parent.cleaning_standard,
    commercial_spaces: parent.commercial_spaces,
    customer_id: parent.customer_id,
    estimated_duration_hours: followOnDurationHours(parent),
    cleaner_hours: followOnCleanerHours(parent),
    is_recurring: true,
    parent_booking_id: parent.id,
    payment_status: "unpaid" as const,
    stripe_payment_method_id: parent.stripe_payment_method_id ?? null,
    prefer_same_cleaner: parent.prefer_same_cleaner ?? false,
    preferred_cleaner_id: parent.preferred_cleaner_id ?? null,
    property_condition: parent.property_condition,
    recently_moved: parent.recently_moved,
    recurrence_pattern: pattern,
    scheduled_date,
    scheduled_start_time: parent.scheduled_start_time,
    service_category: parent.service_category,
    service_type: parent.service_type,
    special_attention_areas: parent.special_attention_areas ?? [],
    special_instructions: parent.special_instructions,
    status: "pending_match" as const,
  };
}

/** Parent price without its one-off setup fee. */
function visitTotal(parent: ParentBooking) {
  const total = Number(parent.amount_total ?? 0);
  const fee = Math.max(0, Number(parent.setup_fee_pence ?? 0));
  return Math.max(0, total - fee);
}

function followOnGiftHours(parent: ParentBooking) {
  const gift = Number(parent.offer_free_hours ?? 0);
  return Number.isFinite(gift) && gift > 0 ? gift : 0;
}

function followOnDurationHours(parent: ParentBooking) {
  const work = Number(parent.estimated_duration_hours ?? 0);
  const billed = work - followOnGiftHours(parent);
  if (!Number.isFinite(work) || work <= 0) return parent.estimated_duration_hours;
  return Math.max(1, Number(billed.toFixed(2)));
}

function followOnCleanerHours(parent: ParentBooking) {
  if (parent.cleaner_hours == null) return parent.cleaner_hours;
  const billed = Number(parent.cleaner_hours) - followOnGiftHours(parent);
  if (!Number.isFinite(billed)) return parent.cleaner_hours;
  return Math.max(0, Number(billed.toFixed(2)));
}

/**
 * Cleaner pay for the hours a follow-on visit actually books, at the series'
 * custom rate when an admin set one, else the standard rate.
 */
function followOnSplit(parent: ParentBooking, totalPence: number, addOnIds: string[]) {
  return {
    ...splitBookingAmount(totalPence, {
      addOnIds,
      allocatedCleaners: parent.allocated_cleaners,
      cleanerHours: followOnCleanerHours(parent),
      estimatedDurationHours: followOnDurationHours(parent),
      hourlyRatePence: parent.series_cleaner_hourly_rate_pence,
      serviceType: parent.service_type,
      standardRatePence: parent.cleaner_standard_rate_pence,
    }),
    cleaner_hourly_rate_pence: parent.series_cleaner_hourly_rate_pence ?? null,
    // The series keeps the standard rate it was booked at.
    cleaner_standard_rate_pence: parent.cleaner_standard_rate_pence ?? null,
  };
}

type AddOnRow = { add_on_id: string; amount: number | null; label: string | null };

const HOURLY_SUPPLY_ADD_ON_IDS = new Set(["cleaning_products", "cleaning_equipment"]);

/**
 * The first visit's products/equipment were charged for its free gift hour
 * too. Repeats have no gift hour, so their supplies cover the billed hours only.
 */
function followOnAddOnRows(parent: ParentBooking, rows: AddOnRow[]): AddOnRow[] {
  const gift = followOnGiftHours(parent);
  const billed = Number(followOnDurationHours(parent) ?? 0);
  if (!gift || !(billed > 0)) return rows;
  const share = billed / (billed + gift);
  return rows.map((row) =>
    HOURLY_SUPPLY_ADD_ON_IDS.has(row.add_on_id) && row.amount != null
      ? { ...row, amount: Math.round(Number(row.amount) * share) }
      : row,
  );
}

/**
 * A follow-on visit keeps the parent's agreed rate and add-ons, but its
 * labour is re-priced for its own day and time (a monthly series can move
 * from a weekday to a weekend). Supplies and flat add-ons are unchanged:
 * schedule multipliers never apply to them.
 */
async function followOnPricing(admin: AdminClient, parent: ParentBooking) {
  const [{ data: addOns, error }, pricing] = await Promise.all([
    admin
      .from("booking_add_ons")
      .select("add_on_id,amount,label")
      .eq("booking_id", parent.id),
    loadServicePricing(),
  ]);
  if (error) throw new Error(error.message);
  const parentRows = (addOns ?? []) as AddOnRow[];
  const parentAddOnTotal = parentRows.reduce(
    (sum, row) => sum + Number(row.amount ?? 0),
    0,
  );
  const rows = followOnAddOnRows(parent, parentRows);
  const addOnIds = rows.map((row) => row.add_on_id);
  const addOnTotal = rows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  const parentTotal = visitTotal(parent);
  const parentMult = schedulePriceMultiplier(
    parent.scheduled_date,
    parent.scheduled_start_time?.slice(0, 5),
    pricing,
  );

  return {
    addOns: rows,
    amountsFor(date: string) {
      if (!parentTotal) {
        return {
          ...followOnSplit(parent, visitTotal(parent), addOnIds),
          amount_total: visitTotal(parent),
          cleaningPence: 0,
        };
      }
      // A first-visit discount (promo, 20% offer) doesn't carry to repeats.
      const labour = Math.max(
        0,
        parentTotal + Number(parent.discount_pence ?? 0) - parentAddOnTotal,
      );
      const mult = schedulePriceMultiplier(
        date,
        parent.scheduled_start_time?.slice(0, 5),
        pricing,
      );
      const cleaning = Math.round((labour * mult) / (parentMult || 1));
      const total = cleaning + addOnTotal;
      return { ...followOnSplit(parent, total, addOnIds), amount_total: total, cleaningPence: cleaning };
    },
  };
}

export async function prepareRecurringFollowOns(
  admin: AdminClient,
  parent: ParentBooking,
  dates: string[],
  pattern: ParentBooking["recurrence_pattern"],
) {
  const { data: extensions, error: extensionError } = await admin
    .from("booking_time_extensions")
    .select("minutes,status")
    .eq("booking_id", parent.id)
    .in("status", ["approved", "charged", "failed"]);
  if (extensionError) throw new Error(extensionError.message);
  const bookedParent = extensions?.length
    ? {
        ...parent,
        estimated_duration_hours: bookedDurationHours(parent.estimated_duration_hours, extensions),
      }
    : parent;
  const pricing = await followOnPricing(admin, bookedParent);
  const rows = dates.map((date) => {
    const { cleaningPence: _cleaning, ...amounts } = pricing.amountsFor(date);
    void _cleaning;
    return { ...followOnRow(bookedParent, date, pattern), ...amounts };
  });
  return { addOns: pricing.addOns, rows, pricing, bookedParent };
}

type FollowOnInsert = ReturnType<typeof followOnRow> & ReturnType<typeof followOnSplit> & { amount_total: number };

/**
 * The second visit of a 2-hour-or-less regular series gets the promotion
 * kept at checkout: the free hour (with supplies and cleaner pay covering
 * it) and/or the discount, which comes off the cleaning rate only.
 */
export function applyDeferredOffer(
  parent: ParentBooking,
  row: FollowOnInsert,
  addOns: AddOnRow[],
  offer: DeferredOffer,
  cleaningPence: number,
) {
  const gift = Math.max(0, offer.freeHours);
  const billed = Number(row.estimated_duration_hours ?? 0);
  const rowAddOns =
    gift > 0 && billed > 0
      ? addOns.map((addOn) =>
          HOURLY_SUPPLY_ADD_ON_IDS.has(addOn.add_on_id) && addOn.amount != null
            ? { ...addOn, amount: Math.round((Number(addOn.amount) * (billed + gift)) / billed) }
            : addOn,
        )
      : addOns;
  const addOnTotal = rowAddOns.reduce((sum, addOn) => sum + Number(addOn.amount ?? 0), 0);
  const discount = deferredDiscountPence(offer, cleaningPence);
  const total = Math.max(100, cleaningPence + addOnTotal - discount);
  const hours = gift > 0 && billed > 0 ? Number((billed + gift).toFixed(2)) : row.estimated_duration_hours;
  const cleanerHours =
    gift > 0 && row.cleaner_hours != null ? Number((Number(row.cleaner_hours) + gift).toFixed(2)) : row.cleaner_hours;
  const split = splitBookingAmount(total, {
    addOnIds: rowAddOns.map((addOn) => addOn.add_on_id),
    allocatedCleaners: parent.allocated_cleaners,
    cleanerHours,
    estimatedDurationHours: hours,
    hourlyRatePence: parent.series_cleaner_hourly_rate_pence,
    serviceType: parent.service_type,
    standardRatePence: parent.cleaner_standard_rate_pence,
  });
  return {
    addOns: rowAddOns,
    row: {
      ...row,
      ...split,
      amount_total: total,
      cleaner_hours: cleanerHours,
      discount_pence: discount,
      estimated_duration_hours: hours,
      offer_free_hours: gift,
      offer_kind: offer.offerKind,
      promo_code_id: offer.promoCodeId,
    },
  };
}

async function insertFollowOns(
  admin: AdminClient,
  parent: ParentBooking,
  dates: string[],
  pattern: ParentBooking["recurrence_pattern"],
) {
  const { addOns, rows, pricing, bookedParent } = await prepareRecurringFollowOns(admin, parent, dates, pattern);
  const rowAddOns: AddOnRow[][] = rows.map(() => addOns);

  // A promotion kept from checkout (2-hour-or-less regular cleans) goes on
  // the first new visit, once. Claim it first so two runs can't both use it.
  const deferred = parseDeferredOffer(parent.deferred_offer);
  let claimedOffer = false;
  if (deferred && !deferred.appliedToBookingId && rows.length) {
    const { data: claimed } = await admin
      .from("bookings")
      .update({ deferred_offer: { ...deferred, appliedToBookingId: "pending" } })
      .eq("id", parent.id)
      .is("deferred_offer->>appliedToBookingId", null)
      .select("id");
    claimedOffer = Boolean(claimed?.length);
  }
  if (claimedOffer && deferred) {
    const first = rows.reduce((best, row, index) => (row.scheduled_date < rows[best].scheduled_date ? index : best), 0);
    const applied = applyDeferredOffer(bookedParent, rows[first], addOns, deferred, pricing.amountsFor(rows[first].scheduled_date).cleaningPence);
    rows[first] = applied.row;
    rowAddOns[first] = applied.addOns;
  }

  const releaseClaim = async () => {
    if (claimedOffer && deferred) {
      await admin.from("bookings").update({ deferred_offer: { ...deferred, appliedToBookingId: null } }).eq("id", parent.id);
    }
  };
  const { data, error } = await admin.from("bookings").insert(rows).select("id,scheduled_date");
  if (error) {
    await releaseClaim();
    throw new Error(error.message);
  }
  const inserted = (data ?? []) as Array<{ id: string; scheduled_date: string }>;
  const ids = inserted.map((row) => row.id);
  if (claimedOffer && deferred) {
    const firstDate = rows.reduce((min, row) => (row.scheduled_date < min ? row.scheduled_date : min), rows[0].scheduled_date);
    const target = inserted.find((row) => row.scheduled_date === firstDate);
    await admin
      .from("bookings")
      .update({ deferred_offer: { ...deferred, appliedToBookingId: target?.id ?? null } })
      .eq("id", parent.id);
  }
  const addOnsForDate = new Map(rows.map((row, index) => [row.scheduled_date, rowAddOns[index]]));
  const addOnRowsToInsert = inserted.flatMap((booking) =>
    (addOnsForDate.get(booking.scheduled_date) ?? addOns).map((row) => ({
      add_on_id: row.add_on_id,
      amount: row.amount,
      booking_id: booking.id,
      label: row.label,
    })),
  );
  if (ids.length && addOnRowsToInsert.length) {
    const { error: addOnError } = await admin.from("booking_add_ons").insert(addOnRowsToInsert);
    if (addOnError) {
      const { error: cleanupError } = await admin.from("bookings").delete().in("id", ids);
      await releaseClaim();
      if (cleanupError) {
        throw new Error(`${addOnError.message}. Could not roll back follow-on visits: ${cleanupError.message}`);
      }
      throw new Error(addOnError.message);
    }
  }
  return ids;
}

/**
 * Creates unpaid follow-on booking(s) after checkout.
 * - weekly / fortnightly / monthly: only the next visit (rolled forward by cron)
 * - custom: every extra date the customer explicitly selected
 */
export async function createRecurringFollowOnBookings({
  admin,
  customDates,
  parent,
  pattern,
}: {
  admin: AdminClient;
  customDates: string[];
  parent: ParentBooking;
  pattern: "weekly" | "fortnightly" | "monthly" | "custom" | null;
}) {
  const dates =
    pattern === "custom"
      ? customDates
          .filter((date) => date > parent.scheduled_date)
          .slice(0, 24)
      : (() => {
          const next = nextDateAfter(
            parent.scheduled_date,
            pattern,
            customDates,
          );
          return next ? [next] : [];
        })();

  if (!dates.length) return [];

  return insertFollowOns(admin, parent, dates, pattern);
}

/**
 * Keeps a small buffer of future unpaid follow-ons for active recurring parents
 * so checkout never needs to insert a long series in one shot.
 */
export async function ensureUpcomingRecurringFollowOns(
  admin: AdminClient,
  options?: { limit?: number },
) {
  const limit = options?.limit ?? 50;
  const today = format(new Date(), "yyyy-MM-dd");

  const { data: parents, error } = await admin
    .from("bookings")
    .select(PARENT_BOOKING_COLUMNS)
    .eq("is_recurring", true)
    .is("parent_booking_id", null)
    // Only an ended plan stops. Cancelling one visit, the first included, is
    // a skip: the regular clean carries on (series_ended_at, 23 Dec 2026).
    .is("series_ended_at", null)
    // A first visit lost to a failed card hold still stops the plan, so a
    // dead card doesn't fail again every week.
    .or("status.neq.cancelled,cancellation_type.is.null,cancellation_type.neq.payment_failure")
    .not("recurrence_pattern", "is", null)
    .neq("recurrence_pattern", "custom")
    .limit(limit);

  if (error) throw new Error(error.message);

  let created = 0;

  for (const parent of (parents ?? []) as ParentBooking[]) {
    if (!planStillRunning(parent as { cancellation_type?: string | null; series_ended_at?: string | null; status?: string | null })) continue;
    if (await rollFollowOn(admin, parent, today)) created += 1;
  }

  return { created };
}

/**
 * A regular clean runs until someone ends it (series_ended_at). Cancelling
 * one visit, the first included, is a skip. The one automatic stop: a first
 * visit lost to a failed card hold, so a dead card doesn't fail every week.
 */
export function planStillRunning(parent: {
  cancellation_type?: string | null;
  series_ended_at?: string | null;
  status?: string | null;
}) {
  if (parent.series_ended_at) return false;
  return !(parent.status === "cancelled" && parent.cancellation_type === "payment_failure");
}

/** Columns a follow-on visit copies from its series parent. */
export const PARENT_BOOKING_COLUMNS =
  "id,series_ended_at,status,cancellation_type,address_id,allocated_cleaners,amount_cleaner,amount_platform,amount_total,cleaner_hours,cleaning_standard,discount_pence,setup_fee_pence,series_cleaner_hourly_rate_pence,cleaner_standard_rate_pence,deferred_offer,commercial_spaces,customer_id,estimated_duration_hours,offer_free_hours,pause_ends_on,pause_starts_on,prefer_same_cleaner,preferred_cleaner_id,property_condition,recently_moved,recurrence_pattern,scheduled_date,scheduled_start_time,service_category,service_type,special_attention_areas,special_instructions,stripe_payment_method_id";

/** Tops up one series straight away (after a skip or a new frequency). */
export async function ensureFollowOnForParent(admin: AdminClient, parentId: string) {
  const { data: parent } = await admin
    .from("bookings")
    .select(PARENT_BOOKING_COLUMNS)
    .eq("id", parentId)
    .maybeSingle();
  if (
    !parent?.recurrence_pattern ||
    parent.recurrence_pattern === "custom" ||
    !planStillRunning(parent as { cancellation_type?: string | null; series_ended_at?: string | null; status?: string | null })
  ) {
    return false;
  }
  return rollFollowOn(
    admin,
    parent as unknown as ParentBooking,
    format(new Date(), "yyyy-MM-dd"),
  );
}

async function rollFollowOn(admin: AdminClient, parent: ParentBooking, today: string) {
  const pattern = parent.recurrence_pattern as
    | "weekly"
    | "fortnightly"
    | "monthly"
    | "custom"
    | null;

  const { data: children } = await admin
    .from("bookings")
    .select("id,scheduled_date,status,cancellation_reason")
    .eq("parent_booking_id", parent.id)
    .gte("scheduled_date", today)
    .order("scheduled_date", { ascending: true });

  // A cancelled or skipped visit stays cancelled: never re-create its date.
  const skippedDates = new Set(
    (children ?? [])
      .filter((child) => child.status === "cancelled")
      .map((child) => child.scheduled_date as string),
  );
  const upcoming = (children ?? []).filter((child) => child.status !== "cancelled");
  if (upcoming.length >= FOLLOW_ON_BUFFER) return false;

  // Walk the cadence from the parent date so we stay aligned with the series.
  let cursor = parent.scheduled_date;
  let next: string | null = null;
  for (let i = 0; i < 52; i += 1) {
    const candidate = nextDateAfter(cursor, pattern, []);
    if (!candidate) break;
    const paused =
      parent.pause_starts_on &&
      parent.pause_ends_on &&
      candidate >= parent.pause_starts_on &&
      candidate <= parent.pause_ends_on;
    if (
      candidate > today &&
      !paused &&
      !skippedDates.has(candidate) &&
      !upcoming.some((child) => child.scheduled_date === candidate)
    ) {
      next = candidate;
      break;
    }
    cursor = candidate;
  }
  if (!next) return false;

  let insertedId: string | undefined;
  try {
    [insertedId] = await insertFollowOns(admin, parent, [next], pattern);
  } catch {
    insertedId = undefined;
  }
  if (!insertedId) return false;
  if (parent.stripe_payment_method_id) {
    try {
      const { runMatchingEngine } = await import("@/lib/matching/engine");
      await runMatchingEngine(insertedId);
    } catch {
      // The visit exists. Matching can be retried from admin.
    }
  }
  return true;
}

/** cancellation_reason on a visit the customer skipped from their routine. */
export const SKIPPED_VISIT_REASON = "Skipped by customer";

export {
  cancellationFeePence,
  hoursUntilBookingStart,
} from "@/lib/bookings/fees";

export function addDaysIso(date: string, days: number): string {
  return format(addDays(parseISO(date), days), "yyyy-MM-dd");
}
