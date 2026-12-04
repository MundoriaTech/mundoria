import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";
import { listReplacementCandidates } from "@/lib/matching/engine";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Live replace-cleaner candidate list (ADM-06.01). Eligible are ranked the
 * same way as the matching engine; ineligible include plain-language reasons.
 * Inviting still goes through the existing reassign action.
 */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,cleaner_id,status")
    .eq("id", params.id)
    .maybeSingle();
  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  try {
    const excludeCleanerIds = booking.cleaner_id ? [booking.cleaner_id] : [];
    const result = await listReplacementCandidates(params.id, {
      excludeCleanerIds,
    });
    return NextResponse.json({
      currentCleanerId: booking.cleaner_id,
      ...result,
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Couldn't load replacement candidates.",
      },
      { status: 400 },
    );
  }
}
