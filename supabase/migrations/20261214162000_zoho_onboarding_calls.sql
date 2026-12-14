-- One website-owned appointment per cleaner. A pending external write must be
-- checked in Bookings before retrying. Never issue a second invite on timeout.
create table public.zoho_onboarding_calls (
  cleaner_id uuid primary key references public.profiles(id) on delete cascade,
  booking_id text unique,
  starts_at timestamptz,
  pending_action text check (pending_action in ('create','reschedule','cancel','completed')),
  changed_at timestamptz not null default now()
);
alter table public.zoho_onboarding_calls enable row level security;
revoke all on public.zoho_onboarding_calls from public,anon,authenticated;
grant select,insert,update on public.zoho_onboarding_calls to service_role;

create function public.queue_zoho_onboarding_call()
returns trigger language plpgsql security definer set search_path=pg_catalog, public as $$
begin
  if tg_op = 'INSERT' and new.interview_scheduled_at is null then return null; end if;
  if tg_op = 'UPDATE' and
     (new.interview_scheduled_at,new.interview_status,new.onboarding_complete) is not distinct from
     (old.interview_scheduled_at,old.interview_status,old.onboarding_complete) then return null; end if;
  insert into public.zoho_sync_jobs(kind,dedupe_key,payload)
  values ('onboarding_call','call:'||new.id,jsonb_build_object('cleanerId',new.id))
  on conflict(dedupe_key) where completed_at is null and failed_at is null and dedupe_key is not null
  do update set version=zoho_sync_jobs.version+1, payload=excluded.payload;
  return null;
end $$;
revoke all on function public.queue_zoho_onboarding_call() from public,anon,authenticated;
create trigger zoho_onboarding_call after insert or update of interview_status,interview_scheduled_at,onboarding_complete
  on public.cleaner_profiles for each row execute function public.queue_zoho_onboarding_call();
