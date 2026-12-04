import { createAdminClient } from "@/lib/supabase/admin";

export type DeliveryChannel = "email" | "sms" | "push";
export type EmailLogStatus =
  | "sent"
  | "failed"
  | "skipped"
  | "delivered"
  | "delivery_delayed"
  | "bounced"
  | "complained";

const HARD_FAIL = new Set(["failed", "bounced", "complained"]);

function bookingIdFrom(data: Record<string, unknown>) {
  for (const key of ["bookingId", "booking_id"]) {
    const value = data[key];
    if (typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)) return value;
  }
  return null;
}

function userIdFrom(data: Record<string, unknown>) {
  for (const key of ["userId", "user_id", "customerId", "customer_id", "cleanerId", "cleaner_id"]) {
    const value = data[key];
    if (typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)) return value;
  }
  return null;
}

async function raiseDeliveryFailure(row: {
  bookingId: string | null;
  channel: DeliveryChannel;
  error: string | null;
  recipient: string;
  subject: string | null;
  template: string;
  userId: string | null;
}) {
  try {
    const { upsertActionItem } = await import("@/lib/admin/action-items");
    const day = new Date().toISOString().slice(0, 10);
    const who = row.userId ?? row.recipient.slice(0, 40);
    await upsertActionItem({
      bookingId: row.bookingId,
      customerId: row.userId,
      dedupeKey: `delivery_failed:${row.channel}:${who}:${row.template}:${day}`,
      detail: row.error?.slice(0, 280) ?? `${row.channel} delivery failed`,
      priority: row.channel === "sms" ? "high" : "normal",
      title: `${row.channel.toUpperCase()} failed: ${row.subject || row.template}`.slice(
        0,
        120,
      ),
      type: "delivery_failed",
    });
  } catch (error) {
    console.error("[delivery] couldn't raise failure action item", error);
  }
}

/**
 * Record a channel delivery attempt. Never throws: logging must not stop
 * the work that tried to send.
 */
export async function logDelivery(input: {
  channel?: DeliveryChannel;
  data?: Record<string, unknown>;
  error?: string | null;
  providerMessageId?: string | null;
  recipientPhone?: string | null;
  status: EmailLogStatus;
  subject?: string | null;
  template: string;
  to?: string | string[] | null;
  userId?: string | null;
}) {
  try {
    const admin = createAdminClient();
    const channel = input.channel ?? "email";
    const bookingId = bookingIdFrom(input.data ?? {});
    const explicitUserId = input.userId ?? userIdFrom(input.data ?? {});

    if (channel === "email") {
      const recipients = (Array.isArray(input.to) ? input.to : [input.to ?? ""])
        .map((email) => String(email).trim())
        .filter(Boolean);
      if (!recipients.length) return;
      const { data: people } = await admin
        .from("profiles")
        .select("id,email")
        .in("email", recipients);
      const byEmail = new Map(
        (people ?? []).map((row) => [
          String(row.email).toLowerCase(),
          row.id as string,
        ]),
      );
      const rows = recipients.map((email) => {
        const userId = byEmail.get(email.toLowerCase()) ?? explicitUserId;
        return {
          booking_id: bookingId,
          channel,
          error: input.error?.slice(0, 500) ?? null,
          provider_message_id: input.providerMessageId ?? null,
          recipient_email: userId ? null : email,
          recipient_phone: null,
          status: input.status,
          subject: input.subject?.slice(0, 300) ?? null,
          template: input.template,
          user_id: userId,
        };
      });
      await admin.from("email_log").insert(rows);
      if (HARD_FAIL.has(input.status)) {
        for (const row of rows) {
          await raiseDeliveryFailure({
            bookingId,
            channel,
            error: row.error,
            recipient: row.recipient_email ?? row.user_id ?? "unknown",
            subject: row.subject,
            template: row.template,
            userId: row.user_id,
          });
        }
      }
      return;
    }

    const phone = input.recipientPhone?.trim() || null;
    const row = {
      booking_id: bookingId,
      channel,
      error: input.error?.slice(0, 500) ?? null,
      provider_message_id: input.providerMessageId ?? null,
      recipient_email: null,
      recipient_phone: phone,
      status: input.status,
      subject: input.subject?.slice(0, 300) ?? null,
      template: input.template,
      user_id: explicitUserId,
    };
    await admin.from("email_log").insert(row);
    if (HARD_FAIL.has(input.status)) {
      await raiseDeliveryFailure({
        bookingId,
        channel,
        error: row.error,
        recipient: phone ?? explicitUserId ?? "unknown",
        subject: row.subject,
        template: row.template,
        userId: explicitUserId,
      });
    }
  } catch (error) {
    console.error("[delivery] couldn't write email_log", error);
  }
}

/**
 * Record an email in email_log, one row per recipient. Recipients with an
 * account are stored by account, not by address. Never throws: logging must
 * not stop an email or the work that sent it.
 */
export async function logEmail(input: {
  data?: Record<string, unknown>;
  error?: string | null;
  providerMessageId?: string | null;
  status: EmailLogStatus;
  subject?: string | null;
  template: string;
  to: string | string[];
}) {
  return logDelivery({
    channel: "email",
    data: input.data,
    error: input.error,
    providerMessageId: input.providerMessageId,
    status: input.status,
    subject: input.subject,
    template: input.template,
    to: input.to,
  });
}

/** Raise a failure task for an existing log row (e.g. Resend bounce webhook). */
export async function raiseDeliveryFailureForLog(input: {
  bookingId?: string | null;
  channel?: DeliveryChannel;
  error?: string | null;
  logId: string;
  recipient?: string | null;
  status: string;
  subject?: string | null;
  template: string;
  userId?: string | null;
}) {
  if (!HARD_FAIL.has(input.status)) return;
  await raiseDeliveryFailure({
    bookingId: input.bookingId ?? null,
    channel: input.channel ?? "email",
    error: input.error ?? null,
    recipient: input.recipient ?? input.userId ?? input.logId,
    subject: input.subject ?? null,
    template: input.template,
    userId: input.userId ?? null,
  });
}
