import { NextResponse } from "next/server";
import { z } from "zod";
import { listTakenInterviewSlots } from "@/lib/cleaner/interview-availability";
import { isBookableInterviewSlot } from "@/lib/cleaner/interview-slots";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const choice = z.object({ startsAt: z.string().datetime().nullable() });
const retry = "Couldn’t save your call choice. Try again.";

/** A draft time is visible to staff but doesn't occupy the slot. Only the
 * application submission transaction moves the interview to awaiting. */
export async function PATCH(request: Request) {
  const { user, supabase } = await getRequestUser(request);
  if (!user)
    return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const parsed = choice.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({ error: "Invalid call time." }, { status: 400 });
  const { startsAt } = parsed.data;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", user.id)
    .eq("role", "cleaner")
    .is("closed_at", null)
    .maybeSingle();
  if (error) return NextResponse.json({ error: retry }, { status: 503 });
  if (!profile)
    return NextResponse.json(
      { error: "Cleaner account required." },
      { status: 403 },
    );

  if (startsAt) {
    const taken = await listTakenInterviewSlots(user.id).catch(() => null);
    if (!taken) return NextResponse.json({ error: retry }, { status: 503 });
    if (
      Date.parse(startsAt) % 60_000 !== 0 ||
      !isBookableInterviewSlot(startsAt, taken)
    ) {
      return NextResponse.json(
        {
          error: "That time is unavailable. Choose another.",
          code: "slot_unavailable",
        },
        { status: 409 },
      );
    }
  }

  const { data: saved, error: saveError } = await createAdminClient()
    .from("cleaner_profiles")
    .update({ interview_scheduled_at: startsAt })
    .eq("id", user.id)
    .eq("onboarding_complete", false)
    .eq("interview_status", "not_started")
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (saveError) return NextResponse.json({ error: retry }, { status: 503 });
  if (!saved)
    return NextResponse.json(
      { error: "Refresh to check your application." },
      { status: 409 },
    );
  return NextResponse.json({ success: true });
}
