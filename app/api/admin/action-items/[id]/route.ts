import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction, requireAdmin } from "@/lib/admin/auth";

const schema = z.object({
  action: z.enum(["acknowledge", "snooze", "resolve", "dismiss", "assign"]),
  ownerId: z.string().uuid().nullable().optional(),
  resolution: z.string().trim().min(3).max(500).optional(),
  snoozeHours: z.number().int().min(1).max(24 * 30).optional(),
});

const ACTIVE_STATUSES = ["open", "acknowledged", "snoozed"];

/**
 * Work an action item (ADM-02.02): acknowledge, snooze, resolve,
 * dismiss or assign an owner. Every change is audit-logged; resolving
 * and dismissing need a short note saying what happened.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const auth = await requireAdmin();
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }
  const { action, ownerId, resolution, snoozeHours } = parsed.data;

  const { data: item } = await auth.admin
    .from("action_items")
    .select("id, status, title, owner_id")
    .eq("id", params.id)
    .maybeSingle();
  if (!item) {
    return NextResponse.json({ error: "Action item not found." }, { status: 404 });
  }
  if (!ACTIVE_STATUSES.includes(item.status)) {
    return NextResponse.json(
      { error: "This item is already closed." },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  let updates: Record<string, unknown> = { updated_at: now };
  let reason = "";

  if (action === "acknowledge") {
    if (item.status !== "open") {
      return NextResponse.json(
        { error: "Only an open item can be acknowledged." },
        { status: 400 },
      );
    }
    updates = { ...updates, status: "acknowledged" };
    reason = `Acknowledged: ${item.title}`;
  } else if (action === "snooze") {
    const hours = snoozeHours ?? 24;
    updates = {
      ...updates,
      snoozed_until: new Date(Date.now() + hours * 60 * 60 * 1000).toISOString(),
      status: "snoozed",
    };
    reason = `Snoozed for ${hours}h: ${item.title}`;
  } else if (action === "resolve" || action === "dismiss") {
    if (!resolution) {
      return NextResponse.json(
        { error: "Say what happened (a few words is enough)." },
        { status: 400 },
      );
    }
    updates = {
      ...updates,
      resolution,
      resolved_at: now,
      resolved_by: auth.user.id,
      snoozed_until: null,
      status: action === "resolve" ? "resolved" : "dismissed",
    };
    reason = `${action === "resolve" ? "Resolved" : "Dismissed"}: ${item.title} — ${resolution}`;
  } else {
    // assign
    if (ownerId) {
      const { data: owner } = await auth.admin
        .from("profiles")
        .select("id, role")
        .eq("id", ownerId)
        .maybeSingle();
      if (!owner || owner.role !== "admin") {
        return NextResponse.json(
          { error: "That person isn't an admin." },
          { status: 400 },
        );
      }
    }
    updates = { ...updates, owner_id: ownerId ?? null };
    reason = ownerId
      ? `Assigned an owner: ${item.title}`
      : `Unassigned: ${item.title}`;
  }

  const { error } = await auth.admin
    .from("action_items")
    .update(updates)
    .eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  await logAdminAction({
    action: `action_item_${action}`,
    adminId: auth.user.id,
    entityId: params.id,
    entityType: "action_item",
    metadata: { ownerId: ownerId ?? undefined, snoozeHours },
    reason,
  });

  return NextResponse.json({ success: true });
}
