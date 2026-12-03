-- ADM-24.01 (PRD D-07): two-person approval for high-risk actions.
-- A request is created instead of executing the action; a second admin
-- with the right permission approves or rejects it. Approval executes
-- the stored action exactly once. Requests expire after 72 hours.

create table public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  action_type text not null check (action_type in ('refund')),
  entity_type text not null,
  entity_id uuid,
  payload jsonb not null default '{}'::jsonb,
  amount_pence integer,
  reason text not null,
  status text not null default 'pending'
    check (
      status in (
        'pending',
        'approved',
        'rejected',
        'executed',
        'execution_failed',
        'expired'
      )
    ),
  requested_by uuid not null references public.profiles (id),
  decided_by uuid references public.profiles (id),
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  executed_at timestamptz,
  execution_error text,
  expires_at timestamptz not null default (now() + interval '72 hours')
);

create index approval_requests_status_idx
  on public.approval_requests (status, created_at desc);

create index approval_requests_open_entity_idx
  on public.approval_requests (entity_type, entity_id)
  where status = 'pending';

alter table public.approval_requests enable row level security;

grant all on public.approval_requests to service_role;

-- Approval thresholds in pence, editable later from platform settings.
alter table public.platform_settings
  add column if not exists approval_thresholds jsonb
    not null default '{"refund_pence": 10000}'::jsonb;

comment on column public.platform_settings.approval_thresholds is
  'ADM-24: amounts above these need a second admin approval.';
