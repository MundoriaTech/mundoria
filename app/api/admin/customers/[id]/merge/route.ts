import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { mergeCustomerAccounts } from "@/lib/admin/customer-account";

export const dynamic = "force-dynamic";

const schema = z.object({
  loserId: z.string().uuid(),
  reason: z.string().trim().min(3).max(500),
});

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide the duplicate account id and a reason." },
      { status: 400 },
    );
  }

  try {
    const result = await mergeCustomerAccounts({
      adminId: auth.user.id,
      loserId: parsed.data.loserId,
      reason: parsed.data.reason,
      winnerId: params.id,
    });
    await logAdminAction({
      action: "customer_merge",
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "customer",
      metadata: {
        loserId: parsed.data.loserId,
        mergeId: result.mergeId,
      },
      reason: parsed.data.reason,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Couldn't merge these accounts.",
      },
      { status: 400 },
    );
  }
}
