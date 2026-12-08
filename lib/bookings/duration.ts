import { z } from "zod";

/** Shared limits for a booking that still has to pass customer checkout. */
export const MIN_BOOKING_HOURS = 1;
export const MAX_BOOKING_HOURS = 12;
export const BOOKING_DURATION_OPTIONS = Array.from(
  { length: (MAX_BOOKING_HOURS - MIN_BOOKING_HOURS) * 2 + 1 },
  (_, index) => MIN_BOOKING_HOURS + index * 0.5,
);
export const bookingDurationSchema = z.number()
  .min(MIN_BOOKING_HOURS)
  .max(MAX_BOOKING_HOURS, `Choose a clean of ${MAX_BOOKING_HOURS} hours or less.`);
