/**
 * Bookings, and rescheduled visits, need this much notice before the start.
 * Kept out of client components so server routes can enforce it too.
 */
import { bookingStartUtc } from "@/lib/payments/uk-schedule";

export const BOOKING_MIN_LEAD_HOURS = 48;

/** Hours from now until a UK-local date and start time. */
export function hoursFromNow(date: string, time: string, now: Date = new Date()) {
  const start = bookingStartUtc(date, time);
  if (!start || Number.isNaN(start.getTime())) return Number.NEGATIVE_INFINITY;
  return (start.getTime() - now.getTime()) / (1000 * 60 * 60);
}

/**
 * Customers can change a visit's date and time only while it is at least this
 * far away. Separate from the admin free-cancel deadline (cancellation fees
 * and card-hold timing), which stays where it is.
 */
export const RESCHEDULE_CUTOFF_HOURS = 48;

