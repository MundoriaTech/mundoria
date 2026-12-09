import type { ActionItemSignal } from "@/lib/admin/action-items";
import { resolveAdminNotificationEmail } from "@/lib/email/send-email";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The shared team inboxes internal alerts are emailed to. If Resend stops
 * delivering to one (a bounce puts it on the suppression list), every alert
 * sent there is silently dropped, so this gets its own urgent warning instead
 * of a routine "email failed" item per message.
 */
export function teamInboxes() {
  const addresses = [
    resolveAdminNotificationEmail(),
    process.env.SUPPORT_EMAIL?.trim() ?? "",
    "hello@mundoria.co.uk",
  ]
    .map((address) => address.trim().toLowerCase())
    .filter((address) => address.includes("@") && !/cleanscape/i.test(address));
  return Array.from(new Set(addresses));
}

export function isTeamInbox(address: string | null | undefined) {
  const value = address?.trim().toLowerCase();
  return Boolean(value && teamInboxes().includes(value));
}

const BLOCKED = new Set(["bounced", "complained"]);

const DATE_TIME = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  month: "short",
  timeZone: "Europe/London",
});

/**
 * One urgent signal per team inbox whose latest email in the past week
 * bounced or was suppressed. Clears itself once an email is delivered again.
 */
export async function teamInboxBlockedSignals(): Promise<ActionItemSignal[]> {
  const inboxes = teamInboxes();
  if (!inboxes.length) return [];
  const since = new Date(Date.now() - 7 * 24 * 60 * 60_000).toISOString();
  const { data, error } = await createAdminClient()
    .from("email_log")
    .select("recipient_email,status,error,created_at")
    .in("recipient_email", inboxes)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return [];

  return inboxes.flatMap((inbox) => {
    const signal = blockedInboxSignal(
      inbox,
      (data ?? []).filter((row) => String(row.recipient_email).toLowerCase() === inbox),
    );
    return signal ? [signal] : [];
  });
}

type InboxLogRow = { created_at: string; error: string | null; status: string };

/** Newest-first log rows for one inbox → an urgent signal if it's blocked now. */
export function blockedInboxSignal(
  inbox: string,
  rows: InboxLogRow[],
): ActionItemSignal | null {
  if (!rows.length || !BLOCKED.has(String(rows[0].status))) return null;
  // Everything since the last email that actually arrived.
  const lastOk = rows.findIndex((row) => row.status === "delivered");
  const blocked = (lastOk === -1 ? rows : rows.slice(0, lastOk)).filter((row) =>
    BLOCKED.has(String(row.status)),
  );
  const since = blocked[blocked.length - 1]?.created_at;
  const reason = String(rows[0].error ?? "").slice(0, 160);
  return {
    dedupeKey: `integration_degraded:team_inbox:${inbox}`,
    detail:
      `Resend isn't delivering to ${inbox}${reason ? ` (${reason})` : ""}. ` +
      `${blocked.length} internal alert${blocked.length === 1 ? "" : "s"}${since ? ` since ${DATE_TIME.format(new Date(since))}` : ""} didn't arrive. ` +
      `Fix: in Resend, open Suppressions and remove ${inbox}, then check the mailbox accepts mail. ` +
      "Push and in-app alerts, and each admin's own email, still work.",
    dueAt: null,
    priority: "urgent",
    title: "Team alert inbox isn't receiving email",
    type: "integration_degraded",
  };
}

/**
 * Called from the Resend webhook when a team inbox bounces or is suppressed:
 * raise the urgent item straight away and push admins once (not by email,
 * which is the broken channel). Repeats only touch the open item.
 */
export async function flagTeamInboxBlocked(address: string) {
  const inbox = address.trim().toLowerCase();
  const [{ upsertActionItem }, { alertAdmins }] = await Promise.all([
    import("@/lib/admin/action-items"),
    import("@/lib/notifications/admin"),
  ]);
  const signal = (await teamInboxBlockedSignals()).find((item) =>
    item.dedupeKey.endsWith(`:${inbox}`),
  );
  if (!signal) return;
  const outcome = await upsertActionItem(signal);
  if (outcome === "created" || outcome === "reopened") {
    await alertAdmins(
      "integration_degraded",
      signal.title,
      `Internal alert emails to ${inbox} are being blocked by Resend. Check the Action Centre.`,
      {},
      { email: "none" },
    ).catch(() => undefined);
  }
}
