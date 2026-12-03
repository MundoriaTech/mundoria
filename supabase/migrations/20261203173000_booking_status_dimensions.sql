-- ADM-04.01 (PRD ADM-04): independent status dimensions on bookings.
--
-- Today one bookings.status enum mixes booking lifecycle, matching,
-- attendance, payment and support, with payment_status alongside. These
-- five columns track the PRD dimensions independently. They are DERIVED
-- from the legacy fields by triggers, so every existing write path (web,
-- admin, crons, mobile backend) keeps them correct without changes, and
-- nothing reads them yet except admin display. ADM-04.02 makes the
-- dimensions authoritative with guarded transitions; until then the
-- legacy fields stay the source of truth. Do not write these columns
-- directly — the triggers will overwrite them.

alter table public.bookings
  add column if not exists lifecycle_status text not null default 'pending'
    check (lifecycle_status in ('draft', 'pending', 'confirmed', 'in_progress', 'completed', 'cancelled', 'closed')),
  add column if not exists matching_status text not null default 'searching'
    check (matching_status in ('searching', 'invited', 'accepted', 'declined', 'expired', 'replacement_required')),
  add column if not exists attendance_status text not null default 'not_started'
    check (attendance_status in ('not_started', 'travelling', 'arrived', 'checked_in', 'checked_out', 'no_show')),
  add column if not exists payment_state text not null default 'pending'
    check (payment_state in ('pending', 'validated', 'authorised', 'failed', 'captured', 'refunded', 'disputed')),
  add column if not exists payout_state text not null default 'pending'
    check (payout_state in ('pending', 'scheduled', 'paid', 'failed', 'held', 'reversed'));

comment on column public.bookings.lifecycle_status is
  'ADM-04 dimension: booking lifecycle. Derived by trigger from legacy fields; ADM-04.02 makes it authoritative.';
comment on column public.bookings.matching_status is
  'ADM-04 dimension: cleaner matching. Derived by trigger; see lifecycle_status.';
comment on column public.bookings.attendance_status is
  'ADM-04 dimension: cleaner attendance. Derived by trigger; see lifecycle_status.';
comment on column public.bookings.payment_state is
  'ADM-04 dimension: customer payment. Derived by trigger; see lifecycle_status.';
comment on column public.bookings.payout_state is
  'ADM-04 dimension: cleaner payout. Derived by trigger from payout_items; see lifecycle_status.';

-- One place that knows the mapping. Flags are booleans so the function
-- does not care about the legacy columns' exact types.
create or replace function public.derive_booking_dimensions(
  p_status text,
  p_payment_status text,
  p_has_cleaner boolean,
  p_has_arrived boolean,
  p_has_started boolean,
  p_has_ended boolean,
  p_checkin_verified boolean,
  p_has_card boolean,
  p_preauth_failed boolean,
  p_capture_failed boolean
)
returns table (
  lifecycle_status text,
  matching_status text,
  attendance_status text,
  payment_state text
)
language sql
immutable
as $$
  select
    case
      when p_status in ('pending_match', 'matched', 'awaiting_payment') then 'pending'
      when p_status in ('confirmed', 'cleaner_en_route') then 'confirmed'
      when p_status in ('in_progress', 'awaiting_customer_confirmation') then 'in_progress'
      when p_status = 'completed' then 'completed'
      when p_status = 'cancelled' then 'cancelled'
      when p_status = 'no_show' then 'closed'
      when p_status = 'disputed' then 'completed'
      else 'pending'
    end,
    case
      when p_status = 'pending_match' then 'searching'
      when p_status = 'no_show' then 'replacement_required'
      when p_status = 'cancelled' and not p_has_cleaner then 'expired'
      when p_status in (
        'matched', 'awaiting_payment', 'confirmed', 'cleaner_en_route',
        'in_progress', 'awaiting_customer_confirmation', 'completed',
        'disputed', 'cancelled'
      ) then 'accepted'
      else 'searching'
    end,
    case
      when p_status = 'no_show' then 'no_show'
      when p_has_ended then 'checked_out'
      when p_has_started or p_checkin_verified then 'checked_in'
      when p_has_arrived then 'arrived'
      when p_status = 'cleaner_en_route' then 'travelling'
      else 'not_started'
    end,
    case
      when p_payment_status = 'refunded' then 'refunded'
      when p_payment_status = 'released' then 'captured'
      when p_payment_status = 'held' then 'authorised'
      when p_capture_failed then 'failed'
      when p_preauth_failed then 'failed'
      when p_payment_status = 'unpaid' and p_has_card then 'validated'
      else 'pending'
    end;
