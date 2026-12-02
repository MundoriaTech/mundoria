import { NextResponse } from "next/server";
import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

/** The signed-in user's notifications, newest first. */
export async function GET(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("notifications")
    .select("id,type,title,body,data,is_read,created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(60);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  const notifications = data ?? [];
  return NextResponse.json({
    notifications,
    unread: notifications.filter((row) => !row.is_read).length,
  });
}

const readSchema = z.object({
  all: z.boolean().optional(),
  ids: z.array(z.string().uuid()).max(100).optional(),
});

/** Mark some (`ids`) or all (`all: true`) notifications as read. */
export async function PATCH(request: Request) {
  const parsed = readSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.all && !parsed.data.ids?.length)) {
    return NextResponse.json({ error: "Nothing to mark as read." }, { status: 400 });
  }
  const { user } = await getRequestUser(request);
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }
  let query = createAdminClient()
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", user.id)
    .eq("is_read", false);
  if (!parsed.data.all) query = query.in("id", parsed.data.ids!);
  const { error } = await query;
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ success: true });
}
