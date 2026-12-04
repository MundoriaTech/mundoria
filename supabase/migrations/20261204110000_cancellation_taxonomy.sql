-- ADM-13.01: cancellation taxonomy + policy snapshot on bookings.
-- Legacy free-text cancellation_reason is preserved as the human note.

alter table public.bookings
  add column if not exists cancellation_type text
    check (
      cancellation_type is null
      or cancellation_type in (
        'customer_request',
        'customer_series',
        'skipped_visit',
        'holiday_pause',
        'frequency_change',
        'admin_cancel',
        'safety_cancel',
        'no_cleaner',
        'no_replacement',
        'payment_failure'
      )
    ),
  add column if not exists cancellation_initiator text
    check (
      cancellation_initiator is null
      or cancellation_initiator in ('customer', 'cleaner', 'admin', 'system')
    ),
  add column if not exists cancellation_policy_snapshot jsonb,
  add column if not exists cancellation_fee_pence integer
    check (cancellation_fee_pence is null or cancellation_fee_pence >= 0),
  add column if not exists cancellation_refund_pence integer
    check (cancellation_refund_pence is null or cancellation_refund_pence >= 0);

comment on column public.bookings.cancellation_type is
  'Stable cancellation taxonomy (ADM-13.01). Ten PRD types.';
comment on column public.bookings.cancellation_policy_snapshot is
  'Frozen fee/compensation rules at cancel time so later setting changes never rewrite history.';

create index if not exists bookings_cancellation_type_idx
  on public.bookings (cancellation_type)
  where cancellation_type is not null;
