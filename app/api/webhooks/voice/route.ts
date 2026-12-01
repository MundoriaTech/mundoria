import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { handleVoiceCallEnded, type VoiceCallEndedPayload } from "@/lib/outreach/calls";
import { voiceWebhookAuthorized } from "@/lib/outreach/voice";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Mundoria Voice call results. The lead-call agent's Webhook node posts here
 * when a run ends (answered or not), with a Bearer credential equal to
 * MUNDORIA_VOICE_WEBHOOK_SECRET. Payload template: docs/voice-agent.md.
 */
export async function POST(request: Request) {
  if (!voiceWebhookAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: VoiceCallEndedPayload;
  try {
    body = (await request.json()) as VoiceCallEndedPayload;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  try {
    return NextResponse.json(await handleVoiceCallEnded(body));
  } catch (error) {
    Sentry.captureException(error);
    // 500 so Mundoria Voice retries (it backs off, up to 5 attempts); the
    // handler is idempotent once a call is marked ended.
    return NextResponse.json({ error: "Could not record the call" }, { status: 500 });
  }
}
