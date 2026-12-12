import { NextResponse } from "next/server";

import { serviceDefinition } from "@/lib/customer/services";
import { shortName } from "@/lib/customer/short-name";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/**
 * A cleaner's public profile for a customer who has been matched with them
 * (or offered a time by them): stats, services, verification and reviews.
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const admin = createAdminClient();
  const [{ count: booked }, { count: proposed }] = await Promise.all([
    admin
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("customer_id", user.id)
      .eq("cleaner_id", params.id),
    admin
      .from("booking_time_proposals")
      .select("id,booking:bookings!inner(customer_id)", { count: "exact", head: true })
      .eq("cleaner_id", params.id)
      .eq("booking.customer_id", user.id),
  ]);
  if (!booked && !proposed) {
    return NextResponse.json({ error: "Cleaner not found." }, { status: 404 });
  }

  const [{ data: profile }, { data: cleaner }, { data: services }, { data: reviews }, { data: favourite }] =
    await Promise.all([
      admin.from("profiles").select("full_name,avatar_url").eq("id", params.id).maybeSingle(),
      admin
        .from("cleaner_profiles")
        .select("bio,rating,total_jobs,years_experience,dbs_verified,id_verified,references_verified")
        .eq("id", params.id)
        .maybeSingle(),
      admin
        .from("cleaner_services")
        .select("service_type")
        .eq("cleaner_id", params.id)
        .eq("is_active", true),
      admin
        .from("ratings")
        .select("overall_score,comment,highlights,created_at,customer:profiles!ratings_customer_id_fkey(full_name)")
        .eq("cleaner_id", params.id)
        .eq("application_status", "applied")
        .order("created_at", { ascending: false })
        .limit(20),
      admin
        .from("favourite_cleaners")
        .select("cleaner_id")
        .eq("customer_id", user.id)
        .eq("cleaner_id", params.id)
        .maybeSingle(),
    ]);
  if (!profile) {
    return NextResponse.json({ error: "Cleaner not found." }, { status: 404 });
  }

  return NextResponse.json({
    cleaner: {
      about: cleaner?.bio ?? null,
      avatarUrl: profile.avatar_url ?? null,
      completedCleans: Number(cleaner?.total_jobs ?? 0),
      favourite: Boolean(favourite),
      id: params.id,
      name: shortName(profile.full_name),
      rating: cleaner?.rating == null ? null : Number(cleaner.rating),
      services: Array.from(
        new Set((services ?? []).map((row) => serviceDefinition(row.service_type).label)),
      ),
      verified: Boolean(cleaner?.dbs_verified && cleaner?.id_verified),
      yearsExperience: cleaner?.years_experience ?? null,
    },
    reviews: (reviews ?? [])
      .filter((row) => row.comment?.trim() || (row.highlights ?? []).length)
      .map((row) => {
        const customer = (Array.isArray(row.customer) ? row.customer[0] : row.customer) as
          | { full_name?: string | null }
          | null;
        return {
          comment: row.comment?.trim() || null,
          createdAt: row.created_at,
          highlights: row.highlights ?? [],
          name: shortName(customer?.full_name, "A customer"),
          stars: Math.round(Number(row.overall_score ?? 0)),
        };
      }),
  });
}
