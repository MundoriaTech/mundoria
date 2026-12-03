import { NextResponse } from "next/server";

import { logAdminAction } from "@/lib/admin/auth";
import { isAuthorizedCron } from "@/lib/cron/auth";
import { calculateCleanerScores } from "@/lib/scoring/engine";

export async function GET(request: Request) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const results = await calculateCleanerScores();
  // Score recalculation is a system action and leaves an entry (ADM-25.01).
  await logAdminAction({
    action: "cleaner_scores_calculated",
    adminId: null,
    entityType: "cleaner",
    metadata: { results: Array.isArray(results) ? results.length : results },
    reason: "Cleaner scores recalculated",
    source: "cron",
  }).catch(() => undefined);
  return NextResponse.json({ results });
}
