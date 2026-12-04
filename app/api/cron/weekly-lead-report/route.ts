import * as Sentry from "@sentry/nextjs";

import { runCronJob } from "@/lib/cron/record-run";
import { generateWeeklyReport } from "@/lib/outreach/report";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Weekly lead automation report (cron-job.org, Mondays 08:00 UK). Safe to re-run. */
export async function GET(request: Request) {
  return runCronJob(request, "weekly-lead-report", async () => {
    try {
      const result = await generateWeeklyReport();
      return {
        ok: true,
        ...("skipped" in result
          ? { skipped: result.skipped }
          : { id: result.id }),
      };
    } catch (error) {
      Sentry.captureException(error);
      throw error;
    }
  });
}
