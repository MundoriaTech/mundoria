import { requireAdmin } from "@/lib/admin/auth";
import { isAdminRole, type AdminRole } from "@/types/auth";

/**
 * Staff-role permissions (PRD ADM-23.01, decision D-07).
 *
 * This gates the sensitive actions first: team management, platform
 * settings, refunds and payouts. General admin route access still goes
 * through requireAdmin until the per-route re-gate (the rest of
 * ADM-23.01) lands, so roles tighten money and access controls before
 * they reshape anyone's day-to-day screens.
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

/** The staff role for an admin profile. Null reads as management. */
export function adminRoleOf(
  profile: { admin_role?: unknown } | null | undefined,
): AdminRole {
  return isAdminRole(profile?.admin_role) ? profile.admin_role : "management";
}

export function hasPermission(role: AdminRole, permission: AdminPermission) {
  const granted = ROLE_PERMISSIONS[role];
  return granted === "*" || granted.includes(permission);
}

/** requireAdmin plus a staff-role permission. Null when either fails. */
export async function requirePermission(permission: AdminPermission) {
  const auth = await requireAdmin();
  if (!auth) return null;
  const adminRole = adminRoleOf(auth.profile);
  if (!hasPermission(adminRole, permission)) return null;
  return { ...auth, adminRole };
}
