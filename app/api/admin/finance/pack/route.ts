import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { buildAccountantPack, packMonthRange } from "@/lib/admin/accountant-pack";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Zip of the month's finance CSVs for the accountant. */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can download the accountant pack." }, { status: 403 });
  }
  const month = new URL(request.url).searchParams.get("month") ?? "";
  if (!packMonthRange(month)) {
    return NextResponse.json({ error: "Choose a month that has started." }, { status: 400 });
  }
  const { filename, zip } = await buildAccountantPack(month);
  await logAdminAction({
    action: "download_accountant_pack",
    adminId: auth.user.id,
    entityType: "finance",
    metadata: { month },
    reason: `Downloaded accountant pack for ${month}`,
  });
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Content-Type": "application/zip",
    },
  });
}
