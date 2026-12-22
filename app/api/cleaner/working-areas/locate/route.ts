import { NextResponse } from "next/server";

import { fillAreaCoordinates } from "@/lib/geo/outcode";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/**
 * After a cleaner edits their areas, give each one a centre point (and turn a
 * typed town name into its postcode district) so travel distance works in
 * matching. Safe to call repeatedly; areas that already have a point are left alone.
 */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });

  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("cleaner_working_areas")
    .select("id,postcode_prefix,latitude,longitude")
    .eq("cleaner_id", user.id);
  if (error) return NextResponse.json({ error: "Try again." }, { status: 503 });

  const changed = await fillAreaCoordinates(rows ?? []);
  await Promise.all(
    changed.map((row) =>
      admin
        .from("cleaner_working_areas")
        .update({ latitude: row.latitude, longitude: row.longitude, postcode_prefix: row.postcode_prefix })
        .eq("id", row.id),
    ),
  );
  const missing = (rows ?? []).filter((row) => row.latitude == null).map((row) => row.postcode_prefix);
  return NextResponse.json({ located: changed.length, unknown: missing });
}
