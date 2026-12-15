import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { PGlite } from "@electric-sql/pglite";

test("admin custom dates convert a recurring series atomically and keep protected visits", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create type recurrence_pattern as enum ('weekly', 'fortnightly', 'monthly', 'custom');
      create table profiles (id uuid primary key, role text not null, restricted_at timestamptz, closed_at timestamptz);
      create table bookings (
        id uuid primary key default gen_random_uuid(), parent_booking_id uuid references bookings(id),
        updated_at timestamptz not null default now(), address_id uuid not null,
        customer_id uuid not null references profiles(id), is_recurring boolean not null default true,
        recurrence_pattern recurrence_pattern, service_type text not null default 'regular',
        status text not null default 'pending_match', scheduled_date date not null,
        scheduled_start_time time not null default '09:00', pause_starts_on date, pause_ends_on date,
        cleaner_id uuid, payment_status text not null default 'unpaid', stripe_payment_intent_id text,
        stripe_payment_method_id text, actual_start_time timestamptz, checkin_verified boolean not null default false,
        cancelled_at timestamptz, cancelled_by uuid, cancellation_reason text, cancellation_type text,
        cancellation_initiator text, cancellation_policy_snapshot jsonb, cancellation_fee_pence integer,
        cancellation_refund_pence integer, allocated_cleaners integer, amount_cleaner integer,
        amount_platform integer, amount_total integer, cleaner_hourly_rate_pence integer, cleaner_hours numeric,
        cleaning_standard text, commercial_spaces jsonb, estimated_duration_hours numeric,
        prefer_same_cleaner boolean, preferred_cleaner_id uuid, property_condition text, recently_moved boolean,
        service_category text, special_attention_areas text[], special_instructions text
      );
      create function set_booking_updated_at() returns trigger language plpgsql as $$
      begin new.updated_at := now(); return new; end $$;
      create trigger set_booking_updated_at before update on bookings for each row execute function set_booking_updated_at();
      create table booking_add_ons (booking_id uuid references bookings(id), add_on_id text, label text, amount integer check (amount >= 0));
      create table cleaner_job_responses (booking_id uuid references bookings(id), responded_at timestamptz);
      create table admin_action_logs (action text, admin_id uuid, entity_id uuid, entity_type text, metadata jsonb, reason text, source text);
      create table notifications (user_id uuid, type text, title text, body text, data jsonb);
    `);
    const migration = new URL("../../supabase/migrations/20261215150000_admin_custom_series_dates.sql", import.meta.url);
    await db.exec(await readFile(migration, "utf8"));
    const id = (x: number) => `10000000-0000-4000-8000-${String(x).padStart(12, "0")}`;
    const rootId = id(1);
    const replaceId = id(2);
    const keepId = id(3);
    const customerId = id(4);
    const adminId = id(5);
    const addressId = id(6);
    const cleanerId = id(7);
    const { rows: [dates] } = await db.query<{ today: string; past: string; soon: string; held: string; far: string }>(`
      select uk_day::text as today, (uk_day - 7)::text as past, (uk_day + 14)::text as soon,
        (uk_day + 21)::text as held, (uk_day + interval '5 years')::date::text as far
      from (select (now() at time zone 'Europe/London')::date as uk_day) local_date
    `);
    await db.query("insert into profiles values ($1,'customer'),($2,'admin')", [customerId, adminId]);
    await db.query(`
      insert into bookings (id, customer_id, address_id, parent_booking_id, recurrence_pattern, scheduled_date,
        status, cleaner_id, payment_status, stripe_payment_intent_id, stripe_payment_method_id)
      values
        ($1,$5,$6,null,'weekly',$7,'completed',null,'released',null,'pm_saved'),
        ($2,$5,$6,$1,'weekly',$8,'pending_match',null,'unpaid',null,'pm_saved'),
        ($3,$5,$6,$1,'weekly',$9,'confirmed',$4,'held','pi_held','pm_saved')
    `, [rootId, replaceId, keepId, cleanerId, customerId, addressId, dates.past, dates.soon, dates.held]);
    const { rows: [root] } = await db.query<{ stamp: string }>("select updated_at::text stamp from bookings where id = $1", [rootId]);
    const expected = [`${replaceId}:${dates.soon}`, `${keepId}:${dates.held}`];
    const save = (remove: string, amount: number) => db.query<{ ids: string[] }>(
      "select save_admin_custom_series_dates($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ids",
      [
        rootId, root.stamp, dates.today, expected, [remove],
        JSON.stringify([{ scheduled_date: dates.far, amount_total: 3850, amount_cleaner: 2600, estimated_duration_hours: 2 }]),
        JSON.stringify([{ amount, label: "Cleaning products", add_on_id: "cleaning_products" }]),
        "{}",
        adminId, "Customer confirmed new dates",
      ],
    );
    await assert.rejects(save(keepId, 150), /payment activity/);
    await assert.rejects(save(replaceId, -1), /check constraint/);
    const before = await db.query<{ id: string; status: string; recurrence_pattern: string }>(
      "select id, status, recurrence_pattern from bookings order by id",
    );
    assert.deepEqual(before.rows.map(row => [row.id, row.status, row.recurrence_pattern]), [
      [rootId, "completed", "weekly"], [replaceId, "pending_match", "weekly"], [keepId, "confirmed", "weekly"],
    ]);
    const { rows: [{ ids: [newVisit] }] } = await save(replaceId, 150);
    const { rows: [added] } = await db.query(
      "select scheduled_date::text, parent_booking_id, recurrence_pattern, stripe_payment_method_id, payment_status, amount_total from bookings where id=$1",
      [newVisit],
    );
    assert.deepEqual(added, {
      scheduled_date: dates.far, parent_booking_id: rootId, recurrence_pattern: "custom",
      stripe_payment_method_id: "pm_saved", payment_status: "unpaid", amount_total: 3850,
    });
    const { rows: [kept] } = await db.query(
      "select scheduled_date::text, cleaner_id, status, payment_status, stripe_payment_intent_id from bookings where id=$1",
      [keepId],
    );
    assert.deepEqual(kept, {
      scheduled_date: dates.held, cleaner_id: cleanerId, status: "confirmed", payment_status: "held", stripe_payment_intent_id: "pi_held",
    });
    const { rows: [result] } = await db.query(`select
      (select status from bookings where id=$1) cancelled_status,
      (select cancellation_fee_pence from bookings where id=$1) cancellation_fee,
      (select recurrence_pattern from bookings where id=$3) pattern,
      (select amount from booking_add_ons where booking_id=$2) add_on,
      (select count(*)::int from admin_action_logs) audit_count,
      (select count(*)::int from notifications) notifications
    `, [replaceId, newVisit, rootId]);
    assert.deepEqual(result, {
      cancelled_status: "cancelled", cancellation_fee: 0, pattern: "custom", add_on: 150, audit_count: 1, notifications: 1,
    });
    await assert.rejects(save(replaceId, 150), /series changed/i);
    await assert.rejects(db.query(`
      insert into bookings (parent_booking_id, customer_id, address_id, recurrence_pattern, scheduled_date)
      values ($1,$2,$3,'weekly',$4)
    `, [rootId, customerId, addressId, dates.soon]), /now uses custom dates/);

    const { rows: [current] } = await db.query<{ stamp: string; visits: string[] }>(`
      select r.updated_at::text as stamp,
        array_agg(b.id::text || ':' || b.scheduled_date::text order by b.id) as visits
      from bookings r join bookings b on b.parent_booking_id=r.id and b.status <> 'cancelled'
      where r.id=$1 group by r.id
    `, [rootId]);
    const { rows: [{ ids: addedLater }] } = await db.query<{ ids: string[] }>(
      "select save_admin_custom_series_dates($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ids",
      [rootId, current.stamp, dates.today, current.visits, [], JSON.stringify([{ scheduled_date: dates.soon }]),
        "[]", "{}", adminId, "Add a visit to the existing custom schedule"],
    );
    assert.equal(addedLater.length, 1);
    const { rows: [original] } = await db.query<{ status: string }>(
      "select status from bookings where id = $1", [newVisit],
    );
    assert.equal(original.status, "pending_match");
  } finally {
    await db.close();
  }
});
