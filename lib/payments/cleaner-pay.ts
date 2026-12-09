/**
 * Cleaners are paid a flat hourly rate for every hour they work, whatever the
 * customer paid (discounts, free first-visit hours and weekend uplifts don't
 * change it). Mundoria keeps the rest of the booking total — or takes a loss
 * when gift/discount hours make cleaner pay higher than the customer total
 * (`amount_platform` can be negative).
 */
export const CLEANER_HOURLY_RATE_PENCE = 1300;

type PayHours = {
  allocatedCleaners?: number | null;
  /** Admin-set custom rate for this booking; null/undefined = standard. */
  hourlyRatePence?: number | null;
  /** Total cleaner-hours across the team (office quotes); wins when set. */
  cleanerHours?: number | null;
  estimatedDurationHours?: number | null;
};

/** Paid cleaner-hours on a booking, summed across every cleaner on it. */
export function paidCleanerHours({
  allocatedCleaners,
  cleanerHours,
  estimatedDurationHours,
}: PayHours) {
  const team = Number(cleanerHours ?? 0);
  if (Number.isFinite(team) && team > 0) return team;
  const hours = Number(estimatedDurationHours ?? 0);
  const cleaners = Math.max(1, Number(allocatedCleaners ?? 1) || 1);
  return Number.isFinite(hours) && hours > 0 ? hours * cleaners : 0;
}

/** The booking's cleaner rate: an admin-set custom rate, else the standard. */
export function cleanerRatePence(custom?: number | null) {
  const rate = Number(custom ?? 0);
  return Number.isFinite(rate) && rate > 0 ? Math.round(rate) : CLEANER_HOURLY_RATE_PENCE;
}

/** What the cleaners on a booking earn between them, in pence. */
export function cleanerPayPence(hours: PayHours) {
  return Math.round(paidCleanerHours(hours) * cleanerRatePence(hours.hourlyRatePence));
}

/**
 * Split a customer total into cleaner pay and platform share (pence).
 * Platform is negative when gift hours / discounts leave Mundoria underwater —
 * that must remain insertable on `bookings` or checkout fails after card save.
 */
export function splitBookingAmount(totalPence: number, hours: PayHours) {
  const total = Math.max(0, Math.round(Number(totalPence) || 0));
  const cleaner = cleanerPayPence(hours);
  return { amount_cleaner: cleaner, amount_platform: total - cleaner };
}

/** What one cleaner earns for extra minutes on the day, in pence. */
export function extraTimeCleanerPence(minutes: number, customRatePence?: number | null) {
  return Math.round((cleanerRatePence(customRatePence) * Math.max(0, minutes)) / 60);
}

/**
 * One cleaner's view of a booking's pay: their hours, rate and share. Teams
 * split the booking's cleaner pay equally (same as the job offer).
 */
export function cleanerPayForOne(booking: {
  allocated_cleaners?: number | null;
  amount_cleaner?: number | null;
  cleaner_hourly_rate_pence?: number | null;
  cleaner_hours?: number | null;
  estimated_duration_hours?: number | null;
}) {
  const team = Math.max(1, Number(booking.allocated_cleaners ?? 1) || 1);
  const hours = paidCleanerHours({
    allocatedCleaners: booking.allocated_cleaners,
    cleanerHours: booking.cleaner_hours,
    estimatedDurationHours: booking.estimated_duration_hours,
  });
  return {
    customRate: booking.cleaner_hourly_rate_pence != null,
    hours: Number((hours / team).toFixed(2)),
    pence: Math.floor(Number(booking.amount_cleaner ?? 0) / team),
    ratePence: cleanerRatePence(booking.cleaner_hourly_rate_pence),
  };
}
