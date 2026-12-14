import { getStripe } from "@/lib/stripe/server";
import { CrmRetryError } from "@/lib/zoho/crm-api";
import type { Receipt } from "@/lib/zoho/booking-check";

// Read only. Never send the Stripe object, customer ID or payment method to Zoho.
export async function readReceipt(id: string): Promise<Receipt | null> {
  if (!process.env.STRIPE_SECRET_KEY || !/^pi_[A-Za-z0-9_]+$/.test(id))
    return null;
  try {
    const intent = await getStripe().paymentIntents.retrieve(
      id,
      { expand: ["latest_charge"] },
      { timeout: 5000, maxNetworkRetries: 0 },
    );
    const charge = intent.latest_charge;
    if (
      !charge ||
      typeof charge === "string" ||
      !charge.paid ||
      !charge.captured ||
      charge.payment_intent !== intent.id
    )
      return null;
    return {
      id: intent.id,
      status: intent.status,
      currency: intent.currency,
      amount: intent.amount,
      amount_received: intent.amount_received,
      customer: typeof intent.customer === "string" ? intent.customer : null,
      metadata: intent.metadata,
      refunded: charge.amount_refunded,
      disputed: charge.disputed,
    };
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "statusCode" in error &&
      [400, 401, 403, 404].includes(Number(error.statusCode))
    )
      return null;
    throw new CrmRetryError("CRM_PAYMENT_READ_RETRY");
  }
}
