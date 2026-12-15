-- A queued cadence job can outlive the schedule it read. Lock the series
-- when inserting those visits so a conversion cannot acquire an extra date.
create function public.guard_custom_series_pattern()
returns trigger language plpgsql set search_path = '' as $$
declare
  root_pattern text;
begin
  if tg_op = 'UPDATE' then
    if old.recurrence_pattern = 'custom' and new.recurrence_pattern is distinct from 'custom' then
      raise exception 'This series now uses custom dates. Reload its schedule.' using errcode = '40001';
    end if;
  elsif new.parent_booking_id is not null and new.recurrence_pattern is distinct from 'custom' then
    select recurrence_pattern into root_pattern
    from public.bookings where id = new.parent_booking_id for share;
    if root_pattern = 'custom' then
      raise exception 'This series now uses custom dates. Reload its schedule.' using errcode = '40001';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_custom_series_pattern
before insert or update of recurrence_pattern on public.bookings
for each row execute function public.guard_custom_series_pattern();

create function public.save_admin_custom_series_dates(
  p_root_id uuid,
  p_root_updated_at timestamptz,
  p_today date,
  p_expected_visits text[],
  p_remove_ids uuid[],
  p_visits jsonb,
  p_add_ons jsonb,
  p_cancellation_snapshot jsonb,
  p_admin_id uuid,
  p_reason text
) returns uuid[] language plpgsql set search_path = '' as $$
declare
  series public.bookings%rowtype;
  current_visits text[];
  visit_count integer;
  inserted_ids uuid[];
  removed_count integer;
  added_dates date[];
  removed_dates date[];
