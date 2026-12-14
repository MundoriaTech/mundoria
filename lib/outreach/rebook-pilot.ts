import * as Sentry from "@sentry/nextjs";
import { createHash } from "node:crypto";

import { isDeliverableEmail } from "@/lib/email/deliverable";
import { appUrl, withinSendingHours } from "@/lib/outreach/config";
import { createAdminClient } from "@/lib/supabase/admin";
import { connectRebookCampaign } from "@/lib/zoho/campaigns";

type Candidate = {
  booking_id: string;
  customer_id: string;
  email: string;
  customer_first_name: string;
  cleaner_first_name: string;
};

const pilotLimit = 25;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function rebookPilotUrl(bookingId: string) {
  const params = new URLSearchParams({ rebook: bookingId, keep: "1", fresh: "1" });
  return `${appUrl()}/booking/new?${params}`;
}

export function rebookPilotApproval(candidate: Candidate) {
  const fingerprint = createHash("sha256").update(JSON.stringify([
    candidate.booking_id, candidate.customer_id, candidate.email, candidate.customer_first_name,
    candidate.cleaner_first_name, rebookPilotUrl(candidate.booking_id),
  ])).digest("hex");
  return `${candidate.booking_id}:${fingerprint}`;
}

export async function listRebookPilotCandidates(bookingId?: string) {
  const { data, error } = await createAdminClient()
    .rpc("customer_rebook_pilot_candidates", { p_booking_id: bookingId ?? null });
  if (error) throw new Error(`Couldn’t read rebook pilot eligibility (${error.code})`);
  return ((data ?? []) as Candidate[]).filter((row) => isDeliverableEmail(row.email));
}

function pilotConfig() {
  const approvals = (process.env.REBOOK_PILOT_APPROVED_BOOKINGS ?? "")
    .split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  const bookingIds = approvals.map((value) => value.split(":", 1)[0]);
  const clientId = process.env.ZOHO_CAMPAIGNS_CLIENT_ID?.trim();
  const clientSecret = process.env.ZOHO_CAMPAIGNS_CLIENT_SECRET?.trim();
  const refreshToken = process.env.ZOHO_CAMPAIGNS_REFRESH_TOKEN?.trim();
  const domain = process.env.ZOHO_CAMPAIGNS_REGION?.trim();
  const listKey = process.env.ZOHO_REBOOK_PILOT_LIST_KEY?.trim();
  const workflowKey = process.env.ZOHO_REBOOK_PILOT_WORKFLOW_KEY?.trim();
  const triggerKey = process.env.ZOHO_REBOOK_PILOT_TRIGGER_KEY?.trim();
  if (!bookingIds.length || bookingIds.length > pilotLimit || new Set(bookingIds).size !== bookingIds.length ||
    !bookingIds.every((id) => uuid.test(id)) || !approvals.every((value) => /^[^:]+:[0-9a-f]{64}$/.test(value)) ||
    !clientId || !clientSecret || !refreshToken || !domain || !listKey || !workflowKey || !triggerKey) {
    throw new Error("The approved bookings or Zoho Campaigns pilot settings are missing or invalid");
  }
  return { approvals: new Set(approvals), bookingIds, clientId, clientSecret, refreshToken, domain, listKey, workflowKey, triggerKey };
}

export async function runRebookPilot() {
  if (process.env.REBOOK_PILOT_ENABLED !== "true" || process.env.VERCEL_ENV !== "production") return { enabled: false };
  if (!withinSendingHours()) return { enabled: true, deferred: true };

  const config = pilotConfig();
  const approved = await Promise.all(config.bookingIds.map(async (id) => (await listRebookPilotCandidates(id))[0]));
  const candidates = approved.filter((candidate): candidate is Candidate =>
    Boolean(candidate && config.approvals.has(rebookPilotApproval(candidate))),
  );
  const summary = { enabled: true, submitted: 0, suppressed: config.bookingIds.length - candidates.length, needsReview: 0 };
  if (!candidates.length) return summary;

  const campaign = await connectRebookCampaign(config);
  const recipients = await campaign.activeRecipients(pilotLimit);
  if (recipients.size > pilotLimit) throw new Error("The Zoho Campaigns pilot list exceeds 25 active contacts");
  const admin = createAdminClient();
  for (const candidate of candidates) {
    if (!recipients.has(candidate.email)) {
      summary.suppressed += 1;
      continue;
    }
    // A unique claim protects against overlapping cron runs and ambiguous
    // provider failures. An operator reviews a failed claim before any retry.
    const { error } = await admin.from("customer_rebook_pilot_attempts").insert({
      booking_id: candidate.booking_id, customer_id: candidate.customer_id,
    });
    if (error?.code === "23505") continue;
    if (error) throw new Error(`Couldn’t claim a rebook pilot attempt (${error.code})`);

    let outcome: "submitted" | "suppressed" | "needs_review";
    try {
      const [current] = await listRebookPilotCandidates(candidate.booking_id);
      outcome = current && config.approvals.has(rebookPilotApproval(current)) && withinSendingHours()
        ? await campaign.trigger(candidate.email)
        : "suppressed";
    } catch (error) {
      Sentry.captureException(error);
      outcome = "needs_review";
    }
    const { error: recordError } = await admin.from("customer_rebook_pilot_attempts")
      .update({ outcome, updated_at: new Date().toISOString() }).eq("booking_id", candidate.booking_id);
    if (recordError) throw new Error(`Couldn’t record a rebook pilot outcome (${recordError.code})`);
    if (outcome === "needs_review") summary.needsReview += 1;
    else summary[outcome] += 1;
  }
  return summary;
}
