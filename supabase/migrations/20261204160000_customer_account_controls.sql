-- ADM-08.02: customer restrict, closure, and merge audit.
alter table public.profiles
  add column if not exists restricted_at timestamptz,
  add column if not exists restricted_reason text
    check (restricted_reason is null or char_length(restricted_reason) <= 500),
  add column if not exists restricted_by uuid references public.profiles(id) on delete set null,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_reason text
    check (closed_reason is null or char_length(closed_reason) <= 500),
  add column if not exists closed_by uuid references public.profiles(id) on delete set null;

create index if not exists profiles_restricted_at_idx
  on public.profiles (restricted_at)
  where restricted_at is not null;

create index if not exists profiles_closed_at_idx
  on public.profiles (closed_at)
  where closed_at is not null;

create table if not exists public.customer_account_merges (
  id uuid primary key default gen_random_uuid(),
  winner_id uuid not null references public.profiles(id) on delete restrict,
  loser_id uuid not null references public.profiles(id) on delete restrict,
  admin_id uuid not null references public.profiles(id) on delete restrict,
  reason text not null check (char_length(trim(reason)) >= 3 and char_length(reason) <= 500),
  verification jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (winner_id <> loser_id)
);

create index if not exists customer_account_merges_winner_idx
  on public.customer_account_merges (winner_id, created_at desc);

alter table public.customer_account_merges enable row level security;
revoke all on public.customer_account_merges from authenticated;
grant all on public.customer_account_merges to service_role;
