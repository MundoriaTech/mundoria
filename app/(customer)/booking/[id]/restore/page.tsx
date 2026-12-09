import Link from "next/link";
import { notFound } from "next/navigation";

import { RestoreBookingForm } from "@/components/customer/restore-booking-form";
import { Button } from "@/components/ui/button";
import {
  assessCustomerRestore,
  loadRetryBooking,
  savedCards,
} from "@/lib/bookings/payment-retry";
import { bookingServiceName, formatMoney } from "@/lib/customer/services";
import { createAdminClient } from "@/lib/supabase/admin";
import { createServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Restore your booking" };
export const dynamic = "force-dynamic";

function ukDate(date: string) {
  return new Date(`${date}T12:00:00`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    weekday: "long",
  });
}

/** Customer self-service: update the card and restore a booking cancelled for payment. */
export default async function RestoreBookingPage({ params }: { params: { id: string } }) {
  const {
    data: { user },
  } = await createServerClient().auth.getUser();
  if (!user) notFound();
  const admin = createAdminClient();
  const booking = await loadRetryBooking(admin, params.id);
  if (!booking || booking.customer_id !== user.id) notFound();

  const check = await assessCustomerRestore(admin, booking, user.id);
  const cards = check.eligible
    ? await savedCards(booking.customer?.stripe_customer_id).catch(() => [])
    : [];
  const amount = Number(booking.amount_total ?? 0);

  return (
    <div className="mx-auto w-full max-w-xl space-y-5 px-4 py-6 sm:py-10">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-[#1c133b]">Restore your booking</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          We couldn&apos;t take payment for this clean, so it was cancelled and nothing
          was charged. Choose a card to bring it back.
        </p>
      </div>

      <section className="rounded-2xl border bg-white p-5">
        <p className="text-[15px] font-semibold text-[#1c133b]">
          {bookingServiceName({ is_recurring: booking.is_recurring, service_type: booking.service_type })}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {ukDate(booking.scheduled_date)} at {String(booking.scheduled_start_time).slice(0, 5)}
        </p>
        <p className="mt-3 text-sm text-[#1c133b]">
          Total <span className="font-semibold">{formatMoney(amount)}</span>
        </p>
      </section>

      {check.eligible ? (
        <RestoreBookingForm amount={amount} bookingId={booking.id} cards={cards} />
      ) : (
        <section className="space-y-4 rounded-2xl border bg-white p-5">
          <p className="text-sm leading-6 text-[#1c133b]">{check.reason}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="min-h-11">
              <Link href="/booking/new">Book a new clean</Link>
            </Button>
            <Button asChild className="min-h-11" variant="outline">
              <Link href={`/booking/${booking.id}`}>View booking</Link>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
