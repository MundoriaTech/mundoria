import { logAdminAction } from "@/lib/admin/auth";
import { adminRolesOf, type AdminRole } from "@/types/auth";

/** Roles allowed to open safety alerts and sensitive incidents (ADM-17.01). */
export const SENSITIVE_CASE_ROLES: AdminRole[] = [
  "management",
  "support",
  "operations",
];

/** Incident categories that always require sensitive access. */
export const SENSITIVE_INCIDENT_CATEGORIES = [
  "injury",
  "theft",
  "customer_behaviour",
] as const;

export type SensitiveIncidentCategory =
  (typeof SENSITIVE_INCIDENT_CATEGORIES)[number];

const MEDIA_URL =
  /\/storage\/v1\/object\/public\/message-media\//;

export function canOpenSensitiveCase(
  profile: { admin_role?: unknown; admin_roles?: unknown } | null | undefined,
) {
  return adminRolesOf(profile).some((role) =>
    SENSITIVE_CASE_ROLES.includes(role),
  );
}

export function isSensitiveIncidentCategory(category: string | null | undefined) {
  return SENSITIVE_INCIDENT_CATEGORIES.includes(
    category as SensitiveIncidentCategory,
  );
}

export function isSensitiveIncident(row: {
  category?: string | null;
  riddor_required?: boolean | null;
  severity?: string | null;
}) {
  return (
    Boolean(row.riddor_required) ||
    isSensitiveIncidentCategory(row.category) ||
    row.severity === "urgent" ||
    row.severity === "emergency"
  );
}

/** All booking safety alerts are sensitive (person/property risk). */
export function isSensitiveSafetyAlert() {
  return true;
}

export function isSensitiveSupportCase(row: {
  category?: string | null;
  is_sensitive?: boolean | null;
}) {
  if (row.is_sensitive) return true;
  return row.category === "safety";
}

export function isMessageMediaUrl(url: string) {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      MEDIA_URL.test(parsed.pathname)
    );
  } catch {
    return MEDIA_URL.test(url);
  }
}

export async function logSensitiveCaseView(input: {
  adminId: string;
  category?: string | null;
  entityId: string;
  entityType: "support_case" | "safety_alert" | "cleaner_incident";
}) {
  await logAdminAction({
    action: "sensitive_case_view",
    adminId: input.adminId,
    entityId: input.entityId,
    entityType: input.entityType,
    metadata: {
      category: input.category ?? null,
      source: input.entityType,
    },
  }).catch(() => undefined);
}
