import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Stop abandoned-booking reminder emails for one draft. The reminder email
 * footer links here (GET shows a confirm button); Gmail/Yahoo one-click
 * unsubscribe posts here directly and is honoured immediately.
 */

function page(body: string) {
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<title>Booking reminders | Mundoria</title>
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

export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token") ?? "";
  if (!token) {
    return page(`<h1 style="font-size:20px;margin:0 0 12px;">Booking reminders</h1>
      <p style="margin:0;font-size:14px;line-height:1.6;">This link is missing its reference. If you keep getting reminders you don't want, email us and we will stop them.</p>`);
  }
  return page(`<h1 style="font-size:20px;margin:0 0 12px;">Stop booking reminders?</h1>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.6;">We will stop emailing you about the booking you started. Your details stay saved, so you can still finish it any time from a link you already have.</p>
    <form method="post" action="/api/unsubscribe/booking">
      <input type="hidden" name="token" value="${escapeAttribute(token)}" />
      <button type="submit" style="background:#524096;color:#ffffff;border:0;border-radius:999px;padding:12px 22px;font-size:14px;font-weight:bold;cursor:pointer;">Stop reminders</button>
    </form>`);
}

export async function POST(request: Request) {
  const url = new URL(request.url);
  let token = url.searchParams.get("token") ?? "";
  if (!token) {
    const form = await request.formData().catch(() => null);
    token = String(form?.get("token") ?? "");
  }
  if (token) {
    const admin = createAdminClient();
    await admin
      .from("booking_drafts")
      .update({ reminders_opted_out_at: new Date().toISOString() })
      .eq("resume_token", token)
      .is("reminders_opted_out_at", null);
  }
  return page(`<h1 style="font-size:20px;margin:0 0 12px;">You're unsubscribed</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;">You won't get any more reminder emails about that booking. If you change your mind, your saved details will still be there when you follow a link from an earlier email.</p>`);
}
