/**
 * AI phone calls through Mundoria Voice (the self-hosted voice agent server,
 * repo mundoria-technologies/mundoria-voice). The lead-call agent (voice,
 * prompt, transfer to a person, call outcomes) is built in the Mundoria Voice
 * dashboard; the website starts it per lead and receives the result on
 * /api/webhooks/voice. Setup: docs/voice-agent.md.
 */

import { isMetaOfferSource } from "@/lib/bookings/percent-offer";
import * as Sentry from "@sentry/nextjs";

import { alertAdmins } from "@/lib/notifications/admin";
import { channelBlocked, sendLeadEmail, sendLeadSms } from "@/lib/outreach/channels";
import {
  appUrl,
  callsConfigured,
  MAX_CALL_ATTEMPTS,
  toE164,
  withinSendingHours,
} from "@/lib/outreach/config";
import {
  advanceStatus,
  getLead,
  leadName,
  logLeadEvent,
  optOutLead,
  updateLead,
  type LeadRow,
} from "@/lib/outreach/leads";
import { fetchVoiceRun, fetchVoiceTranscript, startVoiceRun } from "@/lib/outreach/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { CRM_ENQUIRY_STATUS, CRM_LEAD_STATUS } from "@/lib/zoho/mapping";
import { noteSalesLeadInZoho, setSalesLeadStatusInZoho } from "@/lib/zoho/sync-jobs";

export const VOICE_PROVIDER = "mundoria_voice";

/** The lead-call agent's call dispositions (Settings → Call disposition). */
export const CALL_OUTCOMES = [
  "wants_to_book",
  "booking_link_requested",
  "callback_requested",
  "question_for_team",
  "not_interested",
  "do_not_contact",
  "voicemail",
  "no_conversation",
] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** Upstream starter codes some agents keep, as our outcome. */
const OUTCOME_ALIASES: Record<string, CallOutcome> = {
  callback: "callback_requested",
  do_not_call: "do_not_contact",
  qualified: "wants_to_book",
  voicemail_detected: "voicemail",
};

/** Call statuses for a call nobody (human) answered. */
const NOT_CONNECTED = /no-answer|no_answer|busy|voicemail|failed|error|canceled|cancelled|not[-_]found|invalid|silence|unreachable/i;

/** Everything a lead call needs to know, as the agent's {{initial_context.*}} values. */
export function leadCallContext(lead: LeadRow, purpose: string, callRowId: string | null) {
  return {
    booking_url: `${appUrl()}/booking/new`,
    call_row_id: callRowId ?? "",
    first_name: lead.first_name || "there",
    lead_id: lead.id,
    // Free hour (ads page, site popup) and 20% off the first clean (Meta page).
    offer_eligible: /free|book-2-get-1|1h/i.test(lead.source) ? "yes" : "no",
    percent_offer: isMetaOfferSource(lead.source) ? "yes" : "no",
    purpose,
    source: lead.source,
  };
}

