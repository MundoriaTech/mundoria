import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { cookies } from "next/headers";

import { createAdminClient } from "@/lib/supabase/admin";

export async function requireAdmin() {
  const sessionClient = createRouteHandlerClient({ cookies });
  const {
    data: { user },
  } = await sessionClient.auth.getUser();

  if (!user) {
    return null;
  }

  // An admin session must have passed the authenticator-app check.
  const { data: assurance } = await sessionClient.auth.mfa.getAuthenticatorAssuranceLevel();
  if (assurance?.currentLevel !== "aal2") {
    return null;
  }

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("id, full_name, email, role, admin_role, admin_roles, deactivated_at")
    .eq("id", user.id)
    .single();

  if (profile?.role !== "admin") {
    return null;
  }

  // Deactivated admins (ADM-23.02) are locked out on their next API call,
  // even with a live session token.
  if (profile.deactivated_at) {
    return null;
  }

  return { admin, profile, user };
}

export type AuditSource = "api" | "cron" | "system" | "ui";

/**
 * Strip secrets and excess personal data from audit metadata (ADM-25.01).
 * Anything under a key that smells like a credential is redacted at any
 * depth, so a careless caller cannot write secrets into an append-only
 * table that can never be cleaned up afterwards.
 */
const SENSITIVE_KEY = /pass(word)?|token|secret|card|cvc|cvv|iban|sort_?code|account_?number|api[_-]?key|authorization/i;

export function redactAuditMetadata(
  value: unknown,
  depth = 0,
): unknown {
  if (depth > 4) return "[truncated]";
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactAuditMetadata(item, depth + 1));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key)
        ? "[redacted]"
        : redactAuditMetadata(item, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 500) {
    return `${value.slice(0, 500)}…`;
  }
  return value;
}

/**
 * Append one entry to the audit trail (ADM-25.01). The table is
 * append-only at the database, so write carefully: metadata is redacted
 * before it lands. `adminId` is null for system/cron actors.
 */
export async function logAdminAction({
  action,
  adminId,
  approvalRequestId,
  entityId,
  entityType,
  metadata,
  reason,
  result,
  source,
}: {
  action: string;
  adminId: string | null;
  approvalRequestId?: string | null;
  entityId?: string | null;
  entityType: string;
  metadata?: Record<string, unknown>;
  reason?: string | null;
  result?: "failed" | "success";
  source?: AuditSource;
}) {
  return createAdminClient().from("admin_action_logs").insert({
    action,
    admin_id: adminId,
    approval_request_id: approvalRequestId ?? null,
    entity_id: entityId ?? null,
    entity_type: entityType,
    metadata: redactAuditMetadata(metadata ?? {}) as Record<string, unknown>,
    reason: reason ?? null,
    result: result ?? "success",
    source: source ?? "api",
  });
}
