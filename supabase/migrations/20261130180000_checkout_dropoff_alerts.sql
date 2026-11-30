-- Customers who got stuck paying (bank approval not finished, card declined,
-- or card saved but no booking made). One alert per customer and visit time,
-- so retries don't repeat it. Server (service role) access only.
create table if not exists public.checkout_dropoff_alerts (
  dropoff_key text primary key,
  user_id uuid references public.profiles(id) on delete cascade,
  setup_intent_id text not null,
  reason text not null,
  created_at timestamptz not null default now()
);

alter table public.checkout_dropoff_alerts enable row level security;
