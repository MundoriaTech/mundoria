-- What happens at the booking flow's sign-in step (form shown, email checked,
-- sign-in / sign-up attempts and their error category, Google started, and
-- whether the booking came back intact after signing in). Anonymous: a random
-- per-browser session id, never emails, names or passwords.
create table if not exists public.booking_auth_events (
  id bigint generated always as identity primary key,
  session_id text not null check (char_length(session_id) between 8 and 64),
  event text not null check (char_length(event) between 2 and 40),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists booking_auth_events_created_idx
  on public.booking_auth_events (created_at desc);
create index if not exists booking_auth_events_session_idx
  on public.booking_auth_events (session_id, created_at);

-- Written and read only by the server (service role).
alter table public.booking_auth_events enable row level security;
