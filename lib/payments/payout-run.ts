import { PayoutNotClaimableError, processCleanerPayout } from "@/lib/payments/service";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = ReturnType<typeof createAdminClient>;

/** A payout can only go out once the cleaner's Stripe account takes payouts. */
export async function payoutsReady(admin: Admin, cleanerId: string) {
  const [{ data: profile }, { data: cleaner }] = await Promise.all([
    admin.from("profiles").select("stripe_account_id").eq("id", cleanerId).maybeSingle(),
    admin.from("cleaner_profiles").select("stripe_onboarding_complete").eq("id", cleanerId).maybeSingle(),
  ]);
  return Boolean(profile?.stripe_account_id && cleaner?.stripe_onboarding_complete);
}

export async function markPayoutFailed(admin: Admin, payoutId: string, error: unknown) {
  const reason = (error instanceof Error ? error.message : String(error || "Transfer failed")).slice(0, 500);
  await admin
    .from("payouts")
    .update({ failed_at: new Date().toISOString(), failure_reason: reason, status: "failed" })
    .eq("id", payoutId);
  return reason;
}

/**
 * Send one payout now: per-booking transfers from their own charges, the
 * same path as the weekly run. Already-sent items are skipped, so a retry
 * after a partial failure never pays twice.
 */
export async function runPayout(
  admin: Admin,
  payoutId: string,
  options: { claimed?: boolean } = {},
) {
  try {
    const transfer = await processCleanerPayout(payoutId, options);
    return { ok: true as const, transferId: transfer.id };
  } catch (error) {
    // Another run has it, or it's paid: not a failure of this payout.
    if (error instanceof PayoutNotClaimableError) {
      return { error: error.message, ok: false as const, skipped: true as const };
    }
    return { error: await markPayoutFailed(admin, payoutId, error), ok: false as const };
  }
}
