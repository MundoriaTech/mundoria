import { createRouteHandlerClient } from "@supabase/auth-helpers-nextjs";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Two-factor setup: remove the signed-in admin's own *unfinished* (unverified)
 * authenticator setups so a single fresh QR code can be made. The browser's
 * own unenroll can fail silently, which left admins with several half-made
 * setups and an authenticator entry whose codes never matched. Runs before the
 * two-factor check, so it only needs a password session; verified factors are
 * never touched.
 */
export async function POST() {
  const sessionClient = createRouteHandlerClient({ cookies });
  const {
    data: { user },
  } = await sessionClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const admin = createAdminClient();
  const { data: profile } = await admin
    .from("profiles")
    .select("role,deactivated_at")
    .eq("id", user.id)
    .maybeSingle();
  if (profile?.role !== "admin" || profile.deactivated_at) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: user.id });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  let cleared = 0;
  for (const factor of data?.factors ?? []) {
    if (factor.factor_type !== "totp" || factor.status === "verified") continue;
    const { error: deleteError } = await admin.auth.admin.mfa.deleteFactor({
      id: factor.id,
      userId: user.id,
    });
    if (!deleteError) cleared += 1;
  }
  return NextResponse.json({ cleared });
}
