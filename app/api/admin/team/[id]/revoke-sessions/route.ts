import { NextResponse } from "next/server";

import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
import { revokeAdminSessions } from "@/lib/admin/team";

/**
 * Sign an admin out everywhere (management only, ADM-23.02). Combined
 * with the deactivated_at check in requireAdmin this takes effect on
 * their next API call at the latest.
 */
export async function POST(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requirePermission("team:manage");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const revoked = await revokeAdminSessions(params.id);
  await logAdminAction({
    action: "admin_sessions_revoked",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "admin",
    metadata: { revoked },
    reason: "Sessions revoked from the team page",
  });
  return NextResponse.json({ revoked, success: true });
}
