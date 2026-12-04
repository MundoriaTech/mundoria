import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import { setSeriesCleanerPreference } from "@/lib/admin/recurring-plans";
import {
  cancelSeriesVisits,
  changeFrequency,
  endPause,
  pauseRegularClean,
  skipVisit,
} from "@/lib/bookings/series-actions";

const schema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("pause"),
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  z.object({ action: z.literal("resume") }),
  z.object({
    action: z.literal("skip"),
    visitId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("cancel_series"),
    reason: z.string().trim().min(3),
  }),
  z.object({
    action: z.literal("change_frequency"),
    pattern: z.enum(["weekly", "fortnightly", "monthly"]),
  }),
  z.object({
    action: z.literal("set_cleaner_preference"),
    preferSameCleaner: z.boolean(),
    preferredCleanerId: z.string().uuid().nullable(),
  }),
]);

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid series action." }, { status: 400 });
  }

  const rootId = params.id;
  const body = parsed.data;

  try {
    let result: Record<string, unknown> = {};
    switch (body.action) {
      case "pause":
        result = await pauseRegularClean({
          adminId: auth.user.id,
          bookingId: rootId,
          endsOn: body.endsOn,
          startsOn: body.startsOn,
        });
        break;
      case "resume":
        result = await endPause({
          adminId: auth.user.id,
          bookingId: rootId,
        });
        break;
      case "skip":
        result = await skipVisit({
          adminId: auth.user.id,
          bookingId: body.visitId,
        });
        break;
      case "cancel_series":
        result = await cancelSeriesVisits({
          adminId: auth.user.id,
          bookingId: rootId,
          reason: body.reason,
        });
        break;
      case "change_frequency":
        result = await changeFrequency({
          adminId: auth.user.id,
          bookingId: rootId,
          pattern: body.pattern,
        });
        break;
      case "set_cleaner_preference":
        result = await setSeriesCleanerPreference({
          preferSameCleaner: body.preferSameCleaner,
          preferredCleanerId: body.preferredCleanerId,
          rootId,
        });
        break;
    }

    await logAdminAction({
      action: `recurring_${body.action}`,
      adminId: auth.user.id,
      entityId: rootId,
      entityType: "booking",
      metadata: { ...body, result },
      reason:
        body.action === "cancel_series"
          ? body.reason
          : `Admin series action: ${body.action}`,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Series action failed." },
      { status: 400 },
    );
  }
}
