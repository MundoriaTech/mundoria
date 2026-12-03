import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

/**
 * Records a completed admin sign-in (after the authenticator check) in
 * the audit trail (ADM-23.02 login history). Fire-and-forget from the
 * two-factor screen; never blocks sign-in.
 */
export async function POST() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await logAdminAction({
    action: "admin_signed_in",
    adminId: auth.user.id,
    entityId: auth.user.id,
    entityType: "admin",
    reason: "Completed two-factor sign-in",
  });
  return NextResponse.json({ success: true });
}
