import { NextResponse } from "next/server";
import { z } from "zod";

import {
  APPROVAL_PERMISSIONS,
  decideApprovalRequest,
  getApprovalRequest,
  type ApprovalActionType,
} from "@/lib/admin/approvals";
import { requireAdmin } from "@/lib/admin/auth";
import { hasPermission } from "@/lib/admin/permissions";
import { adminRolesOf } from "@/types/auth";

const schema = z.object({
  decision: z.enum(["approved", "rejected"]),
  reason: z.string().trim().max(500).optional().or(z.literal("")),
});

/**
 * Approve or reject an approval request (ADM-24.01). The approver must
 * hold the underlying action's permission and can never be the requestor.
 * Approval executes the stored action before responding.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  }
  if (
    parsed.data.decision === "rejected" &&
    (parsed.data.reason ?? "").trim().length < 3
  ) {
    return NextResponse.json(
      { error: "Give a reason for rejecting." },
      { status: 400 },
    );
  }

  const approval = await getApprovalRequest(params.id);
  if (!approval) {
    return NextResponse.json({ error: "Approval request not found." }, { status: 404 });
  }
  const permission =
    APPROVAL_PERMISSIONS[approval.action_type as ApprovalActionType];
  if (!permission || !hasPermission(adminRolesOf(auth.profile), permission)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const decided = await decideApprovalRequest({
      approverId: auth.user.id,
      decision: parsed.data.decision,
      decisionReason: (parsed.data.reason ?? "").trim() || null,
      requestId: params.id,
    });
    return NextResponse.json({ request: decided, success: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unable to decide this request." },
      { status: 400 },
    );
  }
}
