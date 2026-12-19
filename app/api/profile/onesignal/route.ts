import { getRequestUser } from "@/lib/supabase/request-client";
import { NextResponse } from "next/server";
import { z } from "zod";

import { pushExternalId } from "@/lib/notifications/push-identity";
import { createAdminClient } from "@/lib/supabase/admin";

const schema = z.object({
  playerId: z.string().trim().min(8).max(200).optional(),
});

/**
 * Enrols a signed-in person's device for push. Returns the signed push id the
 * device signs in to OneSignal with, so every phone and browser they use is
 * reached and a shared device stops getting their pushes once they sign out.
 */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Valid playerId required" }, { status: 400 });
  }

  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (parsed.data.playerId) {
    const { error } = await createAdminClient()
      .from("profiles")
      .update({ onesignal_player_id: parsed.data.playerId })
      .eq("id", user.id);
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
  }

  return NextResponse.json({ externalId: pushExternalId(user.id), ok: true });
}
