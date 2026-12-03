import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";

// Authenticated admin lookup: never prerender (builds without Supabase
// env vars, e.g. Vercel Preview, must not invoke this at build time).
export const dynamic = "force-dynamic";

/**
 * For the "book for a customer" form: is this email an existing customer,
 * and which cleaners have they had (completed visits), newest first.
 */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const email = new URL(request.url).searchParams.get("email")?.trim().toLowerCase() ?? "";
  if (!email.includes("@")) return NextResponse.json({ exists: false });

  const { data: profile } = await auth.admin
    .from("profiles")
    .select("id,full_name,phone,role")
    .ilike("email", email)
    .maybeSingle();
  if (!profile || profile.role !== "customer") {
    return NextResponse.json({ exists: false, role: profile?.role ?? null });
  }

  const { data: visits } = await auth.admin
    .from("bookings")
    .select("cleaner_id,scheduled_date")
    .eq("customer_id", profile.id)
    .eq("status", "completed")
    .not("cleaner_id", "is", null)
    .order("scheduled_date", { ascending: false })
    .limit(80);
  const grouped = new Map<string, { lastVisit: string; visits: number }>();
  for (const visit of visits ?? []) {
    const id = visit.cleaner_id as string;
    const current = grouped.get(id);
    if (current) current.visits += 1;
    else grouped.set(id, { lastVisit: visit.scheduled_date as string, visits: 1 });
  }
  const ids = Array.from(grouped.keys()).slice(0, 6);
  const { data: names } = ids.length
    ? await auth.admin.from("profiles").select("id,full_name").in("id", ids)
    : { data: [] as Array<{ full_name: string | null; id: string }> };
  const nameById = new Map((names ?? []).map((row) => [row.id as string, row.full_name as string | null]));

  return NextResponse.json({
    cleaners: ids.map((id) => ({
      id,
      lastVisit: grouped.get(id)!.lastVisit,
      name: nameById.get(id) ?? "Cleaner",
      visits: grouped.get(id)!.visits,
    })),
    exists: true,
    fullName: profile.full_name,
    phone: profile.phone,
  });
}
