-- ADM-16.01: unified support cases overlay (links inbox/disputes/safety/incidents).

create table if not exists public.support_cases (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  category text not null
    check (
      category = any (
        array[
          'dispute'::text,
          'inbox'::text,
          'safety'::text,
          'incident'::text,
          'other'::text
        ]
      )
    ),
  priority text not null default 'normal'
    check (priority = any (array['urgent'::text, 'high'::text, 'normal'::text])),
  status text not null default 'open'
    check (
      status = any (
        array[
          'open'::text,
          'pending_customer'::text,
          'pending_internal'::text,
          'resolved'::text,
          'closed'::text
        ]
      )
    ),
  booking_id uuid references public.bookings (id) on delete set null,
  customer_id uuid references public.profiles (id) on delete set null,
  cleaner_id uuid references public.profiles (id) on delete set null,
  dispute_id uuid references public.disputes (id) on delete set null,
  support_conversation_id uuid references public.support_conversations (id) on delete set null,
  safety_alert_id uuid references public.booking_safety_alerts (id) on delete set null,
  incident_id uuid references public.cleaner_incidents (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  sla_first_response_due_at timestamptz,
  sla_resolve_due_at timestamptz,
  first_responded_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint support_cases_has_source check (
    dispute_id is not null
    or support_conversation_id is not null
    or safety_alert_id is not null
    or incident_id is not null
  )
);

create unique index if not exists support_cases_dispute_id_uidx
  on public.support_cases (dispute_id)
  where dispute_id is not null;
create unique index if not exists support_cases_conversation_id_uidx
  on public.support_cases (support_conversation_id)
  where support_conversation_id is not null;
create unique index if not exists support_cases_safety_alert_id_uidx
  on public.support_cases (safety_alert_id)
  where safety_alert_id is not null;
create unique index if not exists support_cases_incident_id_uidx
  on public.support_cases (incident_id)
  where incident_id is not null;

create index if not exists support_cases_status_priority_idx
  on public.support_cases (status, priority, sla_first_response_due_at);
create index if not exists support_cases_owner_idx
  on public.support_cases (owner_id)
  where owner_id is not null;
create index if not exists support_cases_booking_idx
  on public.support_cases (booking_id)
  where booking_id is not null;
create index if not exists support_cases_customer_idx
  on public.support_cases (customer_id)
  where customer_id is not null;

comment on table public.support_cases is
  'ADM-16.01 unified support cases; attaches to dispute/inbox/safety/incident without replacing those queues.';

alter table public.support_cases enable row level security;

create policy "Admins can read support cases"
on public.support_cases for select
to authenticated
using (public.has_role('admin'::public.user_role));

grant select on public.support_cases to authenticated;
grant all on public.support_cases to service_role;
