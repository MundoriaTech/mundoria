import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction } from "@/lib/admin/auth";
import { createAdminInvitation } from "@/lib/admin/invitations";
import { requirePermission } from "@/lib/admin/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { ADMIN_ROLES } from "@/types/auth";

const invitationSchema = z.object({
  /** Legacy single role; prefer admin_roles. */
  admin_role: z.enum(ADMIN_ROLES).optional(),
  admin_roles: z
    .array(z.enum(ADMIN_ROLES))
    .min(1)
    .max(ADMIN_ROLES.length)
    .optional(),
  email: z.string().email(),
  full_name: z.string().trim().max(120).optional().or(z.literal("")),
});

/**
 * Inviting an admin creates the invitation and emails the link immediately.
 * A second manager is not required — team:manage is enough.
 */
export async function POST(request: Request) {
  const auth = await requirePermission("team:manage");

  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = invitationSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid invitation" },
      { status: 400 },
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const fullName = parsed.data.full_name?.trim() || null;
  const requestedRoles =
    parsed.data.admin_roles ??
    (parsed.data.admin_role ? [parsed.data.admin_role] : ["operations"]);
  const grantedRoles = ADMIN_ROLES.filter((role) =>
    requestedRoles.includes(role),
  );

  const admin = createAdminClient();
  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id, role")
    .ilike("email", email)
    .maybeSingle();

  if (existingProfile?.role === "admin") {
    return NextResponse.json(
      { error: "This user is already an admin." },
      { status: 409 },
    );
  }

  // Drop any leftover dual-approval queue entry for this email so it cannot
  // block a fresh invite or confuse the Approvals page.
  await admin
    .from("approval_requests")
    .update({
      decided_at: new Date().toISOString(),
      decided_by: auth.user.id,
      decision_reason: "Admin invites no longer need second approval.",
      status: "rejected",
    })
    .eq("action_type", "admin_invite")
    .eq("status", "pending")
    .filter("payload->>email", "eq", email);

  try {
    const { emailSent, invitation, invitationUrl } = await createAdminInvitation({
      email,
      fullName,
      invitedBy: auth.user.id,
      invitedByName: auth.profile.full_name ?? null,
      roles: grantedRoles.length ? grantedRoles : ["operations"],
    });

    await logAdminAction({
      action: "admin_invitation_created",
      adminId: auth.user.id,
      entityId: invitation.id,
      entityType: "admin_invitation",
      metadata: {
        adminRoles: grantedRoles.length ? grantedRoles : ["operations"],
        email,
        emailSent,
      },
      reason: `Invite ${email} as ${(grantedRoles.length ? grantedRoles : ["operations"]).join(", ")}`,
    });

    return NextResponse.json({ emailSent, invitation, invitationUrl });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Unable to send invitation.",
      },
      { status: 400 },
    );
  }
}
