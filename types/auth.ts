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

/** The staff role for an admin profile. Null reads as management. */
export function adminRoleOf(
  profile: { admin_role?: unknown } | null | undefined,
): AdminRole {
  return isAdminRole(profile?.admin_role) ? profile.admin_role : "management";
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  /** Set when the current phone passed SMS OTP (required for trusted cleaner contact). */
  phone_verified_at?: string | null;
  role: UserRole;
  /** Staff role when role is "admin"; null reads as management (rollout safety). */
  admin_role?: AdminRole | null;
  avatar_url: string | null;
  onesignal_player_id: string | null;
  stripe_customer_id: string | null;
  stripe_account_id: string | null;
  notification_preferences: {
    email: boolean;
    push: boolean;
    sms: boolean;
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
