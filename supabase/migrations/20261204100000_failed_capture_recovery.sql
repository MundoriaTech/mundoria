-- ADM-11.02: failed-capture recovery — daily retries, write-off approval,
-- and Stripe Checkout recovery links for finance follow-up.

alter table public.bookings
  add column if not exists payment_capture_attempt_count integer not null default 0
    check (payment_capture_attempt_count >= 0),
  add column if not exists payment_capture_customer_notified_at timestamptz,
  add column if not exists payment_write_off_at timestamptz,
  add column if not exists payment_write_off_by uuid references public.profiles (id) on delete set null,
  add column if not exists payment_write_off_reason text,
  add column if not exists payment_write_off_pence integer
    check (payment_write_off_pence is null or payment_write_off_pence >= 0),
  add column if not exists stripe_recovery_checkout_session_id text,
  add column if not exists stripe_recovery_payment_intent_id text;

comment on column public.bookings.payment_capture_attempt_count is
  'Post-clean capture attempts so far (max 3). Action centre only after exhaustion.';
comment on column public.bookings.payment_write_off_at is
  'When finance wrote off an uncollectable post-clean charge (ADM-11.02).';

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
      'write_off'
    )
  );
