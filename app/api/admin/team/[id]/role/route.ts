import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction } from "@/lib/admin/auth";
import { adminRoleOf, requirePermission } from "@/lib/admin/permissions";
import { ADMIN_ROLES } from "@/types/auth";

const schema = z.object({ admin_role: z.enum(ADMIN_ROLES) });

/**
 * Change another admin's staff role (management only, ADM-23.01).
 * You can't change your own role, and the platform must always keep at
 * least one management admin.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requirePermission("team:manage");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a role." }, { status: 400 });
  }
  if (params.id === auth.user.id) {
    return NextResponse.json(
      { error: "You can't change your own role — ask another manager." },
      { status: 400 },
    );
  }

  const { data: target } = await auth.admin
    .from("profiles")
    .select("id, full_name, role, admin_role")
    .eq("id", params.id)
    .maybeSingle();
  if (!target || target.role !== "admin") {
    return NextResponse.json({ error: "Admin not found." }, { status: 404 });
  }

  const previousRole = adminRoleOf(target);
  const nextRole = parsed.data.admin_role;
  if (previousRole === nextRole) {
    return NextResponse.json({ success: true });
  }
  if (previousRole === "management") {
    // Null admin_role also reads as management (rollout safety).
    const { count } = await auth.admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "admin")
      .or("admin_role.eq.management,admin_role.is.null");
    if ((count ?? 0) <= 1) {
      return NextResponse.json(
        { error: "There has to be at least one management admin." },
        { status: 400 },
      );
    }
  }

  const { error } = await auth.admin
    .from("profiles")
    .update({ admin_role: nextRole })
    .eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logAdminAction({
    action: "admin_role_changed",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "admin",
    metadata: { from: previousRole, to: nextRole },
    reason: `${target.full_name ?? "Admin"} moved from ${previousRole} to ${nextRole}`,
  });

  return NextResponse.json({ success: true });
}
