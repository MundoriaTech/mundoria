import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { requireAdmin } from "@/lib/admin/auth";
import { financeRange, FINANCE_PERIODS, type FinancePeriod } from "@/lib/admin/finance-summary";
import { listFinanceTransactions, transactionsCsv } from "@/lib/admin/finance-transactions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** CSV of every Stripe transaction in a finance period, for the accountant. */
export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can export transactions." }, { status: 403 });
  }
  const requested = new URL(request.url).searchParams.get("period");
  const period = (FINANCE_PERIODS.find((item) => item.key === requested)?.key ?? "this_month") as FinancePeriod;
  const { from, to } = financeRange(period);
  const { rows } = await listFinanceTransactions(from, to);
  const name = `mundoria-transactions-${from.toISOString().slice(0, 10)}-to-${to.toISOString().slice(0, 10)}.csv`;
  return new NextResponse(`﻿${transactionsCsv(rows)}`, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
