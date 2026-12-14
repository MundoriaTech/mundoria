-- Every booking now has its permanent integration reference (filled through
-- the service-role path after 20261211160000). Make it required and unique.
do $$
begin
  if exists (select 1 from public.bookings where booking_reference is null) then
    raise exception 'Some bookings still have no booking_reference; fill them before this migration';
  end if;
end $$;
alter table public.bookings alter column booking_reference set not null;
create unique index bookings_reference_unique on public.bookings(booking_reference);
