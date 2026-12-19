import twilio from "twilio";

import { composeAdminAlertEmail } from "@/lib/email/admin-alert";
import { logDelivery } from "@/lib/email/log";
import { sendBrandedEmail } from "@/lib/email/send-email";
import { pushApps, pushExternalId, type PushApp } from "@/lib/notifications/push-identity";
import { createAdminClient } from "@/lib/supabase/admin";

type OneSignalResult = { appId: string; error?: string; id?: string };

async function postToOneSignal(
  app: PushApp,
  target: Record<string, unknown>,
  message: { body: string; data?: Record<string, unknown>; title: string },
): Promise<OneSignalResult> {
  const response = await fetch("https://api.onesignal.com/notifications", {
    body: JSON.stringify({
      app_id: app.appId,
      contents: { en: message.body },
      data: message.data,
      headings: { en: message.title },
      ...target,
    }),
    headers: {
      Authorization: `Key ${app.key}`,
      "Content-Type": "application/json",
    },
    method: "POST",
  });
  const payload = (await response.json().catch(() => ({}))) as {
    errors?: unknown;
    id?: string;
  };
  // OneSignal answers 200 with an empty id when none of the person's devices
  // are in this app; that is not a failure.
  if (response.ok && payload.id) return { appId: app.appId, id: payload.id };
  return {
    appId: app.appId,
    error: response.ok
      ? "No subscribed device"
      : JSON.stringify(payload.errors ?? payload).slice(0, 500),
  };
}

/**
 * Sends a push to every device a person is signed in on (phone apps and the
 * website). `playerId` only marks that the person has enrolled a device; the
 * devices themselves are found through the signed push id.
 */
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
  const apps = pushApps();
  if (!playerId || apps.length === 0) {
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

  const externalId = userId ? pushExternalId(userId) : null;
  // Older senders without a user id reach the one device they enrolled.
  const target = externalId
    ? { include_aliases: { external_id: [externalId] }, target_channel: "push" }
    : { include_subscription_ids: [playerId] };

  try {
    const results = await Promise.all(
      apps.map((app) =>
        postToOneSignal(app, target, { body, data, title }).catch(
          (error): OneSignalResult => ({
            appId: app.appId,
            error:
              error instanceof Error ? error.message : "OneSignal request failed",
          }),
        ),
      ),
    );
    const sent = results.find((result) => result.id);
    if (sent) {
      await logDelivery({
        channel: "push",
        data,
        providerMessageId: results
          .filter((result) => result.id)
          .map((result) => result.id)
          .join(","),
        status: "sent",
        subject: title,
        template: "push.onesignal",
        userId,
      });
      return true;
    }
    const errors = results.map((result) => result.error ?? "").filter(Boolean);
    const onlyMissing = errors.every((error) => error === "No subscribed device");
    await logDelivery({
      channel: "push",
      data,
      error: onlyMissing ? "No subscribed device" : errors.join(" | ").slice(0, 500),
      status: onlyMissing ? "skipped" : "failed",
      subject: title,
      template: "push.onesignal",
      userId,
    });
    return false;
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
  inAppType: "push" | "booking_updated" = "push",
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

  await createInAppNotification(userId, inAppType, title, body, data);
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
  if (
    !process.env.TWILIO_ACCOUNT_SID ||
    !process.env.TWILIO_AUTH_TOKEN ||
    !process.env.TWILIO_PHONE_NUMBER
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
      from: process.env.TWILIO_PHONE_NUMBER,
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
