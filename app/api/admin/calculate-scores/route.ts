import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { calculateCleanerScores } from "@/lib/scoring/engine";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const results = await calculateCleanerScores();
  await logAdminAction({
    action: "cleaner_scores_calculated",
    adminId: auth.user.id,
    entityType: "cleaner",
    metadata: { results: Array.isArray(results) ? results.length : results },
    reason: "Cleaner scores recalculated from the portal",
  });
  return NextResponse.json({ results });
}
