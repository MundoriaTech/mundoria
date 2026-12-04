-- ADM-11.03: Stripe chargeback (payment dispute) cases, separate from
-- customer service disputes on bookings.

create table if not exists public.stripe_chargebacks (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid references public.bookings (id) on delete set null,
  stripe_dispute_id text not null unique,
  stripe_charge_id text,
  stripe_payment_intent_id text,
  amount_pence integer not null check (amount_pence >= 0),
  currency text not null default 'gbp',
  fee_pence integer,
  reason text,
  status text not null default 'needs_response'
    check (
      status in (
        'warning_needs_response',
        'warning_under_review',
        'warning_closed',
        'needs_response',
        'under_review',
        'charge_refunded',
        'won',
        'lost'
      )
    ),
  evidence_due_by timestamptz,
  evidence_submitted_at timestamptz,
  evidence_pack jsonb not null default '{}'::jsonb,
  stripe_payload jsonb not null default '{}'::jsonb,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists stripe_chargebacks_booking_idx
  on public.stripe_chargebacks (booking_id);

create index if not exists stripe_chargebacks_status_idx
  on public.stripe_chargebacks (status, evidence_due_by);

alter table public.stripe_chargebacks enable row level security;

grant all on public.stripe_chargebacks to service_role;

-- Action centre signal for open chargebacks.
alter table public.action_items
  drop constraint if exists action_items_type_check;

alter table public.action_items
  add constraint action_items_type_check
  check (
    type in (
      'capture_failed',
      'cleaner_no_show',
      'dispute_opened',
      'document_expiring',
      'no_cleaner',
      'payout_failed',
      'preauth_failed',
      'chargeback_opened'
    )
  );
