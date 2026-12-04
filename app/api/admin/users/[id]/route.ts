import { NextResponse } from "next/server";
import { z } from "zod";

import { createApprovalRequest } from "@/lib/admin/approvals";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  getHardDeleteEligibility,
  hardDeleteBlockMessage,
} from "@/lib/admin/delete-user";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

/** GET eligibility for hard-delete of a spam/unused account. */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const eligibility = await getHardDeleteEligibility({
    actorAdminId: auth.user.id,
    userId: params.id,
  });

  return NextResponse.json({
    allowed: eligibility.allowed,
    blockReason: eligibility.blockReason,
    message: eligibility.blockReason
      ? hardDeleteBlockMessage(eligibility.blockReason)
      : null,
    email: eligibility.email,
    fullName: eligibility.fullName,
    role: eligibility.role,
  });
}

/**
 * Hard-delete only when the account has no booking/payment/dispute history.
 * Admins and accounts with ops history are refused. Deletion is permanent,
 * so it always passes through the approval engine (ADM-24.02): this route
 * stores a request and a second manager's approval performs the deletion.
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: unknown = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          "Add a short note (at least 3 characters) explaining why.",
      },
      { status: 400 },
    );
  }

  const eligibility = await getHardDeleteEligibility({
    actorAdminId: auth.user.id,
    userId: params.id,
  });

  if (!eligibility.allowed) {
    return NextResponse.json(
      {
        error: eligibility.blockReason
          ? hardDeleteBlockMessage(eligibility.blockReason)
          : "This account cannot be deleted.",
      },
      { status: 400 },
    );
  }

  const { data: open } = await auth.admin
    .from("approval_requests")
    .select("id")
    .eq("action_type", "account_deletion")
    .eq("entity_id", params.id)
    .eq("status", "pending")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (open) {
    return NextResponse.json(
      { error: "A deletion for this account is already waiting for approval." },
      { status: 409 },
    );
  }

  const approval = await createApprovalRequest({
    actionType: "account_deletion",
    amountPence: null,
    entityId: params.id,
    entityType: "profile",
    payload: {
      email: eligibility.email,
      fullName: eligibility.fullName,
      role: eligibility.role,
    },
    reason: parsed.data.reason,
    requestedBy: auth.user.id,
  });

  await logAdminAction({
    action: "approval_requested",
    adminId: auth.user.id,
    approvalRequestId: approval.id,
    entityId: approval.id,
    entityType: "approval_request",
    metadata: {
      actionType: "account_deletion",
      email: eligibility.email,
      targetUserId: params.id,
    },
    reason: parsed.data.reason,
  });

  return NextResponse.json(
    { approval_request_id: approval.id, status: "pending_approval" },
    { status: 202 },
  );
}
