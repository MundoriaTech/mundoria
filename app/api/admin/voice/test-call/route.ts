import { NextResponse } from "next/server";
import { z } from "zod";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { ukPhoneSchema } from "@/lib/auth/schemas";
import { appUrl, toE164 } from "@/lib/outreach/config";
import { startVoiceRun } from "@/lib/outreach/voice";

export const dynamic = "force-dynamic";

const schema = z.object({
  phone: ukPhoneSchema,
  scenario: z.enum(["callback", "free_hour", "percent_offer"]).default("callback"),
});

/**
 * Place a test call from the lead-call agent to a staff phone. Nothing is
 * logged against a lead; the call's result shows in the Mundoria Voice
 * dashboard (the webhook ignores runs it did not start for a lead).
 */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!(await adminAccessFor(auth.profile.email)).leads) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the number." }, { status: 400 });
  }
  const phone = toE164(parsed.data.phone);
  if (!phone) return NextResponse.json({ error: "Enter a full UK phone number." }, { status: 400 });

  const { scenario } = parsed.data;
  const firstName = (auth.profile.full_name ?? "").trim().split(/\s+/)[0] || "there";
  const started = await startVoiceRun({
    context: {
      booking_url: `${appUrl()}/booking/new`,
      call_row_id: "",
      first_name: firstName,
      lead_id: "",
      offer_eligible: scenario === "free_hour" ? "yes" : "no",
      percent_offer: scenario === "percent_offer" ? "yes" : "no",
      purpose: "Test call from Mundoria admin",
      source: "admin_test",
    },
    phone,
  });

  await logAdminAction({
    action: "voice.test_call",
    adminId: auth.profile.id,
    entityType: "voice",
    metadata: { ok: started.ok, runId: started.ok ? started.runId : null, scenario },
  });
  if (!started.ok) {
    const error =
      started.error === "calls_not_configured"
        ? "Mundoria Voice isn't connected yet (MUNDORIA_VOICE_* settings missing)."
        : `The voice server didn't start the call: ${started.error}`;
    return NextResponse.json({ error }, { status: 400 });
  }
  return NextResponse.json({ ok: true, runId: started.runId });
}
