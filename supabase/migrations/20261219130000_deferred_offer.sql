-- Regular cleans of 2 hours or less: the promotion (free hour, 20% offer or
-- promo code) applies to the second visit. The first visit records it here
-- until the second visit is created with it (lib/bookings/deferred-offer.ts).
alter table public.bookings
  add column if not exists deferred_offer jsonb;

comment on column public.bookings.deferred_offer is
  'Series first visit only: promotion that applies to the next visit (2-hour-or-less regular cleans). appliedToBookingId is set once that visit exists.';
