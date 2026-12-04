import { NextResponse } from "next/server";

import { requireAdmin } from "@/lib/admin/auth";
import { canOpenSensitiveCase } from "@/lib/admin/sensitive-cases";
import {
  backfillSupportCases,
  listSupportCases,
} from "@/lib/admin/support-cases";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireAdmin();
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const url = new URL(request.url);
  const cases = await listSupportCases({
    category: url.searchParams.get("category") ?? undefined,
    includeSensitive: canOpenSensitiveCase(auth.profile),
    owner: (url.searchParams.get("owner") as "mine" | "unassigned" | "all") ||
      "all",
    ownerId: auth.user.id,
    priority: url.searchParams.get("priority") ?? undefined,
    q: url.searchParams.get("q") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
  });

  return NextResponse.json({ cases });
}

export async function POST(request: Request) {
  const auth = await requireAdmin();
  if (!auth) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
  };
  if (body.action !== "backfill") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const result = await backfillSupportCases();
  return NextResponse.json({ ok: true, ...result });
}
