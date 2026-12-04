import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().email().optional(),
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z
    .string()
    .trim()
    .max(40)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value)),
  reason: z.string().trim().min(3).max(500),
});

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid contact details." },
      { status: 400 },
    );
  }

  const { data: customer } = await auth.admin
    .from("profiles")
    .select("id,email,full_name,phone,phone_verified_at")
    .eq("id", params.id)
    .eq("role", "customer")
    .maybeSingle();
  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  const before = {
    email: customer.email,
    fullName: customer.full_name,
    phone: customer.phone,
  };
  const updates: Record<string, unknown> = {};
  if (
    parsed.data.fullName !== undefined &&
    parsed.data.fullName !== customer.full_name
  ) {
    updates.full_name = parsed.data.fullName;
  }
  if (parsed.data.phone !== undefined && parsed.data.phone !== customer.phone) {
    updates.phone = parsed.data.phone;
    updates.phone_verified_at = null;
  }
  const nextEmail =
    parsed.data.email !== undefined
      ? parsed.data.email.toLowerCase()
      : undefined;
  if (nextEmail && nextEmail !== String(customer.email ?? "").toLowerCase()) {
    const { error: authError } = await auth.admin.auth.admin.updateUserById(
      params.id,
      { email: nextEmail },
    );
    if (authError) {
      return NextResponse.json({ error: authError.message }, { status: 400 });
    }
    updates.email = nextEmail;
  }

  if (!Object.keys(updates).length) {
    return NextResponse.json({ error: "Nothing changed." }, { status: 400 });
  }

  const { error } = await auth.admin
    .from("profiles")
    .update(updates)
    .eq("id", params.id);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAdminAction({
    action: "customer_contact_updated",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "customer",
    metadata: {
      after: {
        email: (updates.email as string | undefined) ?? before.email,
        fullName: (updates.full_name as string | undefined) ?? before.fullName,
        phone:
          "phone" in updates
            ? (updates.phone as string | null)
            : before.phone,
      },
      before,
    },
    reason: parsed.data.reason,
  });

  return NextResponse.json({ success: true });
}
