import * as Sentry from "@sentry/nextjs";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { availabilityIssue, availabilityRows, shortTime } from "@/lib/cleaner/availability-hours";
import { syncCleanerToZoho } from "@/lib/zoho/sync-jobs";

const daySchema = z.object({
  day_of_week: z.number().int().min(0).max(6),
  end_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
  is_available: z.boolean(),
  start_time: z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/),
});

const schema = z.object({ days: z.array(daySchema).length(7) });

/** Admin sets a cleaner's working days and hours (used by matching). */
export async function PUT(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Send all seven days with a start and finish time." }, { status: 400 });
  }
  const days = [...parsed.data.days].sort((a, b) => a.day_of_week - b.day_of_week);
  const issue = availabilityIssue(days);
  if (issue) return NextResponse.json({ error: issue }, { status: 400 });

  const { admin } = auth;
  const { data: cleaner } = await admin
    .from("cleaner_profiles")
    .select("id")
    .eq("id", params.id)
    .maybeSingle();
  if (!cleaner) return NextResponse.json({ error: "Cleaner not found." }, { status: 404 });

  const { data: before } = await admin
    .from("cleaner_availability")
    .select("day_of_week,start_time,end_time,is_available")
    .eq("cleaner_id", params.id)
    .order("day_of_week");

  const rows = availabilityRows(params.id, days);
  const { error: deleteError } = await admin.from("cleaner_availability").delete().eq("cleaner_id", params.id);
  if (deleteError) return NextResponse.json({ error: "Could not update the hours. Try again." }, { status: 500 });
  const { error: insertError } = await admin.from("cleaner_availability").insert(rows);
  if (insertError) {
    // Put the previous hours back so the cleaner isn't left with none.
    if (before?.length) {
      await admin.from("cleaner_availability").insert(before.map((row) => ({ ...row, cleaner_id: params.id })));
    }
    Sentry.captureException(insertError);
    return NextResponse.json({ error: "Could not update the hours. Try again." }, { status: 500 });
  }

  const summary = (list: { day_of_week: number; start_time: string; end_time: string; is_available: boolean }[]) =>
    list.map((d) => (d.is_available ? `${d.day_of_week}:${shortTime(d.start_time)}-${shortTime(d.end_time)}` : `${d.day_of_week}:off`)).join(" ");

  await logAdminAction({
    action: "update_availability",
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "cleaner",
    metadata: { after: summary(rows), before: summary(before ?? []) },
    reason: "",
  });
  await syncCleanerToZoho(params.id);
  revalidatePath(`/admin/cleaners/${params.id}`);

  return NextResponse.json({ ok: true });
}
