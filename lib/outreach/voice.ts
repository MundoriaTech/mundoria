import { timingSafeEqual } from "node:crypto";

/**
 * Client for Mundoria Voice, Mundoria's self-hosted voice agent server
 * (repo mundoria-technologies/mundoria-voice). Calls are placed by running the
 * lead-call agent by its Agent UUID; the agent's webhook node posts the
 * result to /api/webhooks/voice. Setup: docs/voice-agent.md.
 */

export type VoiceConfig = {
  agentUuid: string;
  apiKey: string;
  fromPhoneNumberId: number | null;
  telephonyConfigurationId: number | null;
  url: string;
};

function optionalId(value: string | undefined) {
  const parsed = Number.parseInt(value?.trim() ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function voiceConfig(): VoiceConfig | null {
  const url = process.env.MUNDORIA_VOICE_URL?.trim().replace(/\/+$/, "");
  const apiKey = process.env.MUNDORIA_VOICE_API_KEY?.trim();
  const agentUuid = process.env.MUNDORIA_VOICE_AGENT_UUID?.trim();
  if (!url || !apiKey || !agentUuid || !/^https?:\/\//.test(url)) return null;
  return {
    agentUuid,
    apiKey,
    fromPhoneNumberId: optionalId(process.env.MUNDORIA_VOICE_FROM_NUMBER_ID),
    telephonyConfigurationId: optionalId(process.env.MUNDORIA_VOICE_TELEPHONY_CONFIG_ID),
    url,
  };
}

/** Values the agent's prompt reads as {{initial_context.*}}. */
export type VoiceCallContext = Record<string, string>;

/**
 * Start the lead-call agent on a phone number (E.164). Resolves with the run
 * id Mundoria Voice gives the call, or the reason it could not start.
 */
export async function startVoiceRun(input: { context: VoiceCallContext; phone: string }) {
  const config = voiceConfig();
  if (!config) return { error: "calls_not_configured", ok: false as const };
  const response = await fetch(
    `${config.url}/api/v1/public/agent/workflow/${encodeURIComponent(config.agentUuid)}`,
    {
      body: JSON.stringify({
        initial_context: input.context,
        phone_number: input.phone,
        ...(config.telephonyConfigurationId ? { telephony_configuration_id: config.telephonyConfigurationId } : {}),
        ...(config.fromPhoneNumberId ? { from_phone_number_id: config.fromPhoneNumberId } : {}),
      }),
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-API-Key": config.apiKey },
      method: "POST",
      signal: AbortSignal.timeout(15_000),
    },
  );
  const payload = (await response.json().catch(() => ({}))) as {
    detail?: unknown;
    status?: string;
    workflow_run_id?: number;
  };
  if (!response.ok || typeof payload.workflow_run_id !== "number") {
    const detail =
      typeof payload.detail === "string"
        ? payload.detail
        : Array.isArray(payload.detail)
          ? "The voice server rejected the call details"
          : `HTTP ${response.status}`;
    return { error: detail.slice(0, 300), ok: false as const };
  }
  return { ok: true as const, runId: String(payload.workflow_run_id), status: payload.status ?? "queued" };
}

/** The agent's webhook node sends `Authorization: Bearer MUNDORIA_VOICE_WEBHOOK_SECRET`. */
export function voiceWebhookAuthorized(request: Request) {
  const secret = process.env.MUNDORIA_VOICE_WEBHOOK_SECRET?.trim();
  if (!secret || secret.length < 16) return false;
  const header = request.headers.get("authorization") ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * The transcript text behind a run's public transcript link. Only fetched
 * from the configured voice server, never from another host in the payload.
 */
export async function fetchVoiceTranscript(transcriptUrl: string | null) {
  const config = voiceConfig();
  if (!config || !transcriptUrl) return null;
  let target: URL;
  try {
    target = new URL(transcriptUrl, config.url);
  } catch {
    return null;
  }
  if (target.origin !== new URL(config.url).origin) return null;
  try {
    const response = await fetch(target, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const text = await response.text();
    return transcriptText(text).slice(0, 20_000) || null;
  } catch {
    return null;
  }
}

/** Transcripts download as plain text or as JSON turns; keep "Speaker: words" lines. */
function transcriptText(raw: string) {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("[") && !trimmed.startsWith("{")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    const turns = Array.isArray(parsed)
      ? parsed
      : ((parsed as { transcript?: unknown; messages?: unknown }).transcript ??
        (parsed as { messages?: unknown }).messages);
    if (!Array.isArray(turns)) return trimmed;
    return turns
      .map((turn) => {
        const item = turn as { content?: unknown; role?: unknown; speaker?: unknown; text?: unknown };
        const who = String(item.speaker ?? item.role ?? "").replace(/^assistant$/i, "Agent").replace(/^user$/i, "Caller");
        const words = String(item.text ?? item.content ?? "").trim();
        return words ? `${who ? `${who}: ` : ""}${words}` : null;
      })
      .filter(Boolean)
      .join("\n");
  } catch {
    return trimmed;
  }
}

let cachedWorkflowId: { agentUuid: string; id: number } | null = null;

async function voiceGet<T>(config: VoiceConfig, path: string): Promise<T | null> {
  const response = await fetch(`${config.url}${path}`, {
    cache: "no-store",
    headers: { "X-API-Key": config.apiKey },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}

/** The agent's numeric workflow id (run lookups need it), from its Agent UUID. */
async function leadCallWorkflowId(config: VoiceConfig) {
  if (cachedWorkflowId?.agentUuid === config.agentUuid) return cachedWorkflowId.id;
  const workflows = await voiceGet<Array<{ id: number; workflow_uuid?: string | null }>>(config, "/api/v1/workflow/fetch");
  const match = workflows?.find((workflow) => workflow.workflow_uuid === config.agentUuid);
  if (!match) return null;
  cachedWorkflowId = { agentUuid: config.agentUuid, id: match.id };
  return match.id;
}

export type VoiceRun = {
  cost_info?: { call_duration_seconds?: number | string | null } | null;
  gathered_context?: Record<string, unknown> | null;
  id: number;
  is_completed: boolean;
  recording_public_url?: string | null;
  recording_url?: string | null;
  transcript_public_url?: string | null;
  transcript_url?: string | null;
};

/**
 * One run of the lead-call agent, read from the voice server. Used to recover
 * a call's result when its webhook never arrived. Null when unreachable.
 */
export async function fetchVoiceRun(runId: string): Promise<VoiceRun | null> {
  const config = voiceConfig();
  if (!config || !/^\d+$/.test(runId)) return null;
  try {
    const workflowId = await leadCallWorkflowId(config);
    if (!workflowId) return null;
    return await voiceGet<VoiceRun>(config, `/api/v1/workflow/${workflowId}/runs/${runId}`);
  } catch {
    return null;
  }
}

/** Is the voice server up? Used by the admin Voice page. */
export async function voiceHealth() {
  const config = voiceConfig();
  if (!config) return { configured: false as const };
  const started = Date.now();
  try {
    const response = await fetch(`${config.url}/api/v1/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    return { configured: true as const, latencyMs: Date.now() - started, ok: response.ok, status: response.status };
  } catch {
    return { configured: true as const, latencyMs: null, ok: false, status: null };
  }
}

/** Where staff open the agent builder (the voice server's dashboard). */
export function voiceDashboardUrl() {
  return voiceConfig()?.url ?? null;
}
