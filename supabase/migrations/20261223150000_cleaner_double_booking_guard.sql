-- Audit M05: one cleaner can never be given two jobs that overlap, or that
-- leave less than the travel buffer between them, even when two assignments
-- happen at the same moment.
--
-- Every write that gives a cleaner a job (or moves one) takes a per-cleaner
-- lock for the rest of its transaction, then checks that cleaner's other jobs
-- that day (as lead or team member). A second assignment for the same cleaner
-- waits for the first to finish, so it sees it and is refused.
--
-- Only visits that haven't started are checked: extra time added during a
-- visit, or status changes on the day, never fail because of this.
-- Live data was checked first: no cleaner has clashing jobs.

create or replace function public.cleaner_schedule_clash(
  p_cleaner uuid,
  p_booking uuid,
  p_date date,
  p_start time,
  p_hours numeric
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  buffer_minutes integer;
  wanted_start timestamp;
  wanted_end timestamp;
  other record;
begin
  select s.matching_travel_buffer_minutes into buffer_minutes
    from public.platform_settings s
    where s.id = true;
  buffer_minutes := least(180, greatest(0, coalesce(buffer_minutes, 30)));
  wanted_start := p_date + p_start;
  wanted_end := wanted_start + make_interval(mins => round(coalesce(p_hours, 2) * 60)::integer);

  for other in
    select
      b.scheduled_date + b.scheduled_start_time as starts_at,
      b.scheduled_date + b.scheduled_start_time
        + make_interval(mins => round(coalesce(b.estimated_duration_hours, 2) * 60)::integer) as ends_at
    from public.bookings b
    where b.scheduled_date = p_date
      and b.id <> p_booking
      and b.status::text not in ('cancelled', 'no_show', 'completed')
      and (
        b.cleaner_id = p_cleaner
        or exists (
          select 1 from public.booking_team_members t
          where t.booking_id = b.id and t.cleaner_id = p_cleaner
        )
      )
  loop
    if wanted_start < other.ends_at and other.starts_at < wanted_end then
      return 'overlap';
    end if;
    if wanted_start >= other.ends_at
       and wanted_start < other.ends_at + make_interval(mins => buffer_minutes) then
      return 'buffer';
    end if;
    if wanted_end <= other.starts_at
       and wanted_end + make_interval(mins => buffer_minutes) > other.starts_at then
      return 'buffer';
    end if;
  end loop;
  return null;
end;
$$;

revoke all on function public.cleaner_schedule_clash(uuid, uuid, date, time, numeric) from public, anon, authenticated;

create or replace function public.raise_cleaner_schedule_clash(clash text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if clash = 'overlap' then
    raise exception 'This cleaner already has a job at that time.'
      using errcode = '23P01';
  elsif clash = 'buffer' then
    raise exception 'This cleaner would not have enough travel time between jobs.'
      using errcode = '23P01';
  end if;
end;
$$;

create or replace function public.guard_cleaner_double_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.cleaner_id is null
     or new.status::text not in ('pending_match', 'matched', 'awaiting_payment', 'confirmed') then
    return new;
  end if;
  if tg_op = 'UPDATE'
     and old.cleaner_id is not distinct from new.cleaner_id
     and old.scheduled_date is not distinct from new.scheduled_date
     and old.scheduled_start_time is not distinct from new.scheduled_start_time
     and old.estimated_duration_hours is not distinct from new.estimated_duration_hours
     and old.status::text not in ('cancelled', 'no_show', 'completed') then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('cleaner_schedule:' || new.cleaner_id::text, 0));
  perform public.raise_cleaner_schedule_clash(
    public.cleaner_schedule_clash(
      new.cleaner_id, new.id, new.scheduled_date, new.scheduled_start_time, new.estimated_duration_hours
    )
  );
  return new;
end;
$$;

drop trigger if exists guard_cleaner_double_booking on public.bookings;
create trigger guard_cleaner_double_booking
  before insert or update of cleaner_id, scheduled_date, scheduled_start_time, estimated_duration_hours, status
  on public.bookings
  for each row execute function public.guard_cleaner_double_booking();

-- Team places get the same check (extends the M06 guard).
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

  select b.id, b.status::text as status, coalesce(b.allocated_cleaners, 1) as allocated,
         b.scheduled_date, b.scheduled_start_time, b.estimated_duration_hours
    into target
    from public.bookings b
    where b.id = new.booking_id
    for update;

  if target.id is null then
    raise exception 'Booking not found.' using errcode = 'P0002';
  end if;

  if target.status in ('pending_match', 'matched', 'awaiting_payment', 'confirmed') then
    perform pg_advisory_xact_lock(hashtextextended('cleaner_schedule:' || new.cleaner_id::text, 0));
    perform public.raise_cleaner_schedule_clash(
      public.cleaner_schedule_clash(
        new.cleaner_id, new.booking_id, target.scheduled_date,
        target.scheduled_start_time, target.estimated_duration_hours
      )
    );
  end if;

  if new.role <> 'secondary' then
    return new;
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
