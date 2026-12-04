import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  canOpenSensitiveCase,
  isSensitiveSupportCase,
  logSensitiveCaseView,
} from "@/lib/admin/sensitive-cases";
import {
  SUPPORT_CASE_PRIORITIES,
  SUPPORT_CASE_STATUSES,
  getSupportCase,
  touchSupportCaseFirstResponse,
  updateSupportCase,
} from "@/lib/admin/support-cases";

export const dynamic = "force-dynamic";

const patchSchema = z.object({
  ownerId: z.string().uuid().nullable().optional(),
  priority: z.enum(SUPPORT_CASE_PRIORITIES).optional(),
  resolutionSummary: z.string().trim().max(4000).nullable().optional(),
  status: z.enum(SUPPORT_CASE_STATUSES).optional(),
  touchFirstResponse: z.boolean().optional(),
});

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const supportCase = await getSupportCase(params.id);
  if (!supportCase) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (
    isSensitiveSupportCase(supportCase) &&
    !canOpenSensitiveCase(auth.profile)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (isSensitiveSupportCase(supportCase)) {
    await logSensitiveCaseView({
      adminId: auth.user.id,
      category: supportCase.category,
      entityId: supportCase.id,
      entityType: "support_case",
    });
  }
  return NextResponse.json({ case: supportCase });
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = patchSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const existing = await getSupportCase(params.id);
  if (!existing) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }
  if (
    isSensitiveSupportCase(existing) &&
    !canOpenSensitiveCase(auth.profile)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (parsed.data.touchFirstResponse) {
    await touchSupportCaseFirstResponse(params.id);
  }

  const updated = await updateSupportCase(params.id, {
    ownerId: parsed.data.ownerId,
    priority: parsed.data.priority,
    resolutionSummary: parsed.data.resolutionSummary,
    resolvedBy: auth.user.id,
    status: parsed.data.status,
  });

  await logAdminAction({
    action: "support_case_update",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "support_case",
    metadata: {
      ownerId: parsed.data.ownerId,
      priority: parsed.data.priority,
      status: parsed.data.status,
    },
  });

  return NextResponse.json({ case: updated, ok: true });
}
