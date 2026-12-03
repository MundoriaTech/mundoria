import { NextResponse } from "next/server";

import {
  recordActionItemSweep,
  runActionItemSweep,
} from "@/lib/admin/action-items";

/**
 * Action centre sweep (ADM-02.01): reconcile action items with the
 * current state of payments, payouts, matching, attendance, documents
 * and disputes. Idempotent — safe to run on the normal cron cadence.
 */
export async function GET(request: Request) {
  const secret = request.headers.get("authorization");
  if (!process.env.CRON_SECRET || secret !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const summary = await runActionItemSweep();
    await recordActionItemSweep(summary, "cron");
    return NextResponse.json({ success: true, summary });
  } catch (error) {
    console.error("[action-items] sweep failed", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Sweep failed" },
      { status: 500 },
    );
  }
}
