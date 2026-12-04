import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { anonymiseCustomerAccount } from "@/lib/admin/customer-account";

export const dynamic = "force-dynamic";

const schema = z.object({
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
      { error: "A reason of at least 3 characters is required." },
      { status: 400 },
    );
  }

  try {
    const result = await anonymiseCustomerAccount({
      adminId: auth.user.id,
      customerId: params.id,
      reason: parsed.data.reason,
    });
    await logAdminAction({
      action: "customer_close",
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "customer",
      metadata: {
        closedAt: result.closedAt,
        previousEmail: result.previousEmail,
        previousName: result.previousName,
      },
      reason: parsed.data.reason,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Couldn't close this account.",
      },
      { status: 400 },
    );
  }
}
