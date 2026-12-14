import * as Sentry from "@sentry/nextjs";

import { runCronJob } from "@/lib/cron/record-run";
import { reconcileVoiceCalls } from "@/lib/outreach/calls";
import { outreachEnabled } from "@/lib/outreach/config";
import { markBookedLeads, runDueEnrollments, syncDraftLeads } from "@/lib/outreach/engine";
import { runRebookPilot } from "@/lib/outreach/rebook-pilot";
import { runLifecycleSchedule } from "@/lib/email/lifecycle-schedule";
import { syncZohoSalesEnquiries } from "@/lib/zoho/sales-intake";
import { enqueueDailyCrmPage } from "@/lib/zoho/crm-reconciliation";
import { drainZohoSyncJobs } from "@/lib/zoho/sync-jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Lead automation heartbeat (cron-job.org, every 5 minutes):
 * 1. mark leads that booked (stops their follow-ups),
 * 2. pull in unfinished booking drafts,
 * 3. run every due journey step (emails, texts, AI calls, staff alerts).
 * Before that it retries Zoho work (website callbacks waiting for a Sales
 * lead, admin / booking changes in zoho_sync_jobs) and recovers AI call
 * results the voice server's webhook didn't deliver.
 */
export async function GET(request: Request) {
  return runCronJob(request, "run-outreach", async () => {
    await syncZohoSalesEnquiries().catch((error) => Sentry.captureException(error));
    // Preserve a visible failed heartbeat when reconciliation cannot run.
    // The existing outreach steps still run; report the sync failure afterwards.
    let syncError = false;
    const reconciliation = await enqueueDailyCrmPage().catch((error) => { Sentry.captureException(error); syncError = true; return null; });
    const sync = await drainZohoSyncJobs().catch((error) => { Sentry.captureException(error); syncError = true; return null; });
    // AI call results whose webhook never arrived (runs even with automation
    // off, since staff can place calls by hand).
    await reconcileVoiceCalls().catch((error) => Sentry.captureException(error));
    try {
      const booked = await markBookedLeads();
      // Scheduled lifecycle emails; each one sends only when listed in LIFECYCLE_EMAILS.
      const lifecycle = await runLifecycleSchedule().catch((error) => { Sentry.captureException(error); syncError = true; return null; });
      if (!outreachEnabled()) {
        if (syncError) throw new Error("Zoho reconciliation or lifecycle emails failed; check Sentry and the CRM sync monitor");
        return { booked, enabled: false, lifecycle, reconciliation, sync };
      }
      const drafts = await syncDraftLeads();
      const steps = await runDueEnrollments({ limit: 40 });
      const rebookPilot = await runRebookPilot();
      if (syncError) throw new Error("Zoho reconciliation or lifecycle emails failed; check Sentry and the CRM sync monitor");
      return { booked, drafts, enabled: true, lifecycle, steps, rebookPilot, reconciliation, sync };
    } catch (error) {
      Sentry.captureException(error);
      throw error;
    }
  });
}
