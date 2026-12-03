-- ADM-02.01: action items — the data model behind the admin action
-- centre. Producers (signal-site calls and the reconciliation sweep)
-- upsert by dedupe_key, so a repeat signal updates the same open item
-- instead of duplicating it; a signal that returns after resolution
-- reopens the item with an incremented occurrence count.

create table public.action_items (
  id uuid primary key default gen_random_uuid(),
  dedupe_key text not null,
  type text not null check (
    type in (
      'preauth_failed',
      'capture_failed',
      'payout_failed',
      'no_cleaner',
      'cleaner_no_show',
      'document_expiring',
      'dispute_opened'
    )
  ),
  priority text not null default 'normal' check (
    priority in ('urgent', 'high', 'normal')
  ),
  status text not null default 'open' check (
    status in ('open', 'acknowledged', 'snoozed', 'resolved', 'dismissed')
  ),
  title text not null,
  detail text,
  booking_id uuid references public.bookings (id) on delete cascade,
  customer_id uuid references public.profiles (id) on delete set null,
  cleaner_id uuid references public.profiles (id) on delete set null,
  payout_id uuid references public.payouts (id) on delete set null,
  owner_id uuid references public.profiles (id) on delete set null,
  due_at timestamptz,
  occurrence_count integer not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index action_items_dedupe_key_idx
  on public.action_items (dedupe_key);

create index action_items_status_priority_idx
  on public.action_items (status, priority, due_at);

create index action_items_booking_idx
  on public.action_items (booking_id)
  where booking_id is not null;

alter table public.action_items enable row level security;

create policy "Admins can read action items"
on public.action_items for select
to authenticated
using (public.has_role('admin'::public.user_role));

grant select on public.action_items to authenticated;

comment on table public.action_items is 'ADM-02.01 action centre items; dedupe_key makes producers idempotent.';
