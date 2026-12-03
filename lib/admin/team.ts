import { createClient } from "@supabase/supabase-js";

import { logAdminAction } from "@/lib/admin/auth";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminRolesOf } from "@/types/auth";

/**
 * Admin account lifecycle (ADM-23.02): deactivation, reactivation and
 * session revocation.
 *
 * Deactivation is a lockout, not a deletion: the profile keeps its audit
 * history, but `deactivated_at` makes requireAdmin reject every API call
 * immediately, the auth user is banned so they cannot sign back in, and
 * their live sessions are revoked. Their open action items move to the
 * manager doing the deactivation, and approval requests they were still
 * waiting on are expired so nothing executes in a leaver's name.
 */

type AdminProfileRow = {
  admin_role: string | null;
  admin_roles: string[] | null;
  deactivated_at: string | null;
  email: string | null;
  full_name: string | null;
  id: string;
  role: string | null;
};

async function loadAdminProfile(targetId: string): Promise<AdminProfileRow> {
  const { data } = await createAdminClient()
    .from("profiles")
    .select("id, full_name, email, role, admin_role, admin_roles, deactivated_at")
    .eq("id", targetId)
    .maybeSingle();
  if (!data || data.role !== "admin") {
    throw new Error("Admin not found.");
  }
  return data as AdminProfileRow;
}

/**
 * Terminate every live GoTrue session for a user (sign out everywhere).
 *
 * GoTrue has no "revoke another user's sessions" admin endpoint on this
 * project, so this mints a one-time session for the user and immediately
 * signs it out with global scope, which ends every session they have.
 * The minted session never leaves the server and is revoked with the
 * rest. Best effort: returns whether the global sign-out succeeded.
 */
export async function revokeAdminSessions(userId: string): Promise<boolean> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return false;
  try {
    const admin = createAdminClient();
    const { data: userData } = await admin.auth.admin.getUserById(userId);
    const email = userData?.user?.email;
    if (!email) return false;
    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      email,
      type: "magiclink",
    });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) return false;
    const anon = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: verified, error: verifyError } = await anon.auth.verifyOtp({
      token_hash: tokenHash,
      type: "magiclink",
    });
    const jwt = verified?.session?.access_token;
    if (verifyError || !jwt) return false;
    const { error: signOutError } = await admin.auth.admin.signOut(jwt, "global");
    return !signOutError;
  } catch {
    return false;
  }
}

export async function deactivateAdmin({
  actorId,
  reason,
  targetId,
}: {
  actorId: string;
  reason: string;
  targetId: string;
}): Promise<{ expiredApprovals: number; reassignedActionItems: number }> {
  if (actorId === targetId) {
    throw new Error("You can't deactivate yourself — ask another manager.");
  }
  const admin = createAdminClient();
  const target = await loadAdminProfile(targetId);
  if (target.deactivated_at) {
    throw new Error("This admin is already deactivated.");
  }

  // The platform must always keep at least one active management admin.
  if (adminRolesOf(target).includes("management")) {
    const { data: admins } = await admin
      .from("profiles")
      .select("admin_role, admin_roles, deactivated_at")
      .eq("role", "admin");
    const activeManagers = (admins ?? []).filter(
      (row) =>
        !row.deactivated_at && adminRolesOf(row).includes("management"),
    ).length;
    if (activeManagers <= 1) {
      throw new Error(
        "There has to be at least one active management admin. Give another admin the management role first.",
      );
    }
  }

  const { error } = await admin
    .from("profiles")
    .update({
      deactivated_at: new Date().toISOString(),
      deactivated_by: actorId,
    })
    .eq("id", targetId);
  if (error) throw new Error(error.message);

  // Second layer: kill live sessions, then block sign-in. (Session
  // revocation mints a one-time token, which a ban would refuse.)
  const sessionsRevoked = await revokeAdminSessions(targetId);
  await admin.auth.admin
    .updateUserById(targetId, { ban_duration: "876000h" })
    .catch(() => undefined);

  // Hand the leaver's open work to the manager doing this, and expire any
  // approval requests still waiting in their name.
  const { data: movedItems } = await admin
    .from("action_items")
    .update({ owner_id: actorId })
    .eq("owner_id", targetId)
    .in("status", ["open", "acknowledged"])
    .select("id");
  const { data: expiredRequests } = await admin
    .from("approval_requests")
    .update({ status: "expired" })
    .eq("requested_by", targetId)
    .eq("status", "pending")
    .select("id");

  await logAdminAction({
    action: "admin_deactivated",
    adminId: actorId,
    entityId: targetId,
    entityType: "admin",
    metadata: {
      email: target.email,
      expiredApprovals: expiredRequests?.length ?? 0,
      reassignedActionItems: movedItems?.length ?? 0,
      sessionsRevoked,
    },
    reason,
  });
  await alertAdmins(
    "admin_deactivated",
    "An admin account was deactivated",
    `${target.full_name ?? target.email ?? "An admin"} can no longer sign in to the admin portal. Reason: ${reason}`,
    {},
  ).catch(() => undefined);

  return {
    expiredApprovals: expiredRequests?.length ?? 0,
    reassignedActionItems: movedItems?.length ?? 0,
  };
}

export async function reactivateAdmin({
  actorId,
  targetId,
}: {
  actorId: string;
  targetId: string;
}): Promise<void> {
  const admin = createAdminClient();
  const target = await loadAdminProfile(targetId);
  if (!target.deactivated_at) {
    throw new Error("This admin is not deactivated.");
  }
  const { error } = await admin
    .from("profiles")
    .update({ deactivated_at: null, deactivated_by: null })
    .eq("id", targetId);
  if (error) throw new Error(error.message);
  await admin.auth.admin
    .updateUserById(targetId, { ban_duration: "none" })
    .catch(() => undefined);
  await logAdminAction({
    action: "admin_reactivated",
    adminId: actorId,
    entityId: targetId,
    entityType: "admin",
    metadata: { email: target.email },
    reason: `${target.full_name ?? "Admin"} can sign in again`,
  });
}
