import { NextResponse } from "next/server";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { attributeBooking } from "@/lib/sales/attribution";

/** Work out self-serve / rep-assisted for first bookings made before attribution existed. */
export async function POST() {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data } = await auth.admin
    .from("bookings")
    .select("id")
    .is("sales_channel", null)
    .is("parent_booking_id", null)
    .order("created_at", { ascending: false })
    .limit(300);
  let done = 0;
  for (const row of data ?? []) {
    if (await attributeBooking(row.id as string)) done += 1;
  }
  await logAdminAction({
    action: "attribute_sales",
    adminId: auth.user.id,
    entityType: "sales",
    metadata: { done },
    reason: "Worked out sales credit for past bookings",
  });
  return NextResponse.json({ done, remaining: Math.max(0, (data?.length ?? 0) - done) });
}
