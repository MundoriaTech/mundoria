import { logAdminAction } from "@/lib/admin/auth";
import {
  bookingEditSchema,
  EDIT_BOOKING_SELECT,
  planBookingEdit,
  type EditableBooking,
} from "@/lib/admin/booking-edit";
import {
  getHardDeleteEligibility,
  hardDeleteBlockMessage,
  hardDeleteUnusedUser,
} from "@/lib/admin/delete-user";
import { createAdminInvitation } from "@/lib/admin/invitations";
import type { AdminPermission } from "@/lib/admin/permissions";
import { applyBookingEdit } from "@/lib/bookings/apply-booking-edit";
import { ensureCaptureScheduled } from "@/lib/bookings/geofence";
import { evaluateBookingTransition } from "@/lib/bookings/transitions";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { alertAdmins } from "@/lib/notifications/admin";
import { writeOffBookingPayment } from "@/lib/payments/capture-recovery";
import { recordCleanerLedgerEntry } from "@/lib/payments/ledger";
import { refundBookingPayment } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { closeAccountInZoho } from "@/lib/zoho/sync-jobs";
import { ADMIN_ROLES, type AdminRole } from "@/types/auth";

/**
 * Two-person approval for high-risk actions (PRD ADM-24.01/24.02, D-07).
 *
 * An action route that hits its threshold creates a request instead of
 * executing. A second admin holding the action's permission approves or
 * rejects it; approval executes the stored action exactly once. The
 * requestor can never decide their own request, and requests expire
 * after 72 hours (the expiry set by the database default).
 */

export const APPROVAL_ACTION_TYPES = [
  "refund",
  "price_override",
  "manual_completion",
  "account_deletion",
  "admin_invite",
  "audit_export",
  "write_off",
  "clawback",
] as const;
export type ApprovalActionType = (typeof APPROVAL_ACTION_TYPES)[number];

