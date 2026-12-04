-- ADM-06.02: per-booking search pause + radius override, and blocked pairs.
-- Favourite cleaners already exist; the engine will start honouring them.

alter table public.bookings
  add column if not exists matching_paused_at timestamptz,
  add column if not exists matching_paused_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists matching_radius_override_km numeric
    check (
      matching_radius_override_km is null
      or matching_radius_override_km > 0
    ),
  add column if not exists matching_radius_override_reason text;

comment on column public.bookings.matching_paused_at is
  'When set, the matching engine and rematch cron skip this booking (ADM-06.02).';
comment on column public.bookings.matching_radius_override_km is
  'One-booking radius widen (km). Platform soft cap is 40.23 km (~25 mi); beyond that needs management.';

create table if not exists public.blocked_pairs (
  customer_id uuid not null references public.profiles (id) on delete cascade,
  cleaner_id uuid not null references public.profiles (id) on delete cascade,
  reason text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (customer_id, cleaner_id)
);

create index if not exists blocked_pairs_cleaner_idx
  on public.blocked_pairs (cleaner_id);

alter table public.blocked_pairs enable row level security;

grant all on public.blocked_pairs to service_role;
