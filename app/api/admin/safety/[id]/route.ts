import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";
import {
  canOpenSensitiveCase,
  isMessageMediaUrl,
  logSensitiveCaseView,
} from "@/lib/admin/sensitive-cases";
import { adminUpdateSafetyAlert } from "@/lib/bookings/safety-alert";

const schema = z
  .object({
    action: z
      .enum([
        "acknowledge",
        "in_progress",
        "resolve_continue",
        "resolve_cancel",
        "attach_evidence",
      ])
      .optional(),
    evidence_url: z
      .string()
      .url()
      .max(2000)
      .refine(isMessageMediaUrl, "Evidence must be a message-media URL.")
      .optional(),
    outcomeNotes: z.string().trim().max(2000).optional().nullable(),
  })
  .refine(
    (value) =>
      value.action !== undefined || value.evidence_url !== undefined,
    { message: "Nothing to update." },
  );

export async function GET(
  _request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  if (!canOpenSensitiveCase(auth.profile)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data: alert } = await auth.admin
    .from("booking_safety_alerts")
    .select("*")
    .eq("id", params.id)
    .maybeSingle();
  if (!alert) {
    return NextResponse.json({ error: "Not found." }, { status: 404 });
  }

  await logSensitiveCaseView({
    adminId: auth.user.id,
    category: alert.reason as string,
    entityId: params.id,
    entityType: "safety_alert",
  });

  return NextResponse.json({ alert });
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!canOpenSensitiveCase(auth.profile)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 },
    );
  }

  if (parsed.data.evidence_url || parsed.data.action === "attach_evidence") {
    const url = parsed.data.evidence_url;
    if (!url) {
      return NextResponse.json(
        { error: "Evidence URL required." },
        { status: 400 },
      );
    }
    const { data: current } = await auth.admin
      .from("booking_safety_alerts")
      .select("id,evidence_urls")
      .eq("id", params.id)
      .maybeSingle();
    if (!current) {
      return NextResponse.json({ error: "Not found." }, { status: 404 });
    }
    const existing = Array.isArray(current.evidence_urls)
      ? (current.evidence_urls as string[])
      : [];
    if (!existing.includes(url)) {
      const { error } = await auth.admin
        .from("booking_safety_alerts")
        .update({
          evidence_urls: [...existing, url].slice(0, 12),
          updated_at: new Date().toISOString(),
        })
        .eq("id", params.id);
      if (error) {
        return NextResponse.json({ error: error.message }, { status: 400 });
      }
    }
    await logAdminAction({
      action: "attach_safety_evidence",
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "safety_alert",
    });
    return NextResponse.json({ success: true });
  }

  const action = parsed.data.action;
  if (
    action !== "acknowledge" &&
    action !== "in_progress" &&
    action !== "resolve_continue" &&
    action !== "resolve_cancel"
  ) {
    return NextResponse.json({ error: "Invalid action." }, { status: 400 });
  }

  try {
    await adminUpdateSafetyAlert({
      action,
      adminId: auth.user.id,
      alertId: params.id,
      outcomeNotes: parsed.data.outcomeNotes,
    });
    await logAdminAction({
      action: `safety_${action}`,
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "safety_alert",
      reason: parsed.data.outcomeNotes ?? null,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    await logAdminAction({
      action: `safety_${action}`,
      adminId: auth.user.id,
      entityId: params.id,
      entityType: "safety_alert",
      metadata: {
        error:
          error instanceof Error ? error.message : "Unable to update the case.",
      },
      result: "failed",
      reason: parsed.data.outcomeNotes ?? null,
    }).catch(() => undefined);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Unable to update the case.",
      },
      { status: 400 },
    );
  }
}
