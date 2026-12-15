import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { PGlite } from "@electric-sql/pglite";

test("MUN1H records one redemption per account and keeps it after cancellation", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table profiles (id uuid primary key);
      create table bookings (
        id uuid primary key, customer_id uuid not null references profiles(id),
        status text not null, offer_kind text, created_at timestamptz not null default now()
      );
      insert into profiles (id) values
        ('00000000-0000-4000-8000-000000000001'), ('00000000-0000-4000-8000-000000000002'),
        ('00000000-0000-4000-8000-000000000003');
      insert into bookings values
        ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000001',
         'cancelled', 'free_hour_code', '2026-12-01'),
        ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000001',
         'cancelled', 'free_hour_code', '2026-12-05');
    `);
    const migration = new URL("../../supabase/migrations/20261215140000_free_hour_code_redemptions.sql", import.meta.url);
    await db.exec(await readFile(migration, "utf8"));
    const id = (suffix: number) => `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
    const reserve = (booking: number, customer: number, offer = "free_hour_code") => db.query(
      "insert into bookings (id, customer_id, status, offer_kind) values ($1,$2,'confirmed',$3)",
      [id(booking), id(customer), offer],
    );
    const history = await db.query<{ booking_id: string }>("select booking_id from free_hour_code_redemptions");
    assert.deepEqual(history.rows.map(row => row.booking_id), [id(11)]);
    await assert.rejects(reserve(13, 1), /free_hour_code_redemptions_pkey/);
    await reserve(14, 1, "percent_20");

    await reserve(21, 2);
    await db.query("update bookings set status='cancelled' where id=$1", [id(21)]);
    await assert.rejects(reserve(22, 2), /free_hour_code_redemptions_pkey/);
    await db.query("update bookings set status='confirmed' where id=$1", [id(21)]);
    await reserve(31, 3);
    await db.query("delete from bookings where id=$1", [id(31)]);
    await reserve(32, 3);
  } finally {
    await db.close();
  }
});
