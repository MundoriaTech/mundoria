import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Stop marketing emails (seasonal greetings, offers) for one account. The
 * email footer links here (GET shows a confirm button, so link scanners never
 * unsubscribe anyone); Gmail/Yahoo one-click unsubscribe posts here directly
 * and is honoured immediately. Booking and payment emails still arrive.
 */

function page(body: string) {
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Email preferences | Mundoria</title>
</head>
<body style="margin:0;background:#faf9fc;font-family:Arial,Helvetica,sans-serif;color:#1c133b;">
  <main style="max-width:520px;margin:48px auto;background:#ffffff;border:1px solid #e8e8eb;border-radius:16px;padding:32px 28px;">
    <p style="margin:0 0 8px;font-size:13px;letter-spacing:2px;color:#524096;font-weight:bold;">MUNDORIA</p>
    ${body}
    <p style="margin:24px 0 0;font-size:12px;color:#9a94a8;">Questions? Email hello@mundoria.co.uk or call 0121 798 9039.</p>
  </main>
</body>
</html>`,
    { headers: { "content-type": "text/html; charset=utf-8" } },
  );
}

function escapeAttribute(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const TOKEN = /^[0-9a-f-]{36}$/i;

/** Cancel this person's marketing emails that are scheduled but not sent yet. */
async function cancelQueuedMarketing(
  admin: ReturnType<typeof createAdminClient>,
  profileId: string,
) {
  const { data: queued } = await admin
    .from("marketing_email_sends")
    .select("id,resend_email_id")
    .eq("profile_id", profileId)
    .is("cancelled_at", null)
    .gt("scheduled_at", new Date().toISOString());
  const key = process.env.RESEND_API_KEY;
  if (!queued?.length || !key) return;
  for (const row of queued) {
    const response = await fetch(
      `https://api.resend.com/emails/${encodeURIComponent(row.resend_email_id as string)}/cancel`,
      { headers: { Authorization: `Bearer ${key}` }, method: "POST" },
    ).catch(() => null);
    if (response?.ok) {
      await admin
        .from("marketing_email_sends")
        .update({ cancelled_at: new Date().toISOString() })
        .eq("id", row.id);
    }
  }
}

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!TOKEN.test(token)) {
    return page(`<h1 style="font-size:20px;margin:0 0 12px;">Email preferences</h1>
      <p style="margin:0;font-size:14px;line-height:1.6;">This link is missing its reference. If you keep getting emails you don't want, email us and we will stop them.</p>`);
  }
  return page(`<h1 style="font-size:20px;margin:0 0 12px;">Unsubscribe from Mundoria news?</h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;">We'll stop sending you seasonal greetings and offers. You'll still get emails about any bookings and payments you make.</p>
    <form method="post" action="/api/unsubscribe/marketing">
      <input type="hidden" name="token" value="${escapeAttribute(token)}" />
      <button type="submit" style="background:#524096;color:#ffffff;border:0;border-radius:999px;padding:12px 22px;font-size:14px;font-weight:bold;cursor:pointer;">Unsubscribe</button>
    </form>`);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  let token = url.searchParams.get("token") ?? "";
  if (!token) {
    const form = await request.formData().catch(() => null);
    token = String(form?.get("token") ?? "");
  }
  if (TOKEN.test(token)) {
    const admin = createAdminClient();
    const { data: profile } = await admin
      .from("profiles")
      .select("id,marketing_unsubscribed_at")
      .eq("marketing_unsubscribe_token", token)
      .maybeSingle();
    if (profile) {
      if (!profile.marketing_unsubscribed_at) {
        await admin
          .from("profiles")
          .update({ marketing_unsubscribed_at: new Date().toISOString() })
          .eq("id", profile.id)
          .is("marketing_unsubscribed_at", null);
      }
      await cancelQueuedMarketing(admin, profile.id as string);
    }
  }
  return page(`<h1 style="font-size:20px;margin:0 0 12px;">You're unsubscribed</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;">You won't get any more seasonal or offer emails from Mundoria. Emails about your bookings and payments will still arrive. Changed your mind? Just email hello@mundoria.co.uk.</p>`);
}
