import { NextResponse } from "next/server";

import { getAppVersions, normalizeAppVersions, publicAppConfig } from "@/lib/mobile/app-versions";

export const dynamic = "force-dynamic";

/** Read by the phone apps at start-up to decide whether to ask for an update. */
export async function GET() {
  try {
    return NextResponse.json(publicAppConfig(await getAppVersions()), {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch {
    // Never block the apps because the settings couldn't be read.
    return NextResponse.json(publicAppConfig(normalizeAppVersions({})));
  }
}
