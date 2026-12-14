-- Durable CRM reconciliation. No external requests or emails inside a transaction.
-- Reuses zoho_sync_jobs; enabling the worker is a separate, explicit deploy setting.
create table public.zoho_crm_records (
  entity_type text not null check (entity_type in ('contact','booking','lead','draft')),
  entity_id uuid not null,
  zoho_id text,
  fingerprint text,
  last_synced_at timestamptz,
  last_checked_at timestamptz,
  outcome text,
  error_code text,
  deleted_at timestamptz,
  milestones jsonb not null default '{}'::jsonb,
  primary key (entity_type, entity_id)
);
create table public.zoho_crm_reconcile_runs (
  run_date date primary key,
  phase integer not null default 0,
  cursor_id uuid,
  enqueued integer not null default 0,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  last_progress_at timestamptz not null default now()
);
alter table public.zoho_crm_records enable row level security;
alter table public.zoho_crm_reconcile_runs enable row level security;
revoke all on public.zoho_crm_records, public.zoho_crm_reconcile_runs from public, anon, authenticated;
grant all on public.zoho_crm_records, public.zoho_crm_reconcile_runs to service_role;

-- Customer-facing short references are not collision-safe. This immutable full
-- reference is the integration key; the short reference remains the Deal name.
-- Existing rows are filled through the normal server (service-role) path, so
-- protect_booking_write still checks every write. A later migration makes the
-- column required and unique once every booking has its reference.
alter table public.bookings add column booking_reference text;
create function public.set_booking_reference() returns trigger language plpgsql as $$
begin
  if TG_OP = 'INSERT' then NEW.booking_reference := 'MUN-' || upper(replace(NEW.id::text,'-',''));
  else NEW.booking_reference := coalesce(OLD.booking_reference, 'MUN-' || upper(replace(OLD.id::text,'-',''))); end if;
  return NEW;
end $$;
create trigger booking_reference_immutable before insert or update on public.bookings
for each row execute function public.set_booking_reference();

