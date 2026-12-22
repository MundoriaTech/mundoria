import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";
import { loadWorkforceReport, workforceRegisterCsv } from "@/lib/admin/workforce";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Download the cleaner register as CSV. Contains personal data: staff only. */
export async function GET() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const report = await loadWorkforceReport();
  const date = report.generatedAt.slice(0, 10);
  return new NextResponse(`\uFEFF${workforceRegisterCsv(report.cleaners)}`, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="mundoria-cleaner-register-${date}.csv"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
