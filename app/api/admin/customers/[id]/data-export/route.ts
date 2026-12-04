import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { buildCustomerDataExport } from "@/lib/admin/customer-account";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  try {
    const payload = await buildCustomerDataExport(params.id);
    await logAdminAction({
      action: "customer_data_export",
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "customer",
      metadata: {
        bookingCount: payload.bookings.length,
        emailCount: payload.emails.length,
      },
      reason: "Customer data export downloaded",
    });
    return new NextResponse(JSON.stringify(payload, null, 2), {
      headers: {
        "Content-Disposition": `attachment; filename="customer-${params.id}-export.json"`,
        "Content-Type": "application/json; charset=utf-8",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Couldn't build the export.",
      },
      { status: 400 },
    );
  }
}
