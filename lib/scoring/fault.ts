import type {
  CancellationInitiator,
  CancellationType,
} from "@/lib/bookings/cancel-booking";

/**
 * Who bears performance blame for a cancellation (ADM-10.01).
 * Derived from ADM-13 taxonomy; scoring ignores non-cleaner fault.
 */
export type FaultBucket = "platform" | "customer" | "cleaner" | "unspecified";

export function faultBucketForCancellation(input: {
  initiator?: CancellationInitiator | string | null;
  type?: CancellationType | string | null;
}): FaultBucket {
  if (input.initiator === "cleaner") return "cleaner";

  switch (input.type) {
    case "no_cleaner":
    case "no_replacement":
    case "payment_failure":
      return "platform";
    case "customer_request":
    case "customer_series":
    case "skipped_visit":
    case "holiday_pause":
    case "frequency_change":
      return "customer";
    case "admin_cancel":
    case "safety_cancel":
      return "unspecified";
    default:
      break;
  }

  if (input.initiator === "customer") return "customer";
  if (input.initiator === "system") return "platform";
  if (input.initiator === "admin") return "unspecified";
  return "unspecified";
}

/** Cancels that should reduce a cleaner's cancellation score / reliability. */
export function isCleanerAttributedCancel(input: {
  initiator?: CancellationInitiator | string | null;
  type?: CancellationType | string | null;
}) {
  return faultBucketForCancellation(input) === "cleaner";
}

export type FaultBreakdown = {
  cleaner: number;
  customer: number;
  platform: number;
  unspecified: number;
};

export function emptyFaultBreakdown(): FaultBreakdown {
  return { cleaner: 0, customer: 0, platform: 0, unspecified: 0 };
}

export function tallyFaultBreakdown(
  rows: Array<{
    cancellation_initiator?: string | null;
    cancellation_type?: string | null;
  }>,
): FaultBreakdown {
  const tally = emptyFaultBreakdown();
  for (const row of rows) {
    const bucket = faultBucketForCancellation({
      initiator: row.cancellation_initiator,
      type: row.cancellation_type,
    });
    tally[bucket] += 1;
  }
  return tally;
}
