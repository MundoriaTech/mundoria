import { NextResponse } from "next/server";

import { adminAccessFor } from "@/lib/admin/access";
import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { documentSettingsSchema } from "@/lib/finance-docs/settings";

/** Company details, VAT and supply model printed on financial documents. */
export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!(await adminAccessFor(auth.profile.email as string | null)).finance) {
    return NextResponse.json({ error: "Only finance admins can change these details." }, { status: 403 });
  }
  const parsed = documentSettingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Check the details and try again." }, { status: 400 });
  }
  const value = parsed.data;
  if (value.vat_number && !/^GB ?\d{3} ?\d{4} ?\d{2}( ?\d{3})?$/i.test(value.vat_number)) {
    return NextResponse.json({ error: "A UK VAT number looks like GB123456789." }, { status: 400 });
  }
  if (value.vat_from && !value.vat_number) {
    return NextResponse.json({ error: "Add the VAT number before setting the date VAT starts." }, { status: 400 });
  }
  const { data: before } = await auth.admin.from("platform_settings").select("document_settings").eq("id", true).maybeSingle();
  const { error } = await auth.admin
    .from("platform_settings")
    .update({ document_settings: value, updated_at: new Date().toISOString() })
    .eq("id", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  await logAdminAction({
    action: "update_document_settings",
    adminId: auth.user.id,
    entityType: "settings",
    metadata: { after: value, before: before?.document_settings ?? null },
    reason: "Company and VAT details for financial documents",
  });
  return NextResponse.json({ success: true });
}
