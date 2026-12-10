-- Retire the display-only cleaner pay override. Admins now change what a
-- cleaner earns with a real custom hourly rate (bookings.cleaner_hourly_rate_pence),
-- and no code reads this table any more.
--
-- Its only row showed Lucy £0 for booking 9125f5ce (27 Nov, hold released,
-- never paid out). That booking's real pay is corrected separately through
-- the app's service-role path, not in this migration.
drop table if exists public.booking_cleaner_pay_display;
