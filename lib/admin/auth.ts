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

export async function logAdminAction({
  action,
  adminId,
  entityId,
  entityType,
  metadata,
  reason,
}: {
  action: string;
  adminId: string;
  entityId?: string | null;
  entityType: string;
  metadata?: Record<string, unknown>;
  reason?: string | null;
}) {
  return createAdminClient().from("admin_action_logs").insert({
    action,
    admin_id: adminId,
    entity_id: entityId ?? null,
    entity_type: entityType,
    metadata: metadata ?? {},
    reason: reason ?? null,
  });
}
