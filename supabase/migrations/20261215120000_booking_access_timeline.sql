alter table public.bookings
  add column if not exists access_state text check (access_state in ('waiting','customer_delay','ready','disputed','excluded')),
  add column if not exists access_wait_from timestamptz,
  add column if not exists access_ready_at timestamptz,
  add column if not exists visit_clock_started_at timestamptz;
alter table public.booking_waiting_reports
  add column if not exists actor_id uuid references public.profiles(id) on delete set null,
  add column if not exists event_type text not null default 'cleaner_report'
    check (event_type in ('cleaner_report','running_late','access_ready','problem','confirm_delay','exclude_delay','start_clean')),
  add column if not exists reason text check (reason in ('no_answer','key_unavailable','code_unusable')),
  add column if not exists review_note text;
-- Keep booking-time decisions owned by the server.
create function public.protect_booking_access_timing()
returns trigger language plpgsql set search_path = '' as $$
begin
  if auth.role() is distinct from 'authenticated' then
    if tg_op = 'UPDATE' and new.cleaner_id is distinct from old.cleaner_id
      and old.actual_start_time is null and old.arrived_at is not null then
      new.arrived_at := null;
      new.access_grace_ends_at := null;
      new.access_state := null;
      new.access_wait_from := null;
      new.access_ready_at := null;
      new.cleaner_start_confirmed_at := null;
      new.customer_start_confirmed_at := null;
    end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.access_state := null;
    new.access_wait_from := null;
    new.access_ready_at := null;
    new.visit_clock_started_at := null;
    new.arrived_at := null;
    new.access_grace_ends_at := null;
  else
    new.access_state := old.access_state;
    new.access_wait_from := old.access_wait_from;
    new.access_ready_at := old.access_ready_at;
    new.visit_clock_started_at := old.visit_clock_started_at;
    new.arrived_at := old.arrived_at;
    new.access_grace_ends_at := old.access_grace_ends_at;
    new.actual_start_time := old.actual_start_time;
    new.cleaner_start_confirmed_at := old.cleaner_start_confirmed_at;
    new.customer_start_confirmed_at := old.customer_start_confirmed_at;
    if old.arrived_at is not null or old.status = 'in_progress' then
      new.estimated_duration_hours := old.estimated_duration_hours;
      new.scheduled_date := old.scheduled_date;
      new.scheduled_start_time := old.scheduled_start_time;
    end if;
    if new.status = 'in_progress' and old.status <> 'in_progress' then
      raise exception 'Start cleaning through the visit check-in.';
    end if;
  end if;
  return new;
