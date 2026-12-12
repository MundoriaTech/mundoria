import { bookingStartUtc } from "@/lib/payments/uk-schedule";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const LEGACY_DURATION_HOURS = 2;

type CheckoutBooking = {
  actual_end_time: string | null;
  actual_start_time: string | null;
  cleaner_marked_complete_at: string | null;
  estimated_duration_hours: number | string | null;
  scheduled_date: string;
  scheduled_start_time: string;
};

/** The booked visit duration includes extensions and measures elapsed time for team visits. */
export function checkoutDeadlines(booking: CheckoutBooking) {
  if (booking.cleaner_marked_complete_at || booking.actual_end_time) return null;

  const actualStart = Date.parse(booking.actual_start_time ?? "");
  const start = Number.isFinite(actualStart)
    ? actualStart
    : bookingStartUtc(booking.scheduled_date, booking.scheduled_start_time)?.getTime();
  if (start === undefined || !Number.isFinite(start)) return null;

  const bookedHours = Number(booking.estimated_duration_hours);
  const hours = Number.isFinite(bookedHours) && bookedHours > 0
    ? bookedHours
    : LEGACY_DURATION_HOURS;
  const end = start + Math.round(hours * HOUR_MS);
  return {
    remindAt: end + 30 * MINUTE_MS,
    overdueAt: end + 2 * HOUR_MS,
  };
}
