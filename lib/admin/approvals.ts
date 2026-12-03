import { logAdminAction } from "@/lib/admin/auth";
import type { AdminPermission } from "@/lib/admin/permissions";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { alertAdmins } from "@/lib/notifications/admin";
import { refundBookingPayment } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Two-person approval for high-risk actions (PRD ADM-24.01, D-07).
 *
 * An action route that hits its threshold creates a request instead of
 * executing. A second admin holding the action's permission approves or
 * rejects it; approval executes the stored action exactly once. The
 * requestor can never decide their own request, and requests expire
 * after 72 hours (the expiry set by the database default).
 */

export const APPROVAL_ACTION_TYPES = ["refund"] as const;
export type ApprovalActionType = (typeof APPROVAL_ACTION_TYPES)[number];

/** Permission an approver must hold for each action type. */
export const APPROVAL_PERMISSIONS: Record<ApprovalActionType, AdminPermission> = {
  refund: "refunds:execute",
};

export type ApprovalRequest = {
  action_type: string;
  amount_pence: number | null;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  decision_reason: string | null;
  entity_id: string | null;
  entity_type: string;
  executed_at: string | null;
  execution_error: string | null;
  expires_at: string;
  id: string;
  payload: Record<string, unknown>;
  reason: string;
  requested_by: string;
  status: string;
};

const REQUEST_SELECT =
  "id,action_type,entity_type,entity_id,payload,amount_pence,reason,status,requested_by,decided_by,decision_reason,created_at,decided_at,executed_at,execution_error,expires_at";

/** Approval thresholds in pence from platform settings (D-07 defaults). */
export async function getApprovalThresholds(): Promise<{ refund_pence: number }> {
  const { data } = await createAdminClient()
    .from("platform_settings")
    .select("approval_thresholds")
    .eq("id", true)
    .maybeSingle();
  const raw = (data?.approval_thresholds ?? {}) as { refund_pence?: unknown };
  const refundPence =
    typeof raw.refund_pence === "number" && raw.refund_pence >= 0
      ? Math.round(raw.refund_pence)
      : 10000;
  return { refund_pence: refundPence };
}

