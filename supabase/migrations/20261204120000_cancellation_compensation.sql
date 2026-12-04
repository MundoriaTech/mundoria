-- ADM-13.02: cleaner cancellation compensation as a payout item kind,
-- plus waiver audit columns on the booking.

alter table public.payout_items
  drop constraint if exists payout_items_kind_check;

alter table public.payout_items
  add constraint payout_items_kind_check
  check (
    kind = any (
      array[
        'visit'::text,
        'waiting_charge'::text,
        'extra_time'::text,
        'tip'::text,
        'cancellation_compensation'::text
      ]
    )
  );

alter table public.bookings
  add column if not exists cancellation_fee_waived_at timestamptz,
  add column if not exists cancellation_fee_waived_by uuid
    references public.profiles (id) on delete set null,
  add column if not exists cancellation_compensation_pence integer
    check (
      cancellation_compensation_pence is null
      or cancellation_compensation_pence >= 0
    );

comment on column public.bookings.cancellation_fee_waived_at is
  'When finance waived the late-cancellation fee (ADM-13.02).';
comment on column public.bookings.cancellation_compensation_pence is
  'Cleaner compensation scheduled after an admin cancellation.';
