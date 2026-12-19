import { createHmac } from "node:crypto";

/**
 * The id a person's devices sign in to OneSignal with. It is derived from the
 * account id with a server secret, so nobody can sign a device in as someone
 * else (OneSignal trusts whatever external id a device claims).
 */
export function pushExternalId(userId: string): string | null {
  const secret =
    process.env.PUSH_ID_SECRET ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !userId) return null;
  return createHmac("sha256", `mundoria-push:${secret}`)
    .update(userId)
    .digest("hex")
    .slice(0, 48);
}

export type PushApp = { appId: string; key: string; name: string };

/**
 * OneSignal apps that can hold a person's devices. iPhone needs one app per
 * bundle, so the cleaner app (Mundoria Pro) has its own. The website and the
 * customer app share the main one.
 */
export function pushApps(): PushApp[] {
  const apps: PushApp[] = [];
  const main = process.env.ONESIGNAL_APP_ID;
  const mainKey = process.env.ONESIGNAL_REST_API_KEY;
  if (main && mainKey) apps.push({ appId: main, key: mainKey, name: "main" });
  const pro = process.env.ONESIGNAL_PRO_APP_ID;
  const proKey = process.env.ONESIGNAL_PRO_REST_API_KEY;
  if (pro && proKey && pro !== main) {
    apps.push({ appId: pro, key: proKey, name: "pro" });
  }
  return apps;
}
