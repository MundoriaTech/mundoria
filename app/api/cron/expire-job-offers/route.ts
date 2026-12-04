import { enforceMatchCutoffs } from "@/lib/bookings/match-cutoff";
import { runCronJob } from "@/lib/cron/record-run";
import { settleOutstandingOffers } from "@/lib/matching/expire-offers";

/**
 * Expire unanswered job offers and cascade to the Emergency List, then warn
 * admins / cancel at no charge when nobody has accepted by the cutoff.
 */
export async function GET(request: Request) {
  return runCronJob(request, "expire-job-offers", async () => {
    const result = await settleOutstandingOffers();
    const cutoffs = await enforceMatchCutoffs();
    return { ...result, cutoffs };
  });
}
