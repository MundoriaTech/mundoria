import twilio from "twilio";
import { transactionalSmsSender } from "@/lib/notifications/sms-config";

import { composeAdminAlertEmail } from "@/lib/email/admin-alert";
import { logDelivery } from "@/lib/email/log";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { createAdminClient } from "@/lib/supabase/admin";

export async function sendOneSignalNotification({
  body,
  data,
  playerId,
  title,
  userId = null,
}: {
  body: string;
  data?: Record<string, unknown>;
  playerId: string | null;
  title: string;
  userId?: string | null;
}) {
  if (
    !playerId ||
    !process.env.ONESIGNAL_APP_ID ||
    !process.env.ONESIGNAL_REST_API_KEY
  ) {
    await logDelivery({
      channel: "push",
      data,
      error: !playerId ? "No OneSignal player id" : "OneSignal not configured",
      status: "skipped",
      subject: title,
      template: "push.onesignal",
      userId,
    });
    return false;
  }

  try {
    const response = await fetch("https://api.onesignal.com/notifications", {
      body: JSON.stringify({
        app_id: process.env.ONESIGNAL_APP_ID,
        contents: { en: body },
        data,
        headings: { en: title },
        include_player_ids: [playerId],
      }),
      headers: {
        Authorization: `Key ${process.env.ONESIGNAL_REST_API_KEY}`,
        "Content-Type": "application/json",
      },
      method: "POST",
    });
    const payload = (await response.json().catch(() => ({}))) as {
      errors?: unknown;
      id?: string;
    };
    if (!response.ok) {
      await logDelivery({
        channel: "push",
        data,
        error: JSON.stringify(payload.errors ?? payload).slice(0, 500),
        status: "failed",
        subject: title,
        template: "push.onesignal",
        userId,
      });
      return false;
    }
    await logDelivery({
      channel: "push",
      data,
      providerMessageId: payload.id ?? null,
      status: "sent",
      subject: title,
      template: "push.onesignal",
      userId,
    });
    return true;
  } catch (error) {
    await logDelivery({
      channel: "push",
      data,
      error: error instanceof Error ? error.message : "OneSignal request failed",
      status: "failed",
      subject: title,
      template: "push.onesignal",
      userId,
    });
    return false;
  }
}

export async function createInAppNotification(
  userId: string,
  type: string,
  title: string,
  body: string,
  data: Record<string, unknown> = {},
) {
  return createAdminClient().from("notifications").insert({
    body,
    data,
    title,
    type,
    user_id: userId,
  });
}

export async function sendPushNotification(
  userId: string,
  title: string,
  body: string,
  data: Record<string, unknown> = {},
) {
  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("onesignal_player_id,notification_preferences")
    .eq("id", userId)
    .single();
  const preferences = profile?.notification_preferences as
    | { push?: boolean }
    | undefined;

  await createInAppNotification(userId, "push", title, body, data);
  if (preferences?.push === false) {
    await logDelivery({
      channel: "push",
      data: { ...data, userId },
      error: "Push preference off",
      status: "skipped",
      subject: title,
      template: "push.notification",
      userId,
    });
    return false;
  }
  return sendOneSignalNotification({
    body,
    data: { ...data, userId },
    playerId: profile?.onesignal_player_id ?? null,
    title,
    userId,
  });
}

export async function sendEmail(
  to: string,
  subject: string,
  templateName: string,
  data: Record<string, unknown> = {},
) {
  const briefing = composeAdminAlertEmail(
    templateName,
    subject,
    typeof data.body === "string" ? data.body : subject,
    data,
  );
  return sendBrandedEmail({
    data: briefing,
    subject: briefing.subject,
    template: "admin.alert",
    to,
  });
}

export async function sendSMS(
  phoneNumber: string,
  message: string,
  options: { bookingId?: string | null; userId?: string | null } = {},
) {
  const data = {
    booking_id: options.bookingId ?? null,
    user_id: options.userId ?? null,
  };
  const sender = transactionalSmsSender();
  if (
    !process.env.TWILIO_ACCOUNT_SID ||
    !process.env.TWILIO_AUTH_TOKEN ||
    !sender
  ) {
    await logDelivery({
      channel: "sms",
      data,
      error: "Twilio not configured",
      recipientPhone: phoneNumber,
      status: "skipped",
      subject: message.slice(0, 120),
      template: "sms.transactional",
      userId: options.userId ?? null,
    });
    return false;
  }
  try {
    const result = await twilio(
      process.env.TWILIO_ACCOUNT_SID,
      process.env.TWILIO_AUTH_TOKEN,
    ).messages.create({
      body: message,
      ...sender,
      to: phoneNumber,
    });
    await logDelivery({
      channel: "sms",
      data,
      providerMessageId: result.sid ?? null,
      recipientPhone: phoneNumber,
      status: "sent",
      subject: message.slice(0, 120),
      template: "sms.transactional",
      userId: options.userId ?? null,
    });
    return true;
  } catch (error) {
    await logDelivery({
      channel: "sms",
      data,
      error: error instanceof Error ? error.message : "Twilio send failed",
      recipientPhone: phoneNumber,
      status: "failed",
      subject: message.slice(0, 120),
      template: "sms.transactional",
      userId: options.userId ?? null,
    });
    return false;
  }
}
