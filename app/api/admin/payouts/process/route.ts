import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { alertAdmins } from "@/lib/notifications/admin";
import { payoutsReady, runPayout } from "@/lib/payments/payout-run";

export async function POST() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can process payouts." }, { status: 403 });
  }
  const { data: payouts } = await auth.admin
    .from("payouts")
    .select("id,cleaner_id,net_amount")
    .eq("status", "pending");
  const results: { id: string; status: string; error?: string }[] = [];
  for (const payout of payouts ?? []) {
    // Same path as the weekly run: per-booking transfers, and cleaners not
    // yet connected to Stripe stay pending rather than failing.
    if (!(await payoutsReady(auth.admin, payout.cleaner_id as string))) {
      results.push({ id: payout.id, status: "waiting_for_stripe" });
      continue;
    }
    if (Number(payout.net_amount ?? 0) <= 0) {
      results.push({ id: payout.id, status: "skipped" });
      continue;
    }
    const outcome = await runPayout(auth.admin, payout.id);
    if (outcome.ok) {
      results.push({ id: payout.id, status: "paid" });
    } else if ("skipped" in outcome) {
      results.push({ id: payout.id, status: "already_processing" });
    } else {
      await alertAdmins(
        "payout_failed",
        "A cleaner could not be paid",
        "We could not send this payout to the cleaner’s Stripe account. Open it in Payouts to see why and retry.",
        { error: outcome.error, payout_id: payout.id },
      );
      results.push({ error: outcome.error, id: payout.id, status: "failed" });
    }
  }
  await logAdminAction({
    action: "process_payout_batch",
    adminId: auth.user.id,
    entityType: "payout",
    metadata: { results },
    reason: `Processed ${results.length} payouts`,
  });
  return NextResponse.json({ results });
}