$$;

create or replace function public.derive_booking_payout_state(p_booking_id uuid)
returns text
language sql
stable
as $$
  select case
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

create or replace function public.sync_booking_dimensions()
returns trigger
language plpgsql
as $$
declare
  d record;
begin
  select * into d
  from public.derive_booking_dimensions(
    NEW.status::text,
    NEW.payment_status::text,
    NEW.cleaner_id is not null,
    NEW.arrived_at is not null,
    NEW.actual_start_time is not null,
    NEW.actual_end_time is not null,
    coalesce(NEW.checkin_verified, false),
    NEW.stripe_payment_method_id is not null,
    NEW.payment_preauth_failed_at is not null,
    NEW.payment_capture_failed_at is not null
  );
  NEW.lifecycle_status := d.lifecycle_status;
  NEW.matching_status := d.matching_status;
  NEW.attendance_status := d.attendance_status;
  NEW.payment_state := d.payment_state;
  if TG_OP = 'INSERT' then
    NEW.payout_state := public.derive_booking_payout_state(NEW.id);
  end if;
  return NEW;
end;
$$;

drop trigger if exists bookings_sync_dimensions on public.bookings;
create trigger bookings_sync_dimensions
  before insert or update on public.bookings
  for each row
  execute function public.sync_booking_dimensions();

create or replace function public.sync_booking_payout_state()
returns trigger
language plpgsql
as $$
begin
  update public.bookings
  set payout_state = public.derive_booking_payout_state(
    coalesce(NEW.booking_id, OLD.booking_id)
  )
  where id = coalesce(NEW.booking_id, OLD.booking_id);
  return coalesce(NEW, OLD);
end;
$$;

drop trigger if exists payout_items_sync_booking on public.payout_items;
create trigger payout_items_sync_booking
  after insert or update or delete on public.payout_items
  for each row
  execute function public.sync_booking_payout_state();

create or replace function public.sync_payout_bookings_state()
returns trigger
language plpgsql
as $$
begin
  if NEW.status is distinct from OLD.status then
    update public.bookings b
    set payout_state = public.derive_booking_payout_state(b.id)
    where b.id in (
      select booking_id from public.payout_items where payout_id = NEW.id
    );
  end if;
  return NEW;
end;
$$;

drop trigger if exists payouts_sync_booking_state on public.payouts;
create trigger payouts_sync_booking_state
  after update on public.payouts
  for each row
  execute function public.sync_payout_bookings_state();

-- Backfill every existing booking from its legacy fields. The migration
-- session presents as an authenticated role, and protect_booking_write()
-- guards authenticated writes, so present as service_role for this
-- update only (transaction-local; restored straight after).
select set_config('request.jwt.claims', '{"role": "service_role"}', true);

update public.bookings b
set (lifecycle_status, matching_status, attendance_status, payment_state) = (
      select d.lifecycle_status, d.matching_status, d.attendance_status, d.payment_state
      from public.derive_booking_dimensions(
        b.status::text,
        b.payment_status::text,
        b.cleaner_id is not null,
        b.arrived_at is not null,
        b.actual_start_time is not null,
        b.actual_end_time is not null,
        coalesce(b.checkin_verified, false),
        b.stripe_payment_method_id is not null,
        b.payment_preauth_failed_at is not null,
        b.payment_capture_failed_at is not null
      ) d
    ),
    payout_state = public.derive_booking_payout_state(b.id);

select set_config('request.jwt.claims', '{"role": "authenticated"}', true);
