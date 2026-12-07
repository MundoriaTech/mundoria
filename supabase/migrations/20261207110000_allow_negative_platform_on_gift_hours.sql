-- First-visit free hours (and deep discounts) can make cleaner pay (£13/h for
-- every hour on site) exceed what the customer was charged. Mundoria takes that
-- loss as a negative platform share. The old column check blocked checkout:
-- card save succeeded, then inserting the booking failed with
-- bookings_amount_platform_check.

alter table public.bookings
  drop constraint if exists bookings_amount_platform_check;

alter table public.bookings
  add constraint bookings_amount_platform_check
  check (
    amount_platform is null
    or amount_total is null
    or amount_cleaner is null
    or amount_total = amount_cleaner + amount_platform
  );
