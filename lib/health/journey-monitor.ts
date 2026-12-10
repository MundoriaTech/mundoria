import type { ActionItemSignal } from "@/lib/admin/action-items";
import { logAdminAction } from "@/lib/admin/auth";
import { checkSignedOutJourneys, type JourneyResult } from "@/lib/health/signed-out-journeys";
import { createAdminClient } from "@/lib/supabase/admin";

const ACTION = "signed_out_journeys_check";
const DEDUPE_KEY = "integration_degraded:signed_out_journeys";
/** A failed check stays on the Action Centre this long without a newer run. */
const FRESH_MS = 3 * 60 * 60_000;

function productionBaseUrl() {
  if (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production") return null;
  const url = process.env.NEXT_PUBLIC_APP_URL?.trim();
  return url && /^https:\/\//.test(url) ? url : "https://www.mundoria.co.uk";
}

function signalFor(failures: Array<Pick<JourneyResult, "problem" | "title">>): ActionItemSignal {
  const lines = failures
    .slice(0, 4)
    .map((failure) => `${failure.title}: ${failure.problem}`)
    .join(" · ");
  return {
    dedupeKey: DEDUPE_KEY,
    detail: `${failures.length} signed-out journey${failures.length === 1 ? " is" : "s are"} broken on the live site. ${lines}`.slice(0, 900),
    dueAt: null,
    priority: "urgent",
    title: "Customers may be unable to sign in or reach their booking",
    type: "integration_degraded",
  };
}

/**
 * Hourly from the admin-alerts cron (first run after the hour): check the
 * live site's signed-out journeys, record the result, raise an urgent Action
 * Centre item plus an admin alert when something breaks, and clear it once
 * the journeys work again.
 */
export async function runJourneyMonitor(now = new Date()) {
  if (now.getUTCMinutes() >= 5) return { skipped: "not this run" };
  const base = productionBaseUrl();
  if (!base) return { skipped: "not production" };

  const { failures, results } = await checkSignedOutJourneys(base);
  await logAdminAction({
    action: ACTION,
    adminId: null,
    entityType: "cron",
    metadata: {
      base,
      failures: failures.map((failure) => ({ id: failure.id, problem: failure.problem, title: failure.title })),
      total: results.length,
    },
    reason: "Signed-out journey check",
    result: failures.length ? "failed" : "success",
    source: "cron",
  }).catch(() => undefined);

  const [{ upsertActionItem }, { alertAdmins }] = await Promise.all([
    import("@/lib/admin/action-items"),
    import("@/lib/notifications/admin"),
  ]);

  if (failures.length) {
    const signal = signalFor(failures);
    const outcome = await upsertActionItem(signal);
    if (outcome === "created" || outcome === "reopened") {
      await alertAdmins(
        "health.journeys_broken",
        signal.title,
        signal.detail ?? "",
        { failures: failures.length },
      ).catch(() => undefined);
    }
  } else {
    const stamp = new Date().toISOString();
    await createAdminClient()
      .from("action_items")
      .update({ resolution: "Journeys working again", resolved_at: stamp, status: "resolved", updated_at: stamp })
      .eq("dedupe_key", DEDUPE_KEY)
      .in("status", ["open", "acknowledged", "snoozed"]);
  }
  return { checked: results.length, failed: failures.length };
}

/**
 * For the Action Centre sweep: keep the item open while the latest recorded
 * check (within the last few hours) failed, so the sweep doesn't clear it.
 */
export async function journeyHealthSignals(): Promise<ActionItemSignal[]> {
  const { data } = await createAdminClient()
    .from("admin_action_logs")
    .select("created_at,result,metadata")
    .eq("action", ACTION)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data || data.result !== "failed") return [];
  if (Date.now() - Date.parse(String(data.created_at)) > FRESH_MS) return [];
  const failures = ((data.metadata as { failures?: Array<{ problem: string | null; title: string }> } | null)?.failures ?? []);
  return failures.length ? [signalFor(failures)] : [];
}
