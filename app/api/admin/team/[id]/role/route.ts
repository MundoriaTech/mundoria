import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
import { ADMIN_ROLES, adminRolesOf } from "@/types/auth";

const schema = z.object({
  admin_roles: z.array(z.enum(ADMIN_ROLES)).min(1).max(ADMIN_ROLES.length),
});

/** Order roles by the canonical vocabulary so the first entry (the primary role) is stable. */
function orderRoles(roles: string[]): string[] {
  const unique = Array.from(new Set(roles));
  return ADMIN_ROLES.filter((role) => unique.includes(role));
}

/**
 * Change another admin's staff roles (management only, ADM-23.01).
 * An admin can hold several roles; permissions are their union. You
 * can't change your own roles, and the platform must always keep at
 * least one admin holding management.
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
      { error: "Choose at least one role." },
      { status: 400 },
    );
  }
  if (params.id === auth.user.id) {
    return NextResponse.json(
      { error: "You can't change your own roles — ask another manager." },
      { status: 400 },
    );
  }

  const { data: target } = await auth.admin
    .from("profiles")
    .select("id, full_name, role, admin_role, admin_roles")
    .eq("id", params.id)
    .maybeSingle();
  if (!target || target.role !== "admin") {
    return NextResponse.json({ error: "Admin not found." }, { status: 404 });
  }

  const previousRoles = adminRolesOf(target);
  const nextRoles = orderRoles(parsed.data.admin_roles);
  if (previousRoles.join(",") === nextRoles.join(",")) {
    return NextResponse.json({ success: true });
  }
  if (previousRoles.includes("management") && !nextRoles.includes("management")) {
    const { data: admins } = await auth.admin
      .from("profiles")
      .select("admin_role, admin_roles")
      .eq("role", "admin");
    const managers = (admins ?? []).filter((admin) =>
      adminRolesOf(admin).includes("management"),
    ).length;
    if (managers <= 1) {
      return NextResponse.json(
        { error: "There has to be at least one management admin." },
        { status: 400 },
      );
    }
  }

  const { error } = await auth.admin
    .from("profiles")
    .update({ admin_roles: nextRoles })
    .eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logAdminAction({
    action: "admin_role_changed",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "admin",
    metadata: { from: previousRoles, to: nextRoles },
    reason: `${target.full_name ?? "Admin"} moved from ${previousRoles.join(", ")} to ${nextRoles.join(", ")}`,
  });

  return NextResponse.json({ success: true });
}
