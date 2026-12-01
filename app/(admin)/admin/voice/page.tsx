import Link from "next/link";

import { VoiceTestCall } from "@/components/admin/voice-test-call";
import { EmptyState } from "@/components/shared/empty-state";
import { ukDateTime } from "@/lib/admin/format";
import { requireAdminArea } from "@/lib/admin/page-access";
import { isMetaOfferSource } from "@/lib/bookings/percent-offer";
import { callsConfigured, outreachEnabled } from "@/lib/outreach/config";
import { voiceDashboardUrl, voiceHealth } from "@/lib/outreach/voice";
import { createAdminClient } from "@/lib/supabase/admin";
import { zohoSyncBacklog } from "@/lib/zoho/sync-jobs";
import { cn } from "@/lib/utils";

export const metadata = { title: "Voice" };
export const dynamic = "force-dynamic";

const OUTCOME_LABELS: Record<string, string> = {
  booking_link_requested: "Wants the booking link",
  callback_requested: "Wants a call from the team",
  connected: "Spoke (no outcome)",
  do_not_contact: "Do not contact",
  no_conversation: "No conversation",
  not_connected: "No answer",
  not_interested: "Not interested",
  question_for_team: "Question for the team",
  voicemail: "Voicemail",
  wants_to_book: "Wants to book",
};
const NOT_SPOKEN = new Set(["not_connected", "voicemail", "no_conversation"]);
const BOOKING_INTENT = new Set(["wants_to_book", "booking_link_requested"]);

type CallRow = {
  created_at: string;
  duration_seconds: number | null;
  ended_reason: string | null;
  error: string | null;
  id: string;
  lead: { first_name: string | null; id: string; last_name: string | null; phone: string | null; source: string } | null;
  outcome: string | null;
  purpose: string;
  recording_url: string | null;
  status: string;
  summary: string | null;
  transcript: string | null;
};

