-- Stable journey-step keys prevent replay across cron restarts/deploys.
create table public.lifecycle_email_deliveries (
  event_key text primary key,
  status text not null default 'pending' check(status in ('pending','sent','failed','uncertain')),
  provider_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.lifecycle_email_deliveries enable row level security;
revoke all on public.lifecycle_email_deliveries from public,anon,authenticated;
grant select,insert,update on public.lifecycle_email_deliveries to service_role;
alter table public.zoho_crm_records add column marketing_suppressed boolean;
