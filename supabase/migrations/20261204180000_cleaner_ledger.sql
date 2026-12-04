-- ADM-12.01: cleaner adjustment ledger (holds, clawbacks, dispute deducts).

create table if not exists public.cleaner_ledger_entries (
  id uuid primary key default gen_random_uuid(),
  cleaner_id uuid not null references public.profiles (id) on delete restrict,
  booking_id uuid references public.bookings (id) on delete set null,
  payout_id uuid references public.payouts (id) on delete set null,
  payout_item_id uuid references public.payout_items (id) on delete set null,
  -- Signed pence: negative = money owed by the cleaner / deducted from payout.
  amount_pence integer not null,
  entry_type text not null
    check (
      entry_type = any (
        array[
          'refund_clawback'::text,
          'chargeback_clawback'::text,
          'dispute_deduct'::text,
          'manual_debit'::text,
          'manual_credit'::text,
          'hold'::text,
          'hold_release'::text
        ]
      )
    ),
  status text not null default 'pending'
    check (
      status = any (
        array[
          'pending'::text,
          'applied'::text,
          'reversed_on_stripe'::text,
          'held'::text,
          'released'::text,
          'cancelled'::text
        ]
      )
    ),
  reason text not null,
  created_by uuid references public.profiles (id) on delete set null,
  idempotency_key text not null,
  stripe_transfer_id text,
  stripe_reversal_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  constraint cleaner_ledger_entries_idempotency_key_key unique (idempotency_key)
);

create index if not exists cleaner_ledger_entries_cleaner_id_idx
  on public.cleaner_ledger_entries (cleaner_id, created_at desc);
create index if not exists cleaner_ledger_entries_booking_id_idx
  on public.cleaner_ledger_entries (booking_id)
  where booking_id is not null;
create index if not exists cleaner_ledger_entries_payout_id_idx
  on public.cleaner_ledger_entries (payout_id)
  where payout_id is not null;
create index if not exists cleaner_ledger_entries_pending_idx
  on public.cleaner_ledger_entries (cleaner_id)
  where status in ('pending', 'held');

comment on table public.cleaner_ledger_entries is
  'ADM-12.01 append-only cleaner money adjustments: clawbacks, holds, dispute deducts.';

alter table public.cleaner_ledger_entries enable row level security;

grant select on public.cleaner_ledger_entries to authenticated;
grant all on public.cleaner_ledger_entries to service_role;

-- Approval type for large manual clawbacks / dispute deducts.
alter table public.approval_requests
  drop constraint if exists approval_requests_action_type_check;

alter table public.approval_requests
  add constraint approval_requests_action_type_check
  check (
    action_type in (
      'refund',
      'price_override',
      'manual_completion',
      'account_deletion',
      'admin_invite',
      'audit_export',
      'write_off',
      'clawback'
    )
  );

-- Payout dimension: held / reversed when ledger says so.
create or replace function public.derive_booking_payout_state(p_booking_id uuid)
returns text
language sql
stable
as $$
  select case
    when exists (
      select 1 from public.cleaner_ledger_entries e
      where e.booking_id = p_booking_id
        and e.entry_type = 'hold'
        and e.status = 'held'
    ) then 'held'
    when exists (
      select 1 from public.cleaner_ledger_entries e
      where e.booking_id = p_booking_id
        and e.entry_type in ('refund_clawback', 'chargeback_clawback', 'dispute_deduct', 'manual_debit')
        and e.status in ('applied', 'reversed_on_stripe')
        and e.amount_pence < 0
    ) and not exists (
      select 1 from public.payout_items pi
      where pi.booking_id = p_booking_id
        and pi.stripe_transfer_id is not null
        and not exists (
          select 1 from public.cleaner_ledger_entries e2
          where e2.payout_item_id = pi.id
            and e2.status = 'reversed_on_stripe'
        )
    ) then 'reversed'
    when exists (
      select 1 from public.payout_items pi
      where pi.booking_id = p_booking_id and pi.stripe_transfer_id is not null
    ) then 'paid'
    when exists (
      select 1 from public.payout_items pi
      join public.payouts p on p.id = pi.payout_id
      where pi.booking_id = p_booking_id and p.status = 'failed'
    ) then 'failed'
    when exists (
      select 1 from public.payout_items pi where pi.booking_id = p_booking_id
    ) then 'scheduled'
    else 'pending'
  end;
$$;
