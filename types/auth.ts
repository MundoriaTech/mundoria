export const USER_ROLES = ["customer", "cleaner", "admin"] as const;

export type UserRole = (typeof USER_ROLES)[number];

/** Staff role for admin accounts (PRD ADM-23, decision D-07). */
export const ADMIN_ROLES = [
  "management",
  "operations",
  "support",
  "finance",
  "recruitment",
  "growth",
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export function isAdminRole(value: unknown): value is AdminRole {
  return ADMIN_ROLES.includes(value as AdminRole);
}

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  finance: "Finance",
  growth: "Growth",
  management: "Management",
  operations: "Operations",
  recruitment: "Recruitment",
  support: "Support",
};

/** The primary staff role for an admin profile. Null reads as management. */
export function adminRoleOf(
  profile: { admin_role?: unknown } | null | undefined,
): AdminRole {
  return isAdminRole(profile?.admin_role) ? profile.admin_role : "management";
}

/**
 * Every staff role an admin holds (ADM-23.01 multi-role). Permissions are
 * the union of the held roles. Falls back to the primary role while
 * admin_roles is unset, so older rows keep working.
 */
export function adminRolesOf(
  profile:
    | { admin_role?: unknown; admin_roles?: unknown }
    | null
    | undefined,
): AdminRole[] {
  if (Array.isArray(profile?.admin_roles)) {
    const roles = ADMIN_ROLES.filter((role) =>
      (profile.admin_roles as unknown[]).includes(role),
    );
    if (roles.length) return roles;
  }
  return [adminRoleOf(profile)];
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  /** Set when the current phone passed SMS OTP (required for trusted cleaner contact). */
  phone_verified_at?: string | null;
  role: UserRole;
  /** Primary staff role when role is "admin"; null reads as management (rollout safety). */
  admin_role?: AdminRole | null;
  /** Every staff role held when role is "admin" (ADM-23.01 multi-role). */
  admin_roles?: AdminRole[] | null;
  avatar_url: string | null;
  onesignal_player_id: string | null;
  stripe_customer_id: string | null;
  stripe_account_id: string | null;
  notification_preferences: {
    email: boolean;
    push: boolean;
    sms: boolean;
    booking_sms?: import("@/lib/notifications/booking-sms-preferences").BookingSmsConsent | null;
  };
  referral_code: string;
  referred_by: string | null;
  created_at: string;
  updated_at: string;
}

export function isUserRole(value: unknown): value is UserRole {
  return USER_ROLES.includes(value as UserRole);
}

export const ROLE_DASHBOARDS: Record<UserRole, string> = {
  customer: "/dashboard",
  cleaner: "/cleaner/dashboard",
  admin: "/admin/dashboard",
};
