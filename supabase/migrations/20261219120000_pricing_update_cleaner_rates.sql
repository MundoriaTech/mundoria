-- Pricing update (19 Dec 2026): new standard cleaner base rates, each booking
-- keeps the standard rate it was booked at, and one equipment price for every
-- service. Matches lib/payments/cleaner-pay.ts and lib/customer/pricing-config.ts.
begin;

-- Booking write guards use the request role, including for data migrations.
set local "request.jwt.claim.role" = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';

-- 1) The standard cleaner rate at the time of booking. Null only on rows
-- older than this column; pay then uses the current standard.
alter table public.bookings
  add column if not exists cleaner_standard_rate_pence integer
    check (cleaner_standard_rate_pence is null or cleaner_standard_rate_pence between 100 and 10000);
comment on column public.bookings.cleaner_standard_rate_pence is
  'Standard cleaner base rate (pence/hour) when this visit was booked. A later change to the standard rates never changes it. cleaner_hourly_rate_pence (admin custom rate) takes precedence.';

-- 2) Existing bookings keep the rate they have today (deep cleaning £16, else £13).
update public.bookings
set cleaner_standard_rate_pence = case when service_type = 'deep_clean' then 1600 else 1300 end
where cleaner_standard_rate_pence is null;

-- 3) New standard rates for new bookings.
create or replace function public.cleaner_standard_base_rate(service public.service_type)
returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when service in ('deep_clean', 'move_in', 'move_out', 'end_of_tenancy') then 1500
    when service in ('airbnb_turnover', 'holiday_let', 'serviced_accommodation') then 1400
    else 1300
  end;
$$;

-- 4) Pay uses: admin custom rate, else the booked standard rate, else today's.
create or replace function public.calculate_booking_cleaner_pay(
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
      coalesce(
        custom_base_rate,
        visit.cleaner_standard_rate_pence,
        public.cleaner_standard_base_rate(visit.service_type)
      )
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
create or replace function public.set_booking_cleaner_base_rate(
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

  -- The standard rate this visit was booked at, not today's.
  standard_rate := coalesce(
    target.cleaner_standard_rate_pence,
    public.cleaner_standard_base_rate(target.service_type)
  );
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


-- 5) Every new booking records today's standard rate (whichever path creates
-- it). Only staff may set or change it; customers and cleaners can't.
create or replace function public.lock_booking_cleaner_standard_rate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if auth.role() = 'authenticated' or new.cleaner_standard_rate_pence is null then
      new.cleaner_standard_rate_pence := public.cleaner_standard_base_rate(new.service_type);
    end if;
  elsif auth.role() = 'authenticated' then
    new.cleaner_standard_rate_pence := old.cleaner_standard_rate_pence;
  end if;
  return new;
end;
$$;

drop trigger if exists lock_booking_cleaner_standard_rate on public.bookings;
create trigger lock_booking_cleaner_standard_rate
before insert or update on public.bookings
for each row execute function public.lock_booking_cleaner_standard_rate();

revoke all on function public.lock_booking_cleaner_standard_rate() from public, anon, authenticated;

-- 6) Equipment costs the customer £3/h on every service, deep and moving
-- cleans included (was £5/h). Existing bookings keep what they were charged.
update public.platform_settings
set service_pricing = jsonb_set(
  coalesce(service_pricing, '{}'::jsonb),
  '{supply,equipmentDeepClean}',
  '300'::jsonb,
  true
)
where id = true;

-- 7) Cleaner help: the new standard rates.
update public.help_articles
set body = replace(body,
      'The standard base rate is £13 per hour for most services and £16 per hour for Deep Cleaning.',
      'The standard base rate is £13 per hour for regular and one-off cleaning, £14 per hour for Airbnb and short-let cleaning, and £15 per hour for deep cleaning, move-in, move-out and end-of-tenancy cleaning. A job keeps the rate it was booked at.'),
    summary = replace(summary,
      'Base pay is £13 per hour for most services and £16 per hour for Deep Cleaning.',
      'Base pay is £13 per hour for regular and one-off cleaning, £14 for Airbnb and short lets, and £15 for deep cleaning, move-in, move-out and end of tenancy.'),
    updated_at = now()
where slug = 'earnings-overview';

commit;
