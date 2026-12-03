-- Why a payout last failed, so admins can see it and retry from Payouts.
alter table public.payouts
  add column if not exists failure_reason text,
  add column if not exists failed_at timestamptz;
