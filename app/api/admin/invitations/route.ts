import { NextResponse } from "next/server";
import { z } from "zod";

import { createApprovalRequest } from "@/lib/admin/approvals";
import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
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
 * Inviting an admin grants platform access, so it always passes through
 * the approval engine (ADM-24.02): this route stores a request, and the
 * invitation is only created when a second manager approves it.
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

  const { data: existingProfile } = await auth.admin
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

  const { data: open } = await auth.admin
    .from("approval_requests")
    .select("id")
    .eq("action_type", "admin_invite")
    .eq("status", "pending")
    .filter("payload->>email", "eq", email)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (open) {
    return NextResponse.json(
      { error: "An invitation for this email is already waiting for approval." },
      { status: 409 },
    );
  }

  const approval = await createApprovalRequest({
    actionType: "admin_invite",
    amountPence: null,
    entityId: null,
    entityType: "admin_invitation",
    payload: {
      email,
      fullName,
      invitedBy: auth.user.id,
      invitedByName: auth.profile.full_name ?? null,
      roles: grantedRoles,
    },
    reason: `Invite ${email} as ${grantedRoles.join(", ")}`,
    requestedBy: auth.user.id,
  });

  await logAdminAction({
    action: "approval_requested",
    adminId: auth.user.id,
    approvalRequestId: approval.id,
    entityId: approval.id,
    entityType: "approval_request",
    metadata: { actionType: "admin_invite", adminRoles: grantedRoles, email },
    reason: approval.reason,
  });

  return NextResponse.json(
    { approval_request_id: approval.id, status: "pending_approval" },
    { status: 202 },
  );
}
