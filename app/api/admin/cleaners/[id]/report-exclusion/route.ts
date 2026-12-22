import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const schema = z.object({ exclude: z.boolean() });

/** Leave a test or internal account out of the workforce report. Changes nothing else. */
export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { data, error } = await auth.admin
    .from("cleaner_profiles")
    .update({ exclude_from_reports: parsed.data.exclude })
    .eq("id", params.id)
    .select("id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 503 });
  if (!data) return NextResponse.json({ error: "Cleaner not found." }, { status: 404 });

  await logAdminAction({
    action: parsed.data.exclude ? "cleaner_excluded_from_reports" : "cleaner_included_in_reports",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "cleaner",
  });

  return NextResponse.json({ ok: true });
}
