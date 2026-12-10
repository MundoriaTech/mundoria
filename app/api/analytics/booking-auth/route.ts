import { NextResponse } from "next/server";
import { z } from "zod";

import { BOOKING_AUTH_EVENTS } from "@/lib/analytics/booking-auth-events";
import { createAdminClient } from "@/lib/supabase/admin";

const detailValue = z.union([z.string().max(60), z.number(), z.boolean(), z.null()]);

const schema = z.object({
  detail: z.record(z.string().max(30), detailValue).default({}),
  event: z.enum(BOOKING_AUTH_EVENTS),
  session: z.string().min(8).max(64).regex(/^[A-Za-z0-9-]+$/),
});

/** Anonymous sign-in-step events from the booking flow (see lib/analytics/booking-auth-events.ts). */
export async function POST(request: Request) {
  const raw = await request.text().catch(() => "");
  if (!raw || raw.length > 2000) return new NextResponse(null, { status: 204 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 204 });
  }
  const parsed = schema.safeParse(body);
  // Analytics: never surface errors to the browser.
  if (!parsed.success || Object.keys(parsed.data.detail).length > 6) {
    return new NextResponse(null, { status: 204 });
  }
  await createAdminClient()
    .from("booking_auth_events")
    .insert({
      detail: parsed.data.detail,
      event: parsed.data.event,
      session_id: parsed.data.session,
    })
    .then(
      () => undefined,
      () => undefined,
    );
  return new NextResponse(null, { status: 204 });
}
