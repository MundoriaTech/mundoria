import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdmin } from "@/lib/admin/auth";
import {
  CALLBACK_NOTE_MAX,
  listCallbackNotes,
  loadLeadForAdmin,
  mirrorLatestNote,
} from "@/lib/admin/callback-notes";
import { findLead } from "@/lib/outreach/leads";
import { createAdminClient } from "@/lib/supabase/admin";
import { noteSalesLeadInZoho } from "@/lib/zoho/sync-jobs";

export const dynamic = "force-dynamic";

const schema = z.object({
  body: z.string().trim().min(1, "Write a note first.").max(CALLBACK_NOTE_MAX, "That note is too long."),
});

/** Add a note to a callback lead (never overwrites earlier notes). */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid note." }, { status: 400 });
  }

  const admin = createAdminClient();
  const lead = await loadLeadForAdmin(admin, params.id, auth.profile.email);
  if (!lead) return NextResponse.json({ error: "Lead not found." }, { status: 404 });

  const { error } = await admin.from("callback_lead_notes").insert({
    author_id: auth.profile.id,
    body: parsed.data.body,
    lead_id: params.id,
  });
  if (error) return NextResponse.json({ error: "Couldn't save the note. Try again." }, { status: 500 });
  await mirrorLatestNote(admin, params.id);

  // Zoho keeps a copy of every desk note, as before.
  try {
    const automation = await findLead({ email: lead.email as string, phone: lead.phone as string });
    if (automation) {
      await noteSalesLeadInZoho(
        automation.id,
        "Mundoria call desk note",
        `${auth.profile.full_name ?? auth.profile.email ?? "The team"}: ${parsed.data.body}`,
      );
    }
  } catch (zohoError) {
    Sentry.captureException(zohoError);
  }

  return NextResponse.json({ notes: await listCallbackNotes(params.id, admin) });
}
