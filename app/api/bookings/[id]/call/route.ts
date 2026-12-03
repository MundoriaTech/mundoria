import { NextResponse } from "next/server";
import twilio from "twilio";

import { toE164UkPhone } from "@/lib/stripe/cleaner-connect";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/** Visits where the customer and cleaner may need to speak. */
const CALLABLE = [
  "confirmed",
  "cleaner_en_route",
  "in_progress",
  "awaiting_customer_confirmation",
];

/**
 * Connects the customer and cleaner through the Mundoria number. Twilio
 * rings the caller first; when they answer it dials the other person with
 * the Mundoria number as caller ID, so neither side sees the other's phone.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_PHONE_NUMBER;
  if (!sid || !token || !from) {
    return NextResponse.json({ error: "Calling isn't available right now." }, { status: 503 });
  }

  const admin = createAdminClient();
  const { data: booking } = await admin
    .from("bookings")
    .select("id,customer_id,cleaner_id,status")
    .eq("id", params.id)
    .maybeSingle();
  if (!booking || ![booking.customer_id, booking.cleaner_id].includes(user.id)) {
    return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  }
  if (!booking.cleaner_id || !CALLABLE.includes(booking.status)) {
    return NextResponse.json(
      { error: "Calls open once your cleaner is confirmed and close after the clean." },
      { status: 409 },
    );
  }
  const calleeId = user.id === booking.customer_id ? booking.cleaner_id : booking.customer_id;
  const { data: people } = await admin
    .from("profiles")
    .select("id,phone")
    .in("id", [user.id, calleeId]);
  const callerPhone = toE164UkPhone(people?.find((row) => row.id === user.id)?.phone);
  const calleePhone = toE164UkPhone(people?.find((row) => row.id === calleeId)?.phone);
  if (!callerPhone) {
    return NextResponse.json(
      { error: "Add your mobile number in My account so we can connect the call." },
      { status: 400 },
    );
  }
  if (!calleePhone) {
    return NextResponse.json(
      { error: "We can't reach them by phone right now. Send a message instead." },
      { status: 400 },
    );
  }

  const { data: call, error } = await admin
    .from("booking_calls")
    .insert({ booking_id: booking.id, callee_id: calleeId, caller_id: user.id })
    .select("id")
    .single();
  if (error || !call) {
    return NextResponse.json({ error: error?.message ?? "Unable to start the call." }, { status: 400 });
  }

  const response = new twilio.twiml.VoiceResponse();
  response.say(
    { language: "en-GB", voice: "Polly.Amy" },
    user.id === booking.customer_id
      ? "Connecting you to your Mundoria cleaner."
      : "Connecting you to your Mundoria customer.",
  );
  response.dial({ callerId: from, timeout: 30 }, calleePhone);

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  try {
    const placed = await twilio(sid, token).calls.create({
      from,
      to: callerPhone,
      twiml: response.toString(),
      ...(appUrl?.startsWith("https://")
        ? {
            statusCallback: `${appUrl}/api/webhooks/twilio/call-status?call=${call.id}`,
            statusCallbackEvent: ["completed"],
          }
        : {}),
    });
    await admin
      .from("booking_calls")
      .update({ twilio_call_sid: placed.sid })
      .eq("id", call.id);
  } catch (callError) {
    await admin.from("booking_calls").update({ status: "failed" }).eq("id", call.id);
    return NextResponse.json(
      { error: callError instanceof Error ? callError.message : "Unable to start the call." },
      { status: 502 },
    );
  }
  return NextResponse.json({ callId: call.id, success: true });
}
