import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import {
  CALLBACK_NOTE_EDIT_WINDOW_MS,
  CALLBACK_NOTE_MAX,
  getCallbackNote,
  listCallbackNotes,
  loadLeadForAdmin,
  mirrorLatestNote,
} from "@/lib/admin/callback-notes";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const schema = z
  .object({
    body: z.string().trim().min(1, "A note can't be empty.").max(CALLBACK_NOTE_MAX, "That note is too long.").optional(),
    pinned: z.boolean().optional(),
  })
  .refine((value) => value.body !== undefined || value.pinned !== undefined, "Nothing to change.");

/** Pin/unpin any note as the lead's summary; correct your own note within 10 minutes. */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string; noteId: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid change." }, { status: 400 });
  }

  const admin = createAdminClient();
  const lead = await loadLeadForAdmin(admin, params.id, auth.profile.email);
  const found = lead ? await getCallbackNote(params.noteId, admin) : null;
  if (!lead || !found || found.leadId !== params.id) {
    return NextResponse.json({ error: "Note not found." }, { status: 404 });
  }

  if (parsed.data.body !== undefined && parsed.data.body !== found.note.body) {
    const own = found.note.author_id === auth.profile.id;
    const fresh = Date.now() - new Date(found.note.created_at).getTime() <= CALLBACK_NOTE_EDIT_WINDOW_MS;
    if (!own || !fresh) {
      return NextResponse.json(
        { error: "Notes can only be corrected by their author in the first 10 minutes. Add a new note instead." },
        { status: 403 },
      );
    }
    const { error } = await admin
      .from("callback_lead_notes")
      .update({ body: parsed.data.body, edited_at: new Date().toISOString() })
      .eq("id", params.noteId);
    if (error) return NextResponse.json({ error: "Couldn't save the change." }, { status: 500 });
    await mirrorLatestNote(admin, params.id);
  }

  if (parsed.data.pinned !== undefined) {
    // One pinned summary per lead.
    if (parsed.data.pinned) {
      await admin.from("callback_lead_notes").update({ pinned: false }).eq("lead_id", params.id).eq("pinned", true);
    }
    const { error } = await admin
      .from("callback_lead_notes")
      .update({ pinned: parsed.data.pinned })
      .eq("id", params.noteId);
    if (error) return NextResponse.json({ error: "Couldn't pin that note." }, { status: 500 });
  }

  return NextResponse.json({ notes: await listCallbackNotes(params.id, admin) });
}
