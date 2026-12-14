-- Reuse the existing retry queue. No network I/O and no personal data in jobs.
create or replace function public.capture_cleaner_schedule()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  previous_id uuid;
  current_id uuid;
  person uuid;
begin
  if tg_table_name = 'cleaner_profiles' then
    current_id := new.id;
  else
    if tg_op <> 'INSERT' then previous_id := old.cleaner_id; end if;
    if tg_op <> 'DELETE' then current_id := new.cleaner_id; end if;
  end if;
  for person in select distinct v from unnest(array[previous_id,current_id]) as source(v)
      where v is not null order by v loop
    -- The existing CRM trigger already covers weekly hours, services, areas
    -- and applications. Include time off and the previous owner of moved slots.
    if tg_table_name = 'cleaner_absences' or
       (tg_op = 'UPDATE' and person is distinct from current_id) then
      perform public.enqueue_crm_record('contact',person);
    end if;
    if exists (select 1 from public.profiles where id = person and role = 'cleaner') then
      insert into public.zoho_sync_jobs(kind,dedupe_key,payload)
      values ('cleaner_snapshot','cleaner:'||person,jsonb_build_object('cleanerId',person))
      on conflict(dedupe_key) where completed_at is null and failed_at is null and dedupe_key is not null
      do update set version=zoho_sync_jobs.version+1, payload=excluded.payload;
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.capture_cleaner_schedule() from public, anon, authenticated;

create trigger sync_cleaner_appointment after insert or update of
  interview_scheduled_at, interview_status, application_reference, onboarding_complete
  on public.cleaner_profiles for each row execute function public.capture_cleaner_schedule();

do $$
declare source text;
begin
  foreach source in array array['cleaner_services','cleaner_working_areas','cleaner_availability','cleaner_absences'] loop
    execute format('create trigger sync_cleaner_schedule after insert or update or delete on public.%I
      for each row execute function public.capture_cleaner_schedule()', source);
  end loop;
end $$;
