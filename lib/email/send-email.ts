import { Resend } from "resend";

import { calendarAttachment, calendarForTemplate, type CalendarRequest } from "@/lib/calendar/invites";
import { filterDeliverableEmails } from "@/lib/email/deliverable";
import { logEmail } from "@/lib/email/log";
import {
  type EmailTemplateId,
  renderEmailTemplate,
} from "@/lib/email/templates";

const DEFAULT_FROM = "Mundoria <hello@mundoria.co.uk>";

export interface SendBrandedEmailInput {
  /**
   * A calendar invite to attach (.ics). Booking emails get one automatically
   * from their template and bookingId; pass false to leave it off.
   */
  calendar?: CalendarRequest | false;
  data?: Record<string, unknown>;
  from?: string;
  /** Extra headers. Anything set here wins over the automatic ones below. */
  headers?: Record<string, string>;
  replyTo?: string;
  subject?: string;
  template: EmailTemplateId;
  to: string | string[];
}

/** Resend tag values only allow letters, numbers, underscores and dashes. */
function tagValue(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** Every send is tagged so delivery can be watched per kind of email. */
function emailTags(template: EmailTemplateId) {
  return [
    { name: "stream", value: tagValue(template.split(".")[0] ?? "system") },
    { name: "template", value: tagValue(template) },
  ];
}

export async function sendBrandedEmail({
  calendar,
  data = {},
  from,
  headers: extraHeaders,
  replyTo,
  subject,
  template,
  to,
}: SendBrandedEmailInput) {
  const rendered = renderEmailTemplate(template, data);
  const finalSubject = subject ?? rendered.subject;
  const log = (status: "sent" | "failed" | "skipped", extra: { error?: string; id?: string | null } = {}) =>
    logEmail({
      data,
      error: extra.error ?? null,
      providerMessageId: extra.id ?? null,
      status,
      subject: finalSubject,
      template,
      to,
    });

  if (!process.env.RESEND_API_KEY) {
    await log("failed", { error: "Email isn't set up (no RESEND_API_KEY)." });
    return false;
  }

  const recipients = filterDeliverableEmails(to);
  // Seed/demo/.local addresses are skipped on purpose, treat as success so
  // callers do not retry, and Resend reputation is not burned by bounces.
  if (!recipients.length) {
    await log("skipped", { error: "Test or undeliverable address." });
    return true;
  }

  // A calendar invite for one recipient: never blocks the email if it fails.
  const calendarRequest = calendar === false ? null : (calendar ?? calendarForTemplate(template, data));
  const attachment =
    calendarRequest && recipients.length === 1
      ? await calendarAttachment(calendarRequest, recipients[0]).catch(() => null)
      : null;

  // Reminder-style emails that carry an unsubscribe link also get the
  // one-click unsubscribe headers (RFC 8058): Gmail and Yahoo increasingly
  // expect them, and their absence pushes mail towards Promotions/Spam.
  const unsubscribeUrl =
    typeof data.unsubscribeUrl === "string" && /^https?:\/\//i.test(data.unsubscribeUrl)
      ? data.unsubscribeUrl
      : null;
  const headers = {
    ...(unsubscribeUrl
      ? {
          "List-Unsubscribe": `<${unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
      : {}),
    ...extraHeaders,
  };

  let sent: { id?: string } | null = null;
  let error: { message: string; name?: string } | null = null;
  try {
    const result = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: from ?? defaultFrom(),
      html: rendered.html,
      replyTo: replyTo ?? defaultReplyTo(),
      subject: finalSubject,
      tags: emailTags(template),
      text: rendered.text,
      to: recipients.length === 1 ? recipients[0] : recipients,
      ...(Object.keys(headers).length ? { headers } : {}),
      ...(attachment ? { attachments: [attachment] } : {}),
    });
    sent = result.data;
    error = result.error;
  } catch (thrown) {
    await logEmail({
      data,
      error: thrown instanceof Error ? thrown.message : "Send failed",
      status: "failed",
      subject: finalSubject,
      template,
      to: recipients,
    });
    throw thrown;
  }

  if (error) {
    console.error("[email] Resend send failed", {
      message: error.message,
      name: error.name,
      template,
    });
    await logEmail({ data, error: error.message, status: "failed", subject: finalSubject, template, to: recipients });
    return false;
  }

  await logEmail({
    data,
    providerMessageId: sent?.id ?? null,
    status: sent?.id ? "sent" : "failed",
    subject: finalSubject,
    template,
    to: recipients,
    ...(sent?.id ? {} : { error: "No message id returned." }),
  });
  return Boolean(sent?.id);
}

function defaultFrom() {
  return process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM;
}

function defaultReplyTo() {
  const raw = process.env.SUPPORT_EMAIL?.trim() || "hello@mundoria.co.uk";
  if (/cleanscape/i.test(raw)) return "hello@mundoria.co.uk";
  return raw;
}

/** Ops inbox for signup / application alerts. Prefer ADMIN_NOTIFICATION_EMAIL. */
export function resolveAdminNotificationEmail() {
  const dedicated = process.env.ADMIN_NOTIFICATION_EMAIL?.trim();
  if (dedicated) return dedicated;
  const support = process.env.SUPPORT_EMAIL?.trim();
  if (support && !/cleanscape/i.test(support)) return support;
  return "hello@mundoria.co.uk";
}