export async function startLeadCall(lead: LeadRow, purpose: string, enrollmentId?: string | null) {
  const admin = createAdminClient();
  const skip = async (reason: string) => {
    await logLeadEvent(lead.id, "call.skipped", `AI call skipped: ${reason}`, { enrollmentId, purpose });
    return { ok: false, reason };
  };

  if (!callsConfigured()) return skip("calls_not_configured");
  const blocked = await channelBlocked(lead, "call");
  if (blocked) return skip(blocked);
  if (!withinSendingHours()) return skip("outside_calling_hours");
  const phone = toE164(lead.phone ?? "");
  if (!phone) return skip("no_valid_phone");
  const { count } = await admin
    .from("outreach_calls")
    .select("id", { count: "exact", head: true })
    .eq("lead_id", lead.id)
    .neq("status", "failed");
  if ((count ?? 0) >= MAX_CALL_ATTEMPTS) return skip(`already_called_${count}_times`);

  const { data: row } = await admin
    .from("outreach_calls")
    .insert({ lead_id: lead.id, provider: VOICE_PROVIDER, purpose, status: "queued" })
    .select("id")
    .single();

  try {
    const started = await startVoiceRun({
      context: leadCallContext(lead, purpose, (row?.id as string | undefined) ?? null),
      phone,
    });
    if (!started.ok) {
      await admin.from("outreach_calls").update({ error: started.error, status: "failed" }).eq("id", row?.id);
      await logLeadEvent(lead.id, "call.failed", `AI call could not start: ${started.error}`);
      return { ok: false, reason: started.error };
    }
    await admin
      .from("outreach_calls")
      .update({ provider_call_id: started.runId, status: started.status })
      .eq("id", row?.id);
    await logLeadEvent(lead.id, "call.started", `AI call placed (${purpose})`, { voiceRunId: started.runId });
    return { ok: true };
  } catch (error) {
    Sentry.captureException(error);
    await admin.from("outreach_calls").update({ error: String(error), status: "failed" }).eq("id", row?.id);
    return { ok: false, reason: String(error) };
  }
}

/**
 * What the lead-call agent's webhook node posts when a run ends (answered or
 * not). The template lives in docs/voice-agent.md. Unset template variables
 * can arrive empty or as the literal "{{...}}", so every field is optional.
 */
export type VoiceCallEndedPayload = {
  call_row_id?: string;
  call_status?: string;
  call_time?: string;
  callback_time?: string;
  disposition?: string;
  call_disposition?: string;
  duration?: string | number;
  lead_id?: string;
  notes?: string;
  recording_url?: string;
  run_id?: string | number;
  summary?: string;
  transcript_url?: string;
};

function field(value: unknown) {
  if (value === null || value === undefined) return "";
  const text = String(value).trim();
  return /^\{\{.*\}\}$/.test(text) || text === "None" || text === "null" ? "" : text;
}

function outcomeFrom(raw: string): CallOutcome | "" {
  const code = raw.toLowerCase();
  if ((CALL_OUTCOMES as readonly string[]).includes(code)) return code as CallOutcome;
  return OUTCOME_ALIASES[code] ?? "";
}

