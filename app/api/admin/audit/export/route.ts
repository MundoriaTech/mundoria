import { NextResponse } from "next/server";

import { createApprovalRequest } from "@/lib/admin/approvals";
import {
  auditFiltersKey,
  auditRowsToCsv,
  BULK_EXPORT_ROWS,
  countAuditLogs,
  EXPORT_ROW_CAP,
  parseAuditFilters,
  queryAuditLogs,
} from "@/lib/admin/audit";
import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";

// Cookie/session auth must not run at build time (Vercel preview has no
// Supabase env during static generation of GET routes).
export const dynamic = "force-dynamic";

/**
 * Audit trail CSV export (ADM-25.02). Finance and management only.
 * Small exports download immediately; bulk exports (over the row
 * threshold) need an approved audit_export request for the exact same
 * filters, which the download then consumes (ADM-24.02).
 */
export async function GET(request: Request) {
  const auth = await requirePermission("finance:view");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { searchParams } = new URL(request.url);
  const filters = parseAuditFilters(searchParams);
  const key = auditFiltersKey(filters);
  const count = await countAuditLogs(filters);

  if (count > BULK_EXPORT_ROWS) {
    const { data: grants } = await auth.admin
      .from("approval_requests")
      .select("id, payload")
      .eq("action_type", "audit_export")
      .eq("status", "executed")
      .eq("requested_by", auth.user.id)
      .filter("payload->>key", "eq", key)
      .order("executed_at", { ascending: false })
      .limit(5);
    const grant = (grants ?? []).find(
      (row) => !(row.payload as Record<string, unknown>)?.consumed_at,
    );

    if (!grant) {
      const { data: open } = await auth.admin
        .from("approval_requests")
        .select("id")
        .eq("action_type", "audit_export")
        .eq("status", "pending")
        .eq("requested_by", auth.user.id)
        .filter("payload->>key", "eq", key)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle();
      if (open) {
        return NextResponse.json(
          { error: "This export is already waiting for approval." },
          { status: 409 },
        );
      }
      const approval = await createApprovalRequest({
        actionType: "audit_export",
        amountPence: null,
        entityId: null,
        entityType: "audit_export",
        payload: { filters, key, rowCount: count },
        reason: `Audit export of ${count.toLocaleString("en-GB")} entries`,
        requestedBy: auth.user.id,
      });
      await logAdminAction({
        action: "approval_requested",
        adminId: auth.user.id,
        approvalRequestId: approval.id,
        entityId: approval.id,
        entityType: "approval_request",
        metadata: { actionType: "audit_export", rowCount: count },
        reason: approval.reason,
      });
      return NextResponse.json(
        { approval_request_id: approval.id, status: "pending_approval" },
        { status: 202 },
      );
    }

    const { rows } = await queryAuditLogs(filters, {
      limit: Math.min(count, EXPORT_ROW_CAP),
      offset: 0,
    });
    await auth.admin
      .from("approval_requests")
      .update({
        payload: {
          ...((grant.payload as Record<string, unknown>) ?? {}),
          consumed_at: new Date().toISOString(),
        },
      })
      .eq("id", grant.id);
    await logAdminAction({
      action: "audit_export",
      adminId: auth.user.id,
      approvalRequestId: grant.id as string,
      entityType: "audit_log",
      metadata: { bulk: true, filters: key, rows: rows.length },
      reason: "Bulk audit export downloaded after approval",
    });
    return csvResponse(rows);
  }

  const { rows } = await queryAuditLogs(filters, {
    limit: Math.min(count, EXPORT_ROW_CAP),
    offset: 0,
  });
  await logAdminAction({
    action: "audit_export",
    adminId: auth.user.id,
    entityType: "audit_log",
    metadata: { bulk: false, filters: key, rows: rows.length },
    reason: "Audit export downloaded",
  });
  return csvResponse(rows);
}

function csvResponse(rows: Parameters<typeof auditRowsToCsv>[0]) {
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(auditRowsToCsv(rows), {
    headers: {
      "Content-Disposition": `attachment; filename="mundoria-audit-${stamp}.csv"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
