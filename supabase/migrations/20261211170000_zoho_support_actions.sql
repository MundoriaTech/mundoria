-- Durable at-most-once support sends. Contents/tokens are never stored here.
create table public.zoho_support_actions (
  id uuid primary key,
  admin_id uuid not null,
  channel text not null check(channel in ('desk','salesiq')),
  conversation_id text not null,
  request_hash text not null,
  status text not null default 'pending' check(status in ('pending','accepted','failed','uncertain')),
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.zoho_support_actions enable row level security;
revoke all on public.zoho_support_actions from public, anon, authenticated;
grant select,insert,update on public.zoho_support_actions to service_role;
