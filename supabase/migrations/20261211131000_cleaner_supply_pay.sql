begin;

-- Booking write guards use the request role, including for data migrations.
set local "request.jwt.claim.role" = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';

-- Mundoria funds the shortfall when the cleaner earns more than the customer
-- paid, including visits with discounts or gift time.
alter table public.payouts drop constraint payouts_check1;

-- Bring existing visits that have yet to start into line with checkout.
-- Use the same hourly basis as lib/payments/cleaner-pay.ts. A recalculation
-- from the base rate is safe to rerun and leaves the customer total intact.
with supply_rates as (
  select booking_id,
    (case when bool_or(add_on_id = 'cleaning_products') then 150 else 0 end) +
    (case when bool_or(add_on_id = 'cleaning_equipment') then 200 else 0 end) as rate
  from public.booking_add_ons
  where add_on_id in ('cleaning_products', 'cleaning_equipment')
  group by booking_id
), new_pay as (
  select booking.id,
    round(
      (coalesce(booking.cleaner_hourly_rate_pence,
        case when booking.service_type = 'deep_clean' then 1600 else 1300 end) + supplies.rate) *
      case when booking.cleaner_hours > 0 then booking.cleaner_hours
        else greatest(0, coalesce(booking.estimated_duration_hours, 0) - coalesce((
          select round(sum(minutes) / 60.0, 2) from public.booking_time_extensions
          where booking_id = booking.id and status in ('approved', 'charged', 'failed')
        ), 0)) * greatest(1, coalesce(booking.allocated_cleaners, 1))
      end
    ) as pence
  from public.bookings booking
  join supply_rates supplies on supplies.booking_id = booking.id
  where booking.status in ('pending_match', 'matched', 'awaiting_payment', 'confirmed')
    and booking.payment_status in ('unpaid', 'held')
    and booking.amount_total is not null
    and booking.amount_cleaner is not null
    and (booking.cleaner_hours > 0 or booking.estimated_duration_hours > 0)
    and not exists (
      select 1 from public.payout_items item
      where item.booking_id = booking.id and item.kind <> 'tip'
    )
    and not exists (
      select 1 from public.booking_cleaner_pay_overrides where booking_id = booking.id
    )
)
update public.bookings booking
set amount_cleaner = new_pay.pence,
    amount_platform = booking.amount_total - new_pay.pence
from new_pay
where booking.id = new_pay.id
  and booking.status in ('pending_match', 'matched', 'awaiting_payment', 'confirmed')
  and booking.payment_status in ('unpaid', 'held')
  and booking.amount_cleaner is distinct from new_pay.pence;

commit;
