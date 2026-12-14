-- Keep the booking terms at the first link to a payment intent, before capture.
-- Never reconstruct missing historical evidence from today's booking values.
create table public.zoho_booking_terms (
  intent_id text primary key,
  booking_id uuid not null references public.bookings(id) on delete cascade,
  booking_reference text not null,
  customer_id uuid not null,
  service_type text not null,
  recurring boolean not null,
  hours numeric not null,
  amount_pence bigint not null,
  recorded_at timestamptz not null default now()
);
alter table public.zoho_booking_terms enable row level security;
revoke all on public.zoho_booking_terms from public, anon, authenticated;
grant select on public.zoho_booking_terms to service_role;

create function public.capture_zoho_booking_terms()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  if tg_op = 'UPDATE' and old.stripe_payment_intent_id is not distinct from new.stripe_payment_intent_id then
    return null;
  end if;
  if new.stripe_payment_intent_id is not null and new.payment_status in ('unpaid','held')
    and new.estimated_duration_hours > 0 and new.amount_total > 0 and new.service_type is not null
    and new.booking_reference is not null and new.customer_id is not null then
    insert into public.zoho_booking_terms
      (intent_id,booking_id,booking_reference,customer_id,service_type,recurring,hours,amount_pence)
    values (new.stripe_payment_intent_id,new.id,new.booking_reference,new.customer_id,new.service_type,
      coalesce(new.is_recurring,false),new.estimated_duration_hours,new.amount_total)
    on conflict (intent_id) do nothing;
  end if;
  return null;
end $$;
revoke all on function public.capture_zoho_booking_terms() from public, anon, authenticated;
create trigger zoho_booking_terms_capture after insert or update of stripe_payment_intent_id
  on public.bookings for each row execute function public.capture_zoho_booking_terms();
