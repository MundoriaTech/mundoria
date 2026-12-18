import { z } from "zod";

import { createAdminClient } from "@/lib/supabase/admin";

const version = z
  .string()
  .trim()
  .regex(/^(\d+\.\d+\.\d+)?$/, "Use a version like 1.2.0, or leave it empty.")
  .default("");

const storeUrl = z
  .string()
  .trim()
  .max(300)
  .refine((value) => value === "" || /^https:\/\//.test(value), "Store links start with https://")
  .default("");

/**
 * Oldest phone-app versions still allowed. Empty means no minimum.
 * Store links are where "Update app" sends people; empty uses the defaults.
 */
export const appVersionsSchema = z.object({
  customer_min_version: version,
  pro_min_version: version,
  customer_ios_url: storeUrl,
  pro_ios_url: storeUrl,
});

export type AppVersions = z.infer<typeof appVersionsSchema>;

const PLAY = "https://play.google.com/store/apps/details?id=";

export function normalizeAppVersions(raw: unknown): AppVersions {
  const parsed = appVersionsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : appVersionsSchema.parse({});
}

/** What the apps read at start-up (public: holds no private data). */
export function publicAppConfig(value: AppVersions) {
  return {
    customer: {
      minVersion: value.customer_min_version || null,
      androidUrl: `${PLAY}uk.co.mundoria.app`,
      iosUrl: value.customer_ios_url || null,
    },
    pro: {
      minVersion: value.pro_min_version || null,
      androidUrl: `${PLAY}uk.co.mundoria.pro`,
      iosUrl: value.pro_ios_url || null,
    },
  };
}

export async function getAppVersions() {
  const { data } = await createAdminClient()
    .from("platform_settings")
    .select("app_versions")
    .eq("id", true)
    .maybeSingle();
  return normalizeAppVersions(data?.app_versions);
}
