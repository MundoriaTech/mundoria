-- Link clicks reported by Resend's click tracking (email.clicked webhook).
-- One row per webhook delivery; the Svix id makes Resend's retries harmless.
create table if not exists public.email_clicks (
  id uuid primary key default gen_random_uuid(),
  event_id text not null unique,
  provider_message_id text not null,
  link text,
  clicked_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists email_clicks_message_idx on public.email_clicks (provider_message_id, clicked_at);

alter table public.email_clicks enable row level security;
revoke all on table public.email_clicks from public, anon, authenticated;
grant select, insert on table public.email_clicks to service_role;