/** Permission an approver must hold for each action type. */
export const APPROVAL_PERMISSIONS: Record<ApprovalActionType, AdminPermission> = {
  account_deletion: "team:manage",
  admin_invite: "team:manage",
  audit_export: "finance:view",
  clawback: "refunds:execute",
  manual_completion: "settings:write",
  price_override: "refunds:execute",
  refund: "refunds:execute",
  write_off: "refunds:execute",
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

export type ApprovalThresholds = {
  /** Manual completion needs approval above this booking value. */
  manual_completion_pence: number;
  /** Price overrides changing the charge by more than this need approval. */
  price_override_pence: number;
  /** Refunds above this need approval. */
  refund_pence: number;
};

/** Approval thresholds in pence from platform settings (D-07 defaults). */
export async function getApprovalThresholds(): Promise<ApprovalThresholds> {
  const { data } = await createAdminClient()
    .from("platform_settings")
    .select("approval_thresholds")
    .eq("id", true)
    .maybeSingle();
  const raw = (data?.approval_thresholds ?? {}) as Record<string, unknown>;
  const read = (key: string) =>
    typeof raw[key] === "number" && (raw[key] as number) >= 0
      ? Math.round(raw[key] as number)
      : 10000;
  return {
    manual_completion_pence: read("manual_completion_pence"),
    price_override_pence: read("price_override_pence"),
    refund_pence: read("refund_pence"),
  };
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
    approvalRequestId: requestId,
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
    // Failed executions stay visible in the audit trail (ADM-25.01).
    await logAdminAction({
      action: "approval_execution",
      adminId: approverId,
      approvalRequestId: requestId,
      entityId: request.entity_id,
      entityType: request.entity_type,
      metadata: { actionType: request.action_type, error: message },
      reason: request.reason,
      result: "failed",
    }).catch(() => undefined);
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
        approvalRequestId: request.id,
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
    case "price_override": {
      if (!request.entity_id) throw new Error("Price override request has no booking.");
      // Re-plan against the booking as it stands now: the stored edit is
      // what was requested, but prices and state may have moved since.
      const parsed = bookingEditSchema.safeParse({
        ...((request.payload?.input ?? {}) as Record<string, unknown>),
        preview: false,
      });
      if (!parsed.success) {
        throw new Error("The stored price change is no longer valid.");
      }
      const admin = createAdminClient();
      const { data: booking } = await admin
        .from("bookings")
        .select(EDIT_BOOKING_SELECT)
        .eq("id", request.entity_id)
        .maybeSingle();
      if (!booking) throw new Error("Booking not found.");
      const current = booking as unknown as EditableBooking;
      const result = await planBookingEdit(admin, current, parsed.data);
      if ("error" in result) throw new Error(result.error);
      if (!result.plan.changes.length) {
        throw new Error("This change has already been applied or no longer changes anything.");
      }
      const saved = await applyBookingEdit({
        actor: "admin",
        actorId: approverId,
        admin,
        booking: current,
        plan: result.plan,
        reason: `Approved price override: ${request.reason}`,
      });
      if ("error" in saved) throw new Error(saved.error);
      await logAdminAction({
        action: "edit_booking",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.entity_id,
        entityType: "booking",
        metadata: {
          approvalRequestId: request.id,
          changes: result.plan.changes,
          cleanerMustReconfirm: result.plan.cleanerMustReconfirm,
          newIntentId: saved.newIntentId,
          previousIntentId: saved.newIntentId ? current.stripe_payment_intent_id : null,
          requestedBy: request.requested_by,
        },
        reason: `Approved price override: ${request.reason}`,
      });
      return;
    }
    case "manual_completion": {
      if (!request.entity_id) throw new Error("Completion request has no booking.");
      const admin = createAdminClient();
      const { data: booking } = await admin
        .from("bookings")
        .select(
          "id,status,payment_status,actual_start_time,actual_end_time,arrived_at,checkin_verified,cleaner_id,scheduled_date,scheduled_start_time,stripe_payment_method_id",
        )
        .eq("id", request.entity_id)
        .maybeSingle();
      if (!booking) throw new Error("Booking not found.");
      // The two-person approval stands in for the missing start evidence —
      // that is the point of a manual completion — so the start is treated
      // as recorded here. Move legality still applies exactly as it does
      // for a direct completion.
      const evaluation = evaluateBookingTransition(
        {
          ...booking,
          actual_start_time:
            (booking.actual_start_time as string | null) ??
            new Date().toISOString(),
          status: booking.status as string,
        },
        "completed",
      );
      if (evaluation.kind === "illegal") {
        throw new Error(evaluation.message);
      }
      if (evaluation.kind === "guarded") {
        throw new Error(evaluation.failures.join(" "));
      }
      const finishedAt = new Date().toISOString();
      const { error } = await admin
        .from("bookings")
        .update({
          actual_end_time: (booking.actual_end_time as string | null) ?? finishedAt,
          cleaner_marked_complete_at: finishedAt,
          status: "completed",
        })
        .eq("id", request.entity_id);
      if (error) throw new Error(error.message);
      await ensureCaptureScheduled(
        request.entity_id,
        (booking.payment_status as string | null) ?? undefined,
      );
      await logAdminAction({
        action: "status",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.entity_id,
        entityType: "booking",
        metadata: {
          approvalRequestId: request.id,
          requestedBy: request.requested_by,
          status: "completed",
        },
        reason: `Approved manual completion: ${request.reason}`,
      });
      return;
    }
    case "account_deletion": {
      if (!request.entity_id) throw new Error("Deletion request has no account.");
      // Eligibility is re-checked at execution: the account may have
      // gained history since the request was made.
      const eligibility = await getHardDeleteEligibility({
        actorAdminId: approverId,
        userId: request.entity_id,
      });
      if (!eligibility.allowed) {
        throw new Error(
          eligibility.blockReason
            ? hardDeleteBlockMessage(eligibility.blockReason)
            : "This account cannot be deleted.",
        );
      }
      await hardDeleteUnusedUser(request.entity_id);
      await logAdminAction({
        action: "user_hard_deleted",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.entity_id,
        entityType: "profile",
        metadata: {
          approvalRequestId: request.id,
          email: eligibility.email,
          full_name: eligibility.fullName,
          requestedBy: request.requested_by,
          role: eligibility.role,
        },
        reason: `Approved account deletion: ${request.reason}`,
      });
      await closeAccountInZoho({
        email: eligibility.email,
        fullName: eligibility.fullName,
        reason: request.reason,
        role: eligibility.role,
      });
      return;
    }
    case "admin_invite": {
      const payload = request.payload ?? {};
      const email = typeof payload.email === "string" ? payload.email : "";
      if (!email) throw new Error("Invitation request has no email.");
      const roles = (
        Array.isArray(payload.roles) ? payload.roles : []
      ).filter((role): role is AdminRole =>
        (ADMIN_ROLES as readonly string[]).includes(role as string),
      );
      const { emailSent, invitation } = await createAdminInvitation({
        email,
        fullName: typeof payload.fullName === "string" ? payload.fullName : null,
        invitedBy:
          typeof payload.invitedBy === "string" ? payload.invitedBy : approverId,
        invitedByName:
          typeof payload.invitedByName === "string" ? payload.invitedByName : null,
        roles: roles.length ? roles : ["operations"],
      });
      await logAdminAction({
        action: "admin_invitation_created",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: invitation.id,
        entityType: "admin_invitation",
        metadata: {
          adminRoles: roles.length ? roles : ["operations"],
          approvalRequestId: request.id,
          email,
          emailSent,
          requestedBy: request.requested_by,
        },
        reason: `Approved admin invitation: ${request.reason}`,
      });
      return;
    }
    case "audit_export": {
      // Approval is the grant: the requestor downloads the file from the
      // audit page afterwards, and the export endpoint consumes this
      // request when it serves the file (ADM-25.02).
      if (!request.payload?.filters) {
        throw new Error("Export request is missing its filters.");
      }
      await logAdminAction({
        action: "audit_export_granted",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.id,
        entityType: "approval_request",
        metadata: {
          requestedBy: request.requested_by,
          rowCount:
            typeof request.payload.rowCount === "number" ? request.payload.rowCount : null,
        },
        reason: `Approved audit export: ${request.reason}`,
      });
      return;
    }
    case "write_off": {
      if (!request.entity_id) throw new Error("Write-off request has no booking.");
      const result = await writeOffBookingPayment({
        actorId: approverId,
        bookingId: request.entity_id,
        reason: request.reason,
      });
      await logAdminAction({
        action: "write_off",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.entity_id,
        entityType: "booking",
        metadata: {
          amountPence: result.amountPence,
          approvalRequestId: request.id,
          requestedBy: request.requested_by,
        },
        reason: `Approved write-off: ${request.reason}`,
      });
      return;
    }
    case "clawback": {
      if (!request.entity_id) throw new Error("Clawback request has no booking.");
      const cleanerId =
        typeof request.payload?.cleanerId === "string"
          ? request.payload.cleanerId
          : null;
      const amountPence =
        typeof request.amount_pence === "number"
          ? request.amount_pence
          : typeof request.payload?.amountPence === "number"
            ? request.payload.amountPence
            : null;
      if (!cleanerId || !amountPence || amountPence <= 0) {
        throw new Error("Clawback request is missing cleaner or amount.");
      }
      const entryType =
        request.payload?.entryType === "manual_debit"
          ? "manual_debit"
          : "dispute_deduct";
      const disputeId =
        typeof request.payload?.disputeId === "string"
          ? request.payload.disputeId
          : "manual";
      await recordCleanerLedgerEntry({
        amountPence: -amountPence,
        bookingId: request.entity_id,
        cleanerId,
        createdBy: approverId,
        entryType,
        idempotencyKey: `clawback_approval:${request.id}`,
        reason: request.reason,
        metadata: { approvalRequestId: request.id, disputeId },
      });
      await logAdminAction({
        action: "clawback",
        adminId: approverId,
        approvalRequestId: request.id,
        entityId: request.entity_id,
        entityType: "booking",
        metadata: {
          amountPence,
          approvalRequestId: request.id,
          cleanerId,
          disputeId,
          requestedBy: request.requested_by,
        },
        reason: `Approved clawback: ${request.reason}`,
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
      ? `£${(request.amount_pence / 100).toFixed(2)}`
      : null;
  switch (request.action_type) {
    case "refund":
      return `Refund of ${amount ?? "an amount"} on a booking.`;
    case "price_override":
      return `Price override changing a booking's charge by ${amount ?? "an amount"}.`;
    case "manual_completion":
      return `Manually complete a booking${amount ? ` worth ${amount}` : ""}.`;
    case "account_deletion":
      return "Permanently delete an unused account.";
    case "admin_invite":
      return "Invite a new admin to the platform.";
    case "audit_export": {
      const rows =
        typeof request.payload?.rowCount === "number" ? request.payload.rowCount : null;
      return `Bulk audit export${rows != null ? ` of ${rows.toLocaleString("en-GB")} entries` : ""}.`;
    }
    case "write_off":
      return `Write off ${amount ?? "an outstanding charge"} on a booking.`;
    case "clawback":
      return `Claw back ${amount ?? "an amount"} from a cleaner's payout.`;
    default:
      return amount ? `${request.action_type} of ${amount}.` : `${request.action_type}.`;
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
