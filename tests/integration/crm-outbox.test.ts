import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const id = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
test('CRM migration: transactional events, duplicate coalescing, checkpoint resume, tombstones and restricted access', async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users(id uuid primary key,last_sign_in_at timestamptz,email_confirmed_at timestamptz);
    create table profiles(id uuid primary key,role text,email text,created_at timestamptz default now());
    create table bookings(id uuid primary key,customer_id uuid,cleaner_id uuid,status text,scheduled_date date,scheduled_start_time time,created_at timestamptz default now());
    create table cleaner_profiles(id uuid primary key);
    create table cleaner_services(id uuid primary key,cleaner_id uuid);
    create table cleaner_working_areas(id uuid primary key,cleaner_id uuid);
    create table cleaner_availability(id uuid primary key,cleaner_id uuid);
    create table ratings(id uuid primary key,booking_id uuid);
    create table leads(id uuid primary key,email text,profile_id uuid,created_at timestamptz default now());
    create table lead_consents(id uuid primary key,lead_id uuid);
    create table booking_drafts(id uuid primary key,user_id uuid,created_at timestamptz default now());
    create table addresses(id uuid primary key,customer_id uuid);
    create table payouts(id uuid primary key,cleaner_id uuid,status text);
    create table payout_items(id uuid primary key,payout_id uuid,booking_id uuid,cleaner_id uuid);
    create table cleaner_job_responses(id uuid primary key,booking_id uuid,cleaner_id uuid);
    create table support_cases(id uuid primary key,customer_id uuid,cleaner_id uuid);
    create table zoho_sync_jobs(id uuid primary key default gen_random_uuid(),kind text not null,dedupe_key text,payload jsonb not null default '{}',attempts int default 0,version int not null default 0,next_attempt_at timestamptz default now(),completed_at timestamptz,failed_at timestamptz,last_error text,created_at timestamptz default now());
    create unique index open_dedupe on zoho_sync_jobs(dedupe_key) where completed_at is null and failed_at is null and dedupe_key is not null;
  `);
  await db.exec(await readFile(new URL('../../supabase/migrations/20261211160000_crm_reconciliation.sql',import.meta.url),'utf8'));
  await db.query('insert into auth.users values ($1,now(),now())',[id(1)]);
  await db.query("insert into profiles(id,role,email) values($1,'customer','qa@example.invalid'),($2,'cleaner','cleaner@example.invalid')",[id(1),id(2)]);
  const count=async(sql:string) => Number((await db.query<{n:number}>(sql)).rows[0].n);
  assert.equal(await count('select count(*) n from zoho_sync_jobs'),2);
  await db.query("insert into bookings(id,customer_id,cleaner_id,scheduled_date) values($1,$2,$3,'2026-12-12')",[id(3),id(1),id(2)]);
  const booking=(await db.query<{booking_reference:string}>('select booking_reference from bookings')).rows[0];
  assert.equal(booking.booking_reference,'MUN-'+id(3).replaceAll('-','').toUpperCase());
  await db.query("update bookings set booking_reference='tamper',scheduled_date='2026-12-13' where id=$1",[id(3)]);
  assert.equal((await db.query<{booking_reference:string}>('select booking_reference from bookings')).rows[0].booking_reference,booking.booking_reference);
  assert.equal(await count('select count(*) n from zoho_sync_jobs'),3,'Repeated changes coalesce to one open job per entity');
  assert.ok((await db.query<{milestones:{Rescheduled_At:string}}>("select milestones from zoho_crm_records where entity_type='booking'")).rows[0].milestones.Rescheduled_At);
  await db.exec('begin');
  await db.query('insert into ratings values($1,$2)',[id(4),id(3)]);
  await db.exec('rollback');
  assert.equal(await count('select count(*) n from ratings'),0,'Source mutation and event roll back together');
  await db.query("update zoho_sync_jobs set next_attempt_at=now()+interval '1 hour' where kind='crm_record'");
  await db.query('update profiles set email=email where id=$1',[id(1)]);
  assert.equal(await count("select count(*) n from zoho_sync_jobs where next_attempt_at>now()"),3,'Change must not steal a worker lease');
  await db.query('update auth.users set last_sign_in_at=now()+interval \'1 hour\' where id=$1',[id(1)]);
  const identity=(await db.query<{value:{emailVerified:boolean}}>('select crm_account_metadata($1) value',[id(1)])).rows[0].value;
  assert.equal(identity.emailVerified,true);
  for(let n=10;n<15;n++) await db.query("insert into profiles(id,role,email,created_at) values($1,'customer',$2,now()-interval '1 day')",[id(n),`${n}@example.invalid`]);
  await db.exec("insert into zoho_crm_reconcile_runs(run_date,started_at) values(current_date,now()+interval '1 minute')");
  const first=(await db.query<{v:{enqueued:number}}>('select enqueue_daily_crm_page(2) v')).rows[0].v;
  assert.equal(first.enqueued,2);
  const cursor=(await db.query<{cursor_id:string}>('select cursor_id from zoho_crm_reconcile_runs')).rows[0].cursor_id;
  await db.exec('select enqueue_daily_crm_page(2)');
  const next=(await db.query<{cursor_id:string}>('select cursor_id from zoho_crm_reconcile_runs')).rows[0].cursor_id;
  assert.ok(next>cursor,'Next invocation resumes after the saved cursor');
  for(let n=0;n<15;n++) await db.exec('select enqueue_daily_crm_page(2)');
  assert.equal(await count('select count(*) n from zoho_crm_reconcile_runs where finished_at is not null'),1);
  await db.exec(`
    alter table cleaner_profiles add column interview_scheduled_at timestamptz, add column interview_status text,
      add column application_reference text, add column onboarding_complete boolean;
    create table cleaner_absences(id uuid primary key, cleaner_id uuid);
    alter table bookings add column stripe_payment_intent_id text, add column service_type text,
      add column is_recurring boolean, add column payment_status text, add column estimated_duration_hours numeric,
      add column amount_total integer;
  `);
  for (const file of ["20261214160000_zoho_cleaner_schedules","20261214161000_zoho_booking_evidence","20261214162000_zoho_onboarding_calls"]) {
    await db.exec(await readFile(new URL(`../../supabase/migrations/${file}.sql`,import.meta.url),'utf8'));
  }
  await db.query("insert into cleaner_profiles(id,interview_status) values ($1,'awaiting')",[id(2)]);
  await db.query("update cleaner_profiles set interview_scheduled_at = now() where id=$1",[id(2)]);
  await db.query("insert into cleaner_availability values ($1,$2)",[id(100),id(2)]);
  await db.query("delete from cleaner_availability where id=$1",[id(100)]);
  await db.query("insert into cleaner_absences values ($1,$2)",[id(101),id(2)]);
  await db.query("delete from cleaner_absences where id=$1",[id(101)]);
  assert.equal(await count("select count(*) n from zoho_sync_jobs where kind='cleaner_snapshot'"),1);
  assert.equal(await count("select count(*) n from zoho_sync_jobs where kind='onboarding_call'"),1);
  assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('authenticated','public.zoho_onboarding_calls','SELECT') allowed")).rows[0].allowed,false);
  assert.equal(await count("select version n from zoho_sync_jobs where kind='cleaner_snapshot'"),5);
  assert.equal(await count("select count(*) n from zoho_sync_jobs where kind='cleaner_snapshot' and payload ? 'cleanerId'"),1);
  await db.query("update bookings set service_type='regular',estimated_duration_hours=2.5,amount_total=5150,payment_status='held',stripe_payment_intent_id='pi_test' where id=$1",[id(3)]);
  await db.query("update bookings set estimated_duration_hours=3, payment_status='released',stripe_payment_intent_id='pi_test' where id=$1",[id(3)]);
  assert.equal(await count("select hours n from zoho_booking_terms"),2.5,"Frozen terms survive an edit");
  assert.equal(await count("select count(*) n from zoho_booking_terms"),1);
  assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('authenticated','public.zoho_booking_terms','SELECT') allowed")).rows[0].allowed,false);
  await db.query('delete from profiles where id=$1',[id(1)]);
  assert.equal(await count("select count(*) n from zoho_crm_records where deleted_at is not null"),1,'Deletion retains a CRM tombstone');
  assert.equal(await count("select count(*) n from zoho_sync_jobs where payload::text like '%@%'"),0,'Outbox contains IDs, never contact details or secrets');
  assert.equal((await db.query<{allowed:boolean}>("select has_function_privilege('authenticated','public.enqueue_crm_record(text,uuid,boolean)','EXECUTE') allowed")).rows[0].allowed,false);
  assert.equal((await db.query<{allowed:boolean}>("select has_table_privilege('authenticated','public.zoho_crm_records','SELECT') allowed")).rows[0].allowed,false);
  await db.close();
});