function duration(seconds: number | null) {
  if (!seconds) return "—";
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, "0")}s` : `${seconds}s`;
}

export default async function AdminVoicePage() {
  const access = await requireAdminArea("leads");
  const admin = createAdminClient();
  const monthAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const [health, recent, month, zoho] = await Promise.all([
    voiceHealth(),
    admin
      .from("outreach_calls")
      .select(
        "id,created_at,purpose,status,outcome,summary,transcript,recording_url,duration_seconds,ended_reason,error,lead:leads(id,first_name,last_name,phone,source)",
      )
      .order("created_at", { ascending: false })
      .limit(100),
    admin
      .from("outreach_calls")
      .select("status,outcome,duration_seconds,lead:leads(source)")
      .gte("created_at", monthAgo)
      .limit(5000),
    zohoSyncBacklog().catch(() => null),
  ]);

  // 20%-off (Meta) leads are only for admins with that section.
  const visible = (source: string | null | undefined) => access.meta_leads || !isMetaOfferSource(source ?? "");
  const one = <T,>(value: T | T[] | null): T | null => (Array.isArray(value) ? (value[0] ?? null) : value);
  const calls = ((recent.data ?? []) as unknown as Array<CallRow & { lead: CallRow["lead"] | CallRow["lead"][] }>)
    .map((row) => ({ ...row, lead: one(row.lead) }))
    .filter((row) => visible(row.lead?.source));
  const monthRows = ((month.data ?? []) as unknown as Array<{
    duration_seconds: number | null;
    lead: { source: string } | { source: string }[] | null;
    outcome: string | null;
    status: string;
  }>).filter((row) => visible(one(row.lead)?.source));

  const ended = monthRows.filter((row) => row.status === "ended");
  const spoke = ended.filter((row) => row.outcome && !NOT_SPOKEN.has(row.outcome));
  const intent = ended.filter((row) => row.outcome && BOOKING_INTENT.has(row.outcome));
  const failed = monthRows.filter((row) => row.status === "failed");
  const minutes = Math.round(ended.reduce((sum, row) => sum + (row.duration_seconds ?? 0), 0) / 60);
  const outcomeCounts = new Map<string, number>();
  for (const row of ended) {
    const key = row.outcome ?? "not_connected";
    outcomeCounts.set(key, (outcomeCounts.get(key) ?? 0) + 1);
  }

  const configured = callsConfigured();
  const webhookReady = (process.env.MUNDORIA_VOICE_WEBHOOK_SECRET?.trim().length ?? 0) >= 16;
  const dashboard = voiceDashboardUrl();
  const checks = [
    { label: "Connected", ok: configured, off: "MUNDORIA_VOICE_URL, _API_KEY or _AGENT_UUID missing" },
    {
      label: health.configured && health.ok ? `Server up (${health.latencyMs} ms)` : "Server",
      ok: health.configured && health.ok,
      off: health.configured ? "The voice server didn't answer its health check" : "Not connected",
    },
    { label: "Call results", ok: webhookReady, off: "MUNDORIA_VOICE_WEBHOOK_SECRET missing (16+ characters)" },
    { label: "Automatic calls", ok: outreachEnabled(), off: "OUTREACH_ENABLED is off: only manual and test calls" },
    {
      label: zoho ? `Zoho sync${zoho.pending ? ` (${zoho.pending} waiting)` : ""}` : "Zoho sync",
      ok: Boolean(zoho && !zoho.failedLastDay && (!zoho.oldestPendingAt || Date.now() - Date.parse(zoho.oldestPendingAt) < 60 * 60_000)),
      off: zoho
        ? `${zoho.failedLastDay} change(s) Zoho refused in the last day; ${zoho.pending} waiting${
            zoho.oldestPendingAt ? `, oldest since ${ukDateTime(zoho.oldestPendingAt)}` : ""
          }. See zoho_sync_jobs.last_error.`
        : "Couldn't read the Zoho sync queue",
    },
  ];
  const tiles = [
    { label: "Calls (30 days)", value: monthRows.length },
    { label: "Answered by a person", value: ended.length ? `${Math.round((spoke.length / ended.length) * 100)}%` : "—" },
    { label: "Want to book", value: intent.length },
    { label: "Minutes on calls", value: minutes },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {checks.map((check) => (
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1",
              check.ok ? "bg-emerald-50 text-emerald-800 ring-emerald-200" : "bg-slate-100 text-slate-600 ring-slate-200",
            )}
            key={check.label}
            title={check.ok ? "Ready" : check.off}
          >
            <span aria-hidden className={cn("h-1.5 w-1.5 rounded-full", check.ok ? "bg-emerald-500" : "bg-slate-400")} />
            {check.label}
            {check.ok ? "" : ": off"}
          </span>
        ))}
        {dashboard ? (
          <a
            className="ml-auto inline-flex h-9 items-center rounded-full bg-[#1c133b] px-4 text-sm font-semibold text-white hover:bg-[#312c79]"
            href={dashboard}
            rel="noopener noreferrer"
            target="_blank"
          >
            Open Mundoria Voice
          </a>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div className="rounded-xl border bg-card px-4 py-3" key={tile.label}>
            <p className="text-xs font-medium text-muted-foreground">{tile.label}</p>
            <p className="mt-1 text-2xl font-semibold text-[#1c133b]">{tile.value}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold text-[#1c133b]">Test the agent</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Rings your phone with the same agent and wording leads get. Test calls aren&apos;t logged against a lead.
          </p>
          <div className="mt-4">
            <VoiceTestCall disabled={!configured} />
          </div>
        </section>
        <section className="rounded-xl border bg-card p-5">
          <h2 className="font-semibold text-[#1c133b]">Outcomes (30 days)</h2>
          {outcomeCounts.size ? (
            <ul className="mt-3 space-y-1.5 text-sm">
              {Array.from(outcomeCounts.entries())
                .sort((a, b) => b[1] - a[1])
                .map(([key, count]) => (
                  <li className="flex justify-between gap-3" key={key}>
                    <span>{OUTCOME_LABELS[key] ?? key.replaceAll("_", " ")}</span>
                    <span className="font-semibold text-[#1c133b]">{count}</span>
                  </li>
                ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No finished calls in the last 30 days.</p>
          )}
          {failed.length ? (
            <p className="mt-3 text-xs text-[#b4532a]">{failed.length} call(s) couldn&apos;t start. Hover a failed row below for the reason.</p>
          ) : null}
        </section>
      </div>

      <section className="rounded-xl border bg-card">
        <div className="border-b px-5 py-4">
          <h2 className="font-semibold text-[#1c133b]">Recent calls</h2>
          <p className="mt-1 text-sm text-muted-foreground">The latest 100 AI calls to leads, newest first.</p>
        </div>
        {calls.length ? (
          <ul className="divide-y">
            {calls.map((call) => {
              const name = [call.lead?.first_name, call.lead?.last_name].filter(Boolean).join(" ") || call.lead?.phone || "Lead";
              const outcome = call.status === "failed" ? "Couldn't start" : call.status !== "ended" ? "In progress" : (OUTCOME_LABELS[call.outcome ?? ""] ?? call.outcome ?? "—");
              return (
                <li className="px-5 py-4 text-sm" key={call.id}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <div className="min-w-0">
                      {call.lead ? (
                        <Link className="font-semibold text-[#312c79] hover:underline" href={`/admin/leads/${call.lead.id}`}>
                          {name}
                        </Link>
                      ) : (
                        <span className="font-semibold">{name}</span>
                      )}
                      <span className="ml-2 text-muted-foreground">{call.purpose}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span>{ukDateTime(call.created_at)}</span>
                      <span>{duration(call.duration_seconds)}</span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 font-semibold",
                          call.status === "failed"
                            ? "bg-[#fbeee7] text-[#b4532a]"
                            : BOOKING_INTENT.has(call.outcome ?? "")
                              ? "bg-emerald-50 text-emerald-800"
                              : "bg-slate-100 text-slate-700",
                        )}
                        title={call.error ?? call.ended_reason ?? undefined}
                      >
                        {outcome}
                      </span>
                    </div>
                  </div>
                  {call.summary ? <p className="mt-2 text-[#1c133b]">{call.summary}</p> : null}
                  {call.recording_url || call.transcript ? (
                    <div className="mt-2 flex flex-wrap items-start gap-4">
                      {call.recording_url ? (
                        <audio className="h-9 max-w-full" controls preload="none" src={call.recording_url}>
                          <a href={call.recording_url}>Recording</a>
                        </audio>
                      ) : null}
                      {call.transcript ? (
                        <details className="min-w-0 flex-1">
                          <summary className="cursor-pointer text-xs font-semibold text-[#312c79]">Transcript</summary>
                          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg bg-[#f7f5fb] p-3 font-sans text-xs leading-5 text-[#1c133b]">
                            {call.transcript}
                          </pre>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="p-5">
            <EmptyState
              message="When the lead automation or someone on the Leads page calls a lead, the call appears here with its recording and transcript."
              title="No AI calls yet"
            />
          </div>
        )}
      </section>
    </div>
  );
}
