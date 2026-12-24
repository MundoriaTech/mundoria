-- Marketing emails to people with a Mundoria account (seasonal greetings,
-- offers) carry an unsubscribe link. Each profile gets its own private token
-- for that link; unsubscribing stamps the time, and marketing sends skip
-- anyone with it set. Service emails (bookings, payments) are unaffected.

alter table public.profiles
  add column if not exists marketing_unsubscribe_token uuid not null default gen_random_uuid(),
  add column if not exists marketing_unsubscribed_at timestamptz;

create unique index if not exists profiles_marketing_unsubscribe_token_key
  on public.profiles (marketing_unsubscribe_token);
