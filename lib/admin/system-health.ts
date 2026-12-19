import {
  CRON_JOB_IDS,
  CRON_JOBS,
  type CronJobId,
} from "@/lib/admin/cron-registry";
import { bookingSmsConfig } from "@/lib/notifications/sms-config";
import { callsConfigured, outreachEnabled } from "@/lib/outreach/config";
import { voiceHealth } from "@/lib/outreach/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe/server";
import { isZohoCrmConfigured } from "@/lib/zoho/crm";
import { isZohoRecruitConfigured } from "@/lib/zoho/recruit";
import { zohoSyncBacklog } from "@/lib/zoho/sync-jobs";

export type CronHealthRow = {
  auditAction: string;
  id: CronJobId;
  lastFailedAt: string | null;
  lastResult: "failed" | "success" | null;
  lastSuccessAt: string | null;
  schedule: string;
  /** True only when a prior success exists and is older than staleAfterMs. */
  stale: boolean;
  staleAfterMs: number;
  status: "failed" | "fresh" | "stale" | "unknown";
  title: string;
};

export type IntegrationCheck = {
  detail: string;
  id: string;
  label: string;
  ok: boolean;
};

export type SystemHealthSnapshot = {
  crons: CronHealthRow[];
  integrations: IntegrationCheck[];
  staleCronIds: CronJobId[];
  zoho: {
    failedLastDay: number;
    oldestPendingAt: string | null;
    ok: boolean;
    pending: number;
  } | null;
};

function envPresent(...keys: string[]) {
  return keys.every((key) => Boolean(process.env[key]?.trim()));
}

async function lastCronLogs() {
  const admin = createAdminClient();
  const actions = CRON_JOB_IDS.map((id) => CRON_JOBS[id].auditAction);
  const { data } = await admin
    .from("admin_action_logs")
    .select("action, created_at, result")
    .in("action", actions)
    .order("created_at", { ascending: false })
    .limit(500);
  return data ?? [];
}

/** Cron heartbeats only — cheap enough for the action-items sweep. */
export async function loadCronHealth(now = Date.now()): Promise<CronHealthRow[]> {
  const logs = await lastCronLogs();
  return evaluateCronRows(
    logs.map((row) => ({
      action: String(row.action),
      created_at: String(row.created_at),
      result: (row.result as string | null) ?? null,
    })),
    now,
  );
}

export function evaluateCronRows(
  logs: Array<{ action: string; created_at: string; result: string | null }>,
  now = Date.now(),
): CronHealthRow[] {
  const latestByAction = new Map<
    string,
    { created_at: string; result: string | null }
  >();
  const latestSuccess = new Map<string, string>();
  const latestFailed = new Map<string, string>();

  for (const row of logs) {
    if (!latestByAction.has(row.action)) {
      latestByAction.set(row.action, {
        created_at: row.created_at,
        result: row.result,
      });
    }
    if (row.result !== "failed" && !latestSuccess.has(row.action)) {
      latestSuccess.set(row.action, row.created_at);
    }
    if (row.result === "failed" && !latestFailed.has(row.action)) {
      latestFailed.set(row.action, row.created_at);
    }
  }

  return CRON_JOB_IDS.map((id) => {
    const job = CRON_JOBS[id];
    const latest = latestByAction.get(job.auditAction) ?? null;
    const lastSuccessAt = latestSuccess.get(job.auditAction) ?? null;
    const lastFailedAt = latestFailed.get(job.auditAction) ?? null;
    const lastResult = latest
      ? latest.result === "failed"
        ? "failed"
        : "success"
      : null;
    const stale = Boolean(
      lastSuccessAt && now - Date.parse(lastSuccessAt) > job.staleAfterMs,
    );
    const status: CronHealthRow["status"] = stale
      ? "stale"
      : lastResult === "failed" && !lastSuccessAt
        ? "failed"
        : lastSuccessAt
          ? "fresh"
          : "unknown";
    return {
      auditAction: job.auditAction,
      id,
      lastFailedAt,
      lastResult,
      lastSuccessAt,
      schedule: job.schedule,
      stale,
      staleAfterMs: job.staleAfterMs,
      status,
      title: job.title,
    };
  });
}

async function stripeProbe(): Promise<IntegrationCheck> {
  if (!process.env.STRIPE_SECRET_KEY?.trim()) {
    return {
      detail: "STRIPE_SECRET_KEY missing",
      id: "stripe",
      label: "Stripe",
      ok: false,
    };
  }
  try {
    const account = await Promise.race([
      getStripe().accounts.retrieve(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Stripe timed out")), 5_000),
      ),
    ]);
    return {
      detail: `Account ${account.id}`,
      id: "stripe",
      label: "Stripe",
      ok: true,
    };
  } catch (error) {
    return {
      detail: error instanceof Error ? error.message : "Stripe probe failed",
      id: "stripe",
      label: "Stripe",
      ok: false,
    };
  }
}

async function supabaseProbe(): Promise<IntegrationCheck> {
  try {
    const admin = createAdminClient();
    const result = await Promise.race([
      admin.from("profiles").select("id", { count: "exact", head: true }).limit(1),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Supabase timed out")), 5_000),
      ),
    ]);
    if (result.error) throw result.error;
    return {
      detail: "Query ok",
      id: "supabase",
      label: "Supabase",
      ok: true,
    };
  } catch (error) {
    return {
      detail: error instanceof Error ? error.message : "Supabase probe failed",
      id: "supabase",
      label: "Supabase",
      ok: false,
    };
  }
}

