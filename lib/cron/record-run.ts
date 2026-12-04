import { NextResponse } from "next/server";

import { logAdminAction } from "@/lib/admin/auth";
import {
  CRON_JOBS,
  type CronJobId,
} from "@/lib/admin/cron-registry";
import { isAuthorizedCron } from "@/lib/cron/auth";

/** Write one success/failure heartbeat for a cron job (ADM-26.01). */
export async function recordCronHeartbeat(
  jobId: CronJobId,
  outcome: {
    durationMs?: number;
    error?: string;
    metadata?: Record<string, unknown>;
    ok: boolean;
  },
) {
  const job = CRON_JOBS[jobId];
  await logAdminAction({
    action: job.auditAction,
    adminId: null,
    entityType: "cron",
    metadata: {
      ...(outcome.metadata ?? {}),
      durationMs: outcome.durationMs,
      error: outcome.error,
      jobId,
    },
    reason: job.title,
    result: outcome.ok ? "success" : "failed",
    source: "cron",
  }).catch(() => undefined);
}

/**
 * Run a cron handler with auth + audit heartbeat (ADM-26.01).
 * Success and failure both leave an admin_action_logs row so the
 * system-health page can detect stale or failing jobs.
 */
export async function runCronJob(
  request: Request,
  jobId: CronJobId,
  work: () => Promise<Record<string, unknown>>,
): Promise<NextResponse> {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const started = Date.now();
  try {
    const body = await work();
    await recordCronHeartbeat(jobId, {
      durationMs: Date.now() - started,
      metadata: body,
      ok: true,
    });
    return NextResponse.json(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cron failed";
    await recordCronHeartbeat(jobId, {
      durationMs: Date.now() - started,
      error: message,
      ok: false,
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
