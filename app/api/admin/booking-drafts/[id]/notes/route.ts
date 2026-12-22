import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const schema = z.object({
  body: z.string().trim().min(1, "Enter a note.").max(2000, "Keep the note under 2,000 characters."),
});

/** Add an internal note to an abandoned booking. Staff only; never shown to the customer. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Enter a note." }, { status: 400 });
  }

  const { data: draft } = await auth.admin
    .from("booking_drafts")
    .select("id")
    .eq("id", params.id)
    .maybeSingle();
  if (!draft) return NextResponse.json({ error: "Abandoned booking not found." }, { status: 404 });

  const { data, error } = await auth.admin
    .from("booking_draft_notes")
    .insert({ body: parsed.data.body, created_by: auth.user.id, draft_id: params.id })
    .select("id,body,created_at")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "Couldn't save the note. Try again." }, { status: 503 });
  }

  await logAdminAction({
    action: "booking_draft_note_added",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "booking_draft",
    metadata: { noteId: data.id },
    reason: parsed.data.body.slice(0, 200),
  });

  return NextResponse.json({ note: data });
}
