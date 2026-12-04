import { adminRolesOf, type AdminRole } from "@/types/auth";

/** Roles allowed to see and write customer internal notes (ADM-08.01). */
const NOTES_ROLES: AdminRole[] = [
  "support",
  "operations",
  "finance",
  "recruitment",
  "management",
];

export function canViewCustomerInternalNotes(
  profile: { admin_role?: unknown; admin_roles?: unknown } | null | undefined,
) {
  return adminRolesOf(profile).some((role) => NOTES_ROLES.includes(role));
}
