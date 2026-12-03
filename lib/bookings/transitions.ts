/**
 * Guarded booking status transitions (ADM-04.02).
 *
 * One place decides which status changes an admin may make, and what
 * evidence each change needs. The admin bookings API enforces this for
 * every status write; the booking page uses the same evaluation to only
 * offer legal next states. Other writers (matching engine, payment
 * lifecycle, cleaner endpoints) still write the legacy status directly
 * and the ADM-04.01 dimensions follow by trigger; routing them through
 * this service is the remaining ADM-04.02 work.
 *
 * A failed evidence guard can be bypassed by a management admin
 * (override), which the caller must audit. An illegal move (a pair the
 * graph does not allow at all) can never be overridden.
 */

export const BOOKING_STATUSES = [
  "pending_match",
  "matched",
  "awaiting_payment",
  "confirmed",
  "cleaner_en_route",
  "in_progress",
  "awaiting_customer_confirmation",
  "completed",
  "cancelled",
  "disputed",
  "no_show",
] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  awaiting_customer_confirmation: "Awaiting confirmation",
  awaiting_payment: "Awaiting payment",
  cancelled: "Cancelled",
  cleaner_en_route: "En route",
  completed: "Completed",
  confirmed: "Confirmed",
  disputed: "Disputed",
  in_progress: "In progress",
  matched: "Matched",
  no_show: "No-show",
  pending_match: "Pending match",
};

/** The booking fields the guards read. */
export interface TransitionBooking {
  actual_end_time?: string | null;
  actual_start_time?: string | null;
  arrived_at?: string | null;
  checkin_verified?: boolean | null;
  cleaner_id?: string | null;
  payment_status?: string | null;
  scheduled_date?: string | null;
  scheduled_start_time?: string | null;
  status: string;
  stripe_payment_method_id?: string | null;
}

/** Legal admin-initiated moves. Anything not listed is illegal. */
const TRANSITIONS: Record<string, readonly BookingStatus[]> = {
  awaiting_customer_confirmation: ["completed", "disputed", "in_progress"],
  awaiting_payment: ["confirmed", "cancelled"],
  cancelled: ["pending_match", "matched"],
  cleaner_en_route: ["in_progress", "confirmed", "cancelled", "no_show"],
  completed: ["disputed"],
  confirmed: ["cleaner_en_route", "in_progress", "cancelled", "no_show"],
  disputed: ["completed", "cancelled"],
  in_progress: ["awaiting_customer_confirmation", "completed", "cancelled"],
  matched: ["confirmed", "pending_match", "cancelled"],
  no_show: ["pending_match", "cancelled"],
  pending_match: ["matched", "confirmed", "cancelled"],
};

function hasArrived(booking: TransitionBooking) {
  return Boolean(
    booking.checkin_verified || booking.actual_start_time || booking.arrived_at,
  );
}

function hasStarted(booking: TransitionBooking) {
  return Boolean(booking.actual_start_time || booking.checkin_verified);
}

function visitStart(booking: TransitionBooking): Date | null {
  if (!booking.scheduled_date) return null;
  const time = String(booking.scheduled_start_time ?? "00:00:00");
  const parsed = new Date(`${booking.scheduled_date}T${time}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Evidence guards for a move, as plain-language failure messages. */
function guardFailures(
  booking: TransitionBooking,
  to: BookingStatus,
): string[] {
  const failures: string[] = [];

  if (
    (to === "matched" || to === "confirmed") &&
    booking.status === "pending_match" &&
    !booking.cleaner_id
  ) {
    failures.push(
      "No cleaner is assigned yet — assign one first, or let matching run.",
    );
  }
  if (to === "confirmed") {
    const paymentReady =
      booking.payment_status === "held" ||
      booking.payment_status === "released" ||
      Boolean(booking.stripe_payment_method_id);
    if (!paymentReady) {
      failures.push(
        "The customer has no saved card and no card hold, so this booking can't be confirmed yet.",
      );
    }
  }
  if (to === "in_progress" && !hasArrived(booking)) {
    failures.push(
      "A clean is in progress only after the cleaner has arrived. If their check-in failed the location check, use Accept arrival.",
    );
  }
  if (
    (to === "awaiting_customer_confirmation" || to === "completed") &&
    !hasStarted(booking)
  ) {
    failures.push(
      "This clean hasn't started yet, so it can't be finished. Start it first (or accept the cleaner's arrival).",
    );
  }
  if (to === "no_show") {
    const start = visitStart(booking);
    if (start && start.getTime() > Date.now()) {
      failures.push(
        "The visit hasn't started yet, so the cleaner can't be a no-show.",
      );
    }
  }
  if (to === "cancelled" && booking.status === "in_progress") {
    failures.push(
      "This visit has already started. Cancelling now ends a clean in progress.",
    );
  }

  return failures;
}

export type TransitionEvaluation =
  | { kind: "ok" }
  | { failures: string[]; kind: "guarded" }
  | { kind: "illegal"; message: string };

export function evaluateBookingTransition(
  booking: TransitionBooking,
  to: BookingStatus,
): TransitionEvaluation {
  if (booking.status === to) {
    return {
      kind: "illegal",
      message: `This booking is already ${BOOKING_STATUS_LABELS[to].toLowerCase()}.`,
    };
  }
  const allowed = TRANSITIONS[booking.status] ?? [];
  if (!allowed.includes(to)) {
    const fromLabel =
      BOOKING_STATUS_LABELS[booking.status as BookingStatus] ?? booking.status;
    return {
      kind: "illegal",
      message: `A ${fromLabel.toLowerCase()} booking can't move straight to ${BOOKING_STATUS_LABELS[to].toLowerCase()}.`,
    };
  }
  const failures = guardFailures(booking, to);
  return failures.length ? { failures, kind: "guarded" } : { kind: "ok" };
}

export interface StatusOption {
  failures: string[];
  label: string;
  status: BookingStatus;
}

/**
 * Legal next states for the admin UI. Guarded moves are included (with
 * their failure messages) so management can override them; the API
 * re-evaluates everything server-side regardless.
 */
export function availableTransitions(
  booking: TransitionBooking,
): StatusOption[] {
  const allowed = TRANSITIONS[booking.status] ?? [];
  return allowed.map((status) => ({
    failures: guardFailures(booking, status),
    label: BOOKING_STATUS_LABELS[status],
    status,
  }));
}
