import type { SourceRow } from "@/lib/zoho/crm-snapshot";

export type Receipt = {
  id: string;
  status: string;
  currency: string;
  amount: number;
  amount_received: number;
  customer: string | null;
  metadata: Record<string, string>;
  refunded: number;
  disputed: boolean;
};
type Check = { status: string; reason: string };
const review = (reason: string): Check => ({ status: "Needs Review", reason });

/** A site release alone cannot prove what the customer paid for. */
export function paymentCheck(
  b: SourceRow,
  terms?: SourceRow | null,
  receipt?: Receipt | null,
  payer?: string | null,
): Check {
  if (b.payment_status === "refunded")
    return { status: "Refunded", reason: "Refund recorded" };
  if (b.payment_status !== "released") {
    if (
      b.payment_capture_failed_at ||
      (b.payment_preauth_failed_at && b.payment_status !== "held")
    ) {
      return {
        status: "Failed",
        reason: "Card authorisation or capture failed",
      };
    }
    if (b.payment_status === "held")
      return {
        status: "Card Authorised",
        reason: "Hold only. Awaiting capture",
      };
    return { status: "Pending", reason: "Awaiting payment" };
  }
  if (!b.stripe_payment_intent_id || !terms)
    return review("Missing original payment terms");
  if (!receipt) return review("Payment receipt unavailable");
  if (
    !b.booking_reference ||
    terms.booking_reference !== b.booking_reference ||
    terms.booking_id !== b.id ||
    terms.intent_id !== b.stripe_payment_intent_id ||
    receipt.id !== terms.intent_id ||
    receipt.metadata.booking_id !== b.id
  )
    return review("Booking or transaction differs");
  if (
    !b.customer_id ||
    terms.customer_id !== b.customer_id ||
    receipt.metadata.supabase_user_id !== b.customer_id ||
    !payer ||
    receipt.customer !== payer
  )
    return review("Customer differs or is unverified");
  if (
    receipt.status !== "succeeded" ||
    receipt.disputed ||
    receipt.currency !== "gbp"
  )
    return review("Check payment result, dispute or currency");
  if (receipt.refunded > 0)
    return {
      status: "Refunded",
      reason:
        receipt.refunded < receipt.amount_received
          ? "Partial refund"
          : "Full refund",
    };
  if (
    !b.service_type ||
    terms.service_type !== b.service_type ||
    terms.recurring !== Boolean(b.is_recurring) ||
    (receipt.metadata.service_type &&
      receipt.metadata.service_type !== b.service_type)
  )
    return review("Service differs");
  if (
    !(Number(b.estimated_duration_hours) > 0) ||
    Number(terms.hours) !== Number(b.estimated_duration_hours) ||
    (receipt.metadata.hours &&
      Number(receipt.metadata.hours) !== Number(b.estimated_duration_hours))
  )
    return review("Hours differ");
  const amount = Number(b.amount_total);
  if (
    !Number.isSafeInteger(amount) ||
    amount <= 0 ||
    Number(terms.amount_pence) !== amount ||
    receipt.amount !== amount
  )
    return review("Expected amount differs");
  if (receipt.amount_received > 0 && receipt.amount_received < amount)
    return { status: "Partially Paid", reason: "Received less than expected" };
  if (receipt.amount_received !== amount)
    return review("Received amount differs");
  return {
    status: "Paid",
    reason: "Matched customer, booking, service, hours and amount",
  };
}

export function operationsAction(
  b: SourceRow,
  check: Check,
  accepted: boolean,
  response?: SourceRow | null,
  now = Date.now(),
) {
  const actions: string[] = [];
  if (check.status === "Needs Review" || check.status === "Partially Paid")
    actions.push(`Review payment. ${check.reason}`);
  if (b.status === "cancelled") {
    if (
      ["held", "released"].includes(b.payment_status) &&
      check.reason !== "Full refund"
    )
      actions.push("Check release or refund after cancellation");
  } else {
    if (check.status === "Failed") actions.push("Check failed payment");
    if (check.status === "Refunded" && b.status !== "completed")
      actions.push("Check service after refund");
    if (b.status === "disputed") actions.push("Review dispute");
    if (
      b.status === "completed" &&
      ["Pending", "Card Authorised"].includes(check.status)
    )
      actions.push("Check outstanding capture");
    if (
      ![
        "completed",
        "in_progress",
        "awaiting_customer_confirmation",
        "disputed",
      ].includes(b.status)
    ) {
      if (!b.cleaner_id) actions.push("Find a cleaner");
      else if (!accepted) {
        if (response?.response === "declined")
          actions.push("Cleaner declined. Reassign");
        else if (response?.expires_at && Date.parse(response.expires_at) <= now)
          actions.push("Offer expired. Chase or reassign");
        else actions.push("Awaiting cleaner acceptance");
      }
    }
  }
  return actions.join(". ").slice(0, 255) || null;
}
