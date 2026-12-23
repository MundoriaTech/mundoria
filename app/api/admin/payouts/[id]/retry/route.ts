import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { payoutsReady, runPayout } from "@/lib/payments/payout-run";

/** Retry one failed payout. Items already sent are skipped, so nothing is paid twice. */
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can retry payouts." }, { status: 403 });
  }
  const { data: payout } = await auth.admin
    .from("payouts")
    .select("id,cleaner_id,status,net_amount")
    .eq("id", params.id)
    .maybeSingle();
  if (!payout) return NextResponse.json({ error: "Payout not found." }, { status: 404 });
  if (payout.status !== "failed") {
    return NextResponse.json({ error: "Only failed payouts can be retried." }, { status: 400 });
  }
  if (!(await payoutsReady(auth.admin, payout.cleaner_id as string))) {
    return NextResponse.json(
      { error: "This cleaner hasn't finished Stripe payout setup, so it can't be sent yet." },
      { status: 400 },
    );
  }
  // Claim it so a double click can't send two runs at once.
  const { data: claimed } = await auth.admin
    .from("payouts")
    .update({ status: "processing" })
    .eq("id", payout.id)
    .eq("status", "failed")
    .select("id");
  if (!claimed?.length) {
    return NextResponse.json({ error: "This payout is already being retried." }, { status: 409 });
  }
  const outcome = await runPayout(auth.admin, payout.id, { claimed: true });
  await logAdminAction({
    action: "retry_payout",
    adminId: auth.user.id,
    entityId: payout.id,
    entityType: "payout",
    metadata: outcome,
    reason: outcome.ok ? "Retried payout: sent" : `Retried payout: failed (${outcome.error})`,
  });
  if (!outcome.ok) return NextResponse.json({ error: outcome.error }, { status: 502 });
  return NextResponse.json({ success: true, transferId: outcome.transferId });
}
