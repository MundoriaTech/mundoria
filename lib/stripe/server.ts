import Stripe from "stripe";

export function getStripe() {
  if (!process.env.STRIPE_SECRET_KEY) {
    throw new Error("STRIPE_SECRET_KEY is not configured.");
  }

  return new Stripe(process.env.STRIPE_SECRET_KEY, {
    apiVersion: "2025-02-24.acacia",
    typescript: true,
  });
}

/**
 * Payment method types customers can pay with. Link is added once it is
 * switched on in the Stripe dashboard and STRIPE_ENABLE_LINK=true is set.
 */
export function customerPaymentMethodTypes(): string[] {
  return process.env.STRIPE_ENABLE_LINK === "true" ? ["card", "link"] : ["card"];
}
