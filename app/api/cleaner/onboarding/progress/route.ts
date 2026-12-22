import { NextResponse } from "next/server";
import { z } from "zod";

import { resolveWorkingArea } from "@/lib/geo/outcode";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

const text = (max = 120) => z.string().trim().max(max).optional();
const list = z.array(z.string().trim().max(120)).max(40).optional();

/** Only planning answers. Identity, tax, DBS and emergency details are never sent here. */
const schema = z.object({
  answers: z
    .object({
      availability: z
        .array(
          z
            .object({
              day_of_week: z.number().int().min(0).max(6),
              end_time: text(8),
              end_time_2: text(8),
              is_available: z.boolean().optional(),
              start_time: text(8),
              start_time_2: text(8),
            })
            .strip(),
        )
        .max(7)
        .optional(),
      booking_preferences: list,
      can_transport_equipment: text(20),
      equipment_owned: list,
      equipment_ownership: text(20),
      home_base: text(60),
      preferred_hours_band: text(20),
      prior_work_type: text(40),
      products_owned: list,
      products_ownership: text(20),
      services: list,
      transport_mode: text(200),
      working_areas: z.array(z.string().trim().max(60)).max(10).optional(),
      working_radius_miles: z.number().min(0).max(50).optional(),
      years_experience: z.number().int().min(0).max(60).optional(),
    })
    .strip(),
  furthest_step: z.string().trim().max(40),
});

/** Save where an unfinished applicant has got to, for staff follow-up and the workforce report. */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid progress." }, { status: 400 });

  const admin = createAdminClient();
  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("id,onboarding_complete")
    .eq("id", user.id)
    .maybeSingle();
  if (!cleaner) return NextResponse.json({ error: "Cleaner account required." }, { status: 403 });
  if (cleaner.onboarding_complete) return NextResponse.json({ saved: false });

  const { answers, furthest_step } = parsed.data;
  const { data: previous } = await admin
    .from("cleaner_application_progress")
    .select("answers,home_postcode_prefix,home_latitude,home_longitude")
    .eq("cleaner_id", user.id)
    .maybeSingle();

  // Locate the home area only when it changes.
  let home = {
    home_latitude: previous?.home_latitude ?? null,
    home_longitude: previous?.home_longitude ?? null,
    home_postcode_prefix: previous?.home_postcode_prefix ?? null,
  };
  const typedHome = answers.home_base?.trim() ?? "";
  const previousHome = String((previous?.answers as Record<string, unknown> | null)?.home_base ?? "").trim();
  if (typedHome && (typedHome !== previousHome || !home.home_postcode_prefix)) {
    const point = await resolveWorkingArea(typedHome).catch(() => null);
    home = point
      ? { home_latitude: point.latitude, home_longitude: point.longitude, home_postcode_prefix: point.postcode_prefix }
      : { home_latitude: null, home_longitude: null, home_postcode_prefix: null };
  } else if (!typedHome) {
    home = { home_latitude: null, home_longitude: null, home_postcode_prefix: null };
  }

  const { error } = await admin.from("cleaner_application_progress").upsert({
    answers,
    cleaner_id: user.id,
    furthest_step,
    ...home,
    updated_at: new Date().toISOString(),
  });
  if (error) return NextResponse.json({ error: "Couldn’t save progress." }, { status: 503 });
  return NextResponse.json({ saved: true });
}
