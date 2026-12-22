import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { CONTACT_OUTCOMES } from "@/lib/admin/workforce-shared";

export const dynamic = "force-dynamic";

const schema = z.object({
  note: z.string().trim().max(2000, "Keep the note under 2,000 characters.").optional(),
  outcome: z.enum(Object.keys(CONTACT_OUTCOMES) as [keyof typeof CONTACT_OUTCOMES, ...Array<keyof typeof CONTACT_OUTCOMES>]),
});

/** Operations log a follow-up call or message with a cleaner applicant. Staff only. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Choose an outcome." }, { status: 400 });
  }

  const { data: cleaner } = await auth.admin
    .from("profiles")
    .select("id")
    .eq("id", params.id)
    .eq("role", "cleaner")
    .maybeSingle();
  if (!cleaner) return NextResponse.json({ error: "Cleaner not found." }, { status: 404 });

  const note = parsed.data.note || null;
  const { data, error } = await auth.admin
    .from("cleaner_contact_log")
    .insert({ cleaner_id: params.id, created_by: auth.user.id, note, outcome: parsed.data.outcome })
    .select("id,outcome,note,created_at")
    .single();
  if (error || !data) {
    return NextResponse.json({ error: "Couldn't save the contact. Try again." }, { status: 503 });
  }

  await logAdminAction({
    action: "cleaner_contact_logged",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "cleaner",
    metadata: { contactId: data.id, outcome: data.outcome },
    reason: note?.slice(0, 200) ?? CONTACT_OUTCOMES[parsed.data.outcome],
  });

  return NextResponse.json({ contact: data });
}
