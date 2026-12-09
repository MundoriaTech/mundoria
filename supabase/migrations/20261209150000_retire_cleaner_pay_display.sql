-- Retire the display-only cleaner pay override. Admins now change what a
-- cleaner earns with a real custom hourly rate (bookings.cleaner_hourly_rate_pence).
--
-- Its only use: Lucy was shown £0 for booking 9125f5ce (27 Nov). That
-- booking's card hold was released uncharged and no payout was made, so £0
-- is what she actually earned: make the booking's real pay match before the
-- override goes. Pay fields only; the booking is otherwise untouched.
update public.bookings b
   set amount_cleaner = 0,
       amount_platform = coalesce(b.amount_total, 0)
 where b.id = '9125f5ce-baae-4f31-885f-e3d6b9c6d85e'
   and b.payment_status = 'released'
   and exists (
     select 1 from public.booking_cleaner_pay_display d
      where d.booking_id = b.id and d.display_pence = 0
   )
   and not exists (
     select 1 from public.payout_items p where p.booking_id = b.id
   );

drop table if exists public.booking_cleaner_pay_display;
