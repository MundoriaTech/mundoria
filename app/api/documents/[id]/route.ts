import { NextResponse } from "next/server";

import { canView, documentFilename, settlementPayoutDetails } from "@/lib/finance-docs/access";
import { forCleanerView } from "@/lib/finance-docs/cleaner-view";
import type { FinancialDocument } from "@/lib/finance-docs/issue";
import { renderFinancialDocumentPdf } from "@/lib/finance-docs/pdf";
import { verifyDownloadLink } from "@/lib/invoices/invoice-link";
import { createAdminClient } from "@/lib/supabase/admin";
import { getRequestUser } from "@/lib/supabase/request-client";

export const dynamic = "force-dynamic";

/** PDF of one financial document, for whoever it belongs to. */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const { user } = await getRequestUser(request);
  // The app opens documents in the browser with a short-lived signed link.
  const userId =
    user?.id ??
    verifyDownloadLink("document", params.id, new URL(request.url).searchParams.get("t"));
  if (!userId) return NextResponse.json({ error: "Sign in to download this document." }, { status: 401 });
  const admin = createAdminClient();
  const [{ data: doc }, { data: profile }] = await Promise.all([
    admin.from("financial_documents").select("*").eq("id", params.id).maybeSingle(),
    admin.from("profiles").select("role").eq("id", userId).maybeSingle(),
  ]);
  if (!doc || !canView(doc as FinancialDocument, { id: userId, role: (profile?.role as string | null) ?? null })) {
    return NextResponse.json({ error: "Document not found." }, { status: 404 });
  }
  const document = forCleanerView(doc as FinancialDocument);
  const pdf = await renderFinancialDocumentPdf(document, { liveDetails: await settlementPayoutDetails(document) });
  const inline = new URL(request.url).searchParams.get("view") === "1";
  return new NextResponse(Buffer.from(pdf), {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${documentFilename(document)}"`,
      "Content-Type": "application/pdf",
    },
  });
}
