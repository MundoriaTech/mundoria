import { requireAdmin } from "@/lib/admin/auth";
import { adminRoleOf, adminRolesOf, type AdminRole } from "@/types/auth";

export { adminRoleOf, adminRolesOf };

/**
 * Staff-role permissions (PRD ADM-23.01, decision D-07).
 *
 * An admin can hold several staff roles at once; permissions are the
 * union of the held roles. This gates the sensitive actions first: team
 * management, platform settings, refunds and payouts. General admin
 * route access still goes through requireAdmin until the per-route
 * re-gate (the rest of ADM-23.01) lands, so roles tighten money and
 * access controls before they reshape anyone's day-to-day screens.
 */
export type AdminPermission =
  | "team:manage"
  | "settings:write"
  | "refunds:execute"
  | "payouts:execute"
  | "finance:view";

const ROLE_PERMISSIONS: Record<AdminRole, readonly AdminPermission[] | "*"> = {
  finance: ["finance:view", "payouts:execute", "refunds:execute"],
  growth: [],
  management: "*",
  operations: [],
  recruitment: [],
  support: [],
};

export function hasPermission(
  role: AdminRole | readonly AdminRole[],
  permission: AdminPermission,
) {
  const roles: readonly AdminRole[] = Array.isArray(role) ? role : [role];
  return roles.some((held) => {
    const granted = ROLE_PERMISSIONS[held];
    return granted === "*" || granted.includes(permission);
  });
}

/** requireAdmin plus a staff-role permission. Null when either fails. */
export async function requirePermission(permission: AdminPermission) {
  const auth = await requireAdmin();
  if (!auth) return null;
  const adminRoles = adminRolesOf(auth.profile);
  if (!hasPermission(adminRoles, permission)) return null;
  return { ...auth, adminRole: adminRoles[0] as AdminRole, adminRoles };
}
