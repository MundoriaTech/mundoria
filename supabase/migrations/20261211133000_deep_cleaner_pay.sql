begin;

-- Match the rules in lib/payments/cleaner-pay.ts.
create function public.cleaner_standard_base_rate(service public.service_type)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case when service = 'deep_clean' then 1600 else 1300 end;
$$;

create function public.calculate_booking_cleaner_pay(
  visit public.bookings,
  custom_base_rate integer
)
returns numeric
language sql
stable
set search_path = ''
as $$
  select round(
    (
      coalesce(custom_base_rate, public.cleaner_standard_base_rate(visit.service_type))
      + case when exists (
        select 1 from public.booking_add_ons
        where booking_id = visit.id and add_on_id = 'cleaning_products'
      ) then 150 else 0 end
      + case when exists (
        select 1 from public.booking_add_ons
        where booking_id = visit.id and add_on_id = 'cleaning_equipment'
      ) then 200 else 0 end
    ) * case when visit.cleaner_hours > 0 then visit.cleaner_hours
      else greatest(0, coalesce(visit.estimated_duration_hours, 0) - coalesce((
        select round(sum(minutes) / 60.0, 2) from public.booking_time_extensions
        where booking_id = visit.id and status in ('approved', 'charged', 'failed')
      ), 0)) * greatest(1, coalesce(visit.allocated_cleaners, 1))
    end
  );
$$;

-- Save the selected visit and any recurring changes in one transaction.
create function public.set_booking_cleaner_base_rate(
  target_id uuid,
  requested_rate integer,
  include_future boolean
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  target public.bookings%rowtype;
  visit public.bookings%rowtype;
  series_id uuid;
  apply_to_series boolean;
  standard_rate integer;
  stored_rate integer;
  new_pay numeric;
  paid_count integer := 0;
  fixed_count integer := 0;
  updated_visits jsonb := '[]'::jsonb;
begin
  if requested_rate is not null and requested_rate not between 100 and 10000 then
    raise exception 'Enter a base hourly rate between £1 and £100.';
  end if;

  select * into target from public.bookings where id = target_id;
  if not found then
    raise exception 'Booking not found.';
  end if;
  apply_to_series := include_future is true and target.is_recurring;
  series_id := coalesce(target.parent_booking_id, target.id);

  -- Lock the series root first so two edits of the same series serialize.
  if apply_to_series and series_id <> target_id then
    perform 1 from public.bookings where id = series_id for update;
  end if;
  select * into target from public.bookings where id = target_id for update;
  if not found then
    raise exception 'Booking not found.';
  end if;
  if target.status in ('cancelled', 'no_show') then
    raise exception 'Restore the visit before changing cleaner pay.';
  end if;
  if apply_to_series and (
    not target.is_recurring or coalesce(target.parent_booking_id, target.id) <> series_id
  ) then
    raise exception 'The recurring series changed. Reload the booking and try again.';
  end if;

  standard_rate := public.cleaner_standard_base_rate(target.service_type);
  stored_rate := nullif(requested_rate, standard_rate);

  for visit in
    select booking.* from public.bookings booking
    where booking.id = target_id
      or (
        apply_to_series
        and (booking.parent_booking_id = series_id or booking.id = series_id)
        and (booking.scheduled_date, booking.scheduled_start_time) >
            (target.scheduled_date, target.scheduled_start_time)
        and booking.status in ('pending_match', 'matched', 'awaiting_payment', 'confirmed')
      )
    order by (booking.id = target_id) desc, booking.scheduled_date, booking.scheduled_start_time, booking.id
    for update
  loop
    if visit.payment_status in ('released', 'refunded') or exists (
      select 1 from public.payout_items
      where booking_id = visit.id and kind <> 'tip'
    ) then
      if visit.id = target_id then
        raise exception 'Payment has already been captured or cleaner pay has entered a payout.';
      end if;
      paid_count := paid_count + 1;
      continue;
    end if;
    if exists (select 1 from public.booking_cleaner_pay_overrides where booking_id = visit.id) then
      if visit.id = target_id then
        raise exception 'A fixed cleaner payment already applies to this visit.';
      end if;
      fixed_count := fixed_count + 1;
      continue;
    end if;

    new_pay := public.calculate_booking_cleaner_pay(visit, stored_rate);
    update public.bookings
    set amount_cleaner = new_pay,
        amount_platform = coalesce(visit.amount_total, 0) - new_pay,
        cleaner_hourly_rate_pence = stored_rate
    where id = visit.id;

    updated_visits := updated_visits || jsonb_build_array(jsonb_build_object(
      'id', visit.id,
      'from', coalesce(visit.amount_cleaner, 0),
      'to', new_pay,
      'scheduledDate', visit.scheduled_date,
      'cleanerId', visit.cleaner_id,
      'allocatedCleaners', greatest(1, coalesce(visit.allocated_cleaners, 1))
    ));
  end loop;

  if apply_to_series then
    update public.bookings set series_cleaner_hourly_rate_pence = stored_rate
    where id = series_id;
  end if;

  return jsonb_build_object(
    'ratePence', coalesce(stored_rate, standard_rate),
    'standard', stored_rate is null,
    'skippedPaid', paid_count,
    'skippedFixed', fixed_count,
    'updated', updated_visits
  );
end;
$$;

revoke all on function public.cleaner_standard_base_rate(public.service_type) from public, anon, authenticated;
revoke all on function public.calculate_booking_cleaner_pay(public.bookings, integer) from public, anon, authenticated;
revoke all on function public.set_booking_cleaner_base_rate(uuid, integer, boolean) from public, anon, authenticated;
grant execute on function public.cleaner_standard_base_rate(public.service_type) to service_role;
grant execute on function public.calculate_booking_cleaner_pay(public.bookings, integer) to service_role;
grant execute on function public.set_booking_cleaner_base_rate(uuid, integer, boolean) to service_role;

-- Bring upcoming standard-rate deep cleans into line, including bookings
-- without supplies. Existing custom rates and fixed payments are respected.
set local "request.jwt.claim.role" = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';

with new_pay as (
  select booking.id, public.calculate_booking_cleaner_pay(booking, null) as pence
  from public.bookings booking
  where booking.service_type = 'deep_clean'
    and booking.status in ('pending_match', 'matched', 'awaiting_payment', 'confirmed')
    and booking.payment_status in ('unpaid', 'held')
    and booking.cleaner_hourly_rate_pence is null
    and booking.amount_total is not null
    and (booking.cleaner_hours > 0 or booking.estimated_duration_hours > 0)
    and not exists (
      select 1 from public.payout_items where booking_id = booking.id and kind <> 'tip'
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
