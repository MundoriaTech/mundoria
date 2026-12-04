import { runActionItemSweep } from "@/lib/admin/action-items";
import { runCronJob } from "@/lib/cron/record-run";

/**
 * Action centre sweep (ADM-02.01): reconcile action items with the
 * current state of payments, payouts, matching, attendance, documents
 * and disputes. Idempotent — safe to run on the normal cron cadence.
 * Heartbeat action stays `action_items_sweep` for opportunistic throttle.
 */
export async function GET(request: Request) {
  return runCronJob(request, "action-items", async () => {
    const summary = await runActionItemSweep();
    return {
      autoResolved: summary.autoResolved,
      created: summary.created,
      reopened: summary.reopened,
      success: true,
      touched: summary.touched,
      unsnoozed: summary.unsnoozed,
    };
  });
}
