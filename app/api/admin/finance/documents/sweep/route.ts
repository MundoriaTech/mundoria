import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { sweepFinancialDocuments } from "@/lib/finance-docs/issue";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can issue documents." }, { status: 403 });
  }
  const result = await sweepFinancialDocuments();
  await logAdminAction({
    action: "issue_financial_documents",
    adminId: auth.user.id,
    entityType: "finance",
    metadata: result,
    reason: "Issued missing financial documents",
  });
  return NextResponse.json(result);
}