create or replace function public.enqueue_crm_record(p_type text, p_id uuid, p_deleted boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_id is null or p_type not in ('contact','booking','lead','draft') then return; end if;
  insert into zoho_crm_records(entity_type,entity_id,deleted_at)
  values(p_type,p_id,case when p_deleted then now() end)
  on conflict(entity_type,entity_id) do update set deleted_at = coalesce(excluded.deleted_at,zoho_crm_records.deleted_at);
  insert into zoho_sync_jobs(kind,dedupe_key,payload)
  values('crm_record','crm:'||p_type||':'||p_id,jsonb_build_object('entityType',p_type,'entityId',p_id))
  on conflict(dedupe_key) where completed_at is null and failed_at is null and dedupe_key is not null
  do update set version=zoho_sync_jobs.version+1, payload=excluded.payload;
end $$;
revoke all on function public.enqueue_crm_record(text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.enqueue_crm_record(text,uuid,boolean) to service_role;

create or replace function public.capture_crm_change() returns trigger
language plpgsql security definer set search_path=public as $$
declare r jsonb; previous jsonb; uid uuid; bid uuid; lid uuid; stamp jsonb := '{}'::jsonb;
begin
  r := case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
  previous := case when TG_OP='UPDATE' then to_jsonb(OLD) else '{}'::jsonb end;
  if TG_TABLE_NAME='profiles' then
    if r->>'role' in ('customer','cleaner') or previous->>'role' in ('customer','cleaner') then perform enqueue_crm_record('contact',(r->>'id')::uuid,TG_OP='DELETE'); end if;
  elsif TG_TABLE_NAME in ('cleaner_profiles','cleaner_services','cleaner_working_areas','cleaner_availability') then
    uid := (case when TG_TABLE_NAME='cleaner_profiles' then r->>'id' else r->>'cleaner_id' end)::uuid;
    perform enqueue_crm_record('contact',uid);
  elsif TG_TABLE_NAME='bookings' then
    bid := (r->>'id')::uuid;
    perform enqueue_crm_record('booking',bid,TG_OP='DELETE');
    perform enqueue_crm_record('contact',(r->>'customer_id')::uuid);
    perform enqueue_crm_record('contact',(r->>'cleaner_id')::uuid);
    if previous->>'cleaner_id' is distinct from r->>'cleaner_id' then perform enqueue_crm_record('contact',(previous->>'cleaner_id')::uuid); end if;
    if TG_OP='UPDATE' and (r->>'scheduled_date',r->>'scheduled_start_time') is distinct from (previous->>'scheduled_date',previous->>'scheduled_start_time') then
      stamp := stamp || jsonb_build_object('Rescheduled_At',now());
    end if;
    update zoho_crm_records set milestones=milestones||stamp where entity_type='booking' and entity_id=bid;
  elsif TG_TABLE_NAME='cleaner_job_responses' then
    perform enqueue_crm_record('booking',(r->>'booking_id')::uuid);
    perform enqueue_crm_record('contact',(r->>'cleaner_id')::uuid);
  elsif TG_TABLE_NAME='support_cases' then
    perform enqueue_crm_record('contact',(r->>'customer_id')::uuid);
    perform enqueue_crm_record('contact',(r->>'cleaner_id')::uuid);
  elsif TG_TABLE_NAME='payout_items' then
    perform enqueue_crm_record('booking',(r->>'booking_id')::uuid);
    perform enqueue_crm_record('contact',(r->>'cleaner_id')::uuid);
  elsif TG_TABLE_NAME='ratings' then perform enqueue_crm_record('booking',(r->>'booking_id')::uuid);
  elsif TG_TABLE_NAME='leads' then
    perform enqueue_crm_record('lead',(r->>'id')::uuid,TG_OP='DELETE');
    perform enqueue_crm_record('contact',(r->>'profile_id')::uuid);
  elsif TG_TABLE_NAME='lead_consents' then
    lid := (r->>'lead_id')::uuid;
    perform enqueue_crm_record('lead',lid);
    for uid in select p.id from profiles p join leads l on l.id=lid and (l.profile_id=p.id or lower(l.email)=lower(p.email)) loop
      perform enqueue_crm_record('contact',uid);
    end loop;
  elsif TG_TABLE_NAME='booking_drafts' then
    perform enqueue_crm_record('draft',(r->>'id')::uuid,TG_OP='DELETE');
    perform enqueue_crm_record('contact',(r->>'user_id')::uuid);
  elsif TG_TABLE_NAME='addresses' then perform enqueue_crm_record('contact',(r->>'customer_id')::uuid);
  elsif TG_TABLE_NAME='payouts' then
    perform enqueue_crm_record('contact',(r->>'cleaner_id')::uuid);
    for bid in select booking_id from payout_items where payout_id=(r->>'id')::uuid loop
      perform enqueue_crm_record('booking',bid);
      update zoho_crm_records set milestones=milestones ||
        case when r->>'status'='processing' and previous->>'status' is distinct from 'processing'
          then jsonb_build_object('Payout_Processing_At',now()) else '{}'::jsonb end
      where entity_type='booking' and entity_id=bid;
    end loop;
  end if;
  return coalesce(NEW,OLD);
end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','cleaner_profiles','cleaner_services','cleaner_working_areas','cleaner_availability','bookings','ratings','leads','lead_consents','booking_drafts','addresses','payouts','payout_items','cleaner_job_responses','support_cases'] loop
    execute format('create trigger crm_outbox_change after insert or update or delete on public.%I for each row execute function public.capture_crm_change()',t);
  end loop;
end $$;

-- No credentials/session data leave auth. Read-only service-role RPC exposes
-- only email verification and last login, without adding client-writable fields.
create function public.crm_account_metadata(p_id uuid) returns jsonb
language sql security definer set search_path=public as $$
  select jsonb_build_object('emailVerified',email_confirmed_at is not null,'lastLogin',last_sign_in_at)
  from auth.users where id=p_id;
$$;
revoke all on function public.crm_account_metadata(uuid) from public,anon,authenticated;
grant execute on function public.crm_account_metadata(uuid) to service_role;
create function public.capture_crm_login() returns trigger language plpgsql security definer set search_path=public as $$
begin
  if NEW.last_sign_in_at is distinct from OLD.last_sign_in_at or NEW.email_confirmed_at is distinct from OLD.email_confirmed_at then
    perform enqueue_crm_record('contact',NEW.id);
  end if;
  return NEW;
end $$;
create trigger crm_login_changed after update of last_sign_in_at,email_confirmed_at on auth.users
for each row execute function public.capture_crm_login();

create table public.zoho_crm_sync_log (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_id uuid not null,
  outcome text not null,
  error_code text,
  created_at timestamptz not null default now()
);
create index zoho_crm_sync_log_time_idx on public.zoho_crm_sync_log(created_at desc);
alter table public.zoho_crm_sync_log enable row level security;
revoke all on public.zoho_crm_sync_log from public,anon,authenticated;
grant select,insert,delete on public.zoho_crm_sync_log to service_role;

-- One transaction checkpoints each page. Cron invocations cannot overlap it.
-- The existing 5-minute heartbeat starts a new run after 02:00 Europe/London
-- and continues that run until every page has been queued.
create function public.enqueue_daily_crm_page(p_limit integer default 100)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r zoho_crm_reconcile_runs; today date; t text; kind text; item record; n integer:=0; last_id uuid;
begin
  if not pg_try_advisory_xact_lock(hashtext('mundoria:daily-crm')) then return jsonb_build_object('busy',true); end if;
  today := (now() at time zone 'Europe/London')::date;
  select * into r from zoho_crm_reconcile_runs where finished_at is null order by run_date limit 1 for update;
  if not found then
    if (now() at time zone 'Europe/London')::time < time '02:00' then return jsonb_build_object('waiting',true); end if;
    insert into zoho_crm_reconcile_runs(run_date) values(today) on conflict do nothing;
    select * into r from zoho_crm_reconcile_runs where run_date=today for update;
    if r.finished_at is not null then return jsonb_build_object('complete',true); end if;
  end if;
  t := (array['profiles','leads','bookings','booking_drafts'])[r.phase+1];
  kind := (array['contact','lead','booking','draft'])[r.phase+1];
  for item in execute format('select id from public.%I where ($1::uuid is null or id>$1) and created_at <= $2 %s order by id limit $3',t,case when t='profiles' then 'and role in (''customer'',''cleaner'')' else '' end)
    using r.cursor_id,r.started_at,greatest(1,least(p_limit,500)) loop
    perform enqueue_crm_record(kind,item.id); last_id:=item.id; n:=n+1;
  end loop;
  update zoho_crm_reconcile_runs set enqueued=enqueued+n,last_progress_at=now(),
    cursor_id=case when n=0 then null else last_id end,
    phase=case when n=0 then phase+1 else phase end,
    finished_at=case when n=0 and phase=3 then now() else null end
  where run_date=r.run_date;
  return jsonb_build_object('date',r.run_date,'entity',kind,'enqueued',n,'phase',r.phase);
end $$;
revoke all on function public.enqueue_daily_crm_page(integer) from public,anon,authenticated;
grant execute on function public.enqueue_daily_crm_page(integer) to service_role;