begin
  select * into series from public.bookings where id = p_root_id for update;
  if not found or not series.is_recurring or series.parent_booking_id is not null
     or series.service_type <> 'regular'
     or coalesce(series.recurrence_pattern::text, '') not in ('weekly', 'fortnightly', 'monthly', 'custom') then
    raise exception 'This calendar is available for recurring regular house cleans.';
  end if;
  if series.updated_at is distinct from p_root_updated_at
     or p_today is distinct from (now() at time zone 'Europe/London')::date then
    raise exception 'The series changed. Reopen the calendar to see the latest dates.' using errcode = '40001';
  end if;

  perform 1 from public.bookings
  where parent_booking_id = p_root_id and scheduled_date >= p_today and status <> 'cancelled'
  order by id for update;
  select coalesce(array_agg(id::text || ':' || scheduled_date::text order by id), '{}')
    into current_visits
  from public.bookings
  where parent_booking_id = p_root_id and scheduled_date >= p_today and status <> 'cancelled';
  if current_visits is distinct from p_expected_visits then
    raise exception 'The series changed. Reopen the calendar to see the latest dates.' using errcode = '40001';
  end if;

  select count(*), coalesce(array_agg(distinct scheduled_date order by scheduled_date), '{}')
    into visit_count, added_dates
  from jsonb_populate_recordset(null::public.bookings, p_visits);
  if visit_count > 24 or visit_count <> cardinality(added_dates) or array_position(added_dates, null) is not null
     or exists (
       select 1 from unnest(added_dates) as date_added(visit_date)
       where visit_date <= series.scheduled_date
         or ((visit_date + series.scheduled_start_time) at time zone 'Europe/London') <= now()
         or visit_date between series.pause_starts_on and series.pause_ends_on
         or exists (
           select 1 from public.bookings
           where parent_booking_id = p_root_id and scheduled_date = visit_date and status <> 'cancelled'
         )
     ) then
    raise exception 'Choose different future dates outside the series’ pause window.';
  end if;
  if visit_count > 0 and not exists (
    select 1 from public.profiles where id = series.customer_id and role = 'customer'
      and restricted_at is null and closed_at is null
  ) then
    raise exception 'This customer account cannot add new visits.';
  end if;

  -- Cancellation and inserts roll back together if a visit was assigned,
  -- authorised or otherwise made ineligible while the calendar was open.
  with removed as (
    update public.bookings b
    set status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = p_admin_id,
        cancellation_reason = p_reason,
        cancellation_type = 'frequency_change',
        cancellation_initiator = 'admin',
        cancellation_policy_snapshot = p_cancellation_snapshot,
        cancellation_fee_pence = 0,
        cancellation_refund_pence = 0
    where b.id = any(p_remove_ids) and b.parent_booking_id = p_root_id
      and b.status = 'pending_match' and b.payment_status = 'unpaid'
      and b.cleaner_id is null and b.stripe_payment_intent_id is null
      and b.actual_start_time is null and not b.checkin_verified
      and ((b.scheduled_date + b.scheduled_start_time) at time zone 'Europe/London') > now()
    returning b.scheduled_date
  )
  select count(*), coalesce(array_agg(scheduled_date order by scheduled_date), '{}')
    into removed_count, removed_dates from removed;
  if removed_count <> cardinality(p_remove_ids) then
    raise exception 'A visit now has a cleaner or payment activity. Reopen the calendar to review it.' using errcode = '40001';
  end if;
  update public.cleaner_job_responses set responded_at = now()
  where booking_id = any(p_remove_ids) and responded_at is null;

  update public.bookings set recurrence_pattern = 'custom'
  where id = p_root_id or (
    parent_booking_id = p_root_id and scheduled_date >= p_today
    and status <> 'cancelled' and recurrence_pattern is distinct from 'custom'
  );

  with inserted as (
    insert into public.bookings (
      address_id, allocated_cleaners, amount_cleaner, amount_platform, amount_total, cleaner_hourly_rate_pence,
      cleaner_hours, cleaning_standard, commercial_spaces, customer_id, estimated_duration_hours, is_recurring,
      parent_booking_id, payment_status, stripe_payment_method_id, prefer_same_cleaner, preferred_cleaner_id,
      property_condition, recently_moved, recurrence_pattern, scheduled_date, scheduled_start_time,
      service_category, service_type, special_attention_areas, special_instructions, status
    )
    select
      series.address_id, v.allocated_cleaners, v.amount_cleaner, v.amount_platform, v.amount_total,
      v.cleaner_hourly_rate_pence, v.cleaner_hours, v.cleaning_standard, v.commercial_spaces, series.customer_id,
      v.estimated_duration_hours, true, p_root_id, 'unpaid', series.stripe_payment_method_id,
      v.prefer_same_cleaner, v.preferred_cleaner_id, v.property_condition, v.recently_moved, 'custom',
      v.scheduled_date, series.scheduled_start_time, v.service_category, series.service_type,
      v.special_attention_areas, v.special_instructions, 'pending_match'
    from jsonb_populate_recordset(null::public.bookings, p_visits) v
    returning id
  )
  select coalesce(array_agg(id), '{}') into inserted_ids from inserted;

  insert into public.booking_add_ons (booking_id, add_on_id, label, amount)
  select i.id, a.add_on_id, a.label, a.amount
  from unnest(inserted_ids) i(id)
  cross join jsonb_populate_recordset(null::public.booking_add_ons, p_add_ons) a;

  insert into public.admin_action_logs (action, admin_id, entity_id, entity_type, metadata, reason, source)
  values ('recurring_custom_dates', p_admin_id, p_root_id, 'booking',
    jsonb_build_object('previous_pattern', series.recurrence_pattern, 'added_dates', added_dates,
      'removed_dates', removed_dates, 'removed_ids', p_remove_ids, 'added_ids', inserted_ids),
    p_reason, 'api');

  insert into public.notifications (user_id, type, title, body, data)
  values (series.customer_id, 'booking_updated', 'Your recurring cleaning dates were updated',
    'Open your bookings to see your upcoming visits.',
    jsonb_build_object('booking_id', p_root_id, 'added_dates', added_dates, 'removed_dates', removed_dates));
  return inserted_ids;
end;
$$;

revoke all on function public.save_admin_custom_series_dates(uuid, timestamptz, date, text[], uuid[], jsonb, jsonb, jsonb, uuid, text)
  from public, anon, authenticated;
grant execute on function public.save_admin_custom_series_dates(uuid, timestamptz, date, text[], uuid[], jsonb, jsonb, jsonb, uuid, text)
  to service_role;
