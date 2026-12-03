import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { isAuthorizedCron } from "@/lib/cron/auth";
import { reconcileVoiceCalls } from "@/lib/outreach/calls";
import { outreachEnabled } from "@/lib/outreach/config";
import { markBookedLeads, runDueEnrollments, syncDraftLeads } from "@/lib/outreach/engine";
import { syncZohoSalesEnquiries } from "@/lib/zoho/sales-intake";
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
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  await syncZohoSalesEnquiries().catch((error) => Sentry.captureException(error));
  await drainZohoSyncJobs().catch((error) => Sentry.captureException(error));
  // AI call results whose webhook never arrived (runs even with automation
  // off, since staff can place calls by hand).
  await reconcileVoiceCalls().catch((error) => Sentry.captureException(error));
  try {
    const booked = await markBookedLeads();
    if (!outreachEnabled()) {
      return NextResponse.json({ booked, enabled: false });
    }
    const drafts = await syncDraftLeads();
    const steps = await runDueEnrollments({ limit: 40 });
    return NextResponse.json({ booked, drafts, enabled: true, steps });
  } catch (error) {
    Sentry.captureException(error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "run-outreach failed" },
      { status: 500 },
    );
  }
}
