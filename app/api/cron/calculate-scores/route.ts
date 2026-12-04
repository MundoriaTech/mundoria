import { runCronJob } from "@/lib/cron/record-run";
import { calculateCleanerScores } from "@/lib/scoring/engine";

export async function GET(request: Request) {
  return runCronJob(request, "calculate-scores", async () => {
    const results = await calculateCleanerScores();
    return {
      results: Array.isArray(results) ? results.length : results,
    };
  });
}
