-- Save the application, appointment and matching preferences in one transaction.
create or replace function public.submit_cleaner_application(
  p_cleaner_id uuid,
  p_application jsonb,
  p_contact jsonb,
  p_services jsonb,
  p_areas jsonb,
  p_availability jsonb
)
returns table (application_reference text, interview_scheduled_at timestamptz, submitted boolean)
language plpgsql
set search_path = ''
as $$
declare
  current_application public.cleaner_profiles%rowtype;
  assignments text;
begin
  select * into strict current_application
  from public.cleaner_profiles
  where id = p_cleaner_id
  for update;

  if current_application.onboarding_complete then
    return query select current_application.application_reference,
      current_application.interview_scheduled_at, false;
    return;
  end if;

  -- Apply only the columns sent by the server. Keep values in typed parameters
  -- and quote column names as identifiers. The profile key is never editable.
  select string_agg(format('%1$I = submitted_row.%1$I', field), ', ')
    into assignments
  from jsonb_object_keys(p_application) as fields(field)
  where field not in ('id', 'onboarding_complete');

  execute format(
    'update public.cleaner_profiles as profile
     set onboarding_complete = true, %s
     from jsonb_populate_record(null::public.cleaner_profiles, $1) as submitted_row
     where profile.id = $2 returning profile.*', assignments
  ) into current_application using p_application, p_cleaner_id;

  update public.profiles
    set avatar_url = p_contact ->> 'avatar_url',
        full_name = p_contact ->> 'full_name',
        phone = p_contact ->> 'phone'
    where id = p_cleaner_id;

  delete from public.cleaner_services where cleaner_id = p_cleaner_id;
  insert into public.cleaner_services (cleaner_id, service_type)
  select p_cleaner_id, service.value::public.service_type
  from jsonb_array_elements_text(p_services) as service(value);

  delete from public.cleaner_working_areas where cleaner_id = p_cleaner_id;
  insert into public.cleaner_working_areas (cleaner_id, postcode_prefix, latitude, longitude)
  select p_cleaner_id, area.postcode_prefix, area.latitude, area.longitude
  from jsonb_populate_recordset(null::public.cleaner_working_areas, p_areas) as area;

  delete from public.cleaner_availability where cleaner_id = p_cleaner_id;
  insert into public.cleaner_availability (cleaner_id, day_of_week, start_time, end_time, is_available)
  select p_cleaner_id, available.day_of_week, available.start_time, available.end_time, available.is_available
  from jsonb_populate_recordset(null::public.cleaner_availability, p_availability) as available;

  return query select current_application.application_reference,
    current_application.interview_scheduled_at, true;
end;
$$;

revoke all on function public.submit_cleaner_application(uuid, jsonb, jsonb, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_cleaner_application(uuid, jsonb, jsonb, jsonb, jsonb, jsonb)
  to service_role;
