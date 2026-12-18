import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { appVersionsSchema } from "@/lib/mobile/app-versions";

/** Minimum phone-app versions ("Update required"). */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = appVersionsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the details and try again." }, { status: 400 });
  }
  const value = parsed.data;
  const { data: before } = await auth.admin.from("platform_settings").select("app_versions").eq("id", true).maybeSingle();
  const { error } = await auth.admin
    .from("platform_settings")
    .update({ app_versions: value, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await logAdminAction({
    action: "update_app_versions",
    adminId: auth.user.id,
    entityType: "settings",
    metadata: { after: value, before: before?.app_versions ?? null },
    reason: "Minimum phone app versions",
  });
  return NextResponse.json({ success: true });
}
