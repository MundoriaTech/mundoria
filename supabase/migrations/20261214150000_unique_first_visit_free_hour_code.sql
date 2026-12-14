-- A customer can confirm only one non-cancelled booking with the public free-hour code.
create unique index if not exists bookings_free_hour_code_customer_idx
  on public.bookings (customer_id)
  where offer_kind = 'free_hour_code' and status <> 'cancelled';
