import { runCronJob } from "@/lib/cron/record-run";
import { processDuePreauths } from "@/lib/payments/lifecycle";
import {
  processDuePaymentAuthAttempts,
  processPaymentAuthDeadlines,
} from "@/lib/payments/preauth-flow";

/**
 * Auth retries for awaiting_payment bookings, T−24h unpaid cancel,
 * plus legacy pre-auth for confirmed unpaid visits.
 */
export async function GET(request: Request) {
  return runCronJob(request, "preauth-payments", async () => {
    const [attempts, deadlines, legacy] = await Promise.all([
      processDuePaymentAuthAttempts(),
      processPaymentAuthDeadlines(),
      processDuePreauths(),
    ]);
    return { attempts, deadlines, legacy };
  });
}
