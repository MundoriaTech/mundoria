import { NextResponse } from "next/server";

import { canView } from "@/lib/finance-docs/access";
import type { FinancialDocument } from "@/lib/finance-docs/issue";
import { signDownloadLink } from "@/lib/invoices/invoice-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/** App: a 10-minute link to one of the person's documents, to open in the browser. */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  if (!user) return NextResponse.json({ error: "Sign in to download this document." }, { status: 401 });

  const admin = createAdminClient();
  const [{ data: doc }, { data: profile }] = await Promise.all([
    admin.from("financial_documents").select("*").eq("id", params.id).maybeSingle(),
    admin.from("profiles").select("role").eq("id", user.id).maybeSingle(),
  ]);
  if (!doc || !canView(doc as FinancialDocument, { id: user.id, role: (profile?.role as string | null) ?? null })) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }

  const token = signDownloadLink("document", params.id, user.id);
  if (!token) return NextResponse.json({ error: "Documents can't be downloaded right now." }, { status: 503 });
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(request.url).origin;
  const url = new URL(`/api/documents/${params.id}`, origin);
  url.searchParams.set("t", token);
  url.searchParams.set("view", "1");
  return NextResponse.json({ url: url.toString() });
}
