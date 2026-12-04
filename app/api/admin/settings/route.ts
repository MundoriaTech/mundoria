import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { logAdminAction } from "@/lib/admin/auth";
import { requirePermission } from "@/lib/admin/permissions";
import {
  clearServicePricingCache,
  normalizeServicePricing,
} from "@/lib/customer/pricing-config";

const schema = z.object({
  geofence_radius_meters: z.number().int().min(50).max(5000),
  matching_travel_buffer_minutes: z.number().int().min(0).max(180),
  payment_auth_open_hours_before: z.number().int().min(2).max(168),
  payment_capture_hour_uk: z.number().int().min(0).max(23),
  payment_capture_minute_uk: z.number().int().min(0).max(59),
  payment_preauth_hours_before: z.number().int().min(1).max(168),
  platform_commission_percent: z.number().min(0).max(100),
  service_pricing: z.unknown().optional(),
});

export async function POST(request: Request) {
  // Platform settings move money (commission, pricing, payment timing):
  // management only (ADM-23.01).
  const auth = await requirePermission("settings:write");
  if (!auth) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid settings" }, { status: 400 });
  }

  const servicePricing =
    parsed.data.service_pricing !== undefined
      ? normalizeServicePricing(parsed.data.service_pricing)
      : undefined;

  const {
    geofence_radius_meters,
    matching_travel_buffer_minutes,
    payment_auth_open_hours_before,
    payment_capture_hour_uk,
    payment_capture_minute_uk,
    payment_preauth_hours_before,
    platform_commission_percent,
  } = parsed.data;
  const platformFields = {
    geofence_radius_meters,
    matching_travel_buffer_minutes,
    payment_auth_open_hours_before,
    payment_capture_hour_uk,
    payment_capture_minute_uk,
    payment_preauth_hours_before,
    platform_commission_percent,
  };
  const { error } = await auth.admin
    .from("platform_settings")
    .update({
      ...platformFields,
      ...(servicePricing ? { service_pricing: servicePricing } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", true);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  clearServicePricingCache();

  if (servicePricing) {
    revalidateTag("service-pricing");
    for (const path of [
      "/",
      "/cleaning",
      "/house-cleaning",
      "/workspace-cleaning",
      "/recovery-cleaning",
      "/moving-cleaning",
      "/airbnb-cleaning",
      "/house-cleaning",
      "/faq",
      "/llms.txt",
    ]) {
      revalidatePath(path);
    }
    revalidatePath("/house-cleaning", "layout");
    revalidatePath("/cleaning", "layout");
  }

  await logAdminAction({
    action: "update_platform_settings",
    adminId: auth.user.id,
    entityType: "settings",
    metadata: {
      ...platformFields,
      service_pricing_updated: Boolean(servicePricing),
    },
    reason: "Platform settings update",
  });
  return NextResponse.json({ success: true });
}
