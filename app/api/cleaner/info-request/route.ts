import { NextResponse } from "next/server";
import { z } from "zod";

import { openInfoRequest, withInfoResponse } from "@/lib/cleaner/info-request";
import { alertAdmins } from "@/lib/notifications/admin";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

const schema = z.object({
  message: z
    .string()
    .trim()
    .min(2, "Write a short reply.")
    .max(2000, "Keep your reply under 2,000 characters."),
});

/** A cleaner replies to an admin's "Request more info". */
export async function POST(request: Request) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Write a short reply." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("verification_flags")
    .eq("id", user.id)
    .maybeSingle();
  const flags = (cleaner?.verification_flags as Record<string, unknown> | null) ?? {};
  const open = openInfoRequest(flags);
  if (!open) {
    return NextResponse.json(
      { error: "There's nothing waiting for a reply." },
      { status: 409 },
    );
  }

  const { error } = await admin
    .from("cleaner_profiles")
    .update({ verification_flags: withInfoResponse(flags, parsed.data.message) })
    .eq("id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await alertAdmins(
    "cleaner_info_reply",
    "A cleaner replied to your request",
    `You asked: “${open.note}”\n\nThey replied: “${parsed.data.message}”`,
    {
      cleaner_id: user.id,
      cleanerUrl: `${process.env.NEXT_PUBLIC_APP_URL ?? ""}/admin/cleaners/${user.id}`,
    },
  ).catch(() => undefined);

  return NextResponse.json({ success: true });
}
