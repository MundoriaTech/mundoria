import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

import { raiseDeliveryFailureForLog } from "@/lib/email/log";
import { flagTeamInboxBlocked, isTeamInbox } from "@/lib/email/team-inbox";
import { createAdminClient } from "@/lib/supabase/admin";

/** Later or worse news wins; a late "delivered" never hides a bounce. */
const RANK: Record<string, number> = {
  bounced: 4,
  complained: 4,
  delivered: 3,
  delivery_delayed: 2,
  failed: 1,
  sent: 1,
  skipped: 0,
};

const EVENTS: Record<string, string> = {
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delivery_delayed",
  // Resend won't send to an address that bounced or complained before.
  "email.suppressed": "bounced",
};

/** Resend signs webhooks the Svix way: HMAC-SHA256 of "id.timestamp.body". */
function verified(request: Request, body: string) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) return false;
  const id = request.headers.get("svix-id");
  const timestamp = request.headers.get("svix-timestamp");
  const header = request.headers.get("svix-signature");
  if (!id || !timestamp || !header) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return header.split(" ").some((part) => {
    const [, signature] = part.split(",");
    if (!signature) return false;
    const given = Buffer.from(signature, "base64");
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}

/** A tracked link click; Resend retries reuse the Svix id, so a retry is a no-op. */
async function recordClick(
  request: Request,
  data: { click?: { link?: string; timestamp?: string }; email_id?: string } | undefined,
) {
  const eventId = request.headers.get("svix-id");
  const messageId = data?.email_id;
  if (!eventId || !messageId) return NextResponse.json({ ignored: true });
  const at = Date.parse(String(data?.click?.timestamp ?? ""));
  const { error } = await createAdminClient()
    .from("email_clicks")
    .upsert(
      {
        clicked_at: Number.isFinite(at) ? new Date(at).toISOString() : new Date().toISOString(),
        event_id: eventId,
        link: data?.click?.link?.slice(0, 1000) ?? null,
        provider_message_id: messageId,
      },
      { ignoreDuplicates: true, onConflict: "event_id" },
    );
  // A 500 makes Resend retry later instead of losing the click.
  if (error) return NextResponse.json({ error: "Could not record click" }, { status: 500 });
  return NextResponse.json({ recorded: true });
}

/** Delivery reports from Resend, recorded against email_log rows. */
export async function POST(request: Request) {
  const body = await request.text();
  if (!verified(request, body)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }
  const event = JSON.parse(body) as {
    data?: {
      bounce?: { message?: string };
      click?: { link?: string; timestamp?: string };
      email_id?: string;
    };
    type?: string;
  };
  if (event.type === "email.clicked") return recordClick(request, event.data);
  const status = event.type ? EVENTS[event.type] : undefined;
  const messageId = event.data?.email_id;
  if (!status || !messageId) return NextResponse.json({ ignored: true });

  const admin = createAdminClient();
  const { data: rows } = await admin
    .from("email_log")
    .select(
      "id,status,template,subject,user_id,booking_id,recipient_email,channel,error",
    )
    .eq("provider_message_id", messageId);
  const toUpdate = (rows ?? []).filter(
    (row) => (RANK[status] ?? 0) >= (RANK[String(row.status)] ?? 0),
  );
  if (toUpdate.length) {
    const bounceError =
      status === "bounced"
        ? event.type === "email.suppressed"
          ? "Not sent: this address is on Resend's suppression list (it bounced or complained before)."
          : (event.data?.bounce?.message?.slice(0, 500) ?? "Bounced")
        : status === "complained"
          ? "Recipient marked the message as spam"
          : null;
    await admin
      .from("email_log")
      .update({
        status,
        updated_at: new Date().toISOString(),
        ...(bounceError ? { error: bounceError } : {}),
      })
      .in(
        "id",
        toUpdate.map((row) => row.id),
      );
    if (status === "bounced" || status === "complained") {
      // The team inbox itself: one urgent warning, not an item per alert.
      const teamInbox = toUpdate.find((row) =>
        isTeamInbox(row.recipient_email as string | null),
      );
      if (teamInbox) {
        await flagTeamInboxBlocked(String(teamInbox.recipient_email)).catch(
          () => undefined,
        );
      }
      for (const row of toUpdate) {
        if (isTeamInbox(row.recipient_email as string | null)) continue;
        await raiseDeliveryFailureForLog({
          bookingId: (row.booking_id as string | null) ?? null,
          channel: (row.channel as "email" | null) ?? "email",
          error: bounceError ?? (row.error as string | null),
          logId: row.id as string,
          recipient: (row.recipient_email as string | null) ?? null,
          status,
          subject: (row.subject as string | null) ?? null,
          template: (row.template as string) || "email",
          userId: (row.user_id as string | null) ?? null,
        });
      }
    }
  }
  return NextResponse.json({ updated: toUpdate.length });
}
