import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/lib/admin/permissions";
import { deactivateAdmin } from "@/lib/admin/team";

const schema = z.object({
  reason: z.string().trim().min(3).max(500),
});

/**
 * Deactivate an admin (management only, ADM-23.02). Login is blocked,
 * live sessions are revoked, open action items move to the acting
 * manager and pending approval requests from that admin expire.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requirePermission("team:manage");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Add a short note (at least 3 characters) explaining why." },
      { status: 400 },
    );
  }

  try {
    const result = await deactivateAdmin({
      actorId: auth.user.id,
      reason: parsed.data.reason,
      targetId: params.id,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to deactivate this admin." },
      { status: 400 },
    );
  }
}
