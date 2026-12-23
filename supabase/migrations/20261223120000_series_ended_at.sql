-- A regular clean ends only when someone ends it ("End my regular clean",
-- or an admin ending the plan). Cancelling one visit, the first included,
-- is a skip and the plan carries on. Stored on the series root (the first
-- visit); the rolling follow-on job never adds visits to an ended plan.
alter table public.bookings
  add column if not exists series_ended_at timestamptz;

comment on column public.bookings.series_ended_at is
  'Set on a recurring series root when the regular clean was ended. No new visits are created after this.';

-- Backfill as the server does (the booking write guards let service_role
-- through), as earlier booking backfills do.
set local "request.jwt.claim.role" = 'service_role';
set local "request.jwt.claims" = '{"role":"service_role"}';

-- Keep every plan that counts as ended today ended. The old rule: a series
-- stopped once its first visit was cancelled for any reason other than
-- "no cleaner was available".
update public.bookings root
set series_ended_at = coalesce(root.cancelled_at, root.updated_at, now())
where root.is_recurring
  and root.parent_booking_id is null
  and root.series_ended_at is null
  and root.status = 'cancelled'
  and coalesce(root.cancellation_reason, '') <> 'No cleaner was available for this time.';

-- Plans a customer or admin ended with "this and all future visits".
update public.bookings root
set series_ended_at = ended.at
from (
  select child.parent_booking_id as root_id, max(coalesce(child.cancelled_at, now())) as at
  from public.bookings child
  where child.parent_booking_id is not null
    and child.cancellation_type = 'customer_series'
  group by child.parent_booking_id
) ended
where root.id = ended.root_id
  and root.series_ended_at is null;

create index if not exists bookings_open_series_roots_idx
  on public.bookings (id)
  where is_recurring and parent_booking_id is null and series_ended_at is null;