export async function handleVoiceCallEnded(body: VoiceCallEndedPayload) {
  const runId = field(body.run_id);
  const callRowId = field(body.call_row_id);
  if (!runId && !callRowId) return { ignored: true };
  const admin = createAdminClient();
  let query = admin.from("outreach_calls").select("id,lead_id,status");
  query = runId ? query.eq("provider_call_id", runId) : query.eq("id", callRowId);
  const { data: found } = await query.maybeSingle();
  let call = found;
  if (!call && runId && /^[0-9a-f-]{36}$/i.test(callRowId)) {
    // The trigger response was lost; the row id from the context still matches.
    const { data } = await admin.from("outreach_calls").select("id,lead_id,status").eq("id", callRowId).maybeSingle();
    call = data;
  }
  if (!call) return { ignored: true };
  // Webhooks are retried: a second delivery for an ended call changes nothing.
  if (call.status === "ended") return { duplicate: true, ok: true };

  const disposition = field(body.disposition) || field(body.call_disposition);
  const callStatus = field(body.call_status);
  const outcome = outcomeFrom(disposition);
  const durationNumber = Number.parseFloat(field(body.duration));
  const duration = Number.isFinite(durationNumber) ? Math.max(0, Math.round(durationNumber)) : null;
  const endedReason = callStatus || disposition;
  const connected =
    !NOT_CONNECTED.test(`${callStatus} ${outcome ? "" : disposition}`) &&
    outcome !== "voicemail" &&
    outcome !== "no_conversation" &&
    (duration ?? 0) >= 15;
  const analysis = {
    structuredData: { callback_time: field(body.callback_time) || undefined, notes: field(body.notes) || undefined },
    summary: field(body.summary) || undefined,
  };
  const transcript = await fetchVoiceTranscript(field(body.transcript_url) || null);

  // Claim the result atomically: the webhook (and its retries) and the
  // reconcile job can arrive together, and only one may send follow-ups.
  const { data: claimed, error: claimError } = await admin
    .from("outreach_calls")
    .update({
      duration_seconds: duration,
      ended_at: new Date().toISOString(),
      ended_reason: endedReason || null,
      error: null,
      outcome: outcome || (connected ? "connected" : "not_connected"),
      provider_call_id: runId || undefined,
      recording_url: field(body.recording_url) || null,
      status: "ended",
      summary: analysis.summary ?? null,
      transcript,
    })
    .eq("id", call.id)
    .neq("status", "ended")
    .select("id")
    .maybeSingle();
  // A database error is thrown so the webhook answers 500 and is retried.
  if (claimError) throw new Error(`Could not save the call result (${claimError.code})`);
  if (!claimed) return { duplicate: true, ok: true };

  let lead = await getLead(call.lead_id as string);
  if (!lead) return { ok: true };
  await logLeadEvent(
    lead.id,
    "call.ended",
    `AI call ended: ${outcome || (connected ? "spoke" : "no answer")}${analysis.summary ? `. ${analysis.summary}` : ""}`,
    { duration, endedReason, outcome },
  );

  if (connected) {
    lead = await advanceStatus(lead, "engaged");
    // Tell the running journey not to call again.
    const { data: active } = await admin
      .from("outreach_enrollments")
      .select("id,context")
      .eq("lead_id", lead.id)
      .eq("status", "active");
    for (const row of active ?? []) {
      await admin
        .from("outreach_enrollments")
        .update({ context: { ...(row.context as object), callConnected: true } })
        .eq("id", row.id);
    }
  }

  // Zoho: the call's result goes on the person's Sales lead.
  await noteSalesLeadInZoho(
    lead.id,
    `AI call: ${outcome ? outcome.replaceAll("_", " ") : connected ? "spoke" : "no answer"}`,
    [
      `Duration: ${duration ?? 0}s.${endedReason ? ` Ended: ${endedReason}.` : ""}`,
      analysis.summary ? `Summary: ${analysis.summary}` : null,
      analysis.structuredData?.callback_time ? `Callback time: ${analysis.structuredData.callback_time}` : null,
      analysis.structuredData?.notes ? `Notes: ${analysis.structuredData.notes}` : null,
      `${appUrl()}/admin/leads/${lead.id}`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  if (outcome === "not_interested" || outcome === "do_not_contact") {
    await setSalesLeadStatusInZoho(lead.id, CRM_LEAD_STATUS.nurtureClosed, CRM_ENQUIRY_STATUS.unqualified);
  } else if (connected) {
    await setSalesLeadStatusInZoho(
      lead.id,
      outcome === "wants_to_book" || outcome === "booking_link_requested"
        ? CRM_LEAD_STATUS.readyToBook
        : outcome === "callback_requested"
          ? CRM_LEAD_STATUS.callbackAgreed
          : CRM_LEAD_STATUS.connectedQualifying,
      CRM_ENQUIRY_STATUS.contacted,
    );
  }

  const name = leadName(lead) || lead.phone || "A lead";
  const bookingUrl = `${appUrl()}/booking/new?utm_source=ai_call`;
  switch (outcome) {
    case "wants_to_book":
    case "booking_link_requested":
      await sendLeadSms(lead, `Thanks for the chat${lead.first_name ? `, ${lead.first_name}` : ""}. Here's your booking link: ${bookingUrl}`, { isReply: true });
      await sendLeadEmail(
        lead,
        {
          actionLabel: "Book your clean",
          actionUrl: bookingUrl,
          body: "Thanks for speaking with us. Here's the link to book your clean; it only takes a couple of minutes. Reply to this email if anything's unclear.",
          subject: "Your booking link",
        },
        { isReply: true },
      );
      break;
    case "callback_requested":
    case "question_for_team":
      await updateLead(lead, {
        needs_human: true,
        needs_human_reason:
          outcome === "callback_requested"
            ? `Wants a call from the team${analysis.structuredData?.callback_time ? ` (${analysis.structuredData.callback_time})` : ""}`
            : `Question for the team: ${analysis.structuredData?.notes ?? analysis.summary ?? "see call"}`,
      });
      await alertAdmins(
        "lead.needs_human",
        `${name} needs a person to call them`,
        analysis.summary ??
          "The automated call ended and they still need someone from the team.",
        {
          leadId: lead.id,
          link: isMetaOfferSource(lead.source)
            ? `${appUrl()}/admin/meta-leads`
            : `${appUrl()}/admin/leads/${lead.id}`,
        },
        { area: isMetaOfferSource(lead.source) ? "meta_leads" : "leads" },
      );
      break;
    case "not_interested":
      await updateLead(lead, { status: "lost" }, { summary: "Not interested (AI call)", type: "lead.status" });
      await admin
        .from("outreach_enrollments")
        .update({ status: "stopped", stop_reason: "not_interested", updated_at: new Date().toISOString() })
        .eq("lead_id", lead.id)
        .eq("status", "active");
      break;
    case "do_not_contact":
      await optOutLead(lead, "all", "Asked not to be contacted on an AI call");
      break;
    default:
      break;
  }
  return { ok: true };
}

/**
 * Safety net for lost results (run-outreach cron, every 5 minutes). A call
 * still open 20 minutes after it started is looked up on the voice server:
 * a finished run is recorded exactly as if its webhook had arrived. A call
 * that never got a run id, or has no result after 2 hours, is marked failed
 * with the reason, so nothing sits "in progress" forever.
 */
export async function reconcileVoiceCalls(limit = 20) {
  const admin = createAdminClient();
  const now = Date.now();
  const { data } = await admin
    .from("outreach_calls")
    .select("id,provider_call_id,created_at,status,lead_id")
    .eq("provider", VOICE_PROVIDER)
    .not("status", "in", "(ended,failed)")
    .lt("created_at", new Date(now - 20 * 60_000).toISOString())
    .order("created_at", { ascending: true })
    .limit(limit);
  const counts = { failed: 0, recovered: 0, waiting: 0 };
  for (const call of data ?? []) {
    const age = now - Date.parse(call.created_at as string);
    const runId = (call.provider_call_id as string | null) ?? "";
    const run = runId ? await fetchVoiceRun(runId) : null;
    if (run?.is_completed) {
      const context = run.gathered_context ?? {};
      const pick = (key: string) => (typeof context[key] === "string" ? (context[key] as string) : "");
      await handleVoiceCallEnded({
        call_row_id: call.id as string,
        call_status: pick("call_status"),
        callback_time: pick("callback_time"),
        disposition: pick("call_disposition"),
        duration: run.cost_info?.call_duration_seconds ?? undefined,
        notes: pick("notes"),
        recording_url: run.recording_public_url ?? run.recording_url ?? undefined,
        run_id: runId,
        summary: pick("call_summary"),
        transcript_url: run.transcript_public_url ?? run.transcript_url ?? undefined,
      });
      counts.recovered += 1;
      continue;
    }
    if (!runId || age > 2 * 60 * 60_000) {
      const error = runId
        ? "No result from Mundoria Voice after 2 hours (webhook not received and the run is not finished)"
        : "The call never got a run id from Mundoria Voice";
      await admin.from("outreach_calls").update({ error, status: "failed" }).eq("id", call.id).neq("status", "ended");
      await logLeadEvent(call.lead_id as string, "call.failed", `AI call failed: ${error}`);
      counts.failed += 1;
      continue;
    }
    counts.waiting += 1;
  }
  return counts;
}
