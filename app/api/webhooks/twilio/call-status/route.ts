import { NextResponse } from "next/server";
import twilio from "twilio";

import { createAdminClient } from "@/lib/supabase/admin";

/** Twilio tells us a booking call ended. Signed with the auth token. */
export async function POST(request: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const form = await request.formData();
  const params: Record<string, string> = {};
  form.forEach((value, key) => {
    params[key] = String(value);
  });
  const signature = request.headers.get("x-twilio-signature") ?? "";
  const url = `${process.env.NEXT_PUBLIC_APP_URL}${new URL(request.url).pathname}${new URL(request.url).search}`;
  if (!token || !twilio.validateRequest(token, signature, url, params)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 403 });
  }
  const callId = new URL(request.url).searchParams.get("call");
  if (callId) {
    await createAdminClient()
      .from("booking_calls")
      .update({ ended_at: new Date().toISOString(), status: params.CallStatus ?? "completed" })
      .eq("id", callId);
  }
  return new NextResponse("<Response/>", { headers: { "content-type": "text/xml" } });
}
