-- ADM-17.01: sensitive-case flag + evidence on safety/incidents.

alter table public.cleaner_incidents
  add column if not exists evidence_urls text[] not null default '{}'::text[];

alter table public.booking_safety_alerts
  add column if not exists evidence_urls text[] not null default '{}'::text[];

alter table public.support_cases
  add column if not exists is_sensitive boolean not null default false;

comment on column public.cleaner_incidents.evidence_urls is
  'ADM-17.01 admin/customer evidence URLs (message-media public objects).';
comment on column public.booking_safety_alerts.evidence_urls is
  'ADM-17.01 admin evidence URLs (message-media public objects).';
comment on column public.support_cases.is_sensitive is
  'ADM-17.01 role-gated sensitive cases (safety, RIDDOR, injury/theft/behaviour).';

create index if not exists support_cases_is_sensitive_idx
  on public.support_cases (is_sensitive)
  where is_sensitive;

-- Backfill from linked sources.
update public.support_cases
set is_sensitive = true
where safety_alert_id is not null
   or category = 'safety';

update public.support_cases sc
set is_sensitive = true
from public.cleaner_incidents ci
where sc.incident_id = ci.id
  and (
    ci.riddor_required
    or ci.category = any (
      array['injury'::text, 'theft'::text, 'customer_behaviour'::text]
    )
    or ci.severity = any (array['urgent'::text, 'emergency'::text])
  );
