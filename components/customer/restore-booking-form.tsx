"use client";

import { CardElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import Link from "next/link";
import { useState } from "react";

import { ActionError } from "@/components/shared/action-error";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/customer/services";

const stripePromise = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
  ? loadStripe(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY)
  : null;

export type RestoreCard = { brand: string; expMonth: number; expYear: number; id: string; last4: string };

function brandLabel(brand: string) {
  return brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : "Card";
}

function RestoreForm({
  amount,
  bookingId,
  cards,
}: {
  amount: number;
  bookingId: string;
  cards: RestoreCard[];
}) {
  const stripe = useStripe();
  const elements = useElements();
  // Newest saved card first; "new" means enter a different card.
  const [choice, setChoice] = useState<string>(cards[0]?.id ?? "new");
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!stripe || !elements) return;
    setError(null);
    setProcessing(true);
    try {
      const card = choice === "new" ? elements.getElement(CardElement) : null;
      if (choice === "new" && !card) throw new Error("Enter your card details.");

      const start = await fetch(`/api/bookings/${bookingId}/restore`, {
        body: JSON.stringify({ paymentMethodId: choice === "new" ? null : choice }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const started = (await start.json().catch(() => ({}))) as { clientSecret?: string; error?: string; intentId?: string };
      if (!start.ok || !started.clientSecret || !started.intentId) {
        throw new Error(started.error ?? "Couldn't start the payment.");
      }

      // On-session, so the bank can ask the customer to approve it.
      const result = await stripe.confirmCardPayment(started.clientSecret, {
        payment_method: choice === "new" ? { card: card! } : choice,
      });
      if (result.error) throw new Error(result.error.message ?? "Your bank declined the payment.");
      if (result.paymentIntent?.status !== "requires_capture") {
        throw new Error("Your payment didn't go through. Please try again or use another card.");
      }

      const complete = await fetch(`/api/bookings/${bookingId}/restore/complete`, {
        body: JSON.stringify({ intentId: started.intentId }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });
      const completed = (await complete.json().catch(() => ({}))) as { error?: string };
      if (!complete.ok) throw new Error(completed.error ?? "Couldn't restore the booking.");
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setProcessing(false);
    }
  }

  if (done) {
    return (
      <div className="space-y-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
        <p className="text-base font-semibold text-emerald-900">Your booking is back on</p>
        <p className="text-sm leading-6 text-emerald-900">
          The payment is held on your card and taken the day after your clean.
          We&apos;ll confirm your cleaner by email shortly.
        </p>
        <Button asChild className="w-full sm:w-auto">
          <Link href={`/booking/${bookingId}`}>View my booking</Link>
        </Button>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void onSubmit(event)}>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-semibold text-[#1c133b]">Pay with</legend>
        {cards.map((card) => (
          <label
            className="flex cursor-pointer items-center gap-3 rounded-xl border bg-white p-4 text-[15px] has-[:checked]:border-[#524096]"
            key={card.id}
          >
            <input
              checked={choice === card.id}
              className="h-4 w-4 accent-[#524096]"
              name="card"
              onChange={() => setChoice(card.id)}
              type="radio"
            />
            <span className="flex-1">
              {brandLabel(card.brand)} ending {card.last4}
              <span className="block text-xs text-muted-foreground">
                Expires {String(card.expMonth).padStart(2, "0")}/{String(card.expYear).slice(-2)}
              </span>
            </span>
          </label>
        ))}
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border bg-white p-4 text-[15px] has-[:checked]:border-[#524096]">
          <input
            checked={choice === "new"}
            className="h-4 w-4 accent-[#524096]"
            name="card"
            onChange={() => setChoice("new")}
            type="radio"
          />
          <span>Use a different card</span>
        </label>
      </fieldset>

      {choice === "new" ? (
        <div className="rounded-xl border bg-muted/40 p-4">
          <CardElement options={{ style: { base: { color: "#1c133b", fontFamily: "inherit", fontSize: "16px" } } }} />
        </div>
      ) : null}

      {error ? <ActionError message={error} title="Payment didn’t go through" /> : null}

      <Button className="min-h-11 w-full" disabled={processing || !stripe} type="submit">
        {processing ? "Restoring…" : `Hold ${formatMoney(amount)} and restore booking`}
      </Button>
      <p className="text-xs leading-5 text-muted-foreground">
        We hold the payment now and take it the day after your clean. If the visit
        doesn&apos;t go ahead, the hold is released.
      </p>
    </form>
  );
}

export function RestoreBookingForm(props: { amount: number; bookingId: string; cards: RestoreCard[] }) {
  if (!stripePromise) {
    return <ActionError message="Payments aren't available right now. Please contact us." title="Can’t take payment" />;
  }
  return (
    <Elements stripe={stripePromise}>
      <RestoreForm {...props} />
    </Elements>
  );
}