end;
$$;
create trigger protect_booking_access_timing
before insert or update on public.bookings for each row execute function public.protect_booking_access_timing();
-- Lock the visit while applying evidence so a racing response and start use the
-- same timeline. Keep actual cleaning time distinct from the booked-time clock.
create function public.record_booking_access(
  p_booking uuid, p_actor uuid, p_role text, p_event text,
  p_reason text default null, p_note text default null
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  visit public.bookings%rowtype;
  stamp timestamptz;
  grace_end timestamptz;
  evidence_start timestamptz;
  last_report timestamptz;
  next_state text;
  wait_from timestamptz;
  ready timestamptz;
  clock_start timestamptz;
  started boolean := false;
begin
  select * into visit from public.bookings where id = p_booking for update;
  if not found or (p_role = 'cleaner' and visit.cleaner_id is distinct from p_actor)
    or (p_role = 'customer' and visit.customer_id is distinct from p_actor) then
    raise exception 'Booking not found.';
  end if;
  if not coalesce(
    (p_role = 'cleaner' and p_event in ('cleaner_report','start_clean')) or
    (p_role = 'customer' and p_event in ('running_late','access_ready','problem')) or
    (p_role = 'admin' and p_event in ('confirm_delay','exclude_delay')), false) then
    raise exception 'Invalid access update.';
  end if;
  if visit.safety_hold_at is not null and p_role <> 'admin' then
    raise exception 'This visit is on a safety hold. Contact Mundoria.';
  end if;
  if p_event in ('access_ready','start_clean') and visit.status = 'in_progress' then
    return jsonb_build_object('started', true, 'changed', false);
  end if;
  if visit.arrived_at is null or visit.cleaner_id is null then
    raise exception 'The cleaner must check in before access can be updated.';
  end if;
  if visit.status not in ('confirmed','cleaner_en_route') and not (
    (p_role = 'admin' and visit.status in ('in_progress','awaiting_customer_confirmation','completed','cancelled')) or
    (p_event = 'problem' and visit.status = 'in_progress')
  ) then raise exception 'Access can no longer be updated for this visit.'; end if;

  stamp := clock_timestamp();
  grace_end := greatest(visit.arrived_at, (visit.scheduled_date + visit.scheduled_start_time) at time zone 'Europe/London') + interval '7 minutes';
  next_state := visit.access_state;
  wait_from := visit.access_wait_from;
  ready := visit.access_ready_at;
  clock_start := visit.visit_clock_started_at;
  select min(created_at), max(created_at) filter (where event_type = 'cleaner_report')
    into evidence_start, last_report
    from public.booking_waiting_reports
    where booking_id = p_booking and cleaner_id = visit.cleaner_id
      and created_at >= visit.arrived_at and event_type in ('cleaner_report','running_late');

  if p_role = 'customer' and exists (
    select 1 from public.booking_waiting_reports r
    where r.booking_id = p_booking and r.event_type = p_event and r.actor_id = p_actor
      and r.created_at > stamp - interval '30 seconds'
  ) then return jsonb_build_object('changed', false); end if;

  case p_event
    when 'cleaner_report' then
      if last_report > stamp - interval '3 minutes' then
        return jsonb_build_object('changed', false, 'reportedAt', last_report, 'customerId', visit.customer_id);
      end if;
      if next_state is null then next_state := 'waiting'; end if;
      if next_state = 'ready' then
        next_state := 'disputed';
        wait_from := null;
        ready := null;
      end if;
    when 'running_late' then
      if next_state = 'ready' then
        next_state := 'disputed';
        wait_from := null;
        ready := null;
      elsif coalesce(next_state, '') not in ('disputed','customer_delay') then
        next_state := 'customer_delay';
        wait_from := grace_end;
        ready := null;
      end if;
    when 'access_ready' then
      ready := coalesce(ready, stamp);
      if next_state is distinct from 'disputed' then next_state := 'ready'; end if;
    when 'problem' then
      next_state := 'disputed';
      wait_from := null;
    when 'confirm_delay' then
      if evidence_start is null then raise exception 'Record evidence of the delay first.'; end if;
      next_state := case when ready is null then 'customer_delay' else 'ready' end;
      wait_from := greatest(grace_end, evidence_start);
    when 'exclude_delay' then
      next_state := 'excluded';
      wait_from := null;
    when 'start_clean' then
      ready := coalesce(ready, stamp);
      started := true;
      if next_state is null then next_state := 'ready'; end if;
  end case;

  if started or (visit.actual_start_time is not null and (p_role = 'admin' or p_event = 'problem')) then
    clock_start := coalesce(visit.actual_start_time, stamp) -
      (case when wait_from is null then interval '0'
        else greatest(interval '0', least(coalesce(ready, stamp), coalesce(visit.actual_start_time, stamp)) - wait_from)
      end);
  end if;

  update public.bookings set
    access_grace_ends_at = grace_end,
    access_state = next_state,
    access_wait_from = wait_from,
    access_ready_at = ready,
    visit_clock_started_at = clock_start,
    actual_start_time = case when started then stamp else actual_start_time end,
    checkin_verified = case when started then true else checkin_verified end,
    cleaner_start_confirmed_at = case when started then stamp else cleaner_start_confirmed_at end,
    customer_start_confirmed_at = case when p_event = 'access_ready' then stamp else customer_start_confirmed_at end,
    access_penalty_pence = case when started then 0 else access_penalty_pence end,
    status = case when started then 'in_progress'::public.booking_status else status end
  where id = p_booking;

  insert into public.booking_waiting_reports
    (booking_id, cleaner_id, actor_id, event_type, reason, review_note, created_at)
  values (p_booking, visit.cleaner_id, p_actor, p_event, p_reason, p_note, stamp);
  return jsonb_build_object('changed', true, 'started', started, 'reportedAt', stamp,
    'customerId', visit.customer_id, 'cleanerId', visit.cleaner_id, 'state', next_state);
end;
$$;
revoke all on function public.record_booking_access(uuid,uuid,text,text,text,text) from public, anon, authenticated;
grant execute on function public.record_booking_access(uuid,uuid,text,text,text,text) to service_role;
-- Visits waiting at the time of release transition to the seven-minute rule.
update public.bookings b
set access_grace_ends_at = greatest(arrived_at, (scheduled_date + scheduled_start_time) at time zone 'Europe/London') + interval '7 minutes',
  access_state = case when exists (
    select 1 from public.booking_waiting_reports r
    where r.booking_id = b.id and r.cleaner_id = b.cleaner_id and r.created_at >= b.arrived_at
  ) then 'waiting' else null end
where arrived_at is not null and status in ('confirmed','cleaner_en_route');
-- Use the live finish plus the existing diary rules for each assigned cleaner.
create function public.visit_extension_available(p_booking uuid, p_minutes integer)
returns boolean language plpgsql set search_path = '' as $$
declare
  visit public.bookings%rowtype;
  crew uuid[];
  added_from timestamptz;
  added_until timestamptz;
  local_from timestamp;
  local_until timestamp;
  travel interval;
begin
  select * into visit from public.bookings where id = p_booking;
  if not found or visit.cleaner_id is null or visit.actual_start_time is null or p_minutes <= 0 then return false; end if;
  select array_agg(id order by id) into crew from (
    select visit.cleaner_id as id
    union select cleaner_id from public.booking_team_members where booking_id = p_booking
  ) members;
  select coalesce((
    select least(180, greatest(0, matching_travel_buffer_minutes)) from public.platform_settings where id
  ), 30) * interval '1 minute' into travel;
  added_from := coalesce(visit.visit_clock_started_at, visit.actual_start_time) +
    coalesce(visit.estimated_duration_hours, 2)::double precision * interval '1 hour';
  added_until := added_from + p_minutes * interval '1 minute';
  added_from := greatest(added_from, clock_timestamp());
  if added_until <= added_from then return false; end if;
  local_from := added_from at time zone 'Europe/London';
  local_until := added_until at time zone 'Europe/London';

  return not exists (
    select 1 from unnest(crew) as members(cleaner)
    where local_from::date <> local_until::date
      or not exists (
        select 1 from public.cleaner_availability a where a.cleaner_id = cleaner
          and a.day_of_week = extract(dow from local_from) and a.is_available
          and local_from::time >= a.start_time and local_until::time <= a.end_time
      )
      or exists (
        select 1 from public.cleaner_absences a where a.cleaner_id = cleaner
          and local_from::date between a.starts_on and a.ends_on
      )
      or exists (
        select 1 from public.cleaner_calendar_events e where e.cleaner_id = cleaner
          and e.starts_at < added_until and e.ends_at > added_from
      )
      or exists (
        select 1 from public.bookings other
        cross join lateral (values (
          coalesce(other.visit_clock_started_at, other.actual_start_time,
            (other.scheduled_date + other.scheduled_start_time) at time zone 'Europe/London')
        )) as timing(starts_at)
        where other.id <> p_booking and other.status not in ('cancelled','no_show','completed','awaiting_customer_confirmation')
          and other.scheduled_date between local_from::date - 1 and local_until::date + 1
          and (other.cleaner_id = cleaner or exists (
            select 1 from public.booking_team_members t where t.booking_id = other.id and t.cleaner_id = cleaner
          ))
          and timing.starts_at < added_until + travel
          and timing.starts_at + coalesce(other.estimated_duration_hours, 2)::double precision * interval '1 hour' > added_from - travel
      )
  );
end;
$$;
-- An approval and its booked duration update are one transaction. The quote ID
-- doubles as a retry key for customer-initiated extra time.
create function public.confirm_visit_extension(
  p_booking uuid, p_actor uuid, p_id uuid, p_decision text,
  p_minutes integer default null, p_amount integer default null, p_admin_note text default null
)
returns jsonb language plpgsql set search_path = '' as $$
declare
  visit public.bookings%rowtype;
  extension public.booking_time_extensions%rowtype;
  stamp timestamptz;
begin
  select * into visit from public.bookings where id = p_booking for update;
  if not found or (p_admin_note is null and visit.customer_id is distinct from p_actor) then
    raise exception 'Booking not found.';
  end if;
  if visit.safety_hold_at is not null then raise exception 'This visit is on a safety hold.'; end if;
  if p_decision is null or p_decision not in ('approved','declined') then raise exception 'Invalid decision.'; end if;
  select * into extension from public.booking_time_extensions where id = p_id;
  if found then
    if extension.booking_id <> p_booking then raise exception 'Extension not found.'; end if;
    if extension.decided_by = p_actor and
      ((p_decision = 'approved' and extension.status in ('approved','charged','failed'))
        or (p_decision = 'declined' and extension.status = 'declined')) then
      return to_jsonb(extension) || jsonb_build_object('changed', false);
    end if;
    if extension.status <> 'pending' or p_minutes is not null then
      raise exception 'That request was already answered.';
    end if;
  elsif p_minutes is null or p_amount is null or p_decision <> 'approved' then
    raise exception 'Extension not found.';
  end if;

  if visit.status <> 'in_progress' and not (
    (p_minutes is null and visit.status = 'awaiting_customer_confirmation') or
    (p_admin_note is not null and visit.status in ('awaiting_customer_confirmation','completed'))
  ) then raise exception 'This visit cannot take more time now.'; end if;

  if p_decision = 'approved' and visit.status = 'in_progress' then
    if visit.cleaner_id is null then raise exception 'No cleaner is assigned.'; end if;
    -- Serialize approvals across visits that share any cleaner.
    perform 1 from public.profiles p where p.id = visit.cleaner_id or exists (
      select 1 from public.booking_team_members t where t.booking_id = p_booking and t.cleaner_id = p.id
    ) order by p.id for update;
    if not public.visit_extension_available(p_booking, coalesce(p_minutes, extension.minutes)) then
      raise exception 'Your cleaner is not available for that extension. Choose a shorter option or finish at the booked time.';
    end if;
  end if;

  stamp := clock_timestamp();
  if p_minutes is null then
    update public.booking_time_extensions set status = p_decision, decided_by = p_actor, decided_at = stamp
    where id = p_id returning * into extension;
  else
    if exists (
      select 1 from public.booking_time_extensions where booking_id = p_booking and status = 'pending'
    ) then raise exception 'Respond to the cleaner’s request before adding more time.'; end if;
    insert into public.booking_time_extensions
      (id, booking_id, cleaner_id, minutes, amount_pence, status, requested_by, decided_by, decided_at, admin_note)
      values (p_id, p_booking, visit.cleaner_id, p_minutes, p_amount, 'approved', p_actor, p_actor, stamp, p_admin_note)
      returning * into extension;
  end if;

  if p_decision = 'approved' then
    update public.bookings set estimated_duration_hours =
      coalesce(estimated_duration_hours, 2) + extension.minutes / 60.0
    where id = p_booking;
  end if;
  return to_jsonb(extension) || jsonb_build_object('changed', true);
end;
$$;
revoke all on function public.visit_extension_available(uuid,integer) from public, anon, authenticated;
revoke all on function public.confirm_visit_extension(uuid,uuid,uuid,text,integer,integer,text) from public, anon, authenticated;
grant execute on function public.visit_extension_available(uuid,integer) to service_role;
grant execute on function public.confirm_visit_extension(uuid,uuid,uuid,text,integer,integer,text) to service_role;
create function public.suggest_visit_extension(
  p_booking uuid, p_cleaner uuid, p_minutes integer, p_amount integer, p_reason text
)
returns uuid language plpgsql set search_path = '' as $$
declare
  visit public.bookings%rowtype;
  request_id uuid;
begin
  select * into visit from public.bookings where id = p_booking for update;
  if not found or visit.cleaner_id is distinct from p_cleaner then raise exception 'Job not found.'; end if;
  if visit.safety_hold_at is not null or visit.status <> 'in_progress' then
    raise exception 'Extra time can only be suggested during an active visit.';
  end if;
  if exists (select 1 from public.booking_time_extensions where booking_id = p_booking and status = 'pending') then
    raise exception 'You already have a request waiting for the customer.';
  end if;
  if not public.visit_extension_available(p_booking, p_minutes) then
    raise exception 'Your diary does not have room for that extension.';
  end if;
  insert into public.booking_time_extensions (booking_id, cleaner_id, minutes, amount_pence, requested_by, reason)
    values (p_booking, p_cleaner, p_minutes, p_amount, p_cleaner, p_reason)
    returning id into request_id;
  return request_id;
end;
$$;
revoke all on function public.suggest_visit_extension(uuid,uuid,integer,integer,text) from public, anon, authenticated;
grant execute on function public.suggest_visit_extension(uuid,uuid,integer,integer,text) to service_role;
-- Pin the set of approved extensions to an idempotency key before collection.
-- Two capture workers (or an approval during capture) reuse the same batch.
alter table public.booking_time_extensions add column if not exists collection_batch_id uuid;
create function public.claim_visit_extension_collection(p_booking uuid)
returns table (id uuid, collection_batch_id uuid, amount_pence integer, minutes integer)
language plpgsql set search_path = '' as $$
declare
  batch uuid;
begin
  perform 1 from public.bookings where bookings.id = p_booking for update;
  select e.collection_batch_id into batch
  from public.booking_time_extensions e
  where e.booking_id = p_booking and e.status = 'approved' and e.collection_batch_id is not null
  order by e.created_at, e.id limit 1;

  if batch is null then
    batch := gen_random_uuid();
    update public.booking_time_extensions e set collection_batch_id = batch
    where e.booking_id = p_booking and e.status = 'approved' and e.collection_batch_id is null;
  end if;
  return query select e.id, e.collection_batch_id, e.amount_pence, e.minutes
    from public.booking_time_extensions e
    where e.booking_id = p_booking and e.status = 'approved' and e.collection_batch_id = batch;
end;
$$;
revoke all on function public.claim_visit_extension_collection(uuid) from public, anon, authenticated;
grant execute on function public.claim_visit_extension_collection(uuid) to service_role;