export async function loadSystemHealth(): Promise<SystemHealthSnapshot> {
  const [logs, voice, zoho, stripe, supabase] = await Promise.all([
    lastCronLogs(),
    voiceHealth().catch(() => ({
      configured: false,
      latencyMs: 0,
      ok: false,
    })),
    zohoSyncBacklog().catch(() => null),
    stripeProbe(),
    supabaseProbe(),
  ]);

  const crons = evaluateCronRows(
    logs.map((row) => ({
      action: String(row.action),
      created_at: String(row.created_at),
      result: (row.result as string | null) ?? null,
    })),
  );

  const zohoOk = Boolean(
    zoho &&
      !zoho.failedLastDay &&
      (!zoho.oldestPendingAt ||
        Date.now() - Date.parse(zoho.oldestPendingAt) < 60 * 60_000),
  );

  const webhookReady =
    (process.env.MUNDORIA_VOICE_WEBHOOK_SECRET?.trim().length ?? 0) >= 16;

  const integrations: IntegrationCheck[] = [
    {
      detail: envPresent("STRIPE_SECRET_KEY")
        ? envPresent("STRIPE_WEBHOOK_SECRET")
          ? "Secret + webhook configured"
          : "Secret set; STRIPE_WEBHOOK_SECRET missing"
        : "STRIPE_SECRET_KEY missing",
      id: "stripe-config",
      label: "Stripe config",
      ok: envPresent("STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"),
    },
    stripe,
    {
      detail: envPresent("RESEND_API_KEY")
        ? envPresent("RESEND_WEBHOOK_SECRET")
          ? "API key + webhook secret"
          : "API key set; webhook secret missing"
        : "RESEND_API_KEY missing",
      id: "resend",
      label: "Resend",
      ok: envPresent("RESEND_API_KEY"),
    },
    {
      detail: bookingSmsConfig() ? "Configured, delivery unverified" : "Off or missing customer SMS settings",
      id: "twilio-bookings",
      label: "Twilio booking texts",
      ok: Boolean(bookingSmsConfig()),
    },
    {
      detail: envPresent("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER")
        ? "Account configured"
        : "Twilio env incomplete",
      id: "twilio",
      label: "Twilio phone number",
      ok: envPresent("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"),
    },
    {
      detail: envPresent("ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY")
        ? "App configured"
        : "OneSignal env incomplete",
      id: "onesignal",
      label: "OneSignal",
      ok: envPresent("ONESIGNAL_APP_ID", "ONESIGNAL_REST_API_KEY"),
    },
    {
      detail: envPresent("ONESIGNAL_PRO_APP_ID", "ONESIGNAL_PRO_REST_API_KEY")
        ? "Mundoria Pro app configured"
        : "Cleaner app push not set up (ONESIGNAL_PRO_APP_ID, ONESIGNAL_PRO_REST_API_KEY)",
      id: "onesignal-pro",
      label: "OneSignal (Mundoria Pro)",
      ok: envPresent("ONESIGNAL_PRO_APP_ID", "ONESIGNAL_PRO_REST_API_KEY"),
    },
    {
      detail: envPresent("GEOAPIFY_API_KEY")
        ? "API key set"
        : "GEOAPIFY_API_KEY missing",
      id: "geoapify",
      label: "Geoapify",
      ok: envPresent("GEOAPIFY_API_KEY"),
    },
    {
      detail: isZohoCrmConfigured() ? "CRM credentials set" : "CRM not configured",
      id: "zoho-crm",
      label: "Zoho CRM",
      ok: isZohoCrmConfigured(),
    },
    {
      detail: isZohoRecruitConfigured()
        ? "Recruit credentials set"
        : "Recruit not configured",
      id: "zoho-recruit",
      label: "Zoho Recruit",
      ok: isZohoRecruitConfigured(),
    },
    {
      detail: callsConfigured()
        ? voice.configured && voice.ok
          ? `Voice server up (${voice.latencyMs} ms)`
          : "Credentials set; health check failed"
        : "Voice env incomplete",
      id: "voice",
      label: "Voice",
      ok: callsConfigured() && voice.configured && voice.ok,
    },
    {
      detail: webhookReady
        ? "Webhook secret ready"
        : "MUNDORIA_VOICE_WEBHOOK_SECRET missing (16+ chars)",
      id: "voice-webhook",
      label: "Voice webhook",
      ok: webhookReady,
    },
    {
      detail: outreachEnabled()
        ? "OUTREACH_ENABLED on"
        : "OUTREACH_ENABLED off (manual/test only)",
      id: "outreach",
      label: "Outreach automation",
      // Mode flag, not a failure — stay green either way.
      ok: true,
    },
    {
      detail: envPresent("CRON_SECRET")
        ? "CRON_SECRET set"
        : "CRON_SECRET missing",
      id: "cron-secret",
      label: "Cron auth",
      ok: envPresent("CRON_SECRET"),
    },
    supabase,
    {
      detail: zoho
        ? zohoOk
          ? `${zoho.pending} waiting; no refusals today`
          : `${zoho.failedLastDay} refused today; ${zoho.pending} waiting`
        : "Could not read zoho_sync_jobs",
      id: "zoho-sync",
      label: "Zoho sync queue",
      ok: zohoOk,
    },
  ];

  return {
    crons,
    integrations,
    staleCronIds: crons.filter((row) => row.stale).map((row) => row.id),
    zoho: zoho
      ? {
          failedLastDay: zoho.failedLastDay,
          oldestPendingAt: zoho.oldestPendingAt,
          ok: zohoOk,
          pending: zoho.pending,
        }
      : null,
  };
}
