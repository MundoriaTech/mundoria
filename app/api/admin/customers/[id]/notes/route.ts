import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { canViewCustomerInternalNotes } from "@/lib/admin/support-access";

export const dynamic = "force-dynamic";

const postSchema = z.object({
  body: z.string().trim().min(1).max(4000),
});

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canViewCustomerInternalNotes(auth.profile)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data, error } = await auth.admin
    .from("customer_internal_notes")
    .select("id,body,created_at,created_by,author:profiles!customer_internal_notes_created_by_fkey(full_name)")
    .eq("customer_id", params.id)
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ notes: data ?? [] });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canViewCustomerInternalNotes(auth.profile)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = postSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a note." }, { status: 400 });
  }

  const { data: customer } = await auth.admin
    .from("profiles")
    .select("id")
    .eq("id", params.id)
    .eq("role", "customer")
    .maybeSingle();
  if (!customer) {
    return NextResponse.json({ error: "Customer not found" }, { status: 404 });
  }

  const { data, error } = await auth.admin
    .from("customer_internal_notes")
    .insert({
      body: parsed.data.body,
      created_by: auth.user.id,
      customer_id: params.id,
    })
    .select("id,body,created_at,created_by")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  await logAdminAction({
    action: "customer_note_added",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "customer",
    metadata: { noteId: data.id },
    reason: parsed.data.body.slice(0, 200),
  });

  return NextResponse.json({ note: data });
}
