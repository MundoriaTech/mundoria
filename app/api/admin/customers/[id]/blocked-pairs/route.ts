import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const postSchema = z.object({
  cleanerId: z.string().uuid(),
  note: z.string().trim().min(3),
  reason: z.string().trim().max(500).optional(),
});

const deleteSchema = z.object({
  cleanerId: z.string().uuid(),
  note: z.string().trim().min(3),
});

/** List / add / remove blocked customer–cleaner pairs (ADM-06.02). */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { data } = await auth.admin
    .from("blocked_pairs")
    .select(
      "cleaner_id,reason,created_at,cleaner:profiles!blocked_pairs_cleaner_id_fkey(full_name)",
    )
    .eq("customer_id", params.id)
    .order("created_at", { ascending: false });
  return NextResponse.json({
    pairs: (data ?? []).map((row) => ({
      cleanerId: row.cleaner_id,
      cleanerName: Array.isArray(row.cleaner)
        ? row.cleaner[0]?.full_name
        : (row.cleaner as { full_name: string | null } | null)?.full_name,
      createdAt: row.created_at,
      reason: row.reason,
    })),
  });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = postSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid blocked pair" }, { status: 400 });
  }
  const { error } = await auth.admin.from("blocked_pairs").upsert({
    cleaner_id: parsed.data.cleanerId,
    created_by: auth.user.id,
    customer_id: params.id,
    reason: parsed.data.reason ?? parsed.data.note,
  });
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  await logAdminAction({
    action: "blocked_pair_add",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "customer",
    metadata: { cleanerId: parsed.data.cleanerId },
    reason: parsed.data.note,
  });
  return NextResponse.json({ success: true });
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }
  const { error } = await auth.admin
    .from("blocked_pairs")
    .delete()
    .eq("customer_id", params.id)
    .eq("cleaner_id", parsed.data.cleanerId);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  await logAdminAction({
    action: "blocked_pair_remove",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "customer",
    metadata: { cleanerId: parsed.data.cleanerId },
    reason: parsed.data.note,
  });
  return NextResponse.json({ success: true });
}
