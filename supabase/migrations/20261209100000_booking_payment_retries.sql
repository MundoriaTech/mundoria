-- Retrying payment on a booking cancelled because the card hold failed:
-- by an admin (off-session, from the reinstate panel) or by the customer
-- (on-session, from the restore link). One row per attempt, for limits and audit.
create table if not exists public.booking_payment_retries (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.bookings(id) on delete cascade,
  actor_type text not null check (actor_type in ('admin', 'customer')),
  actor_id uuid references public.profiles(id) on delete set null,
  stripe_payment_method_id text,
  stripe_payment_intent_id text,
  outcome text not null check (outcome in ('held', 'card_updated', 'declined', 'needs_customer', 'started', 'error')),
  decline_code text,
  message text,
  note text,
  created_at timestamptz not null default now()
);

create index if not exists booking_payment_retries_booking_idx
  on public.booking_payment_retries (booking_id, created_at desc);

alter table public.booking_payment_retries enable row level security;
revoke all on public.booking_payment_retries from anon, authenticated;
grant all on public.booking_payment_retries to service_role;