export async function createApprovalRequest({
  actionType,
  amountPence,
  entityId,
  entityType,
  payload,
  reason,
  requestedBy,
}: {
  actionType: ApprovalActionType;
  amountPence: number | null;
  entityId: string | null;
  entityType: string;
  payload: Record<string, unknown>;
  reason: string;
  requestedBy: string;
}): Promise<ApprovalRequest> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("approval_requests")
    .insert({
      action_type: actionType,
      amount_pence: amountPence,
      entity_id: entityId,
      entity_type: entityType,
      payload,
      reason,
      requested_by: requestedBy,
    })
    .select(REQUEST_SELECT)
    .single();
  if (error || !data) {
    throw new Error(error?.message ?? "Unable to create the approval request.");
  }
  const request = data as ApprovalRequest;
  await alertAdmins(
    "approval_requested",
    "An approval is waiting",
    `${describeRequest(request)} It needs a second admin to approve or reject it.`,
    {
      approvalRequestId: request.id,
      approvalUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/approvals`,
    },
  ).catch(() => undefined);
  return request;
}

export async function getApprovalRequest(
  requestId: string,
): Promise<ApprovalRequest | null> {
  const { data } = await createAdminClient()
    .from("approval_requests")
    .select(REQUEST_SELECT)
    .eq("id", requestId)
    .maybeSingle();
  return (data as ApprovalRequest | null) ?? null;
}

/** Pending queue plus recent decisions, for the approvals page. */
export async function listApprovalRequests() {
  const admin = createAdminClient();
  const [{ data: pending }, { data: recent }] = await Promise.all([
    admin
      .from("approval_requests")
      .select(REQUEST_SELECT)
      .eq("status", "pending")
      .gt("expires_at", new Date().toISOString())
      .order("created_at", { ascending: true }),
    admin
      .from("approval_requests")
      .select(REQUEST_SELECT)
      .neq("status", "pending")
      .order("decided_at", { ascending: false })
      .limit(20),
  ]);
  return {
    pending: (pending ?? []) as ApprovalRequest[],
    recent: (recent ?? []) as ApprovalRequest[],
  };
}

/**
 * Decide a request. Throws a plain-language error when the request can no
 * longer be decided. Approval executes the action before returning, so the
 * caller sees execution_failed (with the reason) rather than a false ok.
 */
export async function decideApprovalRequest({
  approverId,
  decision,
  decisionReason,
  requestId,
}: {
  approverId: string;
  decision: "approved" | "rejected";
  decisionReason: string | null;
  requestId: string;
}): Promise<ApprovalRequest> {
  const admin = createAdminClient();
  const request = await getApprovalRequest(requestId);
  if (!request) throw new Error("Approval request not found.");
  if (request.status !== "pending") {
    throw new Error("This request has already been decided.");
  }
  if (new Date(request.expires_at).getTime() <= Date.now()) {
    await admin
      .from("approval_requests")
      .update({ status: "expired" })
      .eq("id", requestId)
      .eq("status", "pending");
    throw new Error("This request has expired. Ask for a new one.");
  }
  if (request.requested_by === approverId) {
    throw new Error("You can't decide your own request.");
  }

  // Claim the decision atomically: only one decider can win.
  const { data: claimed } = await admin
    .from("approval_requests")
    .update({
      decided_at: new Date().toISOString(),
      decided_by: approverId,
      decision_reason: decisionReason,
      status: decision,
    })
    .eq("id", requestId)
    .eq("status", "pending")
    .select(REQUEST_SELECT)
    .maybeSingle();
  if (!claimed) throw new Error("This request has already been decided.");
  const decided = claimed as ApprovalRequest;

  await logAdminAction({
    action: "approval_decided",
    adminId: approverId,
    entityId: requestId,
    entityType: "approval_request",
    metadata: {
      actionType: request.action_type,
      amountPence: request.amount_pence,
      decision,
      entityId: request.entity_id,
      requestedBy: request.requested_by,
    },
    reason: decisionReason ?? request.reason,
  });

  if (decision === "rejected") {
    await notifyRequestor(decided, "rejected", decisionReason).catch(() => undefined);
    return decided;
  }

  try {
    await executeApproval(decided, approverId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Execution failed.";
    const { data: failed } = await admin
      .from("approval_requests")
      .update({ execution_error: message, status: "execution_failed" })
      .eq("id", requestId)
      .select(REQUEST_SELECT)
      .maybeSingle();
    await notifyRequestor(decided, "execution_failed", message).catch(() => undefined);
    return (failed as ApprovalRequest | null) ?? { ...decided, execution_error: message, status: "execution_failed" };
  }

  const { data: executed } = await admin
    .from("approval_requests")
    .update({ executed_at: new Date().toISOString(), status: "executed" })
    .eq("id", requestId)
    .select(REQUEST_SELECT)
    .maybeSingle();
  await notifyRequestor(decided, "executed", decisionReason).catch(() => undefined);
  return (executed as ApprovalRequest | null) ?? decided;
}

/** Run the stored action. Called once, only after approval. */
async function executeApproval(request: ApprovalRequest, approverId: string) {
  switch (request.action_type) {
    case "refund": {
      if (!request.entity_id) throw new Error("Refund request has no booking.");
      const amount =
        typeof request.payload?.amount === "number" ? request.payload.amount : undefined;
      const paymentIntentId = await refundBookingPayment(request.entity_id, amount);
      await logAdminAction({
        action: "refund",
        adminId: approverId,
        entityId: request.entity_id,
        entityType: "booking",
        metadata: {
          amount: amount ?? null,
          approvalRequestId: request.id,
          paymentIntentId,
          requestedBy: request.requested_by,
        },
        reason: `Approved refund: ${request.reason}`,
      });
      return;
    }
    default:
      throw new Error(`No executor for action "${request.action_type}".`);
  }
}

/** Short human summary used in alerts, the queue and emails. */
export function describeRequest(request: ApprovalRequest): string {
  const amount =
    request.amount_pence != null
      ? ` of £${(request.amount_pence / 100).toFixed(2)}`
      : "";
  switch (request.action_type) {
    case "refund":
      return `Refund${amount} on a booking.`;
    default:
      return `${request.action_type}${amount}.`;
  }
}

async function notifyRequestor(
  request: ApprovalRequest,
  outcome: "executed" | "execution_failed" | "rejected",
  detail: string | null,
) {
  const admin = createAdminClient();
  const { data: requestor } = await admin
    .from("profiles")
    .select("email, full_name")
    .eq("id", request.requested_by)
    .maybeSingle();
  if (!requestor?.email) return;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.mundoria.co.uk";
  const summary = describeRequest(request);
  const body =
    outcome === "executed"
      ? `Your request was approved and done: ${summary} ${detail ? `Approver note: ${detail}` : ""}`
      : outcome === "rejected"
        ? `Your request was rejected: ${summary} ${detail ? `Reason: ${detail}` : ""}`
        : `Your request was approved but couldn't be completed: ${summary} ${detail ?? ""} Please check with finance.`;
  await sendBrandedEmail({
    data: {
      actionLabel: "Open approvals",
      actionUrl: `${appUrl}/admin/approvals`,
      body,
      subject: `Mundoria approval ${outcome === "executed" ? "completed" : outcome === "rejected" ? "rejected" : "needs attention"}`,
      title:
        outcome === "executed"
          ? "Your approval request was completed"
          : outcome === "rejected"
            ? "Your approval request was rejected"
            : "An approved request couldn't be completed",
    },
    template: "system.generic",
    to: requestor.email as string,
  });
}
