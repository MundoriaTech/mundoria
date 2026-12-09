-- Admin-set cleaner pay per booking: a custom £/h instead of the flat
-- standard rate. Null means the standard rate (lib/payments/cleaner-pay.ts).
alter table public.bookings
  add column if not exists cleaner_hourly_rate_pence integer
    check (cleaner_hourly_rate_pence is null or cleaner_hourly_rate_pence between 100 and 10000),
  -- On a series' first booking only: the rate new follow-on visits start with.
  add column if not exists series_cleaner_hourly_rate_pence integer
    check (series_cleaner_hourly_rate_pence is null or series_cleaner_hourly_rate_pence between 100 and 10000);

comment on column public.bookings.cleaner_hourly_rate_pence is
  'Custom cleaner pay rate (pence/hour) for this visit; null = standard rate.';
comment on column public.bookings.series_cleaner_hourly_rate_pence is
  'Series parent only: custom cleaner rate for future follow-on visits; null = standard.';

-- Only staff (service role) may set cleaner pay; customers and cleaners can't.
create or replace function public.protect_booking_cleaner_rate()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.cleaner_hourly_rate_pence := null;
    new.series_cleaner_hourly_rate_pence := null;
  else
    new.cleaner_hourly_rate_pence := old.cleaner_hourly_rate_pence;
    new.series_cleaner_hourly_rate_pence := old.series_cleaner_hourly_rate_pence;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_booking_cleaner_rate on public.bookings;
create trigger protect_booking_cleaner_rate
before insert or update on public.bookings
for each row execute function public.protect_booking_cleaner_rate();
