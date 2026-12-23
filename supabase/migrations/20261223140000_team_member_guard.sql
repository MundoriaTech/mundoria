-- Audit M06: team places on multi-cleaner jobs.
-- 1. Only approved, DBS-checked cleaners can be on a team (every writer,
--    admin tools included: this is a safety rule).
-- 2. A secondary place can only be added while the visit is still being
--    arranged, and never past the number of cleaners the job needs. The
--    booking row is locked first, so two claims at once cannot both take the
--    last place.
-- 3. Team members only count as booking participants while the visit is live
--    or finished, not once it is cancelled or back in matching.
-- Live data was reviewed first: there are no team jobs or team members.

create or replace function public.guard_booking_team_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target record;
  secondaries integer;
begin
  if not exists (
    select 1
    from public.profiles p
    join public.cleaner_profiles c on c.id = p.id
    where p.id = new.cleaner_id
      and p.role = 'cleaner'
      and c.status in ('certified', 'active')
      and c.dbs_verified
  ) then
    raise exception 'Only approved, DBS-checked cleaners can join a team.'
      using errcode = '42501';
  end if;

  if new.role <> 'secondary' then
    return new;
  end if;

  select b.id, b.status::text as status, coalesce(b.allocated_cleaners, 1) as allocated
    into target
    from public.bookings b
    where b.id = new.booking_id
    for update;

  if target.id is null then
    raise exception 'Booking not found.' using errcode = 'P0002';
  end if;
  if target.status not in ('pending_match', 'matched', 'awaiting_payment', 'confirmed') then
    raise exception 'This job is no longer taking team members.' using errcode = '23514';
  end if;

  select count(*) into secondaries
    from public.booking_team_members t
    where t.booking_id = new.booking_id
      and t.role = 'secondary'
      and t.id <> new.id;
  if secondaries >= greatest(0, target.allocated - 1) then
    raise exception 'All team places are already filled.' using errcode = '23514';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_booking_team_member on public.booking_team_members;
create trigger guard_booking_team_member
  before insert or update of cleaner_id, role, booking_id
  on public.booking_team_members
  for each row execute function public.guard_booking_team_member();

create or replace function public.is_booking_participant(target_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.bookings b
    where b.id = target_booking_id
      and auth.uid() in (b.customer_id, b.cleaner_id)
  )
  or exists (
    select 1
    from public.booking_team_members t
    join public.bookings b on b.id = t.booking_id
    where t.booking_id = target_booking_id
      and t.cleaner_id = auth.uid()
      and b.status::text in (
        'matched', 'awaiting_payment', 'confirmed', 'cleaner_en_route',
        'in_progress', 'awaiting_customer_confirmation', 'completed', 'disputed'
      )
  );
$$;
