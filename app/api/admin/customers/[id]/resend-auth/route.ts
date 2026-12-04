import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  resolveAppUrl,
  sendAuthLinkEmail,
} from "@/lib/auth/send-auth-link-email";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const { data: customer } = await auth.admin
    .from("profiles")
    .select("id,email,full_name")
    .eq("id", params.id)
    .eq("role", "customer")
    .maybeSingle();
  if (!customer?.email) {
    return NextResponse.json(
      { error: "This customer needs an email address." },
      { status: 400 },
    );
  }

  const appUrl = resolveAppUrl(request);
  try {
    await sendAuthLinkEmail({
      appUrl,
      email: customer.email,
      firstName: customer.full_name?.split(" ")[0] || undefined,
      redirectTo: `${appUrl}/update-password`,
      type: "recovery",
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Couldn't send the recovery email.",
      },
      { status: 400 },
    );
  }

  await logAdminAction({
    action: "customer_resend_auth",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "customer",
    metadata: { email: customer.email },
    reason: "Resent password recovery link",
  });

  return NextResponse.json({ success: true });
}
