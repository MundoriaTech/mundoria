import { adminAccessFor } from "@/lib/admin/access";
import { isMetaOfferSource } from "@/lib/bookings/percent-offer";
import { createAdminClient } from "@/lib/supabase/admin";

type AdminClient = ReturnType<typeof createAdminClient>;

import type { CallbackNote } from "@/lib/admin/callback-notes-shared";

export {
  CALLBACK_NOTE_EDIT_WINDOW_MS,
  CALLBACK_NOTE_MAX,
  type CallbackNote,
} from "@/lib/admin/callback-notes-shared";

const NOTE_COLUMNS =
  "id,lead_id,author_id,body,pinned,created_at,edited_at,author:profiles!callback_lead_notes_author_id_fkey(full_name)";

function mapNote(row: Record<string, unknown>): CallbackNote {
  const author = Array.isArray(row.author) ? row.author[0] : row.author;
  return {
    author_id: (row.author_id as string | null) ?? null,
    author_name: ((author as { full_name?: string | null } | null)?.full_name ?? null) || null,
    body: String(row.body ?? ""),
    created_at: String(row.created_at),
    edited_at: (row.edited_at as string | null) ?? null,
    id: String(row.id),
    pinned: Boolean(row.pinned),
  };
}

/** Pinned summary first, then newest first. */
export async function listCallbackNotes(leadId: string, admin: AdminClient = createAdminClient()) {
  const { data } = await admin
    .from("callback_lead_notes")
    .select(NOTE_COLUMNS)
    .eq("lead_id", leadId)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false });
  return (data ?? []).map((row) => mapNote(row as Record<string, unknown>));
}

export async function getCallbackNote(noteId: string, admin: AdminClient) {
  const { data } = await admin
    .from("callback_lead_notes")
    .select(NOTE_COLUMNS)
    .eq("id", noteId)
    .maybeSingle();
  return data ? { leadId: String(data.lead_id), note: mapNote(data as Record<string, unknown>) } : null;
}

/** The lead, if this admin may work it (Meta leads need meta_leads access). */
export async function loadLeadForAdmin(admin: AdminClient, leadId: string, adminEmail: string | null | undefined) {
  const { data: lead } = await admin
    .from("callback_leads")
    .select("id,email,phone,source")
    .eq("id", leadId)
    .maybeSingle();
  if (!lead) return null;
  const access = await adminAccessFor(adminEmail);
  const area = isMetaOfferSource(lead.source as string) ? "meta_leads" : "callback_leads";
  return access[area] ? lead : null;
}

/** callback_leads.notes mirrors the newest note (leads table, older readers). */
export async function mirrorLatestNote(admin: AdminClient, leadId: string) {
  const { data: latest } = await admin
    .from("callback_lead_notes")
    .select("body,author_id,created_at,edited_at")
    .eq("lead_id", leadId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  await admin
    .from("callback_leads")
    .update({
      notes: latest ? String(latest.body).slice(0, 500) : null,
      notes_updated_at: latest ? (latest.edited_at ?? latest.created_at) : null,
      notes_updated_by: latest?.author_id ?? null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", leadId);
}
