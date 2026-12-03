import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/admin/permissions";
import { reactivateAdmin } from "@/lib/admin/team";

/** Reactivate a deactivated admin (management only, ADM-23.02). */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requirePermission("team:manage");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    await reactivateAdmin({ actorId: auth.user.id, targetId: params.id });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to reactivate this admin." },
      { status: 400 },
    );
  }
}
