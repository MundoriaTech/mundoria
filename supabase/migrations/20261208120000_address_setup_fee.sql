-- £3.75 setup fee: charged on the first booking at an address. The address
-- stays "set up" while the booking that paid the fee is live or was charged;
-- ending a regular clean there deletes the row so the next booking pays again.

alter table public.bookings
  add column if not exists setup_fee_pence integer not null default 0
    check (setup_fee_pence >= 0);

comment on column public.bookings.setup_fee_pence is
  'One-off address setup fee included in amount_total (never discounted, never on follow-on visits).';

create table if not exists public.address_setups (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.profiles(id) on delete cascade,
  -- lower(alnum postcode) || '|' || lower(alnum first line); see lib/bookings/setup-fee.ts
  address_key text not null,
  -- Booking that carried the fee; null for addresses set up before the fee existed.
  booking_id uuid references public.bookings(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (customer_id, address_key)
);

-- Server-only: RLS on with no policies.
alter table public.address_setups enable row level security;

-- Customers must never set or change the fee on their own rows.
create or replace function public.protect_booking_setup_fee()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() <> 'authenticated' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.setup_fee_pence := 0;
  else
    new.setup_fee_pence := old.setup_fee_pence;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_booking_setup_fee on public.bookings;
create trigger protect_booking_setup_fee
before insert or update on public.bookings
for each row execute function public.protect_booking_setup_fee();

-- Existing customers: any address with a live or charged booking is already set up.
insert into public.address_setups (customer_id, address_key)
select distinct a.customer_id,
  lower(regexp_replace(coalesce(a.postcode, ''), '[^a-zA-Z0-9]', '', 'g'))
    || '|' ||
  lower(regexp_replace(coalesce(a.address_line_1, ''), '[^a-zA-Z0-9]', '', 'g'))
from public.addresses a
join public.bookings b on b.address_id = a.id
where b.status <> 'cancelled' or b.payment_status = 'released'
on conflict (customer_id, address_key) do nothing;
