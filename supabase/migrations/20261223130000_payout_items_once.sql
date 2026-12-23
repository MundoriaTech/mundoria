-- Audit F03: a booking's visit pay, waiting charge and cancellation pay are
-- each one payout line per cleaner, whichever payout period it lands in.
-- Re-running the payout step can then never pay a cleaner twice.
-- Live data was checked first: no booking has two such lines.
create unique index if not exists payout_items_once_per_booking
  on public.payout_items (booking_id, cleaner_id, kind)
  where kind in ('visit', 'waiting_charge', 'cancellation_compensation');
