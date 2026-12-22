-- Unfinished cleaner applications: the answers that matter for workforce
-- planning (area, travel, availability, kit, experience), saved as the
-- applicant goes, so staff can see who is where before they submit.
-- No identity, tax, DBS or emergency-contact details are stored here.
create table if not exists public.cleaner_application_progress (
  cleaner_id uuid primary key references public.profiles(id) on delete cascade,
  furthest_step text,
  answers jsonb not null default '{}'::jsonb,
  home_postcode_prefix text,
  home_latitude numeric(9, 6),
  home_longitude numeric(9, 6),
  updated_at timestamptz not null default now()
);

alter table public.cleaner_application_progress enable row level security;

revoke all on public.cleaner_application_progress from anon, authenticated;
grant all on public.cleaner_application_progress to service_role;

-- Operations follow-up log for the workforce report (who was contacted, how, outcome).
create table if not exists public.cleaner_contact_log (
  id uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null references public.profiles(id) on delete cascade,
  outcome text not null check (outcome in ('reached', 'no_answer', 'left_message', 'not_interested', 'will_finish', 'other')),
  note text check (note is null or char_length(note) <= 2000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists cleaner_contact_log_cleaner_idx
  on public.cleaner_contact_log (cleaner_id, created_at desc);

alter table public.cleaner_contact_log enable row level security;

revoke all on public.cleaner_contact_log from anon, authenticated;
grant all on public.cleaner_contact_log to service_role;

-- Staff can mark internal/test cleaner accounts so workforce figures ignore them.
alter table public.cleaner_profiles
  add column if not exists exclude_from_reports boolean not null default false;
