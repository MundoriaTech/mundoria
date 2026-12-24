-- Scheduled marketing emails (seasonal greetings, offers), one row per
-- person per campaign. Unsubscribing cancels that person's queued ones, so
-- nobody gets a scheduled email after they've opted out.
create table if not exists public.marketing_email_sends (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  campaign text not null,
  resend_email_id text not null,
  scheduled_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (profile_id, campaign)
);

create index if not exists marketing_email_sends_pending_idx
  on public.marketing_email_sends (profile_id)
  where cancelled_at is null;

alter table public.marketing_email_sends enable row level security;
-- No policies: only the service role reads or writes this table.
