import twilio from "twilio";

import { logDelivery } from "@/lib/email/log";
import { createAdminClient } from "@/lib/supabase/admin";
import { optedInMobile } from "./booking-sms-preferences";
import { bookingSmsConfig } from "./sms-config";

const updates = {
  requested: "We've received your booking request and we're finding a cleaner.",
  accepted: "A cleaner has accepted your booking. Check your account for the details.",
  en_route: "Your cleaner is on the way. You can track their journey in your booking.",
  extra_time: "Your cleaner has asked for more time. Open your booking to review the cost and decide.",
  no_cleaner: "Sorry, no cleaner was available. We've cancelled your booking at no charge.",
};

type Update = keyof typeof updates;

export function bookingSmsBody(event: Update) {
  return "Mundoria: " + updates[event] + " Stop texts: https://www.mundoria.co.uk/profile";
}

/** Only server-side booking transitions can request one of the fixed messages. */
export async function sendBookingSms(bookingId: string, userId: string, event: Update) {
  const config = bookingSmsConfig();
  if (!config) return false;
  const log = {
    channel: "sms" as const,
    data: { booking_id: bookingId },
    subject: updates[event],
    template: "sms.booking." + event,
    userId,
  };
  try {
    // Re-read immediately before dispatch. Do not trust a phone number from a request
    // or a preference captured when the customer made the booking.
    const { data, error } = await createAdminClient()
      .from("profiles")
      .select("phone,notification_preferences")
      .eq("id", userId)
      .eq("role", "customer")
      .is("closed_at", null)
      .maybeSingle();
    if (error) throw new Error("Customer preference lookup failed");
    const to = optedInMobile(data?.phone, data?.notification_preferences);
    if (!to) return false;

    const client = twilio(config.keySid, config.secret, {
      accountSid: config.accountSid,
      autoRetry: false,
      timeout: 5000,
    });
    const result = await client.messages.create({
      ...config.sender,
      body: bookingSmsBody(event),
      to,
      validityPeriod: 900,
    });
    // "sent" here means accepted by Twilio, not delivered to a handset.
    await logDelivery({ ...log, providerMessageId: result.sid, status: "sent" });
    return true;
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    // Never persist Twilio exceptions containing credentials, message text or a mobile.
    await logDelivery({
      ...log,
      error: typeof code === "number" ? "Twilio error " + code : "Booking SMS failed",
      status: "failed",
    });
    return false;
  }
}
