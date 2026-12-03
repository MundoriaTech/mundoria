import crypto from "crypto";

import * as Sentry from "@sentry/nextjs";

import { sendBrandedEmail } from "@/lib/email/send-email";
import { createAdminClient } from "@/lib/supabase/admin";
import { ADMIN_ROLES, ADMIN_ROLE_LABELS, type AdminRole } from "@/types/auth";

export type AdminInvitationRow = {
  admin_role: string;
  admin_roles: string[] | null;
  created_at: string;
  email: string;
  expires_at: string;
  full_name: string | null;
  id: string;
  status: string;
};

/**
 * Create an admin invitation and email the invite link (ADM-24.02).
 *
 * Shared by the immediate path and the approval executor: an invitation
 * is only ever created here, so an approved invite behaves exactly like
 * one sent directly. Throws when the email already belongs to an admin
 * or the invitation cannot be stored.
 */
export async function createAdminInvitation({
  email,
  fullName,
  invitedBy,
  invitedByName,
  roles,
}: {
  email: string;
  fullName: string | null;
  invitedBy: string;
  invitedByName: string | null;
  roles: AdminRole[];
}): Promise<{
  emailSent: boolean;
  invitation: AdminInvitationRow;
  invitationUrl: string;
}> {
  const admin = createAdminClient();
  const grantedRoles = ADMIN_ROLES.filter((role) => roles.includes(role));
  const finalRoles = grantedRoles.length ? grantedRoles : (["operations"] as AdminRole[]);

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id, role")
    .ilike("email", email)
    .maybeSingle();
  if (existingProfile?.role === "admin") {
    throw new Error("This user is already an admin.");
  }

  await admin
    .from("admin_invitations")
    .update({ revoked_at: new Date().toISOString(), status: "revoked" })
    .eq("email", email)
    .eq("status", "pending");

  const token = crypto.randomBytes(32).toString("base64url");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: invitation, error } = await admin
    .from("admin_invitations")
    .insert({
      admin_role: finalRoles[0],
      admin_roles: finalRoles,
      email,
      expires_at: expiresAt,
      full_name: fullName,
      invited_by: invitedBy,
      token_hash: tokenHash,
    })
    .select("id, email, full_name, admin_role, admin_roles, status, expires_at, created_at")
    .single();

  if (error || !invitation) {
    throw new Error(error?.message ?? "Unable to create admin invitation");
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk";
  const invitationUrl = `${appUrl}/admin-invite?token=${encodeURIComponent(token)}`;
  let emailSent = false;
  try {
    emailSent = await sendBrandedEmail({
      data: {
        actionUrl: invitationUrl,
        appUrl,
        email,
        expiresAt,
        firstName: fullName?.split(" ")[0],
        fullName,
        invitedBy: invitedByName,
        rolesLabel: finalRoles.map((role) => ADMIN_ROLE_LABELS[role]).join(", "),
      },
      template: "auth.admin_invitation",
      to: email,
    });
  } catch (emailError) {
    Sentry.captureException(emailError);
  }

  return {
    emailSent,
    invitation: invitation as AdminInvitationRow,
    invitationUrl,
  };
}
