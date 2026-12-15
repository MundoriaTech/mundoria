-- Claim MUN1H once per customer account, including bookings later cancelled.
create table public.free_hour_code_redemptions (
  customer_id uuid primary key references public.profiles(id) on delete cascade,
  booking_id uuid not null references public.bookings(id) on delete cascade
);

alter table public.free_hour_code_redemptions enable row level security;
revoke all on public.free_hour_code_redemptions from anon, authenticated;
grant select, insert on public.free_hour_code_redemptions to service_role;

create function public.claim_free_hour_code()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.offer_kind is distinct from 'free_hour_code' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.offer_kind = new.offer_kind and old.customer_id = new.customer_id then
      return new;
    end if;
  end if;

  insert into public.free_hour_code_redemptions (customer_id, booking_id)
  values (new.customer_id, new.id);
  return new;
end;
$$;

-- Reserve the code in the same transaction as the booking; a failed insert
-- cannot consume it. Deleting an unfinished booking rolls back its claim.
create trigger claim_free_hour_code
after insert or update of offer_kind, customer_id on public.bookings
for each row execute function public.claim_free_hour_code();

-- Previous versions allowed reuse after cancellation. Keep the earliest
-- recorded redemption for each account without rewriting booking history.
insert into public.free_hour_code_redemptions (customer_id, booking_id)
select distinct on (customer_id) customer_id, id
from public.bookings
where offer_kind = 'free_hour_code'
order by customer_id, created_at, id
on conflict (customer_id) do nothing;
