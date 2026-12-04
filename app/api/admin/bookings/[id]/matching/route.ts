import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { adminRolesOf } from "@/lib/admin/permissions";

/** Soft platform cap (~25 miles). Widening beyond needs management. */
const PLATFORM_CAP_KM = 25 * 1.609344;

const schema = z.object({
  action: z.enum(["pause", "resume", "set_radius", "clear_radius"]),
  note: z.string().trim().min(3),
  /** Radius override in miles (converted to km for storage). */
  radiusMiles: z.number().positive().max(100).optional(),
});

/**
 * Per-booking matching search controls (ADM-06.02): pause/resume and a
 * one-booking radius override with an audit note.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid matching action" }, { status: 400 });
  }

  const { data: booking } = await auth.admin
    .from("bookings")
    .select("id,matching_paused_at,matching_radius_override_km")
    .eq("id", params.id)
    .maybeSingle();
  if (!booking) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const { action, note, radiusMiles } = parsed.data;
  const patch: Record<string, unknown> = {};

  if (action === "pause") {
    patch.matching_paused_at = new Date().toISOString();
    patch.matching_paused_by = auth.user.id;
  } else if (action === "resume") {
    patch.matching_paused_at = null;
    patch.matching_paused_by = null;
  } else if (action === "clear_radius") {
    patch.matching_radius_override_km = null;
    patch.matching_radius_override_reason = null;
  } else {
    if (radiusMiles == null) {
      return NextResponse.json(
        { error: "Enter a radius in miles." },
        { status: 400 },
      );
    }
    const km = radiusMiles * 1.609344;
    if (
      km > PLATFORM_CAP_KM &&
      !adminRolesOf(auth.profile).includes("management")
    ) {
      return NextResponse.json(
        {
          error: `Widening beyond ${PLATFORM_CAP_KM.toFixed(0)} km (~25 mi) needs a management admin.`,
        },
        { status: 403 },
      );
    }
    patch.matching_radius_override_km = Math.round(km * 100) / 100;
    patch.matching_radius_override_reason = note;
  }

  const { error } = await auth.admin
    .from("bookings")
    .update(patch)
    .eq("id", params.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAdminAction({
    action: `matching_${action}`,
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "booking",
    metadata: {
      radiusMiles: radiusMiles ?? null,
      ...patch,
    },
    reason: note,
  });

  return NextResponse.json({ success: true, ...patch });
}
