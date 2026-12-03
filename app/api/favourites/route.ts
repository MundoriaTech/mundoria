import { NextResponse } from "next/server";
import { z } from "zod";

import { shortName } from "@/lib/customer/short-name";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/** The customer's favourite cleaners with their public profile basics. */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data: rows, error } = await admin
    .from("favourite_cleaners")
    .select("cleaner_id,created_at")
    .eq("customer_id", user.id)
    .order("created_at", { ascending: false });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const ids = (rows ?? []).map((row) => row.cleaner_id as string);
  if (!ids.length) return NextResponse.json({ favourites: [] });
  const [{ data: profiles }, { data: stats }] = await Promise.all([
    admin.from("profiles").select("id,full_name,avatar_url").in("id", ids),
    admin.from("cleaner_profiles").select("id,rating,total_jobs").in("id", ids),
  ]);
  const favourites = ids.map((id) => {
    const profile = profiles?.find((row) => row.id === id);
    const stat = stats?.find((row) => row.id === id);
    return {
      avatarUrl: profile?.avatar_url ?? null,
      completedCleans: Number(stat?.total_jobs ?? 0),
      id,
      name: shortName(profile?.full_name),
      rating: stat?.rating == null ? null : Number(stat.rating),
    };
  });
  return NextResponse.json({ favourites });
}

const schema = z.object({ cleanerId: z.string().uuid() });

/** Add a cleaner who has cleaned for this customer to their favourites. */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a cleaner." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { count } = await admin
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("customer_id", user.id)
    .eq("cleaner_id", parsed.data.cleanerId);
  if (!count) {
    return NextResponse.json(
      { error: "You can favourite cleaners who have been booked for you." },
      { status: 400 },
    );
  }
  const { error } = await admin
    .from("favourite_cleaners")
    .upsert(
      { cleaner_id: parsed.data.cleanerId, customer_id: user.id },
      { ignoreDuplicates: true, onConflict: "customer_id,cleaner_id" },
    );
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}

/** Remove a favourite (`?cleanerId=`). */
export async function DELETE(request: Request) {
  const cleanerId = new URL(request.url).searchParams.get("cleanerId") ?? "";
  if (!schema.safeParse({ cleanerId }).success) {
    return NextResponse.json({ error: "Choose a cleaner." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const { error } = await createAdminClient()
    .from("favourite_cleaners")
    .delete()
    .eq("customer_id", user.id)
    .eq("cleaner_id", cleanerId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
